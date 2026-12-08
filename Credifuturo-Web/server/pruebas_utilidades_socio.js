#!/usr/bin/env node
/**
 * Banco de `GET /admin/my/utilidades` — «tu parte de las utilidades» — por la ruta HTTP real.
 * Lo que importa aquí es el límite: cada socio ve SU parte y nada de los demás.
 *
 *   node pruebas_utilidades_socio.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-utilidades-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3075';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');
const { construirReparto } = require('./services/reparto');
const AppSetting = require('./models/AppSetting');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const ANIO = new Date().getUTCFullYear() - 1;   // año cerrado: las cifras no dependen del día en que se corra
const MONTO = 1000000;

(async () => {
    await sequelize.sync();
    const crear = (nombre, cedula, id, extra = {}) => Client.create({
        name: nombre, apellido1: 'Prueba', cedula, customerId: String(id), email: `${nombre.toLowerCase()}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role: extra.role || 'user', estatus: extra.estatus || 'Activo', mustChangePassword: false,
    });
    const gerente = await crear('Gerente', '14297227', 1, { role: 'admin' });
    const ana = await crear('Anabel', '52001111', 2);
    const beto = await crear('Bertoldo', '52002222', 3);
    const cata = await crear('Catalina', '52003333', 4);
    const baja = await crear('Retirado', '52004444', 5, { estatus: 'Inactivo' });
    const ahorro = (c, fecha, valor) => Saving.create({ clientId: c.id, amount: valor, valorAhorrado: valor, date: fecha, mesAbonado: Number(fecha.slice(5, 7)), anioAbonado: ANIO, year: ANIO, monthInt: Number(fecha.slice(5, 7)), type: 'Mensual', status: 'Abono' });
    await ahorro(ana, `${ANIO}-01-10`, 3000000);
    await ahorro(beto, `${ANIO}-07-10`, 3000000);
    await ahorro(cata, `${ANIO}-01-10`, 1000000);
    await ahorro(baja, `${ANIO}-01-10`, 9000000);
    void gerente;

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const HG = await entrar('14297227'), HA = await entrar('52001111'), HB = await entrar('52002222'), HC = await entrar('52003333');
    const pedir = (h, q = '') => fetch(`${BASE}/admin/my/utilidades?anio=${ANIO}${q}`, { headers: h });

    console.log('\n══ LA DECISIÓN DEL COMITÉ MANDA ══');
    const antes = await pedir(HA, `&monto=${MONTO}`).then(r => r.json());
    comprobar('mientras el comité no la active, el socio NO recibe datos (oculto en el servidor, no solo en la pantalla)', antes.oculto === true && antes.miParte === undefined && antes.fondo === undefined, JSON.stringify(antes));
    const delGerente = await pedir(HG, `&monto=${MONTO}`).then(r => r.json());
    comprobar('el gerente sí la recibe para poder previsualizarla', delGerente.miParte !== undefined && !delGerente.oculto);
    await AppSetting.create({ key: 'visibilidadSecciones', value: JSON.stringify({ 'miPanel.tuParteUtilidades': true }) });
    console.log('   (el comité activa la sección en «Cambios»)');

    console.log('\n══ TU PARTE DE LAS UTILIDADES ══');
    const ra = await pedir(HA, `&monto=${MONTO}`);
    comprobar('un socio corriente puede abrirla (no es solo beta ni solo admin)', ra.status === 200, String(ra.status));
    const a = await ra.json(), b = await pedir(HB, `&monto=${MONTO}`).then(r => r.json()), c = await pedir(HC, `&monto=${MONTO}`).then(r => r.json());

    comprobar('cada uno recibe una parte positiva', a.miParte?.utilidad > 0 && b.miParte?.utilidad > 0 && c.miParte?.utilidad > 0, JSON.stringify([a.miParte?.utilidad, b.miParte?.utilidad, c.miParte?.utilidad]));
    const suma = a.miParte.utilidad + b.miParte.utilidad + c.miParte.utilidad;
    comprobar('las tres partes suman exactamente la ganancia (el socio retirado no participa)', suma === MONTO, `${suma} vs ${MONTO}`);
    comprobar('quien ahorró en enero recibe más que quien puso lo mismo en julio', a.miParte.utilidad > b.miParte.utilidad, `${a.miParte.utilidad} vs ${b.miParte.utilidad}`);

    // La parte del socio es la misma que ve la Junta en su pantalla.
    const rank = await fetch(`${BASE}/admin/savings/ranking?anio=${ANIO}`, { headers: HG }).then(r => r.json());
    const rep = construirReparto(rank.socios, { factorPermanencia: rank.parametros.factorPermanencia, monto: MONTO, retencion: rank.parametros.retencion, descuentos: rank.parametros.descuentos });
    const deLaJunta = (id) => rep.filas.find(f => f.id === id).utilidad;
    comprobar('la parte del socio es la MISMA que calcula la pantalla de la Junta, al peso', a.miParte.utilidad === deLaJunta(ana.id) && b.miParte.utilidad === deLaJunta(beto.id) && c.miParte.utilidad === deLaJunta(cata.id));

    console.log('\n══ EL LÍMITE: NADA DE LOS DEMÁS ══');
    const textoA = JSON.stringify(a);
    comprobar('no viaja ninguna lista de socios', a.socios === undefined && a.filas === undefined);
    comprobar('no aparece el nombre ni la cédula de nadie más', !/Bertoldo|Catalina|Retirado|Gerente|52002222|52003333|52004444|14297227/.test(textoA));
    comprobar('lo agregado del fondo sí viaja (ganancia, rendimiento, cuántos socios activos: 4, el gerente incluido)', a.fondo?.ganancia === MONTO && a.fondo?.socios === 4 && a.fondo?.rendimiento > 0, JSON.stringify(a.fondo));
    comprobar('no trae el detalle movimiento a movimiento', !textoA.includes('movimientos'));

    console.log('\n══ BORDES ══');
    const sin = await pedir(HA).then(r => r.json());
    comprobar('sin monto se devuelve la participación pero ninguna cifra en pesos', sin.monto === null && sin.miParte.utilidad === null && sin.fondo.ganancia === null && sin.miParte.participacion > 0, JSON.stringify(sin.miParte?.participacion));
    const malo = await pedir(HA, '&monto=abc').then(r => r.json());
    comprobar('un monto ilegible se ignora, no revienta', malo.ok === true && malo.monto === null);
    const neg = await pedir(HA, '&monto=-500').then(r => r.json());
    comprobar('un monto negativo se ignora', neg.monto === null);
    const sinToken = await fetch(`${BASE}/admin/my/utilidades?anio=${ANIO}&monto=${MONTO}`);
    comprobar('sin sesión no responde (401)', sinToken.status === 401, String(sinToken.status));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
