#!/usr/bin/env node
/**
 * Banco de pruebas del recargo por mora en las cuotas de préstamo: $1.500 por día
 * desde el día siguiente a la fecha máxima de pago de cada cuota (regla de Vladi,
 * 12 de diciembre de 2026), vigente desde el 1 de enero de 2027.
 *
 * Antes de esa fecha ningún pago de hoy cae en la vigencia, así que el banco la
 * corre a hace 30 días (solo en este proceso). La fecha real la fija
 * tests/moraPrestamo.test.js.
 *
 * Lo que tiene que cumplirse, por la RUTA HTTP REAL (PUT /payments/:id, el mismo
 * cuerpo que arma el formulario de Pagos):
 *  - pagar a tiempo no cuesta nada;
 *  - el recargo se guarda aparte, NUNCA dentro de la cuota, y lo que el socio pagó
 *    para cubrirlo no llega al motor de abonos como dinero de más;
 *  - si paga solo la cuota, el recargo queda pendiente y se puede cobrar después;
 *  - lo que pase de cuota + recargo sí es abono a capital;
 *  - desmarcar la cuota borra su recargo;
 *  - el recargo cobrado entra a los ingresos del fondo (dashboard-stats).
 *
 *   node pruebas_mora_prestamos.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-mora-prestamos-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3079';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, DisbursedLoan, LoanPayment } = require('./models');
const AbonoAplicado = require('./models/AbonoAplicado');
const RecargoMoraCuota = require('./models/RecargoMoraCuota');
const Notification = require('./models/Notification');
const { hoyISOFondo } = require('./services/fechaFondo');
const { recargoCuota } = require('./services/moraPrestamo');

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => parseFloat(num(n).toFixed(2));
let ok = 0, fallos = 0;
const cerca = (a, b, tol = 1) => Math.abs(num(a) - num(b)) <= tol;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
// El servidor fecha los pagos con el día de Bogotá; el banco usa el mismo.
const HOY = hoyISOFondo();
const menosDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
require('./services/moraPrestamo').VIGENCIA_MORA_PRESTAMO = menosDias(HOY, 30);
const VENCIDA = menosDias(HOY, 2);              // vence hace dos días: 2 días de mora
const ESPERADO = recargoCuota(VENCIDA, HOY).valor;
const ANIO = Number(HOY.slice(0, 4));
let H = null, HSocio = null, secuencia = 0;

const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }),
    }).then((x) => x.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};

/** Un préstamo de 6 cuotas; la primera vence en `vencePrimera`, las demás después. */
async function sembrar(idVm, vencePrimera) {
    secuencia++;
    const socio = await Client.create({
        name: `Socio${secuencia}`, apellido1: 'Mora', cedula: `8800${secuencia}`, customerId: `${8800 + secuencia}`,
        email: `m${secuencia}@prueba.local`, password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false,
    });
    const principal = 3000000, cuotas = 6, tasa = 0.014;
    await DisbursedLoan.create({ idVm, clientId: socio.id, valorPrestado: principal, cuotas, interesMensual: tasa, estado: 'Vigente',
        fechaPrestamo: `${ANIO}-01-10`, mesDesembolso: 'Enero', anioDesembolso: ANIO });
    const filas = []; let saldo = principal;
    for (let k = 1; k <= cuotas; k++) {
        const interes = r2(saldo * tasa);
        const cap = k === cuotas ? saldo : r2(principal / cuotas);
        const saldoFinal = k === cuotas ? 0 : r2(saldo - cap);
        const d = new Date(`${vencePrimera}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + k - 1);
        filas.push({
            externalId: `${idVm}-C${k}`, clientId: socio.id, idVm, saldoInicial: r2(saldo), cuotasPrestamo: cuotas,
            interesMensual: tasa, valorInteresesAmortizados: interes, valorCuotaVariable: r2(cap + interes),
            fechaPagoMax: d.toISOString().slice(0, 10), mesPago: 'Enero', estado: 'Pendiente', valorCuotaPago: 0,
            saldoFinal, itemQuantity: k, estadoPrestamo: 'Vigente',
        });
        saldo = saldoFinal;
    }
    await LoanPayment.bulkCreate(filas);
    return { idVm, socio };
}

const leer = (idVm) => LoanPayment.findAll({ where: { idVm }, order: [['itemQuantity', 'ASC']] });

/** El cuerpo que arma el formulario al guardar: abre con la fecha de hoy en fechaPagoMax. */
function cuerpo(c, pagado, extra = {}) {
    const sf = num(c.saldoInicial) + num(c.valorInteresesAmortizados) - pagado;
    return {
        externalId: c.externalId, clientId: c.clientId, cuotasPrestamo: c.cuotasPrestamo, interesMensual: c.interesMensual,
        saldoInicial: c.saldoInicial, valorInteresesAmortizados: c.valorInteresesAmortizados, fechaPagoMax: HOY, mesPago: c.mesPago,
        valorCuotaVariable: c.valorCuotaVariable, estado: 'Pago', valorCuotaPago: pagado,
        saldoFinal: sf > 0 ? sf.toFixed(0) : '0', itemQuantity: c.itemQuantity, idVm: c.idVm,
        ...(pagado - num(c.valorCuotaVariable) > 0 ? { politicaAbono: 'reducir-cuota' } : {}),
        ...extra,
    };
}

async function guardar(c, pagado, extra = {}) {
    const r = await fetch(`${BASE}/admin/payments/${c.id}`, { method: 'PUT', headers: H, body: JSON.stringify(cuerpo(c.toJSON(), pagado, extra)) });
    return { status: r.status, body: await r.json() };
}
const pedir = async (metodo, ruta, cuerpoJson, headers = H) => {
    const r = await fetch(`${BASE}${ruta}`, { method: metodo, headers, ...(cuerpoJson ? { body: JSON.stringify(cuerpoJson) } : {}) });
    return { status: r.status, body: await r.json() };
};

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    await Client.create({ name: 'Gerente', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'g@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });
    await Client.create({ name: 'Socio', apellido1: 'Raso', cedula: '52001998', customerId: '9', email: 'raso@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false });

    const A = await sembrar('VM_ATIEMPO', HOY);       // vence hoy
    const B = await sembrar('VM_JUSTA', VENCIDA);     // vencida, paga solo la cuota
    const C = await sembrar('VM_CONRECARGO', VENCIDA); // vencida, paga cuota + recargo
    const D = await sembrar('VM_DEMAS', VENCIDA);     // vencida, paga cuota + recargo + 200.000
    const E = await sembrar('VM_PREVIA', VENCIDA);    // la vista previa

    require('./server.js');
    await new Promise((r) => setTimeout(r, 4500));
    H = await entrar('14297227');
    HSocio = await entrar('52001998');

    console.log('\n══════════════════════════════════════════════');
    console.log(`  RECARGO POR MORA EN CUOTAS DE PRÉSTAMO (hoy ${HOY}, vencida ${VENCIDA})`);
    console.log('══════════════════════════════════════════════');
    comprobar(`dos días de atraso valen $${ESPERADO} (2 × $1.500)`, ESPERADO === 3000, String(ESPERADO));

    console.log('\n1. Pagar el día del vencimiento no cuesta nada');
    {
        const [c1] = await leer(A.idVm);
        const r = await guardar(c1, num(c1.valorCuotaVariable));
        comprobar('el pago se guarda', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        comprobar('sin recargo en la respuesta', !r.body.recargoMora);
        comprobar('sin recargo en la base', (await RecargoMoraCuota.count({ where: { idVm: A.idVm } })) === 0);
    }

    console.log('\n2. Vencida y pagada solo por el valor de la cuota: el recargo queda pendiente');
    let recargoB = null;
    {
        const f = await leer(B.idVm);
        const v2 = num(f[1].valorCuotaVariable);
        const r = await guardar(f[0], num(f[0].valorCuotaVariable));
        comprobar('el pago se guarda', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        const m = r.body.recargoMora || {};
        comprobar('la respuesta trae el recargo: 2 días, $3.000, nada cobrado', m.diasAtraso === 2 && m.valor === 3000 && m.cobrado === 0 && m.pendiente === 3000, JSON.stringify(m));
        const g = await leer(B.idVm);
        comprobar('la cuota queda pagada por su valor', g[0].estado === 'Pago' && cerca(g[0].valorCuotaPago, g[0].valorCuotaVariable));
        comprobar('la cuota 2 no cambia', cerca(g[1].valorCuotaVariable, v2));
        comprobar('no hay abono a capital', (await AbonoAplicado.count({ where: { idVm: B.idVm } })) === 0);
        recargoB = await RecargoMoraCuota.findOne({ where: { loanPaymentId: g[0].id } });
        comprobar('el recargo se guarda aparte con su vencimiento real', !!recargoB && String(recargoB.fechaPagoMax).slice(0, 10) === VENCIDA && num(recargoB.valor) === 3000 && num(recargoB.valorCobrado) === 0);
        const aviso = await Notification.findOne({ where: { clientId: B.socio.id }, order: [['id', 'DESC']] });
        comprobar('el aviso al socio dice el recargo y lo que falta', !!aviso && /recargo por mora de \$3\.000: quedan \$3\.000 por pagar/.test(aviso.message), aviso && aviso.message);
    }

    console.log('\n3. Vencida y pagada con cuota + recargo: el recargo queda cobrado y no es abono');
    {
        const f = await leer(C.idVm);
        const v1 = num(f[0].valorCuotaVariable), v2 = num(f[1].valorCuotaVariable);
        const r = await guardar(f[0], v1 + 3000);
        comprobar('el pago se guarda', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        const m = r.body.recargoMora || {};
        comprobar('recargo de $3.000, cobrado completo', m.valor === 3000 && m.cobrado === 3000 && m.pendiente === 0, JSON.stringify(m));
        comprobar('ni un peso va al motor de abonos', !(r.body.abonoExtraordinario && r.body.abonoExtraordinario.aplicado)
            && (await AbonoAplicado.count({ where: { idVm: C.idVm } })) === 0, JSON.stringify(r.body.abonoExtraordinario || {}).slice(0, 200));
        const g = await leer(C.idVm);
        comprobar('la cuota guarda solo su valor como pagado', cerca(g[0].valorCuotaPago, v1), String(g[0].valorCuotaPago));
        comprobar('y su saldo final no baja por el recargo', cerca(g[0].saldoFinal, g[1].saldoInicial), `${g[0].saldoFinal} vs ${g[1].saldoInicial}`);
        comprobar('la cuota 2 no cambia', cerca(g[1].valorCuotaVariable, v2));
    }

    console.log('\n4. Vencida y pagada con cuota + recargo + $200.000: solo los $200.000 son abono');
    {
        const f = await leer(D.idVm);
        const v1 = num(f[0].valorCuotaVariable), v2 = num(f[1].valorCuotaVariable);
        const r = await guardar(f[0], v1 + 3000 + 200000);
        comprobar('el pago se guarda', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        const m = r.body.recargoMora || {};
        comprobar('recargo de $3.000, cobrado completo', m.valor === 3000 && m.cobrado === 3000 && m.pendiente === 0, JSON.stringify(m));
        const ab = r.body.abonoExtraordinario || {};
        comprobar('el abono a capital es de $200.000, sin el recargo', ab.aplicado === true && cerca(ab.excedente, 200000), JSON.stringify(ab).slice(0, 240));
        const g = await leer(D.idVm);
        comprobar('las cuotas siguientes bajan por el abono', num(g[1].valorCuotaVariable) < v2 - 1);
    }

    console.log('\n5. La vista previa del formulario cuenta el recargo antes de guardar');
    {
        const [c1] = await leer(E.idVm);
        const r = await pedir('POST', '/admin/payments/previsualizar', { idVm: E.idVm, cuotaId: c1.id, valorCuotaPago: num(c1.valorCuotaVariable) + 3000, fechaPagoMax: HOY });
        comprobar('responde', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        const m = r.body.recargoMora || {};
        comprobar('trae el recargo cobrado completo', m.valor === 3000 && m.cobrado === 3000 && m.pendiente === 0, JSON.stringify(m));
        comprobar('y no anuncia ningún abono', r.body.decision === 'nada' || !(r.body.abonar && r.body.abonar.abono), JSON.stringify(r.body).slice(0, 240));
        comprobar('la vista previa no escribe nada', (await RecargoMoraCuota.count({ where: { idVm: E.idVm } })) === 0);
    }

    console.log('\n6. La lista de recargos y el cobro de lo pendiente');
    {
        const l = await pedir('GET', '/admin/payments/recargos-mora');
        comprobar('lista los tres recargos', l.status === 200 && l.body.recargos.length === 3, JSON.stringify(l.body).slice(0, 200));
        comprobar('totales: $9.000 de recargo, $6.000 cobrados, $3.000 pendientes',
            l.body.totales.valor === 9000 && l.body.totales.cobrado === 6000 && l.body.totales.pendiente === 3000, JSON.stringify(l.body.totales));
        const porSocio = await pedir('GET', `/admin/payments/recargos-mora?clientId=${B.socio.id}`);
        comprobar('filtra por socio', porSocio.body.recargos.length === 1 && porSocio.body.recargos[0].pendiente === 3000);
        const parcial = await pedir('POST', `/admin/payments/recargos-mora/${recargoB.id}/cobro`, { monto: 1000 });
        comprobar('un cobro parcial deja $2.000 pendientes', parcial.status === 200 && parcial.body.pendiente === 2000, JSON.stringify(parcial.body));
        const demas = await pedir('POST', `/admin/payments/recargos-mora/${recargoB.id}/cobro`, { monto: 5000 });
        comprobar('no deja cobrar más de lo pendiente', demas.status === 400);
        const cero = await pedir('POST', `/admin/payments/recargos-mora/${recargoB.id}/cobro`, { monto: 0 });
        comprobar('ni un cobro en cero', cero.status === 400);
        const socio = await pedir('GET', '/admin/payments/recargos-mora', null, HSocio);
        comprobar('un socio no ve la lista', socio.status === 403, String(socio.status));
    }

    console.log('\n7. El recargo cobrado entra a los ingresos del fondo');
    {
        const s = await pedir('GET', '/admin/dashboard-stats');
        comprobar('dashboard-stats trae $7.000 de recargos de préstamos (3.000 + 3.000 + 1.000)', s.status === 200 && cerca(s.body.recargosPrestamos, 7000), JSON.stringify({ r: s.body.recargosPrestamos, t: s.body.totalPenaltyValue }));
        comprobar('y los suma a la mora total', num(s.body.totalPenaltyValue) >= 7000);
    }

    console.log('\n8. Desmarcar la cuota borra su recargo');
    {
        const [c1] = await leer(B.idVm);
        const r = await guardar(c1, num(c1.valorCuotaVariable), { estado: 'Pendiente' });
        comprobar('se desmarca', r.status === 200, JSON.stringify(r.body).slice(0, 200));
        comprobar('el recargo ya no está', (await RecargoMoraCuota.count({ where: { loanPaymentId: c1.id } })) === 0);
    }

    console.log('\n──────────────────────────────────────────────');
    console.log(`${ok} comprobaciones correctas · ${fallos} fallidas`);
    console.log('──────────────────────────────────────────────\n');
    try { fs.unlinkSync(RUTA); } catch { /* base temporal */ }
    process.exit(fallos === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
