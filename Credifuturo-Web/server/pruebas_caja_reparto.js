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

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
