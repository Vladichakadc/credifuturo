#!/usr/bin/env node
/**
 * Banco de la «Deuda vigente» del socio: capital pendiente de sus préstamos vigentes, por las dos rutas
 * que la muestran (ficha del admin y panel del socio). Base temporal propia, rutas HTTP reales.
 *
 *   node pruebas_deuda.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-deuda-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3073';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, DisbursedLoan, LoanPayment } = require('./models');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const get = (ruta, h) => fetch(`${BASE}${ruta}`, { headers: h }).then(r => r.json());

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    const mk = (name, cedula, cid, role = 'user') => Client.create({ name, apellido1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role, estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    await mk('Gerente', '14297227', '1', 'admin');
    const ana = await mk('Ana', '52001234', '3');
    const sin = await mk('Sin Deuda', '52009999', '4');

    const prestamo = (clientId, idVm, estado, valor, extra = {}) => DisbursedLoan.create({ idVm, clientId, estado, fechaPrestamo: '2026-01-15',
        valorPrestado: valor, cuotas: 4, interesMensual: 0.014, itemQuantity: 1, ...extra });
    const cuota = (clientId, idVm, n, estado, saldoInicial, pagado = 0) => LoanPayment.create({ clientId, idVm, itemQuantity: n, externalId: `${idVm}-P${n}`,
        estado, saldoInicial, saldoFinal: saldoInicial - 250000, valorCuotaPago: pagado, valorInteresesAmortizados: Math.round(saldoInicial * 0.014), valorCuotaVariable: 264000, interesMensual: 0.014,
        mesPago: 'Enero', fechaPagoMax: '2026-02-10', cuotasPrestamo: 4 });

    // Ana: un préstamo vigente de 1.000.000 con 2 de 4 cuotas pagadas → debe 500.000 de capital.
    await prestamo(ana.id, 'VM_1', 'Vigente', 1000000, { monto: null });
    await cuota(ana.id, 'VM_1', 1, 'Pago', 1000000, 264000);
    await cuota(ana.id, 'VM_1', 2, 'Pago', 750000, 264000);
    await cuota(ana.id, 'VM_1', 3, 'Pendiente', 500000);
    await cuota(ana.id, 'VM_1', 4, 'Pendiente', 250000);
    // Un préstamo anterior YA CANCELADO, con cuotas pagadas: no debe contar (antes inflaba y deformaba la cifra).
    await prestamo(ana.id, 'VM_0', 'Cancelado', 3000000, { monto: 3000000 });
    await cuota(ana.id, 'VM_0', 1, 'Pago', 3000000, 800000);
    // Otro vigente sin cuotas cargadas: cuenta por lo prestado y se marca como estimado.
    await prestamo(ana.id, 'VM_2', 'Vigente', 200000);

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227'), HA = await entrar('52001234');

    console.log('\n══ DEUDA VIGENTE ══');
    const adm = await get(`/admin/clients/${ana.id}/balance`, H);
    // VM_1: capital 500.000 + intereses de las 2 cuotas que faltan (7.000 + 3.500 = 10.500) = 510.500; VM_2 sin cuotas: 200.000 estimado.
    comprobar('capital: 500.000 + 200.000 sin cuotas = 700.000 (el cancelado no cuenta)', Number(adm.debtCapital) === 700000, JSON.stringify(adm));
    comprobar('intereses de las cuotas pendientes: 10.500', Number(adm.debtIntereses) === 10500, JSON.stringify(adm));
    comprobar('la deuda de la tarjeta incluye los intereses: 710.500', Number(adm.debt) === 710500, JSON.stringify(adm));
    comprobar('detalla qué préstamo aporta cuánto', Array.isArray(adm.prestamosVigentes) && adm.prestamosVigentes.length === 2
        && adm.prestamosVigentes.find(x => x.idVm === 'VM_1')?.total === 510500, JSON.stringify(adm.prestamosVigentes));
    comprobar('y marca como estimado el que no tiene cuotas', adm.prestamosVigentes.find(x => x.idVm === 'VM_2')?.estimado === true);
    const mio = await get('/admin/my/balance', HA);
    comprobar('panel del socio: la MISMA cifra que ve el admin', Number(mio.debt) === Number(adm.debt), `${mio.debt} vs ${adm.debt}`);
    const nada = await get(`/admin/clients/${sin.id}/balance`, H);
    comprobar('un socio sin préstamos debe 0 (no un residuo)', Number(nada.debt) === 0, JSON.stringify(nada));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
