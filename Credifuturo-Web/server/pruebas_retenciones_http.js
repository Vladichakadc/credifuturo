#!/usr/bin/env node
/**
 * Banco de pruebas de lo retenido del reparto (tabla RetencionesReparto) sobre
 * la ruta HTTP real, con base temporal propia.
 *
 *   node pruebas_retenciones_http.js
 *
 * Comprueba que POST /admin/reparto/retenciones calcule el monto en el servidor
 * con la regla guardada, que guardar lo mismo no duplique filas, que una regla
 * nueva reemplace a la anterior sin borrarla, que solo se registre el año en
 * curso, y quién puede leer y escribir.
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-retenciones-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3076';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');
const { hoyISOFondo } = require('./services/fechaFondo');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cedula, password: CLAVE }),
    }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const ANIO = Number(hoyISOFondo().slice(0, 4));

(async () => {
    await sequelize.sync();
    const crear = (nombre, cedula, id, role = 'user') => Client.create({
        name: nombre, apellido1: 'Prueba', cedula, customerId: String(id),
        email: `${nombre.toLowerCase()}@prueba.local`, password: bcrypt.hashSync(CLAVE, 10),
        role, estatus: 'Activo', mustChangePassword: false,
    });
    const gerente = await crear('Gerente', '14297227', 1, 'admin');
    const junta = await crear('Leonardo', '79863805', 2);
    const socio = await crear('Socio', '52001009', 3);
    // Todo el capital entra el año anterior, así pesa igual el año entero y el
    // reparto del año en curso tiene base sin depender del día de la prueba.
    const fecha = `${ANIO - 1}-06-15`;
    for (const [c, valor] of [[gerente, 1_000_000], [junta, 3_000_000], [socio, 6_000_000]]) {
        await Saving.create({ clientId: c.id, amount: valor, valorAhorrado: valor, date: fecha,
            mesAbonado: 6, anioAbonado: ANIO - 1, year: ANIO - 1, monthInt: 6, type: 'Mensual', status: 'Abono' });
    }
    const AppSetting = require('./models/AppSetting');
    await AppSetting.sync();

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227');
    const HJunta = await entrar('79863805');
    const HSocio = await entrar('52001009');

    const guardarRegla = (regla) => fetch(`${BASE}/admin/settings/reparto.retencion`, {
        method: 'PUT', headers: H, body: JSON.stringify({ value: JSON.stringify(regla) }),
    });
    const registrar = (headers, body) => fetch(`${BASE}/admin/reparto/retenciones`, {
        method: 'POST', headers, body: JSON.stringify(body),
    });
    const leer = (headers) => fetch(`${BASE}/admin/reparto/retenciones`, { headers });

    console.log('\n1. Sin retención no se escribe nada');
    {
        await guardarRegla({ tipo: 'porcentaje', valor: 0, alcance: 'general', destino: '' });
        const r = await registrar(H, { anio: ANIO, monto: 1_000_000 }).then(r => r.json());
        comprobar('responde sin crear fila', r.ok === true && r.creada === false && r.retencion === null, JSON.stringify(r));
        const l = await leer(H).then(r => r.json());
        comprobar('la tabla sigue vacía', l.ok && l.historial.length === 0 && l.totalRetenido === 0);
    }

    console.log('\n2. Porcentaje general: el servidor calcula el monto');
    {
        await guardarRegla({ tipo: 'porcentaje', valor: 10, alcance: 'general', destino: 'Fondo de reserva' });
        const res = await registrar(H, { anio: ANIO, monto: 1_000_000, montoRetenido: 999 });
        const r = await res.json();
        comprobar('crea la fila (201)', res.status === 201 && r.creada === true, `${res.status} ${JSON.stringify(r)}`);
        comprobar('retiene el 10% de la ganancia', r.retencion?.montoRetenido === 100_000, `dio ${r.retencion?.montoRetenido}`);
        comprobar('ignora un monto retenido enviado por la pantalla', r.retencion?.montoRetenido !== 999);
        comprobar('queda para repartir ganancia − retenido', r.retencion?.aRepartir === 900_000);
        comprobar('guarda el destino', r.retencion?.destino === 'Fondo de reserva');
        comprobar('guarda la regla', r.retencion?.tipo === 'porcentaje' && r.retencion?.valor === 10 && r.retencion?.alcance === 'general');
        comprobar('guarda quién la registró y el día', r.retencion?.registradoPor === '14297227' && r.retencion?.fechaRegistro === hoyISOFondo());
    }

    console.log('\n3. Guardar lo mismo no duplica');
    {
        const r = await registrar(H, { anio: ANIO, monto: 1_000_000 }).then(r => r.json());
        comprobar('no crea otra fila', r.creada === false && r.retencion?.montoRetenido === 100_000);
        const l = await leer(H).then(r => r.json());
        comprobar('sigue habiendo una sola fila', l.historial.length === 1);
    }

    console.log('\n4. Una regla nueva reemplaza a la anterior sin borrarla');
    {
        await guardarRegla({ tipo: 'valor', valor: 50_000, alcance: 'porSocio', destino: 'Fiesta de fin de año' });
        const r = await registrar(H, { anio: ANIO, monto: 1_000_000 }).then(r => r.json());
        comprobar('crea la fila nueva', r.creada === true);
        comprobar('por socio suma lo cobrado a cada uno (3 × 50.000)', r.retencion?.montoRetenido === 150_000, `dio ${r.retencion?.montoRetenido}`);
        const l = await leer(H).then(r => r.json());
        comprobar('el historial guarda las dos', l.historial.length === 2);
        comprobar('solo una vigente para el año', l.historial.filter(f => f.anio === ANIO && f.vigente).length === 1);
        comprobar('la anterior queda marcada como reemplazada', l.historial.some(f => !f.vigente && f.reemplazadaEn));
        comprobar('el total suma solo la vigente', l.totalRetenido === 150_000, `dio ${l.totalRetenido}`);
        comprobar('el total por año trae el destino vigente', l.porAnio[0]?.destino === 'Fiesta de fin de año');
    }

    console.log('\n5. Solo el año en curso y una ganancia válida');
    {
        const viejo = await registrar(H, { anio: ANIO - 1, monto: 1_000_000 });
        comprobar('un año cerrado se rechaza (400)', viejo.status === 400);
        for (const monto of [-1, 'mucho', null, '']) {
            const r = await registrar(H, { anio: ANIO, monto });
            comprobar(`una ganancia inválida (${JSON.stringify(monto)}) se rechaza`, r.status === 400);
        }
        const l = await leer(H).then(r => r.json());
        comprobar('nada de eso escribió filas', l.historial.length === 2);
    }

    console.log('\n6. Quién puede leer y escribir');
    {
        comprobar('la Junta puede leer', (await leer(HJunta)).status === 200);
        comprobar('la Junta NO puede registrar', (await registrar(HJunta, { anio: ANIO, monto: 1 })).status === 403);
        comprobar('un socio NO puede leer', (await leer(HSocio)).status === 403);
        comprobar('un socio NO puede registrar', (await registrar(HSocio, { anio: ANIO, monto: 1 })).status === 403);
        comprobar('sin sesión no entra', (await fetch(`${BASE}/admin/reparto/retenciones`)).status === 401);
    }

    console.log('\n──────────────────────────────────────────────');
    console.log(`${ok} comprobaciones correctas · ${fallos} fallidas`);
    console.log('──────────────────────────────────────────────\n');
    try { fs.unlinkSync(RUTA); } catch { /* base temporal */ }
    process.exit(fallos === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
