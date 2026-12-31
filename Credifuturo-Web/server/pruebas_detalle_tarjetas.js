#!/usr/bin/env node
/**
 * Banco de `GET /admin/dashboard-stats/detalle-socios`: el detalle por socio de cada tarjeta suma EXACTAMENTE lo que
 * la tarjeta dice (mismas filtros), por la ruta HTTP real, y un socio corriente no lo puede leer. Base temporal propia.
 *
 *   node pruebas_detalle_tarjetas.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-detalletarj-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3077';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving, DisbursedLoan, LoanPayment } = require('./models');
const { hoyISOFondo } = require('./services/fechaFondo');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    const mk = (name, cedula, cid, role = 'user') => Client.create({ name, apellido1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role, estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    await mk('Gerente', '14297227', '1', 'admin');
    const ana = await mk('Ana', '52001234', '3');
    const beto = await mk('Beto', '52005678', '4');

    const hoy = hoyISOFondo();
    const anio = Number(hoy.slice(0, 4)), mesNum = Number(hoy.slice(5, 7));
    const k0 = anio * 12 + mesNum - 1;
    const fechaDeMes = (d) => { const k = k0 + d; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-${d === 0 ? '28' : '10'}`; };
    const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const mesDe = (d) => NOMBRES[(k0 + d) % 12];

    let n = 0;
    const ahorro = (c, monto, tipo = 'Mensual', status = 'Abono') => Saving.create({ clientId: c.id, externalId: `T${++n}`, amount: monto, valorAhorrado: monto,
        type: tipo, status, date: hoy, year: anio, monthInt: mesNum, mesAbonado: mesNum, anioAbonado: anio });
    await ahorro(ana, 100000); await ahorro(ana, 50000); await ahorro(beto, 70000);
    await ahorro(ana, 500000, 'Aporte Inicial', 'Aporte Inicial'); await ahorro(beto, 300000, 'Aporte Inicial', 'Aporte Inicial');

    const prestamo = async (c, vm, valor) => {
        await DisbursedLoan.create({ idVm: vm, clientId: c.id, estado: 'Vigente', fechaPrestamo: `${anio}-01-15`, anioDesembolso: anio, valorPrestado: valor, cuotas: 3, interesMensual: 0.014, itemQuantity: 1 });
        const cuota = (i, estado, d, pagado = 0) => LoanPayment.create({ clientId: c.id, idVm: vm, itemQuantity: i, externalId: `${vm}-P${i}`, estado, saldoInicial: valor, saldoFinal: valor - 1,
            valorCuotaPago: pagado, valorInteresesAmortizados: 10000 + i, valorCuotaVariable: 260000 + i, interesMensual: 0.014, mesPago: mesDe(d), fechaPagoMax: fechaDeMes(d), cuotasPrestamo: 3 });
        await cuota(1, 'Pago', -1, 261000); await cuota(2, 'Pendiente', 0); await cuota(3, 'Pendiente', 1);
    };
    await prestamo(ana, 'VM_1', 1000000); await prestamo(beto, 'VM_2', 600000);

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227'), HS = await entrar('52001234');
    const anios = `${anio - 1},${anio},${anio + 1}`;
    const stats = await fetch(`${BASE}/admin/dashboard-stats?status=Activo&years=${anios}`, { headers: H }).then(r => r.json());
    const det = (t) => fetch(`${BASE}/admin/dashboard-stats/detalle-socios?tarjeta=${t}&status=Activo&years=${anios}`, { headers: H }).then(r => r.json());

    console.log('\n══ DETALLE POR SOCIO: cada total = su tarjeta ══');
    const pares = [
        ['ahorros', stats.totalSavings], ['aportes', stats.totalInitialContributions], ['desembolsado', stats.totalPrestamos],
        ['cartera', stats.carteraActiva], ['carteraDia', stats.carteraDia], ['recaudadas', stats.totalCuotasPagadas], ['interesesProyectados', stats.totalIntereses],
        ['interesesCobrados', stats.totalInteresesPagados], ['entradas30d', stats.proximosVencimientos30d?.monto],
    ];
    for (const [t, esperado] of pares) {
        const d = await det(t);
        comprobar(`${t}: total ${d.total} = tarjeta ${esperado}`, d.ok && d.total === esperado, JSON.stringify(d).slice(0, 200));
        comprobar(`${t}: las filas por socio suman el total (±1 peso por fila)`, d.ok && Math.abs(d.socios.reduce((s, x) => s + x.valor, 0) - d.total) <= d.socios.length);
    }
    const dp = await det('interesesPendientes');
    comprobar('interesesPendientes = proyectados − cobrados', dp.total === Math.max(0, stats.totalIntereses - stats.totalInteresesPagados), String(dp.total));
    const da = await det('ahorros');
    comprobar('ahorros: Ana 150.000 y Beto 70.000, de mayor a menor', da.socios[0]?.valor === 150000 && da.socios[1]?.valor === 70000 && /Ana/.test(da.socios[0].nombre), JSON.stringify(da.socios));
    const ds = await det('socios');
    comprobar('socios: cuenta de los socios del filtro', ds.total === stats.clientsCount && ds.tipo === 'cantidad', `${ds.total} vs ${stats.clientsCount}`);
    const dd = await det('alDia');
    comprobar('alDia: cuenta de socios al día = la tarjeta', dd.alDia === stats.sociosAlDiaMes?.count, `${dd.alDia} vs ${stats.sociosAlDiaMes?.count}`);

    console.log('\n══ ACCESO ══');
    const malo = await fetch(`${BASE}/admin/dashboard-stats/detalle-socios?tarjeta=nada`, { headers: H });
    comprobar('tarjeta desconocida → 400', malo.status === 400, String(malo.status));
    const socio = await fetch(`${BASE}/admin/dashboard-stats/detalle-socios?tarjeta=ahorros`, { headers: HS });
    comprobar('un socio corriente no lo puede leer (403)', socio.status === 403, String(socio.status));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
