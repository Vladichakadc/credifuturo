#!/usr/bin/env node
/**
 * Banco de `GET /admin/fund/cartera`: capital en la calle y recaudo esperado por mes, por la ruta HTTP real.
 * Incluye que un socio corriente NO la puede leer (es de admin). Base temporal propia.
 *
 *   node pruebas_cartera_fondo.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-cartera-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3074';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, DisbursedLoan, LoanPayment } = require('./models');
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

    // Fechas relativas a hoy (el banco no debe pudrirse con el calendario).
    const hoy = hoyISOFondo();
    const k0 = Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7)) - 1;
    const fechaDeMes = (delta) => { const k = k0 + delta; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-10`; };
    const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const mesDe = (delta) => NOMBRES[(k0 + delta) % 12];

    await DisbursedLoan.create({ idVm: 'VM_1', clientId: ana.id, estado: 'Vigente', fechaPrestamo: '2026-01-15', valorPrestado: 1000000, cuotas: 4, interesMensual: 0.014, itemQuantity: 1 });
    const cuota = (n, estado, saldoInicial, delta, pagado = 0, extra = {}) => LoanPayment.create({ clientId: ana.id, idVm: 'VM_1', itemQuantity: n, externalId: `VM_1-P${n}`,
        estado, saldoInicial, saldoFinal: saldoInicial - 250000, valorCuotaPago: pagado, valorInteresesAmortizados: 10000, valorCuotaVariable: 260000, interesMensual: 0.014,
        mesPago: mesDe(delta), fechaPagoMax: fechaDeMes(delta), cuotasPrestamo: 4, ...extra });
    await cuota(1, 'Pago', 1000000, -2, 260000);
    await cuota(2, 'Pendiente', 750000, -1);          // vencida el mes pasado
    await cuota(3, 'Pendiente', 500000, 0, 60000);     // este mes, con 60.000 ya abonados
    await cuota(4, 'Pendiente', 250000, 1);            // el mes que viene
    // Cancelado: no debe aparecer en nada.
    await DisbursedLoan.create({ idVm: 'VM_0', clientId: ana.id, estado: 'Cancelado', fechaPrestamo: '2025-01-15', valorPrestado: 3000000, cuotas: 1, interesMensual: 0.014, itemQuantity: 1 });
    await LoanPayment.create({ clientId: ana.id, idVm: 'VM_0', itemQuantity: 1, externalId: 'VM_0-P1', interesMensual: 0.014, valorCuotaPago: 0, estado: 'Pendiente', saldoInicial: 3000000, saldoFinal: 0, valorCuotaVariable: 999999, valorInteresesAmortizados: 1, mesPago: mesDe(0), fechaPagoMax: fechaDeMes(0), cuotasPrestamo: 1 });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227'), HA = await entrar('52001234');

    console.log('\n══ CARTERA DEL FONDO ══');
    const r = await fetch(`${BASE}/admin/fund/cartera`, { headers: H }).then(r => r.json());
    comprobar('capital en la calle = saldo de la primera cuota sin pagar (750.000); el cancelado no cuenta', r.capitalEnLaCalle?.capital === 750000, JSON.stringify(r.capitalEnLaCalle));
    comprobar('lo vencido va aparte: 260.000 (cuota del mes pasado)', r.recaudo?.vencido?.total === 260000, JSON.stringify(r.recaudo?.vencido));
    comprobar('este mes: 260.000 − 60.000 ya abonados = 200.000', r.recaudo?.meses?.[0]?.total === 200000, JSON.stringify(r.recaudo?.meses?.[0]));
    comprobar('el mes que viene: 260.000, con 10.000 de intereses y 250.000 de capital', r.recaudo?.meses?.[1]?.total === 260000 && r.recaudo.meses[1].interes === 10000 && r.recaudo.meses[1].capital === 250000, JSON.stringify(r.recaudo?.meses?.[1]));
    comprobar('seis meses de horizonte', r.recaudo?.meses?.length === 6);
    const suma = r.recaudo.meses.reduce((t, m) => t + m.total, 0) + r.recaudo.vencido.total + r.recaudo.masAdelante.total;
    comprobar('todo suma lo que falta por cobrar (260.000 + 200.000 + 260.000 = 720.000)', suma === 720000, String(suma));
    const noAdmin = await fetch(`${BASE}/admin/fund/cartera`, { headers: HA });
    comprobar('un socio corriente no puede leerla (403)', noAdmin.status === 403, String(noAdmin.status));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
