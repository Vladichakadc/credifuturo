// Banco: POST /api/setup/reset-password (SETUP_KEY) — por cédula o por correo, clave débil, cuenta inexistente.
// Base temporal propia; las claves se generan al azar en cada corrida.
//   node pruebas_setup_reset.js
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
process.env.DATABASE_PATH = path.join(os.tmpdir(), `setup-reset-${process.pid}.sqlite`);
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development'; process.env.PORT = '3079';
const KEY = crypto.randomBytes(32).toString('hex'); process.env.SETUP_KEY = KEY;
const bcrypt = require('bcryptjs');
const sequelize = require('./config/database');
const { Client } = require('./models');
const BASE = 'http://127.0.0.1:3079';
let ok = 0, mal = 0; const t = (d, c, x = '') => { c ? ok++ : mal++; console.log(`${c ? '  ✓' : '  ✗'} ${d}${!c && x ? ' — ' + x : ''}`); };
const post = (url, body, h = {}) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(body) }).then(async (r) => ({ s: r.status, b: await r.json().catch(() => ({})) }));
(async () => {
  await sequelize.sync();
  const vieja = crypto.randomBytes(8).toString('hex') + 'Aa1';
  await Client.create({ name: 'Admin', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'Otro.Correo@ejemplo.com', password: bcrypt.hashSync(vieja, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });
  await Client.create({ name: 'Socio', apellido1: 'Q', cedula: '55555', customerId: '2', email: 'socio@ejemplo.com', password: bcrypt.hashSync('Zz9' + vieja, 10), role: 'user', estatus: 'Activo', mustChangePassword: false });
  require('./server.js'); await new Promise((r) => setTimeout(r, 4000));
  const nueva = 'Tmp' + crypto.randomBytes(5).toString('hex') + '7';
  const H = { 'x-setup-key': KEY };
  t('sin clave de mantenimiento: 403', (await post('/api/setup/reset-password', { cedula: '14297227', newPassword: nueva })).s === 403);
  t('cédula inexistente: 404', (await post('/api/setup/reset-password', { cedula: '99999', newPassword: nueva }, H)).s === 404);
  t('clave débil: 400', (await post('/api/setup/reset-password', { cedula: '14297227', newPassword: 'abc' }, H)).s === 400);
  t('sin cédula ni correo: 400', (await post('/api/setup/reset-password', { newPassword: nueva }, H)).s === 400);
  const antesSocio = (await Client.findOne({ where: { cedula: '55555' } })).password;
  const r = await post('/api/setup/reset-password', { cedula: '14297227', newPassword: nueva }, H);
  t('por cédula: 200', r.s === 200 && r.b.ok === true, JSON.stringify(r));
  t('no toca a otro socio', (await Client.findOne({ where: { cedula: '55555' } })).password === antesSocio);
  const login = await post('/api/auth/login', { cedula: '14297227', password: nueva });
  t('entra con la clave nueva', login.s === 200 && !!login.b.token, JSON.stringify(login).slice(0, 160));
  t('y debe cambiarla (mustChangePassword)', (await Client.findOne({ where: { cedula: '14297227' } })).mustChangePassword === true);
  const porCorreo = await post('/api/setup/reset-password', { email: 'socio@ejemplo.com', newPassword: nueva + 'x' }, H);
  t('por correo sigue funcionando', porCorreo.s === 200);
  console.log(`\n${ok} correctas · ${mal} fallidas`); try { fs.unlinkSync(process.env.DATABASE_PATH); } catch {} process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
