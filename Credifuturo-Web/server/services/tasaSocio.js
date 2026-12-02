/**
 * La tasa de interés de los PRÉSTAMOS NUEVOS de un socio, según si retiró sus ahorros.
 *
 *   retiró sus ahorros  → 1,6 % mensual
 *   no los retiró       → 1,4 % mensual
 *
 * Es una decisión del comité (los estatutos no la traen), y hasta ahora se aplicaba corriendo a mano
 * `actualizar_tasas_por_devolucion.js`, que además solo reconocía UNA de las dos devoluciones.
 * Aquí es automática: se recalcula al registrar, editar o borrar una devolución, y en un barrido
 * nocturno que devuelve el 1,4 % cuando el retiro sale de la ventana.
 *
 * Lo que NO hace, a propósito:
 *   · No toca ningún préstamo existente. La tasa de un crédito vive en su propio registro
 *     (`DisbursedLoan.interesMensual`, copiada a sus cuotas); esto solo cambia el valor que el
 *     socio tendrá al pedir uno NUEVO (`Clients.porcentajePrestamo`).
 *   · No pisa una tasa que el gerente fijó a mano. Cada cambio automático deja anotado el valor
 *     que puso; si la tasa del socio ya no es ese valor, alguien la cambió a mano y se respeta.
 *
 * La parte de decisión es pura (sin datos) para probarla en `tests/tasaSocio.test.js`.
 */
const { normalizarEstado, esDevolucionAhorrosAnuales } = require('./ahorros');

const TASA_CON_RETIRO = 0.016;
const TASA_SIN_RETIRO = 0.014;
const CLAVE_AUTOMATICAS = 'tasa.automatica';

/** Cuántos años atrás de hoy sigue pesando un retiro: el año en curso y el anterior. */
const AÑOS_DE_VENTANA = 1;

/**
 * ¿Este estado es un retiro de ahorros? Las dos devoluciones del fondo: la de los ahorros solos y la
 * que incluye intereses. NO cuentan la «Distribución» (acredita), el «Descuento Total Anual
 * Penalizacion» (es una multa) ni la «Devolucion» a secas (no se sabe de qué es; ver CLAUDE.md).
 */
const esRetiroDeAhorros = (status) => {
    if (esDevolucionAhorrosAnuales(status)) return true;
    const t = normalizarEstado(status).replace(/\s+/g, ' ');
    return t.includes('devoluc') && t.includes('total intereses');
};

/** Año de la fila: el de `date` (el día en que el dinero se movió) y, si falta, `year`. */
const anioDeFila = (f) => {
    const d = String(f.date ?? '').slice(0, 4);
    if (/^\d{4}$/.test(d)) return Number(d);
    const y = parseInt(f.year, 10);
    return Number.isFinite(y) ? y : null;
};

/** La tasa que corresponde a un socio dadas sus filas de ahorro y el año de hoy. */
const tasaCorrespondiente = (filas, anioHoy) => {
    const retiro = filas.some((f) => {
        if (!esRetiroDeAhorros(f.status)) return false;
        const a = anioDeFila(f);
        return a !== null && a >= anioHoy - AÑOS_DE_VENTANA && a <= anioHoy;
    });
    return retiro ? TASA_CON_RETIRO : TASA_SIN_RETIRO;
};

const igual = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-9;
const esTasaDePolitica = (t) => igual(t, TASA_CON_RETIRO) || igual(t, TASA_SIN_RETIRO);

/**
 * ¿Se puede cambiar la tasa actual? Sí si no hay ninguna, o si es la que este mismo mecanismo puso.
 * Sin anotación previa (nunca se automatizó) se adopta solo una tasa que ya sea una de las dos de la
 * política; cualquier otra (1,5 %, 2 %) es una decisión humana y se deja.
 */
const puedeCambiar = (actual, ultimaAutomatica) => {
    if (actual === null || actual === undefined) return true;
    if (ultimaAutomatica !== undefined && ultimaAutomatica !== null) return igual(actual, ultimaAutomatica);
    return esTasaDePolitica(actual);
};

// ── Con datos ─────────────────────────────────────────────────────────────────────────

const anioDeHoy = () => Number(require('./fechaFondo').hoyISOFondo().slice(0, 4));

const leerAutomaticas = async (AppSetting) => {
    const fila = await AppSetting.findOne({ where: { key: CLAVE_AUTOMATICAS } });
    try { return fila?.value ? JSON.parse(fila.value) : {}; } catch { return {}; }
};
const guardarAutomaticas = async (AppSetting, mapa) => {
    const valor = JSON.stringify(mapa);
    const fila = await AppSetting.findOne({ where: { key: CLAVE_AUTOMATICAS } });
    if (fila) await fila.update({ value: valor }); else await AppSetting.create({ key: CLAVE_AUTOMATICAS, value: valor });
};

