#!/usr/bin/env node
/**
 * Banco de la columna «Soporte» del extracto de «Mi cuenta», por la ruta HTTP real:
 *   - GET /admin/my/savings y /admin/my/initial-contributions dicen qué movimiento tiene
 *     soporte (nombre, sin el archivo);
 *   - GET /admin/my/savings/:id/soporte entrega el archivo de un movimiento PROPIO;
 *   - GET /admin/my/payments dice qué cuota de préstamo tiene soporte, y
 *     GET /admin/my/payments/:id/soporte entrega el de una cuota PROPIA («Mis Créditos»);
 *   - un socio NO puede bajar el soporte de otro socio (404, igual que si no existiera),
 *     ni sin sesión, ni cruzando las rutas (id de pago por la de ahorros y al revés).
 * Base temporal propia.
 *
 *   node pruebas_soporte_socio.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-soporte-socio-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3078';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving, Soporte, LoanPayment, DisbursedLoan } = require('./models');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { Authorization: `Bearer ${r.token}` };
};

(async () => {
    await sequelize.sync();
    // Las cuotas referencian DisbursedLoans(id_vm): igual que en producción, hace falta el índice único.
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');
    const mk = (name, cedula, cid, role = 'user') => Client.create({ name, apellido1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role, estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    const gerente = await mk('Gerente', '14297227', '1', 'admin');
    const ana = await mk('Ana', '52001234', '3');
    const beto = await mk('Beto', '80001234', '4');

    const ahorro = (c, externalId, extra = {}) => Saving.create({ clientId: c.id, externalId, amount: 100000, valorAhorrado: 100000,
        date: '2026-03-05', type: 'Mensual', status: 'Ahorro Mensual', mesAbonado: 'Marzo', anioAbonado: 2026, ...extra });
    const PDF = Buffer.from('%PDF-1.4\n% soporte de prueba de Ana\n');
    const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

    const anaConSoporte = await ahorro(ana, 'AM_1');
    const anaSinSoporte = await ahorro(ana, 'AM_2', { mesAbonado: 'Abril', date: '2026-04-05' });
    const anaAporte = await ahorro(ana, 'AI_1', { type: 'Aporte Inicial', status: 'Aporte Inicial', mesAbonado: null, date: '2025-01-10' });
    const betoConSoporte = await ahorro(beto, 'AM_3');
    const gerenteConSoporte = await ahorro(gerente, 'AM_4');
    await Soporte.create({ savingId: anaConSoporte.id, originalName: 'consignacion-marzo.pdf', mimeType: 'application/pdf', data: PDF });
    await Soporte.create({ savingId: anaAporte.id, originalName: 'aporte.png', mimeType: 'image/png', data: PNG });
    await Soporte.create({ savingId: betoConSoporte.id, originalName: 'beto-privado.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4\n% de Beto\n') });
    await Soporte.create({ savingId: gerenteConSoporte.id, originalName: 'gerente.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4\n% del gerente\n') });
    const prestamo = (c, idVm) => DisbursedLoan.create({ idVm, clientId: c.id, estado: 'Vigente', fechaPrestamo: '2026-02-15', valorPrestado: 200000, cuotas: 2, interesMensual: 0.014, itemQuantity: 1 });
    await prestamo(ana, 'VM_1');
    await prestamo(ana, `VM_${ana.id}0`);
    await prestamo(beto, `VM_${beto.id}0`);
    // Un pago de préstamo de Ana con soporte: no es un movimiento del extracto de ahorros y esta ruta no lo sirve.
    const pago = await LoanPayment.create({ clientId: ana.id, idVm: 'VM_1', itemQuantity: 1, externalId: 'VM_1-P1', estado: 'Pago', saldoInicial: 100000,
        saldoFinal: 0, valorCuotaPago: 101400, valorInteresesAmortizados: 1400, valorCuotaVariable: 101400, interesMensual: 0.014,
        mesPago: 'Marzo', fechaPagoMax: '2026-03-10', cuotasPrestamo: 1 });
    const PDF_PAGO = Buffer.from('%PDF-1.4\n% pago\n');
    await Soporte.create({ paymentId: pago.id, originalName: 'pago-cuota.pdf', mimeType: 'application/pdf', data: PDF_PAGO });
    const cuota = (c, n, extra = {}) => LoanPayment.create({ clientId: c.id, idVm: `VM_${c.id}0`, itemQuantity: n, externalId: `VM_${c.id}0-P${n}`, estado: 'Pendiente',
        saldoInicial: 100000, saldoFinal: 0, valorCuotaPago: 0, valorInteresesAmortizados: 1400, valorCuotaVariable: 101400, interesMensual: 0.014,
        mesPago: 'Abril', fechaPagoMax: '2026-04-10', cuotasPrestamo: 2, ...extra });
    const pagoSinSoporte = await cuota(ana, 2);
    const pagoBeto = await cuota(beto, 1, { estado: 'Pago', valorCuotaPago: 101400 });
    await Soporte.create({ paymentId: pagoBeto.id, originalName: 'pago-beto.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4\n% pago de Beto\n') });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const HA = await entrar('52001234'), HB = await entrar('80001234'), HG = await entrar('14297227');

    console.log('\n══ EL EXTRACTO DICE QUÉ MOVIMIENTO TIENE SOPORTE ══');
    const lista = await fetch(`${BASE}/admin/my/savings`, { headers: HA }).then(r => r.json());
    const fila = (id) => (lista.data || []).find(s => s.id === id);
    comprobar('el ahorro con soporte trae su nombre', fila(anaConSoporte.id)?.soporte?.name === 'consignacion-marzo.pdf', JSON.stringify(fila(anaConSoporte.id)?.soporte));
    comprobar('el ahorro sin soporte trae soporte: null', fila(anaSinSoporte.id) && fila(anaSinSoporte.id).soporte === null, JSON.stringify(fila(anaSinSoporte.id)?.soporte));
    comprobar('la lista nunca trae el archivo (sin campo data)', !JSON.stringify(lista).includes('"data":{"type":"Buffer"') && fila(anaConSoporte.id)?.soporte?.data === undefined);
    comprobar('la lista no trae el objeto crudo «Soporte»', fila(anaConSoporte.id)?.Soporte === undefined);
    comprobar('Ana solo ve sus movimientos', (lista.data || []).every(s => s.clientId === ana.id), String((lista.data || []).length));
    const aportes = await fetch(`${BASE}/admin/my/initial-contributions`, { headers: HA }).then(r => r.json());
    comprobar('el aporte inicial también dice su soporte', aportes.data?.[0]?.soporte?.name === 'aporte.png', JSON.stringify(aportes.data?.[0]?.soporte));

    console.log('\n══ DESCARGA DEL SOPORTE PROPIO ══');
    const r1 = await fetch(`${BASE}/admin/my/savings/${anaConSoporte.id}/soporte`, { headers: HA });
    const cuerpo1 = Buffer.from(await r1.arrayBuffer());
    comprobar('Ana baja el soporte de su ahorro (200)', r1.status === 200, String(r1.status));
    comprobar('es el mismo archivo, byte a byte', cuerpo1.equals(PDF));
    comprobar('con su tipo (application/pdf)', (r1.headers.get('content-type') || '').startsWith('application/pdf'), r1.headers.get('content-type'));
    comprobar('como descarga, con su nombre', /attachment; filename="consignacion-marzo\.pdf"/.test(r1.headers.get('content-disposition') || ''), r1.headers.get('content-disposition'));
    comprobar('sin caché compartida', (r1.headers.get('cache-control') || '').includes('no-store'), r1.headers.get('cache-control'));
    const r2 = await fetch(`${BASE}/admin/my/savings/${anaAporte.id}/soporte`, { headers: HA });
    const cuerpo2 = Buffer.from(await r2.arrayBuffer());
    comprobar('Ana baja el soporte de su aporte inicial', r2.status === 200 && cuerpo2.equals(PNG), String(r2.status));
    const r3 = await fetch(`${BASE}/admin/my/savings/${anaSinSoporte.id}/soporte`, { headers: HA });
    comprobar('un movimiento propio sin soporte responde 404', r3.status === 404, String(r3.status));
    const rG = await fetch(`${BASE}/admin/my/savings/${gerenteConSoporte.id}/soporte`, { headers: HG });
    comprobar('el gerente baja el de su propia cuenta de socio', rG.status === 200, String(rG.status));

    console.log('\n══ NADIE BAJA EL SOPORTE DE OTRO SOCIO ══');
    const x1 = await fetch(`${BASE}/admin/my/savings/${betoConSoporte.id}/soporte`, { headers: HA });
    const tx1 = await x1.text();
    comprobar('Ana NO puede bajar el soporte de Beto (404)', x1.status === 404, String(x1.status));
    comprobar('la respuesta no trae nada del archivo de Beto', !tx1.includes('de Beto') && !tx1.includes('beto-privado'), tx1.slice(0, 120));
    const x2 = await fetch(`${BASE}/admin/my/savings/${anaConSoporte.id}/soporte`, { headers: HB });
    comprobar('Beto NO puede bajar el soporte de Ana (404)', x2.status === 404, String(x2.status));
    const x3 = await fetch(`${BASE}/admin/my/savings/${betoConSoporte.id}/soporte`, { headers: HG });
    comprobar('por esta ruta ni el gerente baja el de otro socio (404; él usa la de administración)', x3.status === 404, String(x3.status));
    const x4 = await fetch(`${BASE}/admin/my/savings/${anaConSoporte.id}/soporte`);
    comprobar('sin sesión no hay descarga (401/403)', x4.status === 401 || x4.status === 403, String(x4.status));
    const x5 = await fetch(`${BASE}/admin/my/savings/${anaConSoporte.id}/soporte`, { headers: { Authorization: 'Bearer token-falso' } });
    comprobar('con un token falso no hay descarga (401/403)', x5.status === 401 || x5.status === 403, String(x5.status));
    const x6 = await fetch(`${BASE}/admin/my/savings/abc/soporte`, { headers: HA });
    comprobar('un id que no es número responde 404', x6.status === 404, String(x6.status));
    const x7 = await fetch(`${BASE}/admin/my/savings/${pago.id}/soporte`, { headers: HA });
    const tx7 = await x7.text();
    comprobar('el id de un pago no sirve su soporte por la ruta de ahorros', !tx7.includes('% pago'), `${x7.status} ${tx7.slice(0, 80)}`);
    const x8 = await fetch(`${BASE}/admin/savings/${anaConSoporte.id}/soporte`, { headers: HA });
    comprobar('la ruta de administración sigue cerrada para un socio (403)', x8.status === 403, String(x8.status));

    console.log('\n══ MIS CRÉDITOS: SOPORTE DE LAS CUOTAS ══');
    const pagos = await fetch(`${BASE}/admin/my/payments`, { headers: HA }).then(r => r.json());
    const cuotaDe = (id) => (pagos.data || []).find(p => p.id === id);
    comprobar('la cuota con soporte trae su nombre', cuotaDe(pago.id)?.soporte?.name === 'pago-cuota.pdf', JSON.stringify(cuotaDe(pago.id)?.soporte));
    comprobar('la cuota sin soporte trae soporte: null', cuotaDe(pagoSinSoporte.id) && cuotaDe(pagoSinSoporte.id).soporte === null, JSON.stringify(cuotaDe(pagoSinSoporte.id)?.soporte));
    comprobar('la lista de cuotas no trae el archivo ni el objeto crudo', cuotaDe(pago.id)?.soporte?.data === undefined && cuotaDe(pago.id)?.Soporte === undefined);
    comprobar('Ana solo ve sus cuotas', (pagos.data || []).length === 2 && pagos.data.every(p => p.clientId === ana.id), String((pagos.data || []).length));
    const p1 = await fetch(`${BASE}/admin/my/payments/${pago.id}/soporte`, { headers: HA });
    const cp1 = Buffer.from(await p1.arrayBuffer());
    comprobar('Ana baja el soporte de su cuota (200, mismo archivo)', p1.status === 200 && cp1.equals(PDF_PAGO), String(p1.status));
    comprobar('como descarga, con su nombre', /attachment; filename="pago-cuota\.pdf"/.test(p1.headers.get('content-disposition') || ''), p1.headers.get('content-disposition'));
    const p2 = await fetch(`${BASE}/admin/my/payments/${pagoSinSoporte.id}/soporte`, { headers: HA });
    comprobar('una cuota propia sin soporte responde 404', p2.status === 404, String(p2.status));
    const p3 = await fetch(`${BASE}/admin/my/payments/${pagoBeto.id}/soporte`, { headers: HA });
    const tp3 = await p3.text();
    comprobar('Ana NO puede bajar el soporte de una cuota de Beto (404)', p3.status === 404 && !tp3.includes('de Beto'), `${p3.status} ${tp3.slice(0, 80)}`);
    const p4 = await fetch(`${BASE}/admin/my/payments/${pago.id}/soporte`, { headers: HB });
    comprobar('Beto NO puede bajar el soporte de la cuota de Ana (404)', p4.status === 404, String(p4.status));
    const p5 = await fetch(`${BASE}/admin/my/payments/${pago.id}/soporte`);
    comprobar('sin sesión no hay descarga de cuotas (401/403)', p5.status === 401 || p5.status === 403, String(p5.status));
    const p6 = await fetch(`${BASE}/admin/my/payments/${anaConSoporte.id}/soporte`, { headers: HA });
    const tp6 = await p6.text();
    comprobar('el id de un ahorro no sirve su soporte por la ruta de cuotas', !tp6.includes('soporte de prueba de Ana'), `${p6.status} ${tp6.slice(0, 80)}`);
    const p7 = await fetch(`${BASE}/admin/payments/${pago.id}/soporte`, { headers: HA });
    comprobar('la ruta de administración de pagos sigue cerrada para un socio (403)', p7.status === 403, String(p7.status));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
