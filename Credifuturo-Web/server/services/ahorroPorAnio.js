/**
 * «Ahorro por año»: lo que los socios CONSIGNARON en cada año, no acumulado.
 *
 * Había dos cuentas con el mismo nombre. El Panel Principal usaba el criterio de la Matriz de Ahorros (neto
 * acreditado, por período acreditado, sin devoluciones ni distribuciones) y sumaba los aportes iniciales; el
 * Panel Ejecutivo sumaba `amount` con los movimientos negativos dentro, así que cualquier devolución —la
 * «Devolución Ahorros Anuales» incluida— le restaba ahorro a un año en el que el socio sí ahorró, y no incluía
 * los aportes. Resultado en una base de prueba: 15.000 contra 11.000 antes de la devolución, y 15.000 contra
 * 8.500 después. Una cifra, una definición: esta, que usan las dos pantallas.
 *
 *   · Es lo consignado: el dinero que SALE del ahorro (devolución, descuento) no se resta aquí, porque no
 *     cambia lo que se ahorró ese año; se ve en el patrimonio, no en lo ahorrado.
 *   · Se toma el neto acreditado (`valorAhorrado`) y, si falta, el bruto (`amount`) — el mismo criterio del
 *     Ranking y de la Matriz.
 *   · Se agrupa por el período acreditado (`anioAbonado`), con `year` como respaldo (los aportes iniciales).
 *   · Incluye a todos los socios, activos o no: lo que ahorró en su momento quien después se retiró sigue
 *     siendo ahorro que el fondo recibió ese año.
 *
 * La parte de cuenta es pura (`ahorroPorAnioDeFilas`) para probarla sin base de datos.
 */
const { normalizarEstado } = require('./ahorros');

/** Un movimiento lo mueve el fondo, no el socio: devolución, distribución, descuento, penalización anual. */
const esConceptoAhorro = (status) => {
    const e = normalizarEstado(status);
    return e.includes('evoluc') || e.includes('istribuc') || e.includes('escuent') || e.includes('enaliz');
};

/** `filas`: `{year, anioAbonado, type, status, amount, valorAhorrado}`. Devuelve `[{anio, mensual, aportes, total}]` por año. */
const ahorroPorAnioDeFilas = (filas) => {
    const porAnio = {};
    for (const r of filas) {
        const bruto = parseFloat(r.amount) || 0;
        if (bruto <= 0) continue;                       // un negativo lo mueve el fondo, no es ahorro
        if (esConceptoAhorro(r.status)) continue;
        const y = Number(r.anioAbonado || r.year || 0);
        if (!y) continue;
        if (!porAnio[y]) porAnio[y] = { anio: y, mensual: 0, aportes: 0, total: 0 };
        const neto = parseFloat(r.valorAhorrado) > 0 ? parseFloat(r.valorAhorrado) : bruto;
        const val = Math.round(neto);
        if (r.type === 'Aporte Inicial') porAnio[y].aportes += val; else porAnio[y].mensual += val;
        porAnio[y].total += val;
    }
    return Object.values(porAnio).sort((a, b) => a.anio - b.anio);
};

/** Lee los movimientos y devuelve la serie. */
async function ahorroPorAnioDelFondo() {
    const { Saving } = require('../models');
    const filas = await Saving.findAll({
        attributes: ['year', 'anioAbonado', 'type', 'status', 'amount', 'valorAhorrado'],
        raw: true,
    });
    return ahorroPorAnioDeFilas(filas);
}

module.exports = { esConceptoAhorro, ahorroPorAnioDeFilas, ahorroPorAnioDelFondo };
