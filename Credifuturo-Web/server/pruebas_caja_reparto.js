#!/usr/bin/env node
/**
 * Banco de la caja frente al reparto (caso A, capitalizar): repartir utilidades pasa la ganancia de «por distribuir»
 * al ahorro de los socios SIN que entre efectivo. La caja (`saldoEnBanco`) no debe subir; el patrimonio de los socios sí.
 * Una devolución de ahorros sí saca plata y sí baja la caja. Por la ruta HTTP real, base temporal propia.
 *
 *   node pruebas_caja_reparto.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-caja-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3075';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');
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
    const mk = (name, cedula, cid, role = 'user') => Client.create({ name, apellido1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role, estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    await mk('Gerente', '14297227', '1', 'admin');
    const ana = await mk('Ana', '52001234', '3');
    const hoy = hoyISOFondo();
    const fila = (extra) => Saving.create({ clientId: ana.id, date: hoy, year: Number(hoy.slice(0, 4)), monthInt: 1, mesAbonado: 1, anioAbonado: Number(hoy.slice(0, 4)),
        type: 'Mensual', penalizacion: 'NO', itemQuantity: 1, banco: 'N/A', ...extra });
    await fila({ externalId: 'AM1', status: 'Abono', amount: 1000000, valorAhorrado: 1000000 });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227');
    const stats = () => fetch(`${BASE}/admin/dashboard-stats`, { headers: H }).then(r => r.json());

    console.log('\n══ CAJA ANTES DE REPARTIR ══');
    const a = await stats();
    comprobar('caja = lo ahorrado en efectivo (1.000.000)', a.saldoEnBanco === 1000000, String(a.saldoEnBanco));
    comprobar('sin distribuciones, nada que restar', a.distribucionesNoEfectivo === 0, String(a.distribucionesNoEfectivo));

    console.log('\n══ SE ACREDITA LA DISTRIBUCIÓN (capitalizar) ══');
    await fila({ externalId: 'DI1', status: 'Distribucion Intereses Ahorros Mensuales', amount: 150000, valorAhorrado: 150000, origen: 'Repartir', numeroTransaccion: `REPARTO-${hoy.slice(0, 4)}` });
    const b = await stats();
    comprobar('la caja NO sube: la utilidad ya estaba en caja', b.saldoEnBanco === a.saldoEnBanco, `${a.saldoEnBanco} → ${b.saldoEnBanco}`);
    comprobar('se informa lo no efectivo: 150.000', b.distribucionesNoEfectivo === 150000, String(b.distribucionesNoEfectivo));
    comprobar('el patrimonio de los socios SÍ sube 150.000 con el ahorro acreditado',
        b.totalAhorradoGeneral === a.totalAhorradoGeneral + 150000, `${a.totalAhorradoGeneral} → ${b.totalAhorradoGeneral}`);
    comprobar('antes de repartir no hay reparto dentro del patrimonio', a.utilidadesRepartidasEnPatrimonio === 0 && a.patrimonioSinUtilidades === a.totalAhorradoGeneral,
        `${a.utilidadesRepartidasEnPatrimonio} / ${a.patrimonioSinUtilidades}`);
    const evo = await fetch(`${BASE}/admin/savings-evolution`, { headers: H }).then(r => r.json());
    const sumaSerie = (k) => (evo.serieMensual || []).reduce((t, f) => t + (Number(f[k]) || 0), 0);
    comprobar('la serie mensual NO cuenta el reparto como abono (solo lo que el socio consignó: 1.000.000)', sumaSerie('abonos') === 1000000, String(sumaSerie('abonos')));
    comprobar('el reparto va en su propia columna «utilidades»: 150.000', sumaSerie('utilidades') === 150000, String(sumaSerie('utilidades')));
    comprobar('el neto (patrimonio) sí lo incluye: 1.150.000', sumaSerie('neto') === 1150000, String(sumaSerie('neto')));
    const reg = await fetch(`${BASE}/admin/reparto/registrados`, { headers: H }).then(r => r.json());
    comprobar('«Repartos registrados» lista el reparto del año: 150.000 a 1 socio', reg.ok && reg.total === 150000 && reg.porAnio[0]?.utilidad === 150000 && reg.socios.length === 1, JSON.stringify(reg).slice(0, 160));
    comprobar('el patrimonio mostrado resta lo repartido: 1.000.000', b.patrimonioSinUtilidades === 1000000, String(b.patrimonioSinUtilidades));
    comprobar('se informa lo que el reparto del año metió al patrimonio: 150.000', b.utilidadesRepartidasEnPatrimonio === 150000, String(b.utilidadesRepartidasEnPatrimonio));
    comprobar('el patrimonio ANTES del reparto no se mueve al repartir (la base sobre la que se ganó)',
        b.patrimonioSinUtilidades === a.patrimonioSinUtilidades, `${a.patrimonioSinUtilidades} → ${b.patrimonioSinUtilidades}`);

    console.log('\n══ UNA DISTRIBUCIÓN HISTÓRICA (importada) NO SE TOCA ══');
    await fila({ externalId: 'DI0', status: 'Distribucion Intereses Ahorros Mensuales', amount: 70000, valorAhorrado: 70000 });
    const h = await stats();
    comprobar('la histórica sigue sumando a la caja como antes', h.saldoEnBanco === b.saldoEnBanco + 70000, `${b.saldoEnBanco} → ${h.saldoEnBanco}`);
    comprobar('y no se informa como no efectivo (solo las de Repartir)', h.distribucionesNoEfectivo === 150000, String(h.distribucionesNoEfectivo));

    console.log('\n══ UNA DEVOLUCIÓN SÍ SACA PLATA ══');
    await fila({ externalId: 'DA1', status: 'Devolución Ahorros Anuales', amount: -100000, valorAhorrado: -100000 });
    const c = await stats();
    comprobar('la devolución baja la caja en 100.000', c.saldoEnBanco === h.saldoEnBanco - 100000, `${h.saldoEnBanco} → ${c.saldoEnBanco}`);
    comprobar('y no se cuenta como distribución', c.distribucionesNoEfectivo === 150000, String(c.distribucionesNoEfectivo));

    console.log('\n══ LAS TARJETAS DE AHORRO/APORTES NO CUENTAN LO REPARTIDO (ya es ganancia) ══');
    const anioRep = hoy.slice(0, 4);
    await fila({ externalId: 'AA1', type: 'Aporte Inicial', status: 'Aporte Anual', amount: 50000, valorAhorrado: 50000, origen: 'AjusteGanancias', numeroTransaccion: `AJUSTE-${anioRep}` });
    await fila({ externalId: 'DP1', status: 'Descuento Total Anual Penalizacion', amount: -10000, valorAhorrado: -10000, origen: 'PenalizacionReparto', numeroTransaccion: `PENALIZACION-${anioRep}` });
    const d = await stats();
    // Mensual: 1.000.000 + 150.000 (Repartir) + 70.000 (histórica) − 100.000 (devolución) − 10.000 (penalización) ; Aporte: 50.000 anual.
    comprobar('«Ahorros mensuales» sin reparto: no incluye 150.000 de Repartir ni los −10.000 de la penalización',
        d.ahorrosMensualesSinUtilidades === d.totalSavings - 150000 - 70000 + 10000, `${d.ahorrosMensualesSinUtilidades} vs bruto ${d.totalSavings}`);
    comprobar('«Base patrimonial» sin reparto: el aporte anual de 50.000 no cuenta', d.aportesSinUtilidades === d.totalInitialContributions - 50000, `${d.aportesSinUtilidades} vs ${d.totalInitialContributions}`);
    comprobar('las dos tarjetas suman EXACTAMENTE el patrimonio mostrado', d.ahorrosMensualesSinUtilidades + d.aportesSinUtilidades === d.patrimonioSinUtilidades,
        `${d.ahorrosMensualesSinUtilidades} + ${d.aportesSinUtilidades} ≠ ${d.patrimonioSinUtilidades}`);
    comprobar('el ahorro real (suma) no se toca', d.totalAhorradoGeneral === d.totalSavings + d.totalInitialContributions, String(d.totalAhorradoGeneral));
    const dv = (t) => fetch(`${BASE}/admin/dashboard-stats/detalle-socios?tarjeta=${t}`, { headers: H }).then(r => r.json());
    const dAh = await dv('ahorros'), dAp = await dv('aportes');
    comprobar('la ventana por socio de «Ahorros mensuales» suma lo que la tarjeta', dAh.total === d.ahorrosMensualesSinUtilidades, `${dAh.total} vs ${d.ahorrosMensualesSinUtilidades}`);
    comprobar('la ventana por socio de «Base patrimonial» suma lo que la tarjeta', dAp.total === d.aportesSinUtilidades, `${dAp.total} vs ${d.aportesSinUtilidades}`);
    const ana1 = await fetch(`${BASE}/admin/dashboard-stats/detalle-socios?tarjeta=ahorros&clientId=2`, { headers: H }).then(r => r.json());
    comprobar('el detalle del socio tampoco lista el reparto', (ana1.movimientos || []).length > 0 && ana1.movimientos.every(m => !/istribuc|escuento total/i.test(m.estado)), JSON.stringify((ana1.movimientos || []).map(m => m.idVm)));

    console.log('\n══ UN SALDO A FAVOR PASADO AL AHORRO NO ES EFECTIVO NUEVO (ya entró como cuota) ══');
    await fila({ externalId: 'SF1', status: 'Abono Saldo a Favor', amount: 14063.59, valorAhorrado: 14063.59, origen: 'Saldo a favor', numeroTransaccion: 'SAF-SOL26-R10' });
    const sf = await stats();
    comprobar('la caja NO sube', sf.saldoEnBanco === d.saldoEnBanco, `${d.saldoEnBanco} → ${sf.saldoEnBanco}`);
    comprobar('el ahorro del socio SÍ sube 14.064', Math.abs(sf.totalAhorradoGeneral - d.totalAhorradoGeneral - 14063.59) <= 1, `${d.totalAhorradoGeneral} → ${sf.totalAhorradoGeneral}`);

    console.log('\n══ UN APORTE ANUAL PAGADO POR EL SOCIO SÍ ES EFECTIVO Y NO ES REPARTO ══');
    const resAporte = await fetch(`${BASE}/admin/savings`, { method: 'POST', headers: H, body: JSON.stringify({
        clientId: ana.id, type: 'Aporte Inicial', status: 'Aporte Anual', date: hoy, year: Number(anioRep), anioAbonado: Number(anioRep),
        mesAbonado: Number(hoy.slice(5, 7)), amount: 100000, itemQuantity: 1, banco: 'Nubank', numeroTransaccion: '52F88', origen: '9763',
    }) });
    const aporteNuevo = await resAporte.json();
    const ap = await stats();
    comprobar('se registra con la serie AA y sin recargo', resAporte.status === 201 && aporteNuevo.externalId === 'AA2' && Number(aporteNuevo.valorAPenalizar) === 0, JSON.stringify(aporteNuevo).slice(0, 200));
    comprobar('la caja sube 100.000', ap.saldoEnBanco === sf.saldoEnBanco + 100000, `${sf.saldoEnBanco} → ${ap.saldoEnBanco}`);
    comprobar('el patrimonio de los socios sube 100.000 (es dinero del socio)', ap.patrimonioSinUtilidades === sf.patrimonioSinUtilidades + 100000, `${sf.patrimonioSinUtilidades} → ${ap.patrimonioSinUtilidades}`);
    comprobar('no se cuenta como utilidad repartida', ap.utilidadesRepartidasEnPatrimonio === sf.utilidadesRepartidasEnPatrimonio, `${sf.utilidadesRepartidasEnPatrimonio} → ${ap.utilidadesRepartidasEnPatrimonio}`);
    const aviso = await require('./models/Notification').findOne({ where: { clientId: ana.id, type: 'saving_registered' }, order: [['id', 'DESC']] });
    comprobar('el aviso al socio dice que el dinero es suyo', /aporte anual/.test(aviso?.message || '') && /Es dinero tuyo/.test(aviso?.message || ''), aviso?.message);

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
