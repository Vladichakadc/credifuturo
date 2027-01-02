/**
 * El botón «Repartir» del Reparto de Utilidades (pedido de Vladi, 13 dic 2026).
 *
 * Lo que pidió, en sus palabras: «ingresar el valor como un ahorro con lo que le corresponde a cada socio después de
 * descontar lo retenido, y cada vez que se oprima el botón repartir se debe actualizar esta línea ingresada en ahorros,
 * porque hoy se hace una repartición pero como no se ha terminado el año puede que el valor varíe. Esta actualización va
 * siempre hasta el 31 de diciembre a las 00 de cada año; ya después se ingresa una nueva línea en ahorros».
 *
 * Cómo queda:
 *   · Una línea de ahorro por socio y por AÑO DEL REPARTO, con el estado de siempre de las distribuciones
 *     («Distribucion Intereses Ahorros Mensuales», serie DI). El valor es su `utilidad`: lo que le toca después de la
 *     retención, el aporte de todos y su descuento.
 *   · La línea se reconoce por dos marcas propias: `origen = 'Repartir'` y `numeroTransaccion = 'REPARTO-<año>'`.
 *     Mientras el año siga abierto, oprimir otra vez ACTUALIZA esa línea (valor y fecha), no crea otra.
 *   · El año se cierra al TERMINAR el 31 de diciembre (el 1 de enero a las 00:00, hora del fondo). Vladi lo eligió así
 *     el 13 dic 2026: el 31 todavía se puede repartir. Desde ahí la línea queda como está y el botón ya no la
 *     toca. Lo siguiente que se reparta es del año nuevo y entra como una línea nueva.
 *   · La línea de un año NO cuenta como capital en el reparto de ese MISMO año (es su resultado, no su base: si
 *     contara, cada clic movería el reparto que la produjo). Desde el año siguiente sí cuenta, como cualquier
 *     distribución, con la regla de la Junta de siempre (no cuenta si el socio retiró).
 *
 * Puro, sin base de datos: la ruta POST /reparto/repartir (routes/admin.js) carga los datos y aplica el plan.
 * Pruebas en tests/repartir.test.js.
 */

const ESTADO_REPARTO = 'Distribucion Intereses Ahorros Mensuales';
const ORIGEN_REPARTIR = 'Repartir';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** La marca que identifica la línea del reparto de un año. */
const marcaDelAnio = (anio) => `REPARTO-${anio}`;

/** El momento en que el año deja de actualizarse: el 1 de enero siguiente a las 00:00, hora del fondo. */
const fechaDeCierre = (anio) => `${Number(anio) + 1}-01-01`;

/** ¿Se puede todavía actualizar la línea del reparto de `anio`, siendo `hoy` (YYYY-MM-DD, hora del fondo)? */
const anioAbierto = (anio, hoy) => String(hoy) < fechaDeCierre(anio);

/** ¿Es esta fila de ahorros la línea que el botón Repartir dejó para el reparto de `anio`? */
const esLineaDeRepartir = (fila, anio) =>
    String(fila?.origen || '') === ORIGEN_REPARTIR && String(fila?.numeroTransaccion || '') === marcaDelAnio(anio);

/**
 * Qué hacer al oprimir Repartir.
 *
 * @param {object} p
 * @param {number} p.anio        año del reparto
 * @param {string} p.hoy         YYYY-MM-DD en la hora del fondo
 * @param {Array<{id:number, utilidad:number}>} p.filas  el reparto calculado (construirReparto), una fila por socio activo
 * @param {Array<{id:number, clientId:number, amount:number|string, date:string}>} p.existentes  las líneas de ese año ya creadas por el botón
 * @returns {{abierto:boolean, crear:Array, actualizar:Array, sinCambio:Array, sinTocar:Array, total:number}}
 */
function planDeRepartir({ anio, hoy, filas, existentes }) {
    const vacio = { abierto: false, crear: [], actualizar: [], sinCambio: [], sinTocar: [], total: 0 };
    if (!anioAbierto(anio, hoy)) return vacio;

    // Si por cualquier motivo hubiera dos líneas del mismo socio y año, se trabaja sobre la más reciente; la otra se
    // reporta para revisarla a mano en vez de borrarla aquí.
    const porSocio = new Map();
    const duplicadas = [];
    for (const e of [...existentes].sort((a, b) => Number(b.id) - Number(a.id))) {
        if (porSocio.has(e.clientId)) duplicadas.push(e);
        else porSocio.set(e.clientId, e);
    }

    const crear = [];
    const actualizar = [];
    const sinCambio = [];
    let total = 0;
    const vistos = new Set();

    for (const f of filas) {
        const clientId = f.id;
        vistos.add(clientId);
        const monto = Math.max(0, Math.round(Number(f.utilidad) || 0));
        total += monto;
        const linea = porSocio.get(clientId);
        if (!linea) {
            // Sin línea y sin nada que darle: no se crea una línea en cero.
            if (monto > 0) crear.push({ clientId, monto });
            continue;
        }
        const antes = Math.round(Number(linea.amount) || 0);
        // La fecha también se actualiza: la línea dice cuándo fue el último reparto.
        if (antes === monto && String(linea.date) === String(hoy)) sinCambio.push({ id: linea.id, clientId, monto });
        else actualizar.push({ id: linea.id, clientId, antes, monto });
    }

    // Líneas de socios que ya no están en el reparto (ya no están activos): no se tocan.
    const sinTocar = [
        ...[...porSocio.values()].filter((l) => !vistos.has(l.clientId)),
        ...duplicadas,
    ].map((l) => ({ id: l.id, clientId: l.clientId, monto: Math.round(Number(l.amount) || 0) }));

    return { abierto: true, crear, actualizar, sinCambio, sinTocar, total };
}

/** Los campos de la fila de ahorros para la línea de un socio. */
function datosDeLinea({ clientId, monto, anio, hoy, externalId }) {
    const [anioHoy, mesHoy] = String(hoy).split('-').map((x) => parseInt(x, 10));
    return {
        clientId,
        externalId,
        date: hoy,
        year: anioHoy,
        month: MESES[mesHoy - 1],
        monthInt: mesHoy,
        mesAbonado: mesHoy,
        anioAbonado: anio,
        type: 'Mensual',
        status: ESTADO_REPARTO,
        amount: monto,
        valorAhorrado: monto,
        penalizacion: 'NO',
        diasPenalizacion: 0,
        valorAPenalizar: 0,
        itemQuantity: 1,
        banco: 'N/A',
        numeroTransaccion: marcaDelAnio(anio),
        origen: ORIGEN_REPARTIR,
        observaciones: `Utilidades del reparto ${anio}, después de la reserva del fondo. Se actualiza con cada reparto hasta el 31 de diciembre de ${anio}.`,
    };
}

module.exports = {
    ESTADO_REPARTO, ORIGEN_REPARTIR, marcaDelAnio, fechaDeCierre, anioAbierto, esLineaDeRepartir,
    planDeRepartir, datosDeLinea,
};
