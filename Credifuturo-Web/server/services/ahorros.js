/**
 * Reglas de la tabla de ahorros que usan más de una ruta: cómo se reconoce un estado,
 * cuánto ahorro tiene un socio, y cuál es el siguiente Id_VM de un estado.
 *
 * Puras (sin acceso a datos) salvo los dos ayudantes del final, que reciben el modelo ya
 * cargado; así se prueban sin base de datos (`tests/ahorros.test.js`).
 */

/**
 * El estado viene del histórico en Excel y no tiene una redacción única: se normaliza
 * (minúsculas, sin tildes) para compararlo. Es el mismo criterio que usa
 * `esMovimientoDeConcepto` en routes/admin.js y la pantalla del socio.
 */
const normalizarEstado = (s) => String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Igualdad de estados tolerando tildes, mayúsculas y espacios sobrantes de los datos heredados. */
const mismoEstado = (a, b) => normalizarEstado(a).trim().replace(/\s+/g, ' ') === normalizarEstado(b).trim().replace(/\s+/g, ' ');

/**
 * El estado que DESCUENTA del ahorro del socio al registrarlo desde el formulario.
 *
 * Es la devolución de sus AHORROS —lo que él consignó—, y se distingue a propósito de los
 * otros dos movimientos que se le parecen y que llevan los INTERESES, o sea las ganancias
 * que le tocan:
 *   · «Devolucion Total Intereses Ahorros Mensuales»
 *   · «Distribucion Intereses Ahorros Mensuales» (un reparto: acredita, no descuenta)
 * Mezclarlos fue lo que obligó a crear este estado propio. Y la diferencia tiene una
 * consecuencia de dinero: devolver solo ahorros nunca puede superar lo ahorrado, mientras que
 * un movimiento que incluye intereses sí puede, así que ese límite no se les aplica.
 *
 * Se reconoce por texto normalizado (sin tildes, sin mayúsculas). Debe coincidir con
 * `esDevolucionAhorrosAnuales` de client/src/utils/savingsCalculations.js: cámbialas juntas.
 */
const ESTADO_DEVOLUCION_ANUAL = 'Devolución Ahorros Anuales';
const esDevolucionAhorrosAnuales = (status) => {
    const t = normalizarEstado(status).replace(/\s+/g, ' ');
    return t.includes('devoluc') && t.includes('ahorros anuales');
};

/**
 * Lo que una fila aporta al ahorro del socio: su valor neto acreditado, o su importe si no
 * tiene neto. Es la regla de getLoanCapacityAnalysis, que vive aquí para que el cupo y el
 * saldo del formulario no puedan discrepar. Un movimiento negativo (devolución, descuento)
 * cae en la segunda rama y resta.
 */
/**
 * El estado con el que entra al ahorro del socio un SALDO A FAVOR de un préstamo que se marca
 * como devuelto (services/saldoAFavor.js): lo que pagó de más no se le gira, se le abona a su
 * ahorro. Suma al ahorro como cualquier abono, pero NO es su ahorro del mes: no cuenta como
 * «ya pagó este mes» (que perdonaría la mora de su abono real) ni lleva penalización. Tiene su
 * serie propia de Id_VM, «SF». Debe coincidir con `esAbonoSaldoAFavor` de
 * client/src/utils/savingsCalculations.js: cámbialas juntas.
 */
const ESTADO_SALDO_A_FAVOR = 'Abono Saldo a Favor';
const esAbonoSaldoAFavor = (status) => normalizarEstado(status).replace(/\s+/g, ' ').includes('saldo a favor');

/**
 * ¿Es una DISTRIBUCIÓN de utilidades acreditada al ahorro del socio («Distribucion Intereses Ahorros Mensuales»)?
 *
 * Es un asiento SIN efectivo: la utilidad ya estaba en la caja (entró como interés de cuotas, recargos o rendimiento
 * de NU) y repartirla solo la pasa de «utilidades por distribuir» al ahorro del socio. Por eso sube el patrimonio de
 * los socios pero NO la caja. Lo que SÍ saca plata es la devolución (otro estado, con importe negativo).
 * La devolución de intereses («Devolucion Total Intereses…») no es una distribución aunque diga «intereses».
 */
const esDistribucionDeUtilidades = (status) => {
    const t = normalizarEstado(status);
    return t.includes('distribuc') && !t.includes('devoluc');
};

const netoDe = (s) => {
    const v = parseFloat(s.valorAhorrado);
    return v > 0 ? v : (parseFloat(s.amount) || 0);
};

/** Ahorro del socio: suma de TODAS sus filas (el aporte inicial incluido), salvo `excluirId`. */
const saldoAhorro = (filas, { excluirId = null } = {}) =>
    filas
        .filter((f) => excluirId === null || String(f.id) !== String(excluirId))
        .reduce((t, f) => t + netoDe(f), 0);

const PATRON_ID = /^([A-Za-z]+)(\d+)$/;