const pct = (t) => `${(Number(t) * 100).toFixed(1).replace('.', ',')} %`;

const textoAviso = (nueva) => (igual(nueva, TASA_CON_RETIRO)
    ? `Registraste el retiro de tus ahorros: tu tasa para préstamos nuevos pasa a ${pct(nueva)} mensual. Tus préstamos actuales no cambian.`
    : `Tu tasa para préstamos nuevos vuelve a ${pct(nueva)} mensual. Tus préstamos actuales no cambian.`);

// Una sola recalculación a la vez: todas leen y reescriben la misma anotación en AppSettings.
let cola = Promise.resolve();

/**
 * Recalcula la tasa de los socios dados (o de todos). Devuelve qué cambió y qué se respetó.
 * Nunca lanza: es un efecto secundario de otra operación y no debe romperla.
 */
function recalcular({ clientIds = null, notificar = true } = {}) {
    const trabajo = cola.then(async () => {
        const { Client, Saving } = require('../models');
        const AppSetting = require('../models/AppSetting');
        const { createNotification } = require('./NotificationService');
        const { Op } = require('sequelize');
        const resultado = { cambios: [], respetadas: [], sinCambio: 0 };
        const anio = anioDeHoy();
        const where = { role: { [Op.in]: ['user', 'admin'] } };
        if (clientIds) where.id = { [Op.in]: clientIds };
        const socios = await Client.findAll({ where, attributes: ['id', 'name', 'porcentajePrestamo'] });
        if (!socios.length) return resultado;

        const filas = await Saving.findAll({
            where: { clientId: { [Op.in]: socios.map((s) => s.id) } },
            attributes: ['clientId', 'status', 'date', 'year'], raw: true,
        });
        const porSocio = new Map();
        for (const f of filas) {
            if (!porSocio.has(f.clientId)) porSocio.set(f.clientId, []);
            porSocio.get(f.clientId).push(f);
        }

        const automaticas = await leerAutomaticas(AppSetting);
        let tocoAnotacion = false;
        for (const s of socios) {
            const nueva = tasaCorrespondiente(porSocio.get(s.id) || [], anio);
            const actual = s.porcentajePrestamo;
            const ultima = automaticas[s.id];
            if (actual !== null && actual !== undefined && igual(actual, nueva)) {
                if (ultima === undefined || !igual(ultima, nueva)) {
                    // Ya vale lo que dice la política: se anota para poder distinguirla de un cambio manual futuro.
                    if (puedeCambiar(actual, ultima)) { automaticas[s.id] = nueva; tocoAnotacion = true; }
                }
                resultado.sinCambio++;
                continue;
            }
            if (!puedeCambiar(actual, ultima)) {
                resultado.respetadas.push({ id: s.id, nombre: s.name, actual: Number(actual), calculada: nueva });
                continue;
            }
            await Client.update({ porcentajePrestamo: nueva }, { where: { id: s.id } });
            automaticas[s.id] = nueva;
            tocoAnotacion = true;
            resultado.cambios.push({ id: s.id, nombre: s.name, antes: actual === null ? null : Number(actual), despues: nueva });
            if (notificar) {
                try {
                    await createNotification({
                        clientId: s.id, type: 'tasa_actualizada',
                        title: 'Tu tasa de interés fue actualizada',
                        message: textoAviso(nueva), link: '/dashboard/mis-creditos',
                    });
                } catch (e) { console.warn('[TASA] No se pudo avisar al socio', s.id, e.message); }
            }
        }
        if (tocoAnotacion) await guardarAutomaticas(AppSetting, automaticas);
        for (const r of resultado.respetadas) {
            console.log(`[TASA] ${r.nombre}: tasa fijada a mano (${(r.actual * 100).toFixed(2)} %), la política diría ${pct(r.calculada)}; se respeta.`);
        }
        for (const c of resultado.cambios) {
            console.log(`[TASA] ${c.nombre}: ${c.antes === null ? '—' : pct(c.antes)} → ${pct(c.despues)} (préstamos nuevos).`);
        }
        return resultado;
    }).catch((e) => {
        console.error('[TASA] Error recalculando la tasa:', e.message);
        return { cambios: [], respetadas: [], sinCambio: 0, error: e.message };
    });
    cola = trabajo;
    return trabajo;
}

module.exports = {
    TASA_CON_RETIRO, TASA_SIN_RETIRO, AÑOS_DE_VENTANA,
    esRetiroDeAhorros, anioDeFila, tasaCorrespondiente, puedeCambiar, esTasaDePolitica,
    recalcular,
};
