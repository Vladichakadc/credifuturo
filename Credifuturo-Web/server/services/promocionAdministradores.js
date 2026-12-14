/**
 * Una sola vez: la subgerente y la tesorera pasan a administradoras (pedido de Vladi, 14 dic 2026).
 *
 * Vladi pidió que Leonardo Rojas (subgerente) y Xiomara Rojas (tesorera) «tengan los mismos módulos que
 * Vladimir». En esta aplicación los módulos no se reparten uno por uno: todo lo que ve el gerente cuelga de
 * `role: 'admin'` (la ruta /admin del cliente y el gate por defecto de routes/admin.js). Así que lo que hay
 * que cambiar es su `role`, y el panel no lo permite: `role` no está en ALLOWED_CLIENT_FIELDS, a propósito,
 * porque subir a alguien a administrador no debe colarse por el formulario de editar socio.
 *
 * Por eso este paso corre al arrancar, una vez:
 *   · Solo toca las cédulas que se le pasan (las de JUNTA_CEDULAS) y solo si la cuenta está `Activo` y con
 *     `role: 'user'`. Una cuenta que ya es admin se deja como está.
 *   · Se marca hecho en `AppSettings` (`admin.promocionJunta`) para que NO se repita. Si mañana el gerente
 *     quiere quitarle el rol a alguien, este paso no se lo vuelve a poner en el siguiente despliegue.
 *   · Si falta alguna de las cuentas (base de desarrollo, cédula cambiada), no cambia nada ni se marca:
 *     subir a una sola de las dos sería medio pedido, y el log lo dice.
 *   · Cada cambio queda en el registro de seguridad (`ROL_CAMBIADO_A_ADMIN`).
 * La sesión que ya tienen abierta trae `role: 'user'` dentro del token: ven los módulos nuevos al volver a
 * iniciar sesión.
 *
 * `planificarPromocion` es pura para probarla sin base de datos.
 */
const CLAVE_MARCA = 'admin.promocionJunta';

/**
 * Qué hacer con las cuentas encontradas. Devuelve
 * `{ subir: [cuenta…], yaAdmin: [cuenta…], faltan: [cédula…], noAptas: [cuenta…] }`.
 */
const planificarPromocion = (cedulas, cuentas) => {
    const porCedula = new Map(cuentas.map((c) => [String(c.cedula), c]));
    const plan = { subir: [], yaAdmin: [], faltan: [], noAptas: [] };
    for (const cedula of cedulas) {
        const c = porCedula.get(String(cedula));
        if (!c) plan.faltan.push(String(cedula));
        else if (c.role === 'admin') plan.yaAdmin.push(c);
        else if (c.role === 'user' && c.estatus === 'Activo') plan.subir.push(c);
        else plan.noAptas.push(c);
    }
    return plan;
};

const nombreDe = (c) => [c.name, c.surname1 || c.apellido1].filter(Boolean).join(' ').trim() || `id ${c.id}`;

async function promoverAdministradores(cedulas) {
    try {
        const lista = Array.from(cedulas || []).map(String);
        if (!lista.length) return { hecho: false, motivo: 'sin cédulas' };
        const AppSetting = require('../models/AppSetting');
        const { Client } = require('../models');
        const sequelize = require('../config/database');
        if (await AppSetting.findOne({ where: { key: CLAVE_MARCA } })) return { hecho: false, motivo: 'ya se hizo' };

        const cuentas = await Client.findAll({ where: { cedula: lista } });
        const plan = planificarPromocion(lista, cuentas);
        if (plan.faltan.length || plan.noAptas.length) {
            console.warn(`[ADMIN] No se cambió ningún rol: ${plan.faltan.length} cuenta(s) no encontrada(s) y `
                + `${plan.noAptas.length} no activa(s). Se reintenta en el próximo arranque.`);
            return { hecho: false, motivo: 'faltan cuentas', faltan: plan.faltan.length, noAptas: plan.noAptas.length };
        }

        await sequelize.transaction(async (transaction) => {
            for (const c of plan.subir) await c.update({ role: 'admin' }, { transaction });
            await AppSetting.upsert({
                key: CLAVE_MARCA,
                value: JSON.stringify({ el: new Date().toISOString(), subidos: plan.subir.map((c) => c.id) }),
            }, { transaction });
        });

        const { logSecurityEvent } = require('./securityLogger');
        for (const c of plan.subir) {
            logSecurityEvent('ROL_CAMBIADO_A_ADMIN', { clientId: c.id, motivo: 'Pedido del gerente: mismos módulos que el gerente' });
            console.log(`[ADMIN] ${nombreDe(c)} ahora es administrador(a). Verá los módulos al volver a iniciar sesión.`);
        }
        for (const c of plan.yaAdmin) console.log(`[ADMIN] ${nombreDe(c)} ya era administrador(a); no se tocó.`);
        return { hecho: true, subidos: plan.subir.length, yaAdmin: plan.yaAdmin.length };
    } catch (e) {
        console.warn('[ADMIN] No se pudo revisar el rol de la Junta:', e.message);
        return { hecho: false, motivo: 'error', error: e.message };
    }
}

module.exports = { CLAVE_MARCA, planificarPromocion, promoverAdministradores };
