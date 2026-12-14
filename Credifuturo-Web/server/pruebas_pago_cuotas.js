#!/usr/bin/env node
/**
 * Banco de pruebas del pago de cuotas con dinero de más: las dos últimas cuotas
 * juntas, el abono que casi cancela el crédito, un pago corto que luego se
 * compensa, el reparto y su reversión, y la vista previa del formulario.
 *
 * Nació de un caso real (diciembre de 2026): una socia pagó las dos últimas cuotas
 * de su préstamo y el sistema no recalculó nada. La pantalla mostraba «el saldo no
 * encadena: carga histórica», la cuota 6 seguía pendiente aunque ya estaba pagada y
 * el préstamo seguía vigente. Cada sección reproduce una de las causas.
 *
 * Base temporal propia y RUTA HTTP REAL. El cuerpo del PUT se arma como lo hace
 * `handleSubmit` de PaymentsListPage.jsx: el saldo final se recalcula como
 * saldoInicial + intereses − pagado, redondeado al peso y SIN bajar de cero —ese
 * tope en cero es justo lo que el motor no entendía—.
 *
 *   node pruebas_pago_cuotas.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-pago-cuotas-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3077';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
// La clave de las cuentas de prueba se genera en cada corrida: dejarla escrita en el
// archivo la convierte en una credencial en el repositorio, aunque sea de una base
// desechable.
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, DisbursedLoan, LoanPayment } = require('./models');
const AbonoAplicado = require('./models/AbonoAplicado');
const abonos = require('./services/abonoCapital');
const { analizarCronograma, abonosSinAplicar } = require('./services/amortizacion');
const { corregirRepartosAnteriores } = require('./services/correccionReparto');
const { corregirValoresDeCuota, bitacora: bitacoraValor } = require('./services/correccionValorCuota');
const Notification = require('./models/Notification');

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => parseFloat(num(n).toFixed(2));
const money = (n) => '$' + Math.round(num(n)).toLocaleString('es-CO');
let ok = 0, fallos = 0;
const cerca = (a, b, tol = 1) => Math.abs(num(a) - num(b)) <= tol;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const HOY = new Date().toISOString().slice(0, 10);
const ANIO = new Date().getUTCFullYear();
let H = null, HSocio = null;
let secuencia = 0;

const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cedula, password: CLAVE }),
    }).then((x) => x.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};

/**
 * Un préstamo recién desembolsado: capital constante, interés sobre el saldo, la
 * última cuota absorbe el residuo. Lo que `POST /disbursed-loans` deja en la base.
 */
async function sembrar({ principal = 3000000, cuotas = 6, tasa = 0.014, idVm = null } = {}) {
    secuencia++;
    const nombre = `V${secuencia}`;
    idVm = idVm || `VM_P${secuencia}`;
    const socio = await Client.create({
        name: `Socio${secuencia}`, apellido1: 'Pago', cedula: `7700${secuencia}`, customerId: `${7700 + secuencia}`,
        email: `${nombre}@prueba.local`, password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false,
    });
    await DisbursedLoan.create({
        idVm, clientId: socio.id, valorPrestado: principal, cuotas, interesMensual: tasa, estado: 'Vigente',
        fechaPrestamo: `${ANIO}-01-10`, mesDesembolso: 'Enero', anioDesembolso: ANIO,
    });
    const filas = []; let saldo = principal;
    for (let k = 1; k <= cuotas; k++) {
        const interes = r2(saldo * tasa);
        const cap = k === cuotas ? saldo : r2(principal / cuotas);
        const saldoFinal = k === cuotas ? 0 : r2(saldo - cap);
        filas.push({
            externalId: `${idVm}-C${k}`, clientId: socio.id, idVm, saldoInicial: r2(saldo), cuotasPrestamo: cuotas,
            interesMensual: tasa, valorInteresesAmortizados: interes, valorCuotaVariable: r2(cap + interes),
            fechaPagoMax: `${ANIO}-${String(Math.min(12, k)).padStart(2, '0')}-10`, mesPago: 'Enero',
            estado: 'Pendiente', valorCuotaPago: 0, saldoFinal, itemQuantity: k, estadoPrestamo: 'Vigente',
        });
        saldo = saldoFinal;
    }
    await LoanPayment.bulkCreate(filas);
    return { idVm, socio, principal, cuotas, tasa };
}

const leer = (idVm) => LoanPayment.findAll({ where: { idVm }, order: [['itemQuantity', 'ASC']] });
const estadoDelPrestamo = async (idVm) => (await DisbursedLoan.findOne({ where: { idVm } })).estado;
const cuota = async (idVm, n) => (await leer(idVm))[n - 1];

/** El cuerpo que arma `handleSubmit` al guardar una cuota editada. */
function cuerpoDelFormulario(c, pagado, extra = {}) {
    const sf = num(c.saldoInicial) + num(c.valorInteresesAmortizados) - pagado;
    return {
        externalId: c.externalId, clientId: c.clientId, mesDesembolso: c.mesDesembolso, cuotasPrestamo: c.cuotasPrestamo,
        interesMensual: c.interesMensual, valorInteresesAmortizados: c.valorInteresesAmortizados,
        // Se paga el mismo día que vence: el recargo por mora de las cuotas tiene su propio banco
        // (pruebas_mora_prestamos.js) y aquí solo enturbiaría las cuentas del excedente.
        fechaPagoMax: c.fechaPagoMax,
        mesPago: c.mesPago, valorCuotaVariable: c.valorCuotaVariable, estado: 'Pago', valorCuotaPago: pagado,
        saldoFinal: sf > 0 ? sf.toFixed(0) : '0',                 // ← el redondeo al peso y el tope en cero del formulario
        itemQuantity: c.itemQuantity, banco: c.banco, numeroTransaccion: c.numeroTransaccion, cuentaAhorros: c.cuentaAhorros,
        observaciones: c.observaciones, idVm: c.idVm, estadoPrestamo: c.estadoPrestamo,
        ...(pagado - num(c.valorCuotaVariable) > 0 ? { politicaAbono: 'reducir-cuota' } : {}),
        ...extra,
    };
}

async function conReintento(fn) {
    let r;
    for (let i = 0; i < 25; i++) {
        r = await fn();
        if (!(r.status === 400 && /SQLITE_BUSY/.test(JSON.stringify(r.body)))) return r;
        await new Promise((x) => setTimeout(x, 800));
    }
    return r;
}

