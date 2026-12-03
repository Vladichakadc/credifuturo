// Auditoría: ¿las tarjetas del Panel Principal y del Dashboard del socio reflejan la «Devolución Ahorros Anuales»?
// Base temporal propia, rutas HTTP reales. Imprime cada cifra con el nombre de la tarjeta que la muestra.
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-audit-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA; process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development'; process.env.PORT = '3074'; process.env.TZ = 'UTC';
const bcrypt = require('bcryptjs'); const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./../config/database'); const { Client, Saving } = require('./../models');
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (c) => { const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula: c, password: CLAVE }) }).then(r => r.json()); return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` }; };
const get = (r, h) => fetch(`${BASE}${r}`, { headers: h }).then(x => x.json());
const post = (r, b, h) => fetch(`${BASE}${r}`, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(x => x.json());
(async () => {
    await sequelize.sync();
    const mk = (n, c, id, role = 'user', est = 'Activo') => Client.create({ name: n, apellido1: 'P', cedula: c, customerId: id, email: `${c}@x.local`, password: bcrypt.hashSync(CLAVE, 10), role, estatus: est, mustChangePassword: false, fechaIngreso: '2020-01-10' });
    await mk('Gerente', '14297227', '1', 'admin'); const ana = await mk('Ana', '52001234', '3'); const beto = await mk('Beto', '52009999', '4');
    const hoy = new Date().toISOString().slice(0, 10); const anio = Number(hoy.slice(0, 4));
    const f = (clientId, externalId, status, amount, type = 'Mensual', mes = 3) => Saving.create({ clientId, externalId, status, amount, valorAhorrado: amount, type, date: `${anio}-0${mes}-05`, year: anio, month: 'Marzo', monthInt: mes, mesAbonado: mes, anioAbonado: anio, penalizacion: 'NO', diasPenalizacion: 0, valorAPenalizar: 0, banco: 'N/A', numeroTransaccion: 'N/A', origen: 'N/A', itemQuantity: 1 });
    await f(ana.id, 'AI1', 'Aporte Inicial', 4000, 'Aporte Inicial', 1); await f(ana.id, 'AM1', 'Abono', 6000, 'Mensual', 2);
    await f(beto.id, 'AM2', 'Abono', 5000, 'Mensual', 2);
    require('./../server.js'); await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227'), HA = await entrar('52001234');
    const leer = async () => {
        const d = await get('/admin/dashboard-stats', H), b = await get(`/admin/clients/${ana.id}/balance`, H), mio = await get('/admin/my/balance', HA);
        const mz = await get('/admin/savings/matriz?anio=todos', H); const filaAna = mz.data.find(x => x.clientId === ana.id);
        const ev = await get(`/admin/savings-evolution?clientId=${ana.id}`, H);
        const rk = await get('/admin/savings/ranking', H); const ex = await get('/admin/executive-stats', H); if (!global.__k) { global.__k = 1; console.log('executive-stats claves:', Object.keys(ex).slice(0,12), JSON.stringify(ex).slice(0,300)); }
        const rkAna = (rk.socios || rk.data || []).find?.(s => String(s.clientId ?? s.id) === String(ana.id));
        return {
            'PANEL PRINCIPAL · Capital Ahorrado (totalSavings)': d.totalSavings,
            'PANEL PRINCIPAL · Aportes Iniciales': d.totalInitialContributions,
            'PANEL PRINCIPAL · Total Ahorrado (totalAhorradoGeneral)': d.totalAhorradoGeneral,
            'PANEL PRINCIPAL · Patrimonio/neto activos (totalNetoActivos)': d.totalNetoActivos,
            'PANEL PRINCIPAL · Saldo en banco': d.saldoEnBanco,
            'PANEL PRINCIPAL · Ahorro por año (ahorroPorAnio)': JSON.stringify((d.ahorroPorAnio || []).map(x => [x.anio, x.total])),
            'PANEL PRINCIPAL · Capital ponderado total': d.capitalPonderadoTotal,
            'PANEL EJECUTIVO · Ahorro por año (ahorroPorAnio)': JSON.stringify((ex.series?.ahorroPorAnio || []).map(x => [x.anio, x.total])),
            'FICHA ADMIN de Ana · Capital Ahorrado (bruto) (totalSavings)': b.totalSavings,
            'DASHBOARD SOCIO Ana · Capital Ahorrado (/my/balance)': mio.totalSavings,
            'MATRIZ · acumulado histórico de Ana': filaAna.historico, 'MATRIZ · aportes acumulados de Ana': filaAna.historicoAportes,
            'EVOLUCIÓN · neto de Ana (suma)': (ev.serieMensual || []).reduce((t, x) => t + Number(x.neto || 0), 0),
            'REPARTO · capital base de Ana': rkAna ? (rkAna.capitalBase ?? rkAna.capitalCierre) : 'n/d',
        };
    };
    const antes = await leer();
    const dev = await post('/admin/savings', { clientId: ana.id, status: 'Devolución Ahorros Anuales', amount: 2500, descuento: true, date: hoy, month: 'Marzo' }, H);
    console.log('devolución registrada:', dev.http ?? '', dev.externalId, dev.amount, dev.error || '');
    const despues = await leer();
    console.log('\nCIFRA'.padEnd(66), 'ANTES'.padStart(8), 'DESPUÉS'.padStart(9), 'CAMBIO'.padStart(8));
    for (const k of Object.keys(antes)) { const a = antes[k], b = despues[k]; const c = (typeof a === 'number' && typeof b === 'number') ? b - a : (a === b ? '=' : '≠'); console.log(k.padEnd(66), String(a).padStart(8), String(b).padStart(9), String(c).padStart(8)); }
    console.log('\nEsperado: Ana pasa de 10.000 a 7.500 de ahorro total (4.000 aporte + 6.000 abono − 2.500).');
    try { fs.unlinkSync(RUTA); } catch {} process.exit(0);
})().catch(e => { console.error(e); process.exit(2); });
