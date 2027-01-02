/**
 * Recordatorios de pago de punta a punta, sobre una base temporal (services/recordatoriosMora.js → recordar()).
 *
 * Vladi, 31 dic 2026: la mora pasa a $1.500 por día desde el 1 de enero de 2027. Aquí se corre la pasada diaria con
 * fechas fijas (el reloj lo pasa el banco) y se comprueba lo que de verdad queda en la campana:
 *   · el ahorro del mes avisa a quien no ha consignado y no a quien sí;
 *   · la cuota de préstamo avisa 5 días antes, y su fecha máxima se lee con la corrección día/mes de las cuotas importadas;
 *   · repetir la pasada el mismo día no duplica nada, y pasar a la etapa siguiente sí avisa;
 *   · no se avisa a socios inactivos ni de préstamos cancelados.
 *
 *   node pruebas_recordatorios.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-recordatorios-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.TZ = 'UTC';

const sequelize = require('./config/database');
const { Client, DisbursedLoan, LoanPayment, Saving } = require('./models');
const Notification = require('./models/Notification');
require('./models/AppSetting');
require('./routes/admin'); // carga el resto de los modelos, como el servidor, para que sync() cree todas las tablas
const { recordar } = require('./services/recordatoriosMora');

let ok = 0, fallos = 0;
const comprobar = (d, cond, det = '') => { if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); } };

const socio = (n, extra = {}) => Client.create({
    name: `Socio${n}`, apellido1: 'Aviso', cedula: `7700${n}`, customerId: `${7700 + n}`, email: `r${n}@credifuturo.com`,
    password: 'x', role: 'user', estatus: 'Activo', mustChangePassword: false, ...extra,
});
const avisos = async (clientId) => (await Notification.findAll({ where: { clientId, type: 'recordatorio_pago' }, order: [['id', 'ASC']] })).filter((x) => !/aporte anual/.test(x.title));

async function main() {
    await sequelize.sync();
    // La clave foránea de las cuotas exige este índice único (lo crea server.js al arrancar).
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    const cumple = await socio(1);   // ya consignó enero
    const debe = await socio(2);     // no ha consignado
    const inactivo = await socio(3, { estatus: 'Inactivo' });
    // Los socios del banco existen desde antes: sin mes de gracia.
    await Client.update({ createdAt: new Date('2025-01-01') }, { where: { id: [cumple.id, debe.id, inactivo.id] } });
    await Saving.create({ clientId: cumple.id, externalId: 'AM9001', status: 'Abono', type: 'Mensual', amount: 200000, valorAhorrado: 200000,
        date: '2027-01-04', mesAbonado: 1, anioAbonado: 2027, year: 2027, monthInt: 1 });

    // Préstamo vivo de `debe`: cuota 1 vence el 10-feb-2027 (guardada con día y mes cambiados, como las importadas).
    await DisbursedLoan.create({ idVm: 'SOL90', clientId: debe.id, valorPrestado: 1000000, cuotas: 2, interesMensual: 0.014, estado: 'Vigente',
        fechaPrestamo: '2027-01-10', mesDesembolso: 'Enero', anioDesembolso: 2027 });
    const base = { clientId: debe.id, idVm: 'SOL90', cuotasPrestamo: 2, interesMensual: 0.014, valorInteresesAmortizados: 14000,
        estado: 'Pendiente', valorCuotaPago: 0, estadoPrestamo: 'Vigente' };
    await LoanPayment.bulkCreate([
        { ...base, externalId: 'SOL90-C1', saldoInicial: 1000000, valorCuotaVariable: 514000, saldoFinal: 500000, itemQuantity: 1, fechaPagoMax: '2027-10-02', mesPago: 'Febrero' },
        { ...base, externalId: 'SOL90-C2', saldoInicial: 500000, valorCuotaVariable: 507000, saldoFinal: 0, itemQuantity: 2, fechaPagoMax: '2027-03-10', mesPago: 'Marzo' },
    ]);
    // Préstamo cancelado: no se avisa.
    await DisbursedLoan.create({ idVm: 'SOL91', clientId: debe.id, valorPrestado: 1000000, cuotas: 1, interesMensual: 0.014, estado: 'Cancelado',
        fechaPrestamo: '2026-01-10', mesDesembolso: 'Enero', anioDesembolso: 2026 });
    await LoanPayment.create({ ...base, idVm: 'SOL91', externalId: 'SOL91-C1', cuotasPrestamo: 1, saldoInicial: 1000000, valorCuotaVariable: 1014000, saldoFinal: 0,
        itemQuantity: 1, fechaPagoMax: '2027-01-08', mesPago: 'Enero', estadoPrestamo: 'Cancelado' });

    // Los dos venían de 2026; `cumple` ya pagó su aporte anual de 2027.
    const aporte = (c, id, year, extra = {}) => Saving.create({ clientId: c.id, externalId: id, type: 'Aporte Inicial', status: 'Activo', amount: 100000,
        valorAhorrado: 100000, date: `${year}-01-02`, year, mesAbonado: 1, anioAbonado: year, monthInt: 1, ...extra });
    await aporte(cumple, 'AI9001', 2026); await aporte(debe, 'AI9002', 2026); await aporte(inactivo, 'AI9003', 2026);
    await aporte(cumple, 'AA9001', 2027, { status: 'Aporte Anual' });
    const deAporte = async (c) => (await Notification.findAll({ where: { clientId: c.id, type: 'recordatorio_pago' }, order: [['id', 'ASC']] })).filter((x) => /aporte anual/.test(x.title));

    console.log('\n0. 2 de enero: aporte anual por pagar');
    await recordar({ hoyISO: '2027-01-02' });
    await recordar({ hoyISO: '2027-01-03' });
    const ap = await deAporte(debe);
    comprobar('un solo aviso a quien le falta, con $100.000 y su enlace', ap.length === 1 && /\$100\.000/.test(ap[0].message) && ap[0].link === '/dashboard/contributions', JSON.stringify(ap.map(x => x.title)));
    comprobar('ni quien ya pagó ni el inactivo reciben aviso', (await deAporte(cumple)).length === 0 && (await deAporte(inactivo)).length === 0);

    console.log('\n1. 5 de enero: el ahorro vence en 5 días');
    await recordar({ hoyISO: '2027-01-05' });
    let a = await avisos(debe.id);
    comprobar('el socio que no ha consignado recibe un aviso de ahorro', a.length === 1 && /vence en 5 días/.test(a[0].title), JSON.stringify(a.map(x => x.title)));
    comprobar('el aviso promete $1.500 por día', /\$1\.500/.test(a[0]?.message || ''));
    comprobar('quien ya consignó no recibe nada', (await avisos(cumple.id)).length === 0);
    comprobar('el socio inactivo no recibe nada', (await avisos(inactivo.id)).length === 0);

    console.log('\n2. La misma pasada otra vez no duplica');
    await recordar({ hoyISO: '2027-01-05' });
    await recordar({ hoyISO: '2027-01-06' });  // sigue en la ventana "previo": ya avisado
    comprobar('sigue habiendo un solo aviso', (await avisos(debe.id)).length === 1);

    console.log('\n3. 10 de enero: último día; 11: mora');
    await recordar({ hoyISO: '2027-01-10' });
    await recordar({ hoyISO: '2027-01-11' });
    a = await avisos(debe.id);
    comprobar('hay tres avisos: previo, último día y mora', a.length === 3, JSON.stringify(a.map(x => x.title)));
    comprobar('el de mora dice 1 día y $1.500', /1 día de atraso/.test(a[2]?.message || '') && /\$1\.500 acumulados/.test(a[2]?.message || ''), a[2]?.message);

    comprobar('el aporte anual avisa también el último día y al vencer', (await deAporte(debe)).length === 3);

    console.log('\n4. La cuota (fecha guardada día/mes invertidos) avisa a 5 días de su vencimiento real, el 10 de febrero');
    await recordar({ hoyISO: '2027-02-05' });
    a = await avisos(debe.id);
    const cuota = a.find(x => /cuota 1 del préstamo SOL90/.test(x.title));
    comprobar('aviso de la cuota 1 de SOL90', !!cuota, JSON.stringify(a.map(x => x.title)));
    comprobar('lleva el valor de la cuota y el enlace a Mis Créditos', /\$514\.000/.test(cuota?.message || '') && /mis-creditos/.test(cuota?.link || ''));
    comprobar('el préstamo cancelado no genera aviso', !a.some(x => /SOL91/.test(x.title)));

    console.log('\n4b. Si el correo falla se reintenta, sin repetir la campana');
    const ES = require('./services/EmailService'), CO = require('./services/correo');
    const original = { envia: ES.sendRecordatorioPago, conf: CO.correoConfigurado };
    let caido = true; const enviadosA = [];
    CO.correoConfigurado = () => true;
    ES.sendRecordatorioPago = async (s) => { if (caido) throw new Error('Connection timeout'); enviadosA.push(s.id); };
    await cumple.update({ email: 'uno@ejemplo.test' }); await debe.update({ email: 'dos@ejemplo.test' });
    await Saving.destroy({ where: { externalId: 'AA9001' } });
    await aporte(cumple, 'AI9010', 2027); await aporte(debe, 'AI9011', 2027); // los dos pagaron 2027; en 2028 falta el nuevo
    const campanas = async () => (await deAporte(cumple)).length + (await deAporte(debe)).length;
    const antes = await campanas();
    await recordar({ hoyISO: '2028-01-02' });
    comprobar('con el correo caído salen las 2 campanas y ningún correo', (await campanas()) === antes + 2 && enviadosA.length === 0);
    caido = false;
    await recordar({ hoyISO: '2028-01-03' });
    comprobar('al volver el correo salen los 2 pendientes, sin campana nueva', enviadosA.length === 2 && (await campanas()) === antes + 2, JSON.stringify(enviadosA));
    await recordar({ hoyISO: '2028-01-04' });
    comprobar('y no se repiten', enviadosA.length === 2);
    ES.sendRecordatorioPago = original.envia; CO.correoConfigurado = original.conf;

    console.log('\n5. Registro de lo enviado');
    const AppSetting = require('./models/AppSetting');
    const fila = await AppSetting.findOne({ where: { key: 'recordatorios.enviados' } });
    comprobar('queda anotado en AppSettings', !!fila && Object.keys(JSON.parse(fila.value)).length >= 4);

    console.log(`\nTotal: ${ok} bien, ${fallos} mal`);
}

main().catch((e) => { console.error(e); fallos++; }).finally(async () => {
    try { await sequelize.close(); } catch { /* nada */ }
    try { fs.unlinkSync(RUTA); } catch { /* nada */ }
    process.exit(fallos ? 1 : 0);
});