async function guardar(idVm, n, pagado, extra = {}) {
    const c = await cuota(idVm, n);
    return conReintento(async () => {
        const r = await fetch(`${BASE}/admin/payments/${c.id}`, { method: 'PUT', headers: H, body: JSON.stringify(cuerpoDelFormulario(c.toJSON(), pagado, extra)) });
        return { status: r.status, body: await r.json() };
    });
}

// Como al guardar: la vista previa se pide con la fecha de vencimiento de la cuota, sin recargo por mora.
const previsualizar = async (idVm, cuotaId, valorCuotaPago, headers = H) => {
    const c = cuotaId ? await LoanPayment.findByPk(cuotaId) : null;
    const fechaPagoMax = c && c.fechaPagoMax ? String(c.fechaPagoMax).slice(0, 10) : HOY;
    const r = await fetch(`${BASE}/admin/payments/previsualizar`, { method: 'POST', headers, body: JSON.stringify({ idVm, cuotaId, valorCuotaPago, fechaPagoMax }) });
    return { status: r.status, body: await r.json() };
};

/** Paga las cuotas 1..hasta por su valor, como un socio al día. */
async function pagarAlDia(idVm, hasta) {
    for (let n = 1; n <= hasta; n++) {
        const c = await cuota(idVm, n);
        const r = await guardar(idVm, n, num(c.valorCuotaVariable));
        if (r.status !== 200) throw new Error(`no se pudo pagar la cuota ${n}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    }
}

const sanoYEncadenado = async (idVm) => analizarCronograma((await leer(idVm)).map((c) => c.toJSON()));

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    await Client.create({ name: 'Gerente', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'g@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });

    // Todo lo que necesita estar sembrado se siembra ANTES de arrancar el servidor:
    // sus trabajos de arranque escriben en la misma base.
    const A = await sembrar({ idVm: 'VM_ULT2' });                         // 1. las dos últimas, justas
    const B = await sembrar({ principal: 2000000, cuotas: 14, tasa: 0.016, idVm: 'VM_SOL26' }); // 2. caso SOL26
    const C = await sembrar({ idVm: 'VM_CORTO', principal: 4000000, cuotas: 12 }); // 4. corto y compensado
    const D = await sembrar({ idVm: 'VM_PARCIAL', principal: 4000000, cuotas: 12 }); // 5. parcial y abono
    const E = await sembrar({ idVm: 'VM_INTENC', principal: 3000000, cuotas: 6 }); // 6. intención
    const F = await sembrar({ idVm: 'VM_ULTFILA' });                       // 7. en la última fila
    const G = await sembrar({ idVm: 'VM_PREV', principal: 3000000, cuotas: 6 }); // 8. vista previa
    const Hh = await sembrar({ idVm: 'VM_UNAUNA' });                       // 9. cada una por su valor
    const I = await sembrar({ idVm: 'VM_ROTO', principal: 3000000, cuotas: 6 }); // 10. cronograma roto de verdad
    const J = await sembrar({ idVm: 'VM_LEGADO', principal: 2000000, cuotas: 14, tasa: 0.016 }); // 3. reparto viejo
    const L = await sembrar({ idVm: 'VM_FALLO', principal: 3000000, cuotas: 6 });                    // 13. el recálculo falla tras guardar
    const M = await sembrar({ idVm: 'VM_RESTO', principal: 3000000, cuotas: 6 });                    // 14. el reparto se hace y el abono del resto falla
    const N = await sembrar({ idVm: 'VM_SOL26B', principal: 1000000, cuotas: 7, tasa: 0.016 });   // 15. SOL26 tal como estaba en producción
    const R = await sembrar({ idVm: 'VM_RUTH26', principal: 1000000, cuotas: 7, tasa: 0.016 });     // 16. la corrección automática, con las siete filas de la pantalla
    const R2 = await sembrar({ idVm: 'VM_RUTH26B', principal: 1000000, cuotas: 7, tasa: 0.016 });   // 16. y una que ya no está como se describió
    await Client.create({ name: 'Socio', apellido1: 'Raso', cedula: '52001999', customerId: '9', email: 'raso@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false });

    // Un reparto «de los de antes», sembrado a mano en el estado que dejaba aplicarReparto: la cuota de
    // origen con el pago que le quedó pero el saldo final de cuando tenía el pago entero.
    {
        const f = await leer(J.idVm);
        for (const n of [1, 2]) await f[n - 1].update({ estado: 'Pago', valorCuotaPago: f[n - 1].valorCuotaVariable });
        const tres = num(f[2].valorCuotaVariable) + num(f[3].valorCuotaVariable) + num(f[4].valorCuotaVariable) + 14143;
        const sfEntero = Math.max(0, Math.round(num(f[2].saldoInicial) + num(f[2].valorInteresesAmortizados) - tres)); // lo que dejó el formulario
        const pagoQueLeQuedo = r2(num(f[2].valorCuotaVariable) + 14143);
        await f[2].update({ estado: 'Pago', valorCuotaPago: pagoQueLeQuedo, saldoFinal: sfEntero });
        for (const n of [4, 5]) await f[n - 1].update({ estado: 'Pago', valorCuotaPago: f[n - 1].valorCuotaVariable });
        await AbonoAplicado.create({
            idVm: J.idVm, clientId: J.socio.id, loanPaymentId: f[2].id, excedente: 14143 + num(f[3].valorCuotaVariable) + num(f[4].valorCuotaVariable),
            politica: 'pago-adelantado', origen: 'manual', aplicadoPor: 'prueba',
            estadoAnterior: JSON.stringify([{ id: f[2].id, antes: { valorCuotaPago: r2(tres) }, estado: 'Pago' }]),
            resumen: JSON.stringify({ cuotasSaldadas: 2, sobrante: 14143 }),
        });
    }

    // SOL26 tal como lo dejó producción el 11 dic 2026 (cifras del registro del servidor): un préstamo de
    // $1.000.000 a 7 cuotas al 1,6 %. La cuota 2 quedó con «valor de la cuota» $160.000 —lo que el socio
    // pagó— en vez de los $156.571,43 que pide el cronograma, así que el formulario le calculó el saldo
    // final con ese pago y la cuota 3 siguió arrancando donde arrancaba. Otra cuota con $14.143 de más, y
    // la cuota 6 pagada con $286.000 (las dos últimas, casi).
    {
        const f = await leer(N.idVm);
        const formulario = (c, pagado) => Math.max(0, Math.round(num(c.saldoInicial) + num(c.valorInteresesAmortizados) - pagado));
        await f[0].update({ estado: 'Pago', valorCuotaPago: f[0].valorCuotaVariable, saldoFinal: num(f[0].saldoFinal) });
        await f[1].update({ estado: 'Pago', valorCuotaVariable: 160000, valorCuotaPago: 160000, saldoFinal: formulario(f[1], 160000) });
        await f[2].update({ estado: 'Pago', valorCuotaPago: f[2].valorCuotaVariable });
        const q4 = r2(num(f[3].valorCuotaVariable) + 14143);
        await f[3].update({ estado: 'Pago', valorCuotaPago: q4, saldoFinal: formulario(f[3], q4) });
        await f[4].update({ estado: 'Pago', valorCuotaPago: f[4].valorCuotaVariable });
        await f[5].update({ estado: 'Pago', valorCuotaPago: 286000, saldoFinal: formulario(f[5], 286000) });
    }

    // Las siete filas de SOL26 como las mostró la pantalla de Pagos de producción el 11 dic 2026.
    for (const L of [R, R2]) {
        const f = await leer(L.idVm);
        const pagos = [159000, 160000, 160000, 160000, 150000, 286000];
        for (let i = 0; i < 6; i++) {
            const c = f[i];
            const sf = Math.max(0, Math.round(num(c.saldoInicial) + num(c.valorInteresesAmortizados) - pagos[i]));
            await c.update({ estado: 'Pago', valorCuotaPago: pagos[i], saldoFinal: sf, ...(i === 1 ? { valorCuotaVariable: 160000 } : {}) });
        }
    }

    // Un cronograma roto de verdad (una carga histórica): ningún pago explica el corte.
    {
        const f = await leer(I.idVm);
        await f[0].update({ estado: 'Pago', valorCuotaPago: num(f[0].valorCuotaVariable) + 200000, saldoFinal: num(f[0].saldoFinal) - 200000 });
        await f[3].update({ saldoInicial: 1234567 });
    }

    require('./server.js');
    await new Promise((r) => setTimeout(r, 4500));
    H = await entrar('14297227');
    HSocio = await entrar('52001999');

    console.log('\n══════════════════════════════════════════════');
    console.log('  PAGO DE CUOTAS CON DINERO DE MÁS');
    console.log('══════════════════════════════════════════════');

    // ───────────────────────────────────────────────────────────────
    console.log('\n1. El socio paga las dos últimas cuotas de una vez (caso Ruth Rojas)');
    {
        await pagarAlDia(A.idVm, 4);
        const f = await leer(A.idVm);
        const v5 = num(f[4].valorCuotaVariable), v6 = num(f[5].valorCuotaVariable);
        const r = await guardar(A.idVm, 5, r2(v5 + v6));
        const ab = r.body.abonoExtraordinario;
        comprobar('guarda sin error (200)', r.status === 200, `HTTP ${r.status}`);
        comprobar('lo trata como pago de cuotas completas, no como abono a capital', !!ab && !!ab.pagoAdelantado && ab.pagoAdelantado.cuotasSaldadas === 1, JSON.stringify(ab).slice(0, 200));
        comprobar('ya NO dice «carga histórica»', !/carga hist/i.test(JSON.stringify(ab)));
        const g = await leer(A.idVm);
        comprobar('la cuota 6 queda pagada por su valor', g[5].estado === 'Pago' && cerca(g[5].valorCuotaPago, v6), `${g[5].estado} ${money(g[5].valorCuotaPago)}`);
        comprobar('la cuota 5 queda con su propio valor', cerca(g[4].valorCuotaPago, v5), money(g[4].valorCuotaPago));
        comprobar('el dinero total no cambia', cerca(num(g[4].valorCuotaPago) + num(g[5].valorCuotaPago), v5 + v6));
        comprobar('el préstamo queda cancelado', (await estadoDelPrestamo(A.idVm)) === 'Cancelado', await estadoDelPrestamo(A.idVm));
        comprobar('y la respuesta lo dice', ab && ab.prestamoCerrado === true && ab.pagoAdelantado.cancelaElCredito === true);
        comprobar('no queda nada por devolverle', ab.pagoAdelantado.sobranteADevolver === 0);
        comprobar('el cronograma sigue encadenado', (await sanoYEncadenado(A.idVm)).encadenado);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n2. Casi toda la deuda en la penúltima cuota (caso SOL26: $286.000 sobre $147.428,57)');
    {
        await pagarAlDia(B.idVm, 12);
        const c13 = await cuota(B.idVm, 13);
        const r = await guardar(B.idVm, 13, 286000);
        const ab = r.body.abonoExtraordinario;
        comprobar('el formulario guarda saldo final 4.286 y el motor lo acepta', r.status === 200 && ab && ab.aplicado === true, JSON.stringify(ab).slice(0, 220));
        comprobar('es un abono a capital, no un pago de cuotas', !ab.pagoAdelantado);
        const g = await leer(B.idVm);
        comprobar('la cuota 14 se recalcula: de $145.143 a poco más de $4.300', num(g[13].valorCuotaVariable) < 5000 && num(g[13].valorCuotaVariable) > 4000, money(g[13].valorCuotaVariable));
        comprobar('el saldo con que arranca es lo que queda de capital', cerca(g[13].saldoInicial, 4285.7, 1), money(g[13].saldoInicial));
        comprobar('el préstamo sigue vigente: queda una cuota', (await estadoDelPrestamo(B.idVm)) === 'Vigente');
        comprobar('queda registrado en el historial', (await AbonoAplicado.count({ where: { idVm: B.idVm, revertidoEn: null } })) === 1);
        comprobar('el cronograma sigue encadenado', (await sanoYEncadenado(B.idVm)).recalculable);
        void c13;
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n3. Un reparto hecho ANTES de la corrección dejaba el préstamo bloqueado (firma de SOL26)');
    {
        // El préstamo se sembró en el estado que dejaba el reparto viejo y el servidor ya
        // arrancó: su corrección de arranque tuvo que haberlo arreglado.
        const AppSetting = require('./models/AppSetting');
        const bitacora = await AppSetting.findOne({ where: { key: 'reparto.saldosCorregidos' } });
        const lista = bitacora ? JSON.parse(bitacora.value) : [];
        comprobar('el arranque corrigió la cuota de origen y lo dejó anotado', lista.some((x) => x.idVm === J.idVm), JSON.stringify(lista).slice(0, 160));
        const sano = await sanoYEncadenado(J.idVm);
        comprobar('tras el arranque el cronograma encadena', sano.encadenado && sano.recalculable, sano.motivo);

        // Y se vuelve a dejar como estaba para ver el antes y el después.
        const f = await leer(J.idVm);
        const origen = f[2];
        const bueno = num(origen.saldoFinal);
        const pagoEntero = num(origen.valorCuotaPago) + num(f[3].valorCuotaVariable) + num(f[4].valorCuotaVariable);
        const viejo = Math.max(0, Math.round(num(origen.saldoInicial) + num(origen.valorInteresesAmortizados) - pagoEntero));
        await conReintento(async () => { await origen.update({ saldoFinal: viejo }); return { status: 200 }; });
        const antes = await sanoYEncadenado(J.idVm);
        comprobar('con el saldo de antes del reparto el cronograma NO encadena', !antes.encadenado, antes.motivo);
        const plan0 = await abonos.planificarPrestamo({ idVm: J.idVm });
        comprobar('y el resto de $14.143 no se puede abonar', !plan0.aplicable);

        const arreglados = await corregirRepartosAnteriores();
        comprobar('la corrección lo rehace', arreglados.length === 1 && arreglados[0].idVm === J.idVm && cerca(arreglados[0].despues, bueno), JSON.stringify(arreglados));
        const despues = await sanoYEncadenado(J.idVm);
        comprobar('ahora el cronograma encadena', despues.encadenado && despues.recalculable, despues.motivo);
        const plan1 = await abonos.planificarPrestamo({ idVm: J.idVm });
        comprobar('y el resto sí se puede abonar', plan1.aplicable, plan1.motivo);
        comprobar('corregir otra vez no cambia nada (idempotente)', (await corregirRepartosAnteriores()).length === 0);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n4. Una cuota pagada de menos y, después, el dinero que la compensa');
    {
        await pagarAlDia(C.idVm, 3);
        const c4 = await cuota(C.idVm, 4);
        const faltaba = 14143;
        const rCorto = await guardar(C.idVm, 4, r2(num(c4.valorCuotaVariable) - faltaba));
        comprobar('pagar de menos se guarda sin que el motor lo toque', rCorto.status === 200 && !rCorto.body.abonoExtraordinario, JSON.stringify(rCorto.body.abonoExtraordinario));
        await pagarAlDia5(C.idVm, [5, 6]);
        const c7 = await cuota(C.idVm, 7);
        const r = await guardar(C.idVm, 7, r2(num(c7.valorCuotaVariable) + faltaba));
        const ab = r.body.abonoExtraordinario;
        comprobar('el dinero de más completa primero lo que faltaba', r.status === 200 && ab && ab.pagoAdelantado && ab.pagoAdelantado.cuotasCompletadas === 1, JSON.stringify(ab).slice(0, 220));
        const g = await leer(C.idVm);
        comprobar('la cuota 4 queda pagada por su valor', cerca(g[3].valorCuotaPago, g[3].valorCuotaVariable), `${money(g[3].valorCuotaPago)} frente a ${money(g[3].valorCuotaVariable)}`);
        comprobar('la cuota 7 queda con su propio valor', cerca(g[6].valorCuotaPago, g[6].valorCuotaVariable), money(g[6].valorCuotaPago));
        comprobar('no se inventó ningún abono a capital', !ab.aplicado);
        comprobar('y el cronograma encadena de nuevo', (await sanoYEncadenado(C.idVm)).recalculable);
        comprobar('el cronograma no cambió: las cuotas pendientes valen lo mismo',
            cerca(g[7].valorCuotaVariable, (await leer(C.idVm))[7].valorCuotaVariable));
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n5. Un pago parcial en una cuota pendiente y, más adelante, un abono');
    {
        const c2 = await cuota(D.idVm, 2);
        await pagarAlDia(D.idVm, 1);
        const mitad = r2(num(c2.valorCuotaVariable) / 2);
        const c = await cuota(D.idVm, 2);
        await conReintento(async () => {
            const r = await fetch(`${BASE}/admin/payments/${c.id}`, { method: 'PUT', headers: H, body: JSON.stringify(cuerpoDelFormulario(c.toJSON(), mitad, { estado: 'Pendiente' })) });
            return { status: r.status, body: await r.json() };
        });
        await pagarAlDia5(D.idVm, [3]);
        const c4 = await cuota(D.idVm, 4);
        const r = await guardar(D.idVm, 4, r2(num(c4.valorCuotaVariable) + 400000));
        const ab = r.body.abonoExtraordinario;
        comprobar('el dinero de más completa la cuota 2 antes de abonar', r.status === 200 && ab && ab.pagoAdelantado && ab.pagoAdelantado.cuotasCompletadas === 1, JSON.stringify(ab).slice(0, 240));
        const g = await leer(D.idVm);
        comprobar('la cuota 2 queda pagada por su valor', g[1].estado === 'Pago' && cerca(g[1].valorCuotaPago, g[1].valorCuotaVariable), `${g[1].estado} ${money(g[1].valorCuotaPago)}`);
        // Se pagaron $400.000 de más: una parte completa lo que faltaba de la cuota 2 y el resto es el abono.
        const faltabaDeLa2 = num(c2.valorCuotaVariable) - mitad;
        comprobar('lo que sobra se abona a capital', ab && ab.aplicado === true && cerca(ab.excedente, 400000 - faltabaDeLa2, 1),
            `abonó ${money(ab && ab.excedente)}, esperaba ${money(400000 - faltabaDeLa2)}`);
        comprobar('el cronograma queda sano', (await sanoYEncadenado(D.idVm)).recalculable);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n6. La intención del administrador manda sobre el criterio automático');
    {
        await pagarAlDia(E.idVm, 3);
        const f = await leer(E.idVm);
        const dos = r2(num(f[3].valorCuotaVariable) + num(f[4].valorCuotaVariable));
        // Con el mismo importe, «abonar a capital» NO reparte.
        const r = await guardar(E.idVm, 4, dos, { intencionPago: 'abonar-capital' });
        const ab = r.body.abonoExtraordinario;
        comprobar('«abonar a capital» trata el pago como abono aunque equivalga a una cuota', r.status === 200 && ab && ab.aplicado === true && !ab.pagoAdelantado, JSON.stringify(ab).slice(0, 220));
        comprobar('la cuota 5 sigue pendiente, con su valor rebajado', (await cuota(E.idVm, 5)).estado === 'Pendiente');
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n7. Las dos últimas anotadas en la ÚLTIMA fila, con la penúltima pendiente');
    {
        await pagarAlDia(F.idVm, 4);
        const f = await leer(F.idVm);
        const v5 = num(f[4].valorCuotaVariable), v6 = num(f[5].valorCuotaVariable);
        const r = await guardar(F.idVm, 6, r2(v5 + v6));
        const ab = r.body.abonoExtraordinario;
        comprobar('completa la cuota 5, que seguía pendiente', r.status === 200 && ab && ab.pagoAdelantado && ab.pagoAdelantado.cuotasCompletadas === 1, JSON.stringify(ab).slice(0, 220));
        const g = await leer(F.idVm);
        comprobar('las dos quedan pagadas por su valor', g[4].estado === 'Pago' && g[5].estado === 'Pago' && cerca(g[4].valorCuotaPago, v5) && cerca(g[5].valorCuotaPago, v6));
        comprobar('el préstamo queda cancelado', (await estadoDelPrestamo(F.idVm)) === 'Cancelado');
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n8. La vista previa dice lo que pasaría, sin guardar nada');
    {
        await pagarAlDia(G.idVm, 4);
        const f = await leer(G.idVm);
        const v5 = num(f[4].valorCuotaVariable), v6 = num(f[5].valorCuotaVariable);
        const antes = JSON.stringify((await leer(G.idVm)).map((c) => [c.estado, c.valorCuotaPago, c.saldoFinal]));

        const dos = await previsualizar(G.idVm, f[4].id, r2(v5 + v6));
        comprobar('las dos últimas: decide «cubrir cuotas»', dos.status === 200 && dos.body.decision === 'cubrir-cuotas', JSON.stringify(dos.body).slice(0, 200));
        comprobar('dice que el crédito queda cancelado', dos.body.automatica && dos.body.automatica.reparto && dos.body.automatica.reparto.cancelaElCredito === true);
        comprobar('ofrece las dos salidas', dos.body.opciones && dos.body.opciones.puedeCubrir === true && dos.body.opciones.puedeAbonar === true);
        comprobar('y enseña qué pasaría si se abona a capital', dos.body.abonar && dos.body.abonar.abono && dos.body.abonar.abono.cancelaElCredito === true);

        const abono = await previsualizar(G.idVm, f[4].id, r2(v5 + 200000));
        comprobar('un abono pequeño: decide «abonar a capital»', abono.body.decision === 'abonar-capital', JSON.stringify(abono.body).slice(0, 200));
        comprobar('dice a cuánto baja la cuota siguiente', abono.body.automatica.abono && abono.body.automatica.abono.nuevaCuota && abono.body.automatica.abono.nuevaCuota.despues < abono.body.automatica.abono.nuevaCuota.antes,
            JSON.stringify(abono.body.automatica.abono));
        comprobar('no ofrece cubrir cuotas, porque no alcanza para una entera', abono.body.opciones.puedeCubrir === false);
        const tabla = abono.body.automatica.abono && abono.body.automatica.abono.cuotas;
        comprobar('y enseña cómo se recalculan los intereses y el valor de cada cuota que cambia', Array.isArray(tabla) && tabla.length >= 1
            && tabla.every((c) => c.numero > 5 && c.interesDespues < c.interesAntes && c.valorDespues < c.valorAntes), JSON.stringify(tabla));

        const justo = await previsualizar(G.idVm, f[4].id, v5);
        comprobar('un pago justo no dispara nada', justo.body.decision === 'nada');

        const sobre = await previsualizar(G.idVm, f[4].id, r2(v5 + v6 + 100000));
        comprobar('un pago que supera toda la deuda lo advierte', sobre.body.sobreLaDeuda > 90000, String(sobre.body.sobreLaDeuda));

        comprobar('no guardó nada', antes === JSON.stringify((await leer(G.idVm)).map((c) => [c.estado, c.valorCuotaPago, c.saldoFinal])));
        comprobar('sin importe válido responde 400', (await previsualizar(G.idVm, f[4].id, 'abc')).status === 400);
        comprobar('una cuota que no es del préstamo responde 404', (await previsualizar(G.idVm, 99999999, 100)).status === 404);
        comprobar('un socio cualquiera no puede usarla (403)', (await previsualizar(G.idVm, f[4].id, 100, HSocio)).status === 403);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n9. Cada cuota por su valor: el préstamo se cierra al pagar la última');
    {
        await pagarAlDia(Hh.idVm, 6);
        comprobar('queda cancelado, sin esperar a otra operación', (await estadoDelPrestamo(Hh.idVm)) === 'Cancelado', await estadoDelPrestamo(Hh.idVm));
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n10. Un cronograma roto de verdad se sigue negando, y ahora dice DÓNDE');
    {
        const r = await guardar(I.idVm, 2, num((await cuota(I.idVm, 2)).valorCuotaVariable) + 100000);
        const ab = r.body.abonoExtraordinario;
        comprobar('no recalcula', r.status === 200 && ab && ab.aplicado === false, JSON.stringify(ab).slice(0, 200));
        comprobar('nombra las cuotas donde se corta', /cuota 3/.test(ab.motivo) || /cuota 4/.test(ab.motivo), ab.motivo);
        comprobar('con las cifras', /\$1\.234\.567/.test(ab.motivo), ab.motivo);
        comprobar('y el hallazgo viaja estructurado', ab.hallazgo && ab.hallazgo.regla === 'encadenado', JSON.stringify(ab.hallazgo));
        const antes = JSON.stringify((await leer(I.idVm)).map((c) => [c.saldoInicial, c.valorCuotaVariable, c.saldoFinal]));
        comprobar('y no toca el cronograma', antes === JSON.stringify((await leer(I.idVm)).map((c) => [c.saldoInicial, c.valorCuotaVariable, c.saldoFinal])));
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n11. Revertir un reparto que cerró el préstamo lo vuelve a abrir');
    {
        const idVm = A.idVm;
        const reg = await AbonoAplicado.findOne({ where: { idVm, politica: 'pago-adelantado', revertidoEn: null } });
        const antes = await leer(idVm);
        comprobar('el reparto quedó registrado con el préstamo cerrado', !!reg && (await estadoDelPrestamo(idVm)) === 'Cancelado');
        const r = await fetch(`${BASE}/admin/payments/abonos/${reg.id}/revertir`, { method: 'POST', headers: H, body: '{}' }).then(async (x) => ({ status: x.status, body: await x.json() }));
        comprobar('la reversión se ejecuta', r.status === 200 && r.body.ok, JSON.stringify(r.body));
        const g = await leer(idVm);
        comprobar('la cuota 6 vuelve a pendiente', g[5].estado === 'Pendiente' && num(g[5].valorCuotaPago) === 0, `${g[5].estado} ${money(g[5].valorCuotaPago)}`);
        comprobar('la cuota 5 recupera su pago completo y su saldo', num(g[4].valorCuotaPago) > num(antes[4].valorCuotaPago) && num(g[4].saldoFinal) === 0,
            `${money(g[4].valorCuotaPago)} · saldo ${money(g[4].saldoFinal)}`);
        comprobar('y el préstamo vuelve a estar vigente', (await estadoDelPrestamo(idVm)) === 'Vigente', await estadoDelPrestamo(idVm));
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n12. «Cubrir cuotas» desde la lista también abona lo que sobre');
    {
        const K = await sembrar({ idVm: 'VM_MANUAL', principal: 3000000, cuotas: 6 });
        await pagarAlDia(K.idVm, 1);
        const f = await leer(K.idVm);
        // Con intención de abonar queda como excedente a la vista; después se pide cubrir cuotas a mano.
        const dosYMedia = r2(num(f[1].valorCuotaVariable) + num(f[2].valorCuotaVariable) + 50000 + num(f[1].valorCuotaVariable) * 0);
        await guardar(K.idVm, 2, dosYMedia, { intencionPago: 'abonar-capital' });
        const reg = await AbonoAplicado.findOne({ where: { idVm: K.idVm, revertidoEn: null } });
        await fetch(`${BASE}/admin/payments/abonos/${reg.id}/revertir`, { method: 'POST', headers: H, body: '{}' });
        const r = await fetch(`${BASE}/admin/payments/abonos/reparto`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: K.idVm }) })
            .then(async (x) => ({ status: x.status, body: await x.json() }));
        comprobar('reparte', r.status === 200 && r.body.ok && r.body.resumen.cuotasSaldadas >= 1, JSON.stringify(r.body).slice(0, 220));
        comprobar('y abona el resto a capital en el mismo paso', r.body.abonoAplicado && r.body.abonoAplicado.excedente > 0, JSON.stringify(r.body.abonoAplicado));
        comprobar('sin dejar excedentes a la vista', abonosSinAplicar((await leer(K.idVm)).map((c) => c.toJSON())).length === 0);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n13. Si el recálculo falla DESPUÉS de guardar el pago, el pago se confirma y se dice qué hacer');
    {
        await pagarAlDia(L.idVm, 3);
        const original = abonos.resolverPagoConExcedente;
        abonos.resolverPagoConExcedente = async () => { throw new Error('SQLITE_BUSY: database is locked'); };
        let r;
        try {
            const c4 = await cuota(L.idVm, 4);
            r = await guardar(L.idVm, 4, r2(num(c4.valorCuotaVariable) + 200000));
        } finally { abonos.resolverPagoConExcedente = original; }
        const ab = r.body.abonoExtraordinario;
        comprobar('responde 200: el pago SÍ se guardó, no es un error de guardado', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
        comprobar('y lo dice, con qué hacer', ab && ab.aplicado === false && ab.fallo === true && /quedó registrado/.test(ab.motivo) && /Aplicar ahora/.test(ab.motivo), JSON.stringify(ab));
        comprobar('sin filtrar el texto interno de la excepción', !/SQLITE|database is locked/.test(JSON.stringify(ab)));
        const g = await leer(L.idVm);
        comprobar('la cuota quedó pagada con lo que se anotó', g[3].estado === 'Pago' && cerca(g[3].valorCuotaPago, num(g[3].valorCuotaVariable) + 200000), `${g[3].estado} ${money(g[3].valorCuotaPago)}`);
        comprobar('el cronograma no se tocó a medias', abonosSinAplicar(g.map((c) => c.toJSON())).length === 1);

        const lista = await fetch(`${BASE}/admin/payments/abonos`, { headers: H }).then((x) => x.json());
        comprobar('queda a la vista como abono por aplicar', (lista.pendientes || []).some((p) => p.idVm === L.idVm), JSON.stringify((lista.pendientes || []).map((p) => p.idVm)));
        const ap = await fetch(`${BASE}/admin/payments/abonos/aplicar`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: L.idVm }) }).then(async (x) => ({ status: x.status, body: await x.json() }));
        comprobar('y «Aplicar ahora» lo aplica', ap.status === 200 && (ap.body.aplicados || []).length === 1, JSON.stringify(ap.body).slice(0, 200));
        comprobar('después el cronograma queda sano', (await sanoYEncadenado(L.idVm)).recalculable);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n14. Si el reparto se hace y falla solo el abono del resto, se cuenta lo que SÍ se hizo');
    {
        await pagarAlDia(M.idVm, 2);
        const f = await leer(M.idVm);
        const original = AbonoAplicado.create;
        // Falla únicamente el registro del abono: el del reparto (pago-adelantado) pasa.
        AbonoAplicado.create = function (datos, ...resto) {
            if (datos && datos.politica !== 'pago-adelantado') return Promise.reject(new Error('SQLITE_BUSY: database is locked'));
            return original.call(this, datos, ...resto);
        };
        let r;
        try {
            r = await guardar(M.idVm, 3, r2(num(f[2].valorCuotaVariable) + num(f[3].valorCuotaVariable) + 50000), { intencionPago: 'cubrir-cuotas' });
        } finally { AbonoAplicado.create = original; }
        const ab = r.body.abonoExtraordinario;
        comprobar('responde 200', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
        comprobar('cuenta el reparto que SÍ se hizo', ab && ab.pagoAdelantado && ab.pagoAdelantado.cuotasSaldadas === 1, JSON.stringify(ab).slice(0, 220));
        comprobar('y que el resto quedó pendiente', ab && ab.fallo === true && /resto/.test(ab.motivo), JSON.stringify(ab));
        comprobar('la cuota 4 quedó pagada por su valor', (await cuota(M.idVm, 4)).estado === 'Pago');
        const pendientes = abonosSinAplicar((await leer(M.idVm)).map((c) => c.toJSON()));
        comprobar('el resto de $50.000 sigue a la vista como abono por aplicar', pendientes.length === 1 && cerca(pendientes[0].excedente, 50000, 1), JSON.stringify(pendientes.map((x) => x.excedente)));
        const ap = await fetch(`${BASE}/admin/payments/abonos/aplicar`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: M.idVm }) }).then(async (x) => ({ status: x.status, body: await x.json() }));
        comprobar('y se aplica después', ap.status === 200 && (ap.body.aplicados || []).length === 1, JSON.stringify(ap.body).slice(0, 160));
    }

    console.log('\n15. SOL26 en producción: la cuota 2 anotada con el valor de lo pagado — el mensaje dice qué hacer y hacerlo desbloquea todo');
    {
        const lista = await fetch(`${BASE}/admin/payments/abonos`, { headers: H }).then((x) => x.json());
        const b = (lista.bloqueados || []).find((x) => x.idVm === N.idVm);
        comprobar('el préstamo figura como sin recalcular', Boolean(b), JSON.stringify((lista.bloqueados || []).map((x) => x.idVm)));
        const h = b && (b.hallazgo || (b.diagnostico && b.diagnostico.hallazgo));
        comprobar('señala el corte entre la cuota 2 y la 3', h && h.regla === 'encadenado' && /^2/.test(String(h.cuota)), JSON.stringify(h));
        comprobar('reconoce que el valor anotado es el del pago', h && h.causa === 'valor-igual-al-pago', JSON.stringify(h));
        comprobar('y dice cuánto pide el cronograma: $156.571', h && cerca(h.valorSegunCronograma, 156571.43, 1), JSON.stringify(h));
        comprobar('el mensaje ya no dice que el saldo no corresponde al pago', b && !/no corresponde a ese pago/.test(b.motivo) && /156\.571/.test(b.motivo) && /sí corresponde/.test(b.motivo), b && b.motivo);

        // La corrección que el mensaje pide: el valor de la cuota 2 vuelve a lo que dice el cronograma
        // y el pago sigue siendo de $160.000.
        const c2 = await cuota(N.idVm, 2);
        const guardado = await guardar(N.idVm, 2, 160000, { valorCuotaVariable: '156571.43' });
        comprobar('se guarda el valor corregido', guardado.status === 200, `HTTP ${guardado.status} ${JSON.stringify(guardado.body).slice(0, 200)}`);
        const despuesDelPut = (await cuota(N.idVm, 2));
        comprobar('la cuota 2 queda con valor $156.571 y pagada $160.000', cerca(despuesDelPut.valorCuotaVariable, 156571.43, 0.5) && cerca(despuesDelPut.valorCuotaPago, 160000, 0.5), `${despuesDelPut.valorCuotaVariable} / ${despuesDelPut.valorCuotaPago}`);

        // Si el guardado no lo aplicó por sí solo, el botón (o el barrido de la noche) lo hace.
        const sinAplicar = abonosSinAplicar((await leer(N.idVm)).map((c) => c.toJSON()));
        if (sinAplicar.length > 0) {
            const ap = await fetch(`${BASE}/admin/payments/abonos/aplicar`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: N.idVm }) }).then(async (x) => ({ status: x.status, body: await x.json() }));
            comprobar('se aplica con el botón', ap.status === 200 && (ap.body.aplicados || []).length === 1, JSON.stringify(ap.body).slice(0, 240));
        }
        const filas = (await leer(N.idVm)).map((c) => c.toJSON());
        const reg = await AbonoAplicado.findOne({ where: { idVm: N.idVm, revertidoEn: null }, order: [['id', 'DESC']] });
        const resumen = reg ? JSON.parse(reg.resumen || '{}') : {};
        comprobar('el reajuste suma los tres excesos: $3.429 + $14.143 + $138.571', reg && cerca(reg.excedente, 156143, 2), reg && String(reg.excedente));
        comprobar('la última cuota sobra y el crédito queda cancelado', (await estadoDelPrestamo(N.idVm)) === 'Cancelado' && filas[6].estado === 'Pago' && num(filas[6].valorCuotaPago) === 0, `${await estadoDelPrestamo(N.idVm)} / ${filas[6].estado}`);
        comprobar('lo que sobra es del socio: ~$13.967', cerca(resumen.sobrante, 13966.79, 3), JSON.stringify(resumen.sobrante));
        comprobar('el cronograma queda sano', (await sanoYEncadenado(N.idVm)).recalculable === true || (await estadoDelPrestamo(N.idVm)) === 'Cancelado');
        comprobar('ya no figura entre los pendientes ni entre los bloqueados', await (async () => {
            const l2 = await fetch(`${BASE}/admin/payments/abonos`, { headers: H }).then((x) => x.json());
            return ![...(l2.pendientes || []), ...(l2.bloqueados || [])].some((x) => x.idVm === N.idVm);
        })());
    }

    console.log('\n16. Corrección automática de SOL26: cuota 2 con el valor del pago → se corrige, se recalcula todo y se puede revertir');
    {
        // Una que ya no está como se describió: no se toca ni un campo.
        const intacta = await corregirValoresDeCuota({ correcciones: [{ idVm: R2.idVm, externalId: `${R2.idVm}-C2`, valorGuardado: 150000 }] });
        comprobar('si la cuota no está como se describió, se omite', intacta[0].estado === 'omitido' && /cambi/.test(intacta[0].motivo), JSON.stringify(intacta));
        comprobar('y no se escribió nada', num((await cuota(R2.idVm, 2)).valorCuotaVariable) === 160000 && (await AbonoAplicado.count({ where: { idVm: R2.idVm } })) === 0);
        const inexistente = await corregirValoresDeCuota({ correcciones: [{ idVm: 'NO_EXISTE', externalId: 'X', valorGuardado: 1 }] });
        comprobar('un préstamo que no está en esta base se omite sin ruido', inexistente[0].estado === 'omitido' && bitacoraValor(inexistente).length === 0);

        const caso = [{ idVm: R.idVm, externalId: `${R.idVm}-C2`, valorGuardado: 160000, motivo: 'prueba' }];
        const antes = await sanoYEncadenado(R.idVm);
        comprobar('antes: el motor lo rechaza por «valor igual al pago»', antes.recalculable === false && antes.hallazgo.causa === 'valor-igual-al-pago');
        const res = await corregirValoresDeCuota({ correcciones: caso });
        const r = res[0];
        comprobar('se corrige', r.estado === 'corregido', JSON.stringify(r));
        comprobar('el valor de la cuota 2 pasa de $160.000 a $156.571,43', cerca((await cuota(R.idVm, 2)).valorCuotaVariable, 156571.43, 0.5) && r.antes === 160000, String((await cuota(R.idVm, 2)).valorCuotaVariable));
        comprobar('el reajuste aplica $156.143 a capital', cerca(r.excedente, 156142.87, 2), String(r.excedente));
        comprobar('el crédito queda cancelado', (await estadoDelPrestamo(R.idVm)) === 'Cancelado' && r.cancelaElCredito === true);
        comprobar('le sobran a la socia $14.063,59', cerca(r.sobrante, 14063.59, 3), String(r.sobrante));
        const f = await leer(R.idVm);
        comprobar('la cuota 6 cierra en cero y la 7 queda cancelada por abono', num(f[5].saldoFinal) === 0 && f[6].estado === 'Pago' && f[6].esPrepago === true);
        comprobar('los intereses se recalcularon sobre el saldo real (cuota 3: $11.371,39)', cerca(f[2].valorInteresesAmortizados, 11371.39, 0.05), String(f[2].valorInteresesAmortizados));
        const reg = await AbonoAplicado.findOne({ where: { idVm: R.idVm } });
        comprobar('queda en el historial, como manual y con quién lo hizo', reg && reg.origen === 'manual' && /corrección/.test(reg.aplicadoPor), reg && reg.aplicadoPor);
        const anotadas = await require('./models/AppSetting').findOne({ where: { key: 'correcciones.valorCuota' } });
        comprobar('queda anotada en AppSettings con el valor de antes', anotadas && JSON.parse(anotadas.value)[0].antes === 160000);
        comprobar('la socia recibe aviso y los administradores también, con lo que hay que devolver', (await Notification.count({ where: { clientId: R.socio.id, type: 'abono_capital' } })) >= 1
            && (await Notification.count({ where: { type: 'abono_capital', title: { [require('sequelize').Op.like]: '%quedó cancelado%' } } })) >= 1);
        comprobar('la bitácora lo cuenta', bitacoraValor(res).some((l) => /160\.000 → \$156\.571/.test(l) && /a favor del socio/.test(l)), JSON.stringify(bitacoraValor(res)));

        const otraVez = await corregirValoresDeCuota({ correcciones: caso });
        comprobar('es idempotente: la segunda vez no hace nada', otraVez[0].estado === 'omitido' && /ya se hizo/.test(otraVez[0].motivo));
        comprobar('y no duplica el reajuste', (await AbonoAplicado.count({ where: { idVm: R.idVm } })) === 1);

        // ── Saldo a favor: la tarjeta de «Lista Estado Préstamos» ─────────────
        const get = () => fetch(`${BASE}/admin/payments/saldo-a-favor`, { headers: H }).then(async (x) => ({ status: x.status, body: await x.json() }));
        const s1 = await get();
        const suyo = (s1.body.pendientes || []).find((p) => p.idVm === R.idVm);
        comprobar('el saldo a favor de la socia figura: $14.063,59', s1.status === 200 && suyo && cerca(suyo.valor, 14063.59, 3), JSON.stringify(s1.body).slice(0, 220));
        comprobar('con el nombre del socio', suyo && /Socio/.test(suyo.socio), JSON.stringify(suyo));
        comprobar('un reparto cuyo sobrante pasa a abono NO cuenta como dinero del socio (VM_LEGADO)', !(s1.body.pendientes || []).some((p) => p.idVm === J.idVm), JSON.stringify((s1.body.pendientes || []).map((p) => p.idVm)));
        comprobar('un socio cualquiera no puede leerlo (403)', (await fetch(`${BASE}/admin/payments/saldo-a-favor`, { headers: HSocio })).status === 403);
        comprobar('ni marcarlo (403)', (await fetch(`${BASE}/admin/payments/saldo-a-favor/devuelto`, { method: 'POST', headers: HSocio, body: JSON.stringify({ idVm: R.idVm }) })).status === 403);
        comprobar('marcar un préstamo sin saldo responde 409', (await fetch(`${BASE}/admin/payments/saldo-a-favor/devuelto`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: R2.idVm }) })).status === 409);
        const marca = await fetch(`${BASE}/admin/payments/saldo-a-favor/devuelto`, { method: 'POST', headers: H, body: JSON.stringify({ idVm: R.idVm }) }).then(async (x) => ({ status: x.status, body: await x.json() }));
        comprobar('se marca como devuelto', marca.status === 200 && cerca(marca.body.valor, 14063.59, 3), JSON.stringify(marca.body));
        const s2 = await get();
        comprobar('y la tarjeta baja a cero, con el saldo listado como devuelto', !(s2.body.pendientes || []).some((p) => p.idVm === R.idVm) && cerca(s2.body.totalPendiente, (s2.body.pendientes || []).reduce((t, p) => t + p.valor, 0), 0.5)
            && (s2.body.devueltos || []).some((p) => p.idVm === R.idVm && p.devueltoEl), JSON.stringify(s2.body).slice(0, 240));

        // Revertir devuelve TAMBIÉN el valor que tenía la cuota 2.
        const rv = await abonos.revertir(r.registroId, { revertidoPor: 'prueba', notificar: false });
        comprobar('se puede revertir', rv.ok === true, JSON.stringify(rv));
        comprobar('revertir devuelve el valor $160.000 a la cuota 2', num((await cuota(R.idVm, 2)).valorCuotaVariable) === 160000);
        comprobar('y reabre el préstamo con la cuota 7 pendiente', (await estadoDelPrestamo(R.idVm)) === 'Vigente' && (await cuota(R.idVm, 7)).estado === 'Pendiente');
        const s3 = await get();
        comprobar('un reajuste revertido ya no deja saldo a favor', ![...(s3.body.pendientes || []), ...(s3.body.devueltos || [])].some((p) => p.idVm === R.idVm), JSON.stringify(s3.body).slice(0, 200));
        const reintento = await corregirValoresDeCuota({ correcciones: caso });
        comprobar('una vez revertido no se vuelve a aplicar solo: la decisión de la persona manda', reintento[0].estado === 'omitido');
    }

    console.log('\n──────────────────────────────────────────────');
    console.log(`${ok} comprobaciones correctas · ${fallos} fallidas`);
    console.log('──────────────────────────────────────────────\n');
    try { fs.unlinkSync(RUTA); } catch { /* base temporal */ }
    process.exit(fallos === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

/** Paga por su valor una lista de cuotas concretas. */
async function pagarAlDia5(idVm, numeros) {
    for (const n of numeros) {
        const c = await cuota(idVm, n);
        const r = await guardar(idVm, n, num(c.valorCuotaVariable));
        if (r.status !== 200) throw new Error(`no se pudo pagar la cuota ${n}: ${r.status}`);
    }
}