/**
 * Siguiente Id_VM para un estado: continúa la serie del ÚLTIMO REGISTRO GUARDADO de ese
 * estado (el de mayor `id` de base de datos).
 *
 *   · Conserva el prefijo y el relleno de ceros: «AI001» → «AI002», «DV7» → «DV8».
 *   · `externalId` es único en toda la tabla y varios estados pueden compartir prefijo
 *     (los abonos, las devoluciones y los descuentos creados desde el formulario salían
 *     todos de la serie «AM»). Si el número que toca ya lo tiene otra fila, se salta al
 *     siguiente libre: continuar la serie de un estado nunca puede chocar con otra.
 *   · Si el estado no tiene ninguna fila con un Id_VM legible, se cae a la serie «AM», que
 *     es lo que se hacía hasta ahora para todos los estados — salvo los que ya tienen serie
 *     propia (la devolución de ahorros anuales arranca en «DA1»).
 *
 * @param {Array<{id:number, externalId:string|null, status:string|null}>} filas todas las filas
 * @param {string} estado
 * @returns {{externalId:string, prefijo:string, anterior:string|null, origen:'estado'|'respaldo'}}
 */
function siguienteIdVm(filas, estado) {
    const ocupados = new Set(filas.map((f) => f.externalId).filter(Boolean));

    const delEstado = filas
        .filter((f) => mismoEstado(f.status, estado) && PATRON_ID.test(String(f.externalId || '')))
        .sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));

    let prefijo; let numero; let relleno; let anterior = null; let origen;

    if (delEstado.length > 0) {
        const ultimo = delEstado[0];
        const [, pref, dig] = String(ultimo.externalId).match(PATRON_ID);
        prefijo = pref;
        numero = parseInt(dig, 10) + 1;
        relleno = dig.length > 1 && dig.startsWith('0') ? dig.length : 0;
        anterior = ultimo.externalId;
        origen = 'estado';
    } else {
        // Respaldo: un estado sin ninguna fila. Los estados que ya tienen una serie propia
        // asignada arrancan en ella (la devolución de ahorros anuales, «DA»; el saldo a favor
        // pasado al ahorro, «SF»); el resto, en la
        // serie AM de siempre. En los dos casos, a partir del mayor número de ESA serie en
        // toda la tabla.
        prefijo = esDevolucionAhorrosAnuales(estado) ? 'DA' : esAbonoSaldoAFavor(estado) ? 'SF'
            : require('./ajustesGanancias').esAporteAnual(estado) ? require('./ajustesGanancias').PREFIJO_APORTE_ANUAL : 'AM';
        const patron = new RegExp(`^${prefijo}(\\d+)$`);
        const nums = filas
            .map((f) => String(f.externalId || '').match(patron))
            .filter(Boolean)
            .map((m) => parseInt(m[1], 10));
        numero = nums.length ? Math.max(...nums) + 1 : 1;
        relleno = 0;
        origen = 'respaldo';
    }

    const armar = (n) => `${prefijo}${String(n).padStart(relleno, '0')}`;
    while (ocupados.has(armar(numero))) numero += 1;
    return { externalId: armar(numero), prefijo, anterior, origen };
}

/** Ayudante con base de datos: el siguiente Id_VM del estado, leyendo la tabla de ahorros. */
async function proximoIdVm(estado) {
    const { Saving } = require('../models');
    const filas = await Saving.findAll({ attributes: ['id', 'externalId', 'status'], raw: true });
    return siguienteIdVm(filas, estado);
}

/** Ayudante con base de datos: el ahorro actual del socio (opcionalmente sin contar una fila). */
async function saldoDelSocio(clientId, opciones = {}) {
    const { Saving } = require('../models');
    const filas = await Saving.findAll({
        where: { clientId },
        attributes: ['id', 'amount', 'valorAhorrado'],
        raw: true,
    });
    return saldoAhorro(filas, opciones);
}

/**
 * El año de la CUOTA que manda el formulario «Registrar Nuevo Ahorro» en `year` («Año Pago»).
 * Se escribe a mano porque un socio puede pagar en 2026 la cuota de 2027.
 *   · null  → no vino (API, importaciones): quien llama usa el año de la fecha de pago.
 *   · false → vino pero no es un año entero entre 2000 y 2100: la ruta responde 400.
 *   · n     → el año.
 * Debe aceptar lo mismo que `anioCuotaValido` del cliente (utils/savingsCalculations.js).
 */
function anioCuotaDelCuerpo(body) {
    const v = body ? body.year : undefined;
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const texto = String(v).trim();
    if (!/^\d{4}$/.test(texto)) return false;
    const n = parseInt(texto, 10);
    return n >= 2000 && n <= 2100 ? n : false;
}

module.exports = {
    anioCuotaDelCuerpo,
    normalizarEstado, mismoEstado, ESTADO_DEVOLUCION_ANUAL, esDevolucionAhorrosAnuales,
    ESTADO_SALDO_A_FAVOR, esAbonoSaldoAFavor, esDistribucionDeUtilidades, netoDe, saldoAhorro,
    siguienteIdVm, proximoIdVm, saldoDelSocio,
};
