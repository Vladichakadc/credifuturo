/**
 * Limpieza, una sola vez, de los avisos de tasa que se contradijeron el 2 de diciembre de 2026.
 *
 * La primera versión de la regla de tasas se desplegó con errores (contaba cualquier retiro y no miraba la
 * fecha de ingreso) y la corrigieron dos despliegues después, cada uno recalculando a todos los socios y
 * avisándoles. Resultado: el mismo socio recibió, en un día, «pasa a 1,6 %» y después «vuelve a 1,4 %», o al
 * revés, y dos cifras opuestas en la campana son peores que ninguna.
 *
 * Qué se hace, por socio, con sus avisos automáticos de ese día (tipo `tasa_actualizada`, redacción de la
 * regla automática —«préstamos nuevos»—; el aviso manual del comité, «El comité definió tu nueva tasa», no
 * se toca):
 *   · el primer aviso dice de qué tasa se salió (si anuncia 1,6 %, antes era 1,4 %, y al revés) y el último
 *     dice dónde terminó. Si es la misma, el socio no tuvo ningún cambio real: se borran todos.
 *   · si terminó en otra, se conserva solo el último, que es el que dice la verdad.
 * Lo que se borra se anota ANTES en `AppSettings` (`tasa.avisosRetirados`) con su texto completo, para poder
 * reponerlo; y la limpieza se marca como hecha (`tasa.avisosLimpiados`) para no repetirse en cada arranque.
 *
 * `planificarLimpieza` es pura para probarla sin base de datos.
 */
const DIA = '2026-12-02';
const CLAVE_MARCA = 'tasa.avisosLimpiados';
const CLAVE_RETIRADOS = 'tasa.avisosRetirados';

/** ¿Es un aviso de la regla automática? (no el del comité) */
const esAvisoAutomatico = (n) => n.type === 'tasa_actualizada' && /pr[eé]stamos nuevos|Registraste el retiro de tus ahorros/i.test(String(n.message ?? ''));

/** La tasa que anuncia el aviso, en porcentaje (1.4 / 1.6), o null si no se puede leer. */
const tasaDelAviso = (n) => {
    const m = /(\d+),(\d)\s?%/.exec(String(n.message ?? ''));
    return m ? Number(`${m[1]}.${m[2]}`) : null;
};

const instante = (n) => new Date(n.createdAt).getTime();

/** Devuelve `{ borrar: [id…], conservar: [id…] }` para los avisos recibidos. */
const planificarLimpieza = (avisos) => {
    const porSocio = new Map();
    for (const n of avisos.filter(esAvisoAutomatico)) {
        if (!porSocio.has(n.clientId)) porSocio.set(n.clientId, []);
        porSocio.get(n.clientId).push(n);
    }
    const borrar = [];
    const conservar = [];
    for (const lista of porSocio.values()) {
        lista.sort((a, b) => instante(a) - instante(b) || a.id - b.id);
        if (lista.length < 2) { conservar.push(...lista.map((n) => n.id)); continue; }
        const primera = tasaDelAviso(lista[0]);
        const ultima = tasaDelAviso(lista[lista.length - 1]);
        if (primera === null || ultima === null) { conservar.push(...lista.map((n) => n.id)); continue; }   // sin poder leerlos, no se toca nada
        const antes = primera === 1.6 ? 1.4 : 1.6;
        const sinCambioReal = antes === ultima;
        const ultimo = lista[lista.length - 1];
        for (const n of lista) {
            if (sinCambioReal || n.id !== ultimo.id) borrar.push(n.id); else conservar.push(n.id);
        }
    }
    return { borrar, conservar };
};

/** Corre la limpieza una vez. Nunca lanza. */
async function limpiarAvisosDeTasa() {
    try {
        const Notification = require('../models/Notification');
        const AppSetting = require('../models/AppSetting');
        const { Op } = require('sequelize');
        if (await AppSetting.findOne({ where: { key: CLAVE_MARCA } })) return { hecho: false, motivo: 'ya se hizo' };

        const desde = new Date(`${DIA}T00:00:00Z`);
        const hasta = new Date(`${DIA}T00:00:00Z`); hasta.setUTCDate(hasta.getUTCDate() + 1);
        const avisos = await Notification.findAll({
            where: { type: 'tasa_actualizada', createdAt: { [Op.gte]: desde, [Op.lt]: hasta } }, raw: true,
        });
        const { borrar } = planificarLimpieza(avisos);
        const retirados = avisos.filter((n) => borrar.includes(n.id))
            .map((n) => ({ id: n.id, clientId: n.clientId, title: n.title, message: n.message, link: n.link, isRead: n.isRead, createdAt: n.createdAt }));

        // Primero la copia, después el borrado: si algo falla a medias, nada se pierde sin rastro.
        await AppSetting.upsert({ key: CLAVE_RETIRADOS, value: JSON.stringify(retirados) });
        if (borrar.length) await Notification.destroy({ where: { id: { [Op.in]: borrar } } });
        await AppSetting.upsert({ key: CLAVE_MARCA, value: new Date().toISOString() });
        console.log(`[TASA] Limpieza de avisos contradictorios del ${DIA}: ${borrar.length} retirados de ${avisos.length} (copia en AppSettings «${CLAVE_RETIRADOS}»).`);
        return { hecho: true, retirados: borrar.length, revisados: avisos.length };
    } catch (e) {
        console.error('[TASA] No se pudo limpiar los avisos de tasa:', e.message);
        return { hecho: false, error: e.message };
    }
}

module.exports = { esAvisoAutomatico, tasaDelAviso, planificarLimpieza, limpiarAvisosDeTasa };
