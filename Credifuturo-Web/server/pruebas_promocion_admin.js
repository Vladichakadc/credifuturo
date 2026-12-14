#!/usr/bin/env node
/** Banco del paso único que sube a la subgerente y la tesorera a admin: base temporal propia, la función real. */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-promocion-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
const sequelize = require('./config/database');
const { Client } = require('./models');
const AppSetting = require('./models/AppSetting');
require('./models/SecurityEvent');   // para que sync() cree la tabla del registro de seguridad
const { promoverAdministradores, CLAVE_MARCA } = require('./services/promocionAdministradores');

let ok = 0, fallos = 0;
const comprobar = (d, c, det = '') => { if (c) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ' — ' + det : ''}`); } };

(async () => {
    await sequelize.sync();
    const mk = (n, c, role = 'user') => Client.create({ name: n, apellido1: 'P', cedula: c, customerId: c, email: `${c}@x.local`, password: 'x', role, estatus: 'Activo' });
    const gerente = await mk('Gerente', '900', 'admin');
    const sub = await mk('Sub', '901'), tes = await mk('Tes', '902'), otro = await mk('Otro', '903');
    const rol = async (c) => (await Client.findByPk(c.id)).role;

    console.log('\n══ PROMOCIÓN A ADMINISTRADOR ══');
    const falta = await promoverAdministradores(new Set(['901', '999']));
    comprobar('si falta una cuenta no se sube a nadie', falta.hecho === false && (await rol(sub)) === 'user', JSON.stringify(falta));
    comprobar('y no se marca hecho', !(await AppSetting.findOne({ where: { key: CLAVE_MARCA } })));

    const r = await promoverAdministradores(new Set(['901', '902']));
    comprobar('sube a las dos', r.hecho === true && r.subidos === 2, JSON.stringify(r));
    comprobar('subgerente y tesorera quedan admin', (await rol(sub)) === 'admin' && (await rol(tes)) === 'admin');
    comprobar('el gerente sigue admin y el otro socio sigue socio', (await rol(gerente)) === 'admin' && (await rol(otro)) === 'user');
    comprobar('queda marcado hecho', !!(await AppSetting.findOne({ where: { key: CLAVE_MARCA } })));

    // El gerente le quita el rol a una: el siguiente arranque no se lo vuelve a poner.
    await Client.update({ role: 'user' }, { where: { id: tes.id } });
    const otra = await promoverAdministradores(new Set(['901', '902']));
    comprobar('no se repite en el siguiente arranque', otra.hecho === false && otra.motivo === 'ya se hizo');
    comprobar('y respeta un cambio posterior del gerente', (await rol(tes)) === 'user');

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
