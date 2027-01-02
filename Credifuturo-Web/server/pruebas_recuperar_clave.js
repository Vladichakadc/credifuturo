/**
 * Recuperar la clave por la ruta real: un correo que falla no gasta los códigos de la hora.
 * node server/pruebas_recuperar_clave.js  (base temporal propia)
 */
const path = require('path'), os = require('os'), fs = require('fs');
const DB = path.join(os.tmpdir(), `recuperar_${process.pid}.sqlite`);
process.env.DATABASE_PATH = DB;
process.env.JWT_SECRET = 'solo-para-la-prueba';
const correo = require('./services/correo'), email = require('./services/EmailService');
let caido = true; const enviados = [];
correo.correoConfigurado = () => true;
email.sendResetCode = async (s, codigo) => { if (caido) throw new Error('correo caído'); enviados.push(codigo); };
email.sendResetRequestNotification = async () => {};
const sequelize = require('./config/database');
const { Client } = require('./models');
const Codigo = require('./models/PasswordResetCode');
const Solicitud = require('./models/PasswordResetRequest');
require('./models/Notification'); require('./models/SecurityEvent');
let bien = 0, mal = 0;
const ok = (t, c, d = '') => { c ? bien++ : mal++; console.log(`  ${c ? '✓' : '✗'} ${t} ${c ? '' : d}`); };
const espera = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };

(async () => {
    await sequelize.sync();
    const socio = await Client.create({ name: 'Ana', surname1: 'Prueba', cedula: '9001', customerId: 'T1', email: 'ana@ejemplo.test', password: 'x', role: 'user', estatus: 'Activo' });
    const app = require('express')(); app.use(require('express').json()); app.use('/api/auth', require('./routes/auth'));
    const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}/api/auth`;
    const post = (r, b) => fetch(base + r, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const pedir = () => post('/forgot/start', { cedula: '9001' });

    for (let i = 0; i < 3; i++) { await pedir(); await new Promise(r => setTimeout(r, 250)); }
    ok('tres correos fallidos no dejan códigos gastados', (await Codigo.count()) === 0, String(await Codigo.count()));
    ok('y la solicitud pasa una sola vez al administrador', (await Solicitud.count({ where: { clientId: socio.id, status: 'pending' } })) === 1);
    caido = false;
    await pedir();
    ok('al volver el correo el código sale enseguida', await espera(() => enviados.length === 1));
    const r = await post('/forgot/verify', { cedula: '9001', code: enviados[0], newPassword: 'ClaveNueva2027' });
    ok('y el código enviado cambia la clave', r.status === 200, String(r.status));
    srv.close();
    console.log(`Total: ${bien} bien, ${mal} mal`);
    await new Promise(x => setTimeout(x, 200)); fs.rmSync(DB, { force: true });
    process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
