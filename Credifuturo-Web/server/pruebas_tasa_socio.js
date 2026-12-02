#!/usr/bin/env node
/**
 * Banco de la tasa automática de préstamos nuevos: retiró ahorros → 1,6 %; no → 1,4 %.
 * Base temporal propia, rutas HTTP reales.
 *
 *   node pruebas_tasa_socio.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-tasa-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3072';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving, DisbursedLoan } = require('./models');
const Notification = require('./models/Notification');
const { hoyISOFondo } = require('./services/fechaFondo');
const tasaSocio = require('./services/tasaSocio');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api/admin`;
let H = null;
const entrar = async (cedula) => {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const enviar = (m, ruta, cuerpo) => fetch(`${BASE}${ruta}`, { method: m, headers: H, body: JSON.stringify(cuerpo) })
    .then(async r => ({ ...(await r.json().catch(() => ({}))), http: r.status }));

const DEV = 'Devolucion Total Intereses Ahorros Mensuales';
const ANUAL = 'Devolución Ahorros Anuales';
const DIST = 'Distribucion Intereses Ahorros Mensuales';
const ANIO = Number(hoyISOFondo().slice(0, 4));
const HOY = hoyISOFondo();
const tasa = async (c) => Number((await Client.findByPk(c.id)).porcentajePrestamo);

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    const mk = (name, cedula, cid, extra = {}) => Client.create({ name, apellido1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10', ...extra });
    await Client.create({ name: 'Gerente', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'g@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });
    const ana = await mk('Ana', '52001234', '3', { porcentajePrestamo: 0.014 });
    const beto = await mk('Beto', '52009999', '4', { porcentajePrestamo: 0.014 });
    const caro = await mk('Caro', '52008888', '5', { porcentajePrestamo: 0.015 });   // fijada a mano por el gerente
    const dani = await mk('Dani', '52007777', '6', { porcentajePrestamo: 0.016 });   // retiró hace tres años
    const eva = await mk('Eva', '52006666', '7', { porcentajePrestamo: 0.014 });     // con retiro antiguo en 1,4 ya
    const f = (clientId, externalId, status, amount, date) => Saving.create({
        clientId, externalId, status, amount, valorAhorrado: amount, type: 'Mensual', date, year: Number(date.slice(0, 4)),
        month: 'Enero', monthInt: 1, mesAbonado: 1, anioAbonado: Number(date.slice(0, 4)), penalizacion: 'NO', diasPenalizacion: 0,
        valorAPenalizar: 0, banco: 'N/A', numeroTransaccion: 'N/A', origen: 'N/A', itemQuantity: 1 });
    for (const c of [ana, beto, caro, dani, eva]) await f(c.id, `AM-${c.id}`, 'Abono', 50000, `${ANIO}-01-10`);
    await f(dani.id, 'DA-OLD', ANUAL, -1000, `${ANIO - 3}-05-05`);
    // Ana tiene un préstamo vigente al 1,4 %: debe quedar así pase lo que pase con su tasa futura.
    const prestamo = await DisbursedLoan.create({ idVm: 'VM_900', clientId: ana.id, estado: 'Vigente', fechaPrestamo: `${ANIO}-01-15`,
        valorPrestado: 1000000, cuotas: 6, interesMensual: 0.014, itemQuantity: 1 });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    H = await entrar('14297227');

    console.log('\n══════════════════════════════════════════════');
    console.log('  TASA DE PRÉSTAMOS NUEVOS SEGÚN RETIRO DE AHORROS');
    console.log('══════════════════════════════════════════════');

    console.log('\n1. Registrar el retiro sube la tasa (estado nuevo)');
    const r1 = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: 1000, descuento: true, date: HOY, month: 'Enero' });
    comprobar('la devolución se guarda', r1.http === 201, `${r1.http} ${r1.error || ''}`);
    comprobar('Ana pasa a 1,6 % al instante', Math.abs(await tasa(ana) - 0.016) < 1e-9, String(await tasa(ana)));
    comprobar('su préstamo vigente se queda en 1,4 %', Math.abs(Number((await DisbursedLoan.findByPk(prestamo.id)).interesMensual) - 0.014) < 1e-9);
    const aviso = await Notification.findOne({ where: { clientId: ana.id, type: 'tasa_actualizada' } });
    comprobar('y se le avisa, aclarando que lo vigente no cambia', !!aviso && /1,6 %/.test(aviso.message) && /actuales no cambian/.test(aviso.message), aviso?.message);

    console.log('\n2. La devolución con intereses (estado antiguo) también cuenta');
    const r2 = await enviar('POST', '/savings', { clientId: beto.id, status: DEV, amount: -500, date: HOY, month: 'Enero' });
    comprobar('Beto pasa a 1,6 %', r2.http === 201 && Math.abs(await tasa(beto) - 0.016) < 1e-9);

    console.log('\n3. Lo que no es retiro no mueve la tasa');
    await enviar('POST', '/savings', { clientId: eva.id, status: DIST, amount: 800, date: HOY, month: 'Enero' });
    comprobar('una Distribución no sube la tasa de Eva (sigue 1,4 %)', Math.abs(await tasa(eva) - 0.014) < 1e-9);
    await enviar('POST', '/savings', { clientId: eva.id, status: 'Abono', amount: 100, date: HOY, month: 'Enero' });
    comprobar('ni un abono', Math.abs(await tasa(eva) - 0.014) < 1e-9);

    console.log('\n4. Borrar el retiro devuelve el 1,4 %');
    const del = await enviar('DELETE', `/savings/${r2.id}`, {});
    comprobar('Beto vuelve a 1,4 %', del.http === 200 && Math.abs(await tasa(beto) - 0.014) < 1e-9, String(await tasa(beto)));

    console.log('\n5. Editar una fila para que sea retiro (o deje de serlo)');
    const ab = await enviar('POST', '/savings', { clientId: beto.id, status: 'Abono', amount: 300, date: HOY, month: 'Enero' });
    const ed = await enviar('PUT', `/savings/${ab.id}`, { status: DEV, amount: -300, date: HOY });
    comprobar('pasar un abono a devolución sube a 1,6 %', ed.http === 200 && Math.abs(await tasa(beto) - 0.016) < 1e-9, `${ed.http} ${ed.error || ''} ${await tasa(beto)}`);
    await enviar('PUT', `/savings/${ab.id}`, { status: 'Abono', amount: 300, date: HOY });
    comprobar('y volverlo abono la baja a 1,4 %', Math.abs(await tasa(beto) - 0.014) < 1e-9, String(await tasa(beto)));

    console.log('\n6. Una tasa fijada a mano se respeta');
    await enviar('POST', '/savings', { clientId: caro.id, status: ANUAL, amount: 1000, descuento: true, date: HOY, month: 'Enero' });
    comprobar('Caro sigue en 1,5 % aunque retiró', Math.abs(await tasa(caro) - 0.015) < 1e-9, String(await tasa(caro)));

    console.log('\n7. El barrido');
    const antes = await tasaSocio.recalcular({ notificar: false });
    comprobar('Dani (retiró hace tres años) baja a 1,4 %: el retiro salió de la ventana', Math.abs(await tasa(dani) - 0.014) < 1e-9, String(await tasa(dani)));
    comprobar('Caro sigue respetada y se informa', antes.respetadas.some(x => x.id === caro.id) && Math.abs(await tasa(caro) - 0.015) < 1e-9);
    comprobar('Ana sigue en 1,6 % (su retiro es de este año)', Math.abs(await tasa(ana) - 0.016) < 1e-9);
    const otra = await tasaSocio.recalcular({ notificar: false });
    comprobar('es idempotente: la segunda pasada no cambia nada', otra.cambios.length === 0, JSON.stringify(otra.cambios));

    console.log('\n8. Un cambio manual posterior sobre una tasa automática también se respeta');
    await Client.update({ porcentajePrestamo: 0.02 }, { where: { id: ana.id } });
    const manual = await tasaSocio.recalcular({ notificar: false });
    comprobar('Ana, subida a mano a 2 %, no se pisa', Math.abs(await tasa(ana) - 0.02) < 1e-9 && manual.respetadas.some(x => x.id === ana.id));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
