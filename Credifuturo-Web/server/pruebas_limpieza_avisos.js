#!/usr/bin/env node
/** Banco de la limpieza única de avisos de tasa: base temporal propia, la función real contra el modelo real. */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-limpieza-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
const sequelize = require('./config/database');
const { Client } = require('./models');
const Notification = require('./models/Notification');
const AppSetting = require('./models/AppSetting');
const { limpiarAvisosDeTasa } = require('./services/limpiezaAvisosTasa');

let ok = 0, fallos = 0;
const comprobar = (d, c, det = '') => { if (c) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ' — ' + det : ''}`); } };

(async () => {
    await sequelize.sync();
    const mk = (n, c) => Client.create({ name: n, apellido1: 'P', cedula: c, customerId: c, email: `${c}@x.local`, password: 'x', role: 'user', estatus: 'Activo' });
    const juan = await mk('Juan', '1'), ruth = await mk('Ruth', '2'), otro = await mk('Otro', '3');
    const nuevo = async (clientId, message, createdAt, type = 'tasa_actualizada') => {
        const n = await Notification.create({ clientId, type, title: 'Tu tasa de interés fue actualizada', message, link: '/x' });
        await sequelize.query('UPDATE Notifications SET createdAt = :c WHERE id = :id', { replacements: { c: createdAt, id: n.id } });
        return n;
    };
    const SUBE = 'Registraste el retiro de tus ahorros: tu tasa para préstamos nuevos pasa a 1,6 % mensual. Tus préstamos actuales no cambian.';
    const ES14 = 'Tu tasa para préstamos nuevos es 1,4 % mensual. Tus préstamos actuales no cambian.';
    const j1 = await nuevo(juan.id, SUBE, '2026-12-02 19:27:00'), j2 = await nuevo(juan.id, ES14, '2026-12-02 21:54:00');
    const r1 = await nuevo(ruth.id, ES14, '2026-12-02 19:27:00');                         // un solo aviso: se conserva
    const manual = await nuevo(juan.id, 'El comité definió tu nueva tasa mensual: 1.60%.', '2026-12-02 20:00:00');   // del comité: no se toca
    const viejo = await nuevo(otro.id, SUBE, '2026-11-20 10:00:00'); const viejo2 = await nuevo(otro.id, ES14, '2026-11-21 10:00:00');   // otro día: no se toca

    console.log('\n══ LIMPIEZA DE AVISOS DE TASA ══');
    const r = await limpiarAvisosDeTasa();
    const hay = async (id) => !!(await Notification.findByPk(id));
    comprobar('hecho, con 2 retirados', r.hecho === true && r.retirados === 2, JSON.stringify(r));
    comprobar('los dos avisos contradictorios de Juan desaparecen', !(await hay(j1.id)) && !(await hay(j2.id)));
    comprobar('el aviso único de Ruth se conserva', await hay(r1.id));
    comprobar('el aviso manual del comité no se toca', await hay(manual.id));
    comprobar('los avisos de otro día no se tocan', (await hay(viejo.id)) && (await hay(viejo2.id)));
    const copia = JSON.parse((await AppSetting.findOne({ where: { key: 'tasa.avisosRetirados' } })).value);
    comprobar('queda copia completa de lo retirado, con su texto', copia.length === 2 && copia.every((c) => c.message && c.clientId === juan.id), JSON.stringify(copia).slice(0, 120));
    const otra = await limpiarAvisosDeTasa();
    comprobar('no se repite en el siguiente arranque', otra.hecho === false && otra.motivo === 'ya se hizo');
    comprobar('y no borra nada más', await hay(r1.id) && await hay(manual.id));

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
