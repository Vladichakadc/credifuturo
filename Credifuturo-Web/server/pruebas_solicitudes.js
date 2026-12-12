#!/usr/bin/env node
/**
 * Banco de pruebas de la corrección de solicitudes de préstamo.
 *
 * Base temporal propia y ruta HTTP real. Cubre lo que hace delicada esta pantalla:
 * que solo se pueda corregir mientras la solicitud esté pendiente, que cambiar las
 * condiciones económicas borre los votos ya emitidos, y que el cronograma que ve la
 * Junta sea el mismo que generará el desembolso.
 *
 *   node pruebas_solicitudes.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-solicitudes-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3061';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
// La clave de las cuentas de prueba se genera en cada corrida. Dejarla escrita en el
// archivo la convierte en una credencial en el repositorio —aunque sea de una base
// desechable— y el análisis de seguridad la marca, con razón.
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client } = require('./models');
const LoanRequest = require('./models/LoanRequest');
const LoanBoardVote = require('./models/LoanBoardVote');
const { proyectarCronograma } = require('./services/amortizacion');

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const money = n => '$' + Math.round(num(n)).toLocaleString('es-CO');
let ok = 0, fallos = 0;
const cerca = (a, b, tol = 1) => Math.abs(num(a) - num(b)) <= tol;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
let H = null, HJunta = null;

const entrar = async (cedula, clave) => {
    const r = await fetch(`${BASE}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cedula, password: clave }),
    }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');

    await Client.create({ name:'Gerente', apellido1:'P', cedula:'14297227', customerId:'1',
        email:'g@prueba.local', password:bcrypt.hashSync(CLAVE, 10), role:'admin', estatus:'Activo', mustChangePassword:false });
    // Leonardo Rojas: miembro de la Junta que NO es admin.
    await Client.create({ name:'Leonardo', apellido1:'Rojas', cedula:'79863805', customerId:'2',
        email:'l@prueba.local', password:bcrypt.hashSync(CLAVE, 10), role:'user', estatus:'Activo', mustChangePassword:false });
    const socio = await Client.create({ name:'Ana', apellido1:'Gomez', cedula:'52001234', customerId:'3',
        email:'a@prueba.local', password:bcrypt.hashSync(CLAVE, 10), role:'user', estatus:'Activo' });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    H = await entrar('14297227', CLAVE);
    HJunta = await entrar('79863805', CLAVE);

    console.log('\n══════════════════════════════════════════════');
    console.log('  CORRECCIÓN DE SOLICITUDES DE PRÉSTAMO');
    console.log('══════════════════════════════════════════════');

    // Borra la solicitud y sus votos. Sin quitar antes los votos, la clave foránea
    // impide el DELETE — que es correcto, pero rompía la limpieza entre secciones.
    const borrarSolicitud = async (s) => {
        await LoanBoardVote.destroy({ where: { loanRequestId: s.id } });
    };

    const crearSolicitud = async (extra = {}) => LoanRequest.create({
        clientId: socio.id, amount: 3000000, installments: 3, monthlyRate: 1.4,
        firstInstallment: 1042000, lastInstallment: 1014000, totalInterest: 84000,
        totalToPay: 3084000, banco: 'Bancolombia', cuentaAhorros: '123',
        observaciones: 'para estudio', status: 'pending', ...extra,
    });

    // ───────────────────────────────────────────────────────────────
    console.log('\n1. El cronograma llega con la solicitud y es el que generará el desembolso');
    {
        const s = await crearSolicitud();
        const lista = await fetch(`${BASE}/admin/loan-requests?status=pending`, { headers: H }).then(r => r.json());
        const encontrada = (lista.data || []).find(x => x.id === s.id);
        comprobar('la solicitud trae su cronograma', !!encontrada?.cronograma?.filas?.length);
        const filas = encontrada.cronograma.filas;
        comprobar('tiene tantas cuotas como pidió el socio', filas.length === 3, `dio ${filas.length}`);
        comprobar('la primera cuota es capital + interés del saldo completo',
            cerca(filas[0].cuota, 1000000 + 3000000 * 0.014, 1), `dio ${money(filas[0].cuota)}`);
        comprobar('el saldo cierra en cero', filas[filas.length - 1].saldoFinal === 0,
            `dio ${filas[filas.length - 1].saldoFinal}`);
        comprobar('el capital de las cuotas suma lo pedido',
            cerca(filas.reduce((a, f) => a + f.capital, 0), 3000000, 0.01));
        // La tasa se guarda en % y el préstamo la usa en fracción: confundirlas
        // multiplicaría el interés por cien.
        comprobar('la tasa en porcentaje no se confunde con la fracción',
            cerca(encontrada.cronograma.totalInteres, proyectarCronograma({ capital:3000000, cuotas:3, tasaMensual:0.014 }).totalInteres, 1),
            `dio ${money(encontrada.cronograma.totalInteres)}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n2. La Junta que no es admin también puede corregir');
    {
        const s = await crearSolicitud();
        const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
            method: 'PUT', headers: HJunta, body: JSON.stringify({ amount: 2500000 }),
        });
        comprobar('Leonardo Rojas puede corregir', r.status === 200, `HTTP ${r.status}`);
        await s.reload();
        comprobar('el monto quedó corregido', num(s.amount) === 2500000, `dio ${money(s.amount)}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n3. Cambiar las condiciones borra los votos ya emitidos');
    {
        const s = await crearSolicitud();
        await LoanBoardVote.create({ loanRequestId: s.id, voterClientId: 1, decision: 'approved' });
        await LoanBoardVote.create({ loanRequestId: s.id, voterClientId: 2, decision: 'approved' });
        const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
            method: 'PUT', headers: H, body: JSON.stringify({ amount: 9000000 }),
        });
        const cuerpo = await r.json();
        comprobar('se acepta la corrección', r.status === 200, `HTTP ${r.status}`);
        comprobar('avisa que cambian las condiciones', cuerpo.condicionesCambian === true);
        comprobar('borra los dos votos', cuerpo.votosBorrados === 2, `borró ${cuerpo.votosBorrados}`);
        comprobar('no queda ningún voto', (await LoanBoardVote.count({ where: { loanRequestId: s.id } })) === 0);
        comprobar('la proyección se rehace con el monto nuevo',
            cerca(num((await s.reload()).firstInstallment), 9000000 / 3 + 9000000 * 0.014, 1),
            `dio ${money(s.firstInstallment)}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n4. Corregir solo el banco NO borra los votos');
    {
        const s = await crearSolicitud();
        await LoanBoardVote.create({ loanRequestId: s.id, voterClientId: 1, decision: 'approved' });
        const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
            method: 'PUT', headers: H, body: JSON.stringify({ banco: 'Davivienda', cuentaAhorros: '999' }),
        });
        const cuerpo = await r.json();
        comprobar('se acepta', r.status === 200, `HTTP ${r.status}`);
        comprobar('no considera que cambien las condiciones', cuerpo.condicionesCambian === false);
        comprobar('el voto sigue en pie', (await LoanBoardVote.count({ where: { loanRequestId: s.id } })) === 1);
        comprobar('el banco quedó corregido', (await s.reload()).banco === 'Davivienda');
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n5. Una solicitud ya decidida no se puede editar');
    {
        for (const estado of ['approved', 'rejected', 'disbursed']) {
            const s = await crearSolicitud({ status: estado });
            const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
                method: 'PUT', headers: H, body: JSON.stringify({ amount: 1 }),
            });
            comprobar(`se niega a editar una ${estado}`, r.status === 409, `HTTP ${r.status}`);
            await s.reload();
            comprobar(`y el monto de la ${estado} no cambió`, num(s.amount) === 3000000, `dio ${money(s.amount)}`);
        }
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n6. Los valores imposibles se rechazan');
    {
        const s = await crearSolicitud();
        for (const [campo, valor, texto] of [
            ['amount', 0, 'monto en cero'],
            ['amount', -5, 'monto negativo'],
            ['installments', 0, 'cero cuotas'],
            ['monthlyRate', 50, 'tasa del 50%'],
        ]) {
            const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
                method: 'PUT', headers: H, body: JSON.stringify({ [campo]: valor }),
            });
            comprobar(`rechaza ${texto}`, r.status === 400, `HTTP ${r.status}`);
        }
        comprobar('la solicitud sigue intacta', num((await s.reload()).amount) === 3000000);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n7. Un socio cualquiera NO puede corregir solicitudes');
    {
        const s = await crearSolicitud();
        const HSocio = await entrar('52001234', CLAVE);
        const r = await fetch(`${BASE}/admin/loan-requests/${s.id}`, {
            method: 'PUT', headers: HSocio, body: JSON.stringify({ amount: 99000000 }),
        });
        comprobar('el socio recibe 403', r.status === 403, `HTTP ${r.status}`);
        comprobar('su solicitud no cambió', num((await s.reload()).amount) === 3000000);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n8. El gerente aprueba sin esperar a la Junta');
    {
        const s = await crearSolicitud();
        await LoanBoardVote.create({ loanRequestId: s.id, voterClientId: 2, decision: 'rejected' });
        // La Junta (no admin) y el socio no pueden usar la ruta.
        const rJ = await fetch(`${BASE}/admin/loan-requests/${s.id}/aprobar-gerente`, { method: 'PUT', headers: HJunta, body: '{}' });
        comprobar('un miembro de la Junta NO admin recibe 403', rJ.status === 403, `HTTP ${rJ.status}`);
        const HSocio = await entrar('52001234', CLAVE);
        const rS = await fetch(`${BASE}/admin/loan-requests/${s.id}/aprobar-gerente`, { method: 'PUT', headers: HSocio, body: '{}' });
        comprobar('el socio recibe 403', rS.status === 403, `HTTP ${rS.status}`);
        comprobar('la solicitud sigue pendiente', (await s.reload()).status === 'pending');

        const r = await fetch(`${BASE}/admin/loan-requests/${s.id}/aprobar-gerente`, { method: 'PUT', headers: H, body: JSON.stringify({ note: 'urgente' }) });
        const j = await r.json();
        comprobar('el gerente aprueba (200)', r.status === 200 && j.ok, `HTTP ${r.status}`);
        comprobar('la solicitud queda approved con fecha de decisión', (await s.reload()).status === 'approved' && !!s.reviewedAt);
        const votos = await LoanBoardVote.findAll({ where: { loanRequestId: s.id } });
        comprobar('el voto en contra de la Junta se conserva', votos.some(v => v.voterClientId === 2 && v.decision === 'rejected'));
        comprobar('el voto del gerente queda aprobado con nota de aprobación directa',
            votos.some(v => v.voterClientId === 1 && v.decision === 'approved' && /directa/.test(v.note || '') && /urgente/.test(v.note)));
        comprobar('informa los rechazos y los votos que faltaban (la Junta de la prueba tiene 2 miembros)', j.rechazos === 1 && j.sinVotar === 0, JSON.stringify({ r: j.rechazos, f: j.sinVotar }));
        const hist = await fetch(`${BASE}/admin/loan-requests?status=approved`, { headers: H }).then(r => r.json());
        comprobar('aparece en el Historial (aprobadas)', (hist.data || []).some(x => x.id === s.id));
        const r2 = await fetch(`${BASE}/admin/loan-requests/${s.id}/aprobar-gerente`, { method: 'PUT', headers: H, body: '{}' });
        comprobar('aprobarla otra vez da 409', r2.status === 409, `HTTP ${r2.status}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n9. Desembolsar un préstamo que la Junta ya aprobó');
    {
        // Ana no tiene ahorros: su cupo sin votación es $0, así que cualquier monto
        // necesita la aprobación de la Junta. Es el caso real que motivó el cambio: la
        // Junta aprobó y la pantalla seguía diciendo "requiere votación".
        const DisbursedLoan = require('./models/DisbursedLoan');
        const hoy = new Date().toISOString().slice(0, 10);
        const desembolsar = (extra) => fetch(`${BASE}/admin/disbursed-loans`, {
            method: 'POST', headers: H,
            body: JSON.stringify({ clientId: socio.id, fechaPrestamo: hoy, cuotas: 3, interesMensual: 0.014, ...extra }),
        }).then(async r => ({ status: r.status, body: await r.json() }));
        const limpiar = async () => {
            await LoanRequest.update({ status: 'rejected', disbursedLoanId: null }, { where: { clientId: socio.id, status: ['approved', 'disbursed'] } });
            const { LoanPayment } = require('./models');
            for (const l of await DisbursedLoan.findAll({ where: { clientId: socio.id } })) {
                if (LoanPayment) await LoanPayment.destroy({ where: { idVm: l.idVm } });
                await l.destroy();
            }
        };
        await limpiar();

        const sinAprobar = await desembolsar({ valorPrestado: 3000000 });
        comprobar('sin solicitud aprobada, un monto sobre el cupo se rechaza (400)', sinAprobar.status === 400, `HTTP ${sinAprobar.status}`);

        const a = await crearSolicitud({ status: 'approved', reviewedAt: new Date() });
        const masDeLoAprobado = await desembolsar({ valorPrestado: 3500000, loanRequestId: a.id });
        comprobar('con la solicitud, un monto mayor al aprobado se rechaza (400)',
            masDeLoAprobado.status === 400 && /aprobó la Junta/.test(masDeLoAprobado.body.error || ''), `HTTP ${masDeLoAprobado.status} ${masDeLoAprobado.body.error || ''}`);
        comprobar('la solicitud sigue aprobada, sin desembolsar', (await a.reload()).status === 'approved' && !a.disbursedLoanId);

        const conBoton = await desembolsar({ valorPrestado: 3000000, loanRequestId: a.id });
        comprobar('por el botón Desembolsar, el monto aprobado se registra (201)', conBoton.status === 201, `HTTP ${conBoton.status} ${conBoton.body.error || ''}`);
        comprobar('la respuesta trae la solicitud vinculada', conBoton.body.solicitudVinculada === a.id);
        await a.reload();
        comprobar('la solicitud queda desembolsada y enlazada al préstamo',
            a.status === 'disbursed' && a.disbursedLoanId === conBoton.body.loan?.id, `${a.status} ${a.disbursedLoanId}`);
        comprobar('el préstamo NO queda como aprobación directa del gerente',
            !/Aprobado directamente por el gerente/.test(conBoton.body.loan?.observaciones || ''));
        const repetido = await desembolsar({ valorPrestado: 3000000, loanRequestId: a.id });
        comprobar('la misma aprobación no sirve para un segundo préstamo (400)', repetido.status === 400, `HTTP ${repetido.status}`);
        await limpiar();

        const b = await crearSolicitud({ status: 'approved', reviewedAt: new Date(), amount: 12000000, installments: 18 });
        const sinBoton = await desembolsar({ valorPrestado: 12000000, cuotas: 18 });
        comprobar('por "Ingresar Préstamo" (sin la solicitud), el servidor encuentra la aprobación (201)',
            sinBoton.status === 201 && sinBoton.body.solicitudVinculada === b.id, `HTTP ${sinBoton.status} ${sinBoton.body.error || ''}`);
        comprobar('y la deja desembolsada', (await b.reload()).status === 'disbursed' && b.disbursedLoanId === sinBoton.body.loan?.id);
        await limpiar();

        const c = await crearSolicitud({ status: 'approved', reviewedAt: new Date(), amount: 12000000 });
        const otroMonto = await desembolsar({ valorPrestado: 15000000 });
        comprobar('sin la solicitud, un monto mayor al aprobado sigue bloqueado (400)', otroMonto.status === 400, `HTTP ${otroMonto.status}`);
        const gerente = await desembolsar({ valorPrestado: 15000000, gerenteAprueba: true });
        comprobar('"Aprobar como Gerente" sigue funcionando y no consume la aprobación', gerente.status === 201
            && /Aprobado directamente por el gerente/.test(gerente.body.loan?.observaciones || '')
            && (await c.reload()).status === 'approved', `HTTP ${gerente.status} ${c.status}`);
        await limpiar();
    }

    console.log('\n──────────────────────────────────────────────');
    console.log(`${ok} comprobaciones correctas · ${fallos} fallidas`);
    console.log('──────────────────────────────────────────────\n');
    try { fs.unlinkSync(RUTA); } catch { /* base temporal */ }
    process.exit(fallos === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
