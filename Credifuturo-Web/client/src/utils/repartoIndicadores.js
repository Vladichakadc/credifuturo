// Las tres cifras de la cabecera del Reparto de Utilidades, en un solo sitio.
//
// Antes se calculaban en línea dentro de RepartoUtilidadesPage, y el promedio
// por socio salía de la GANANCIA BRUTA: con una retención o descuentos encima,
// la cabecera decía «promedio $X» y la línea del promedio del gráfico, justo
// debajo, decía otra cifra — la buena, porque el gráfico mide contra lo que de
// verdad se reparte. Dos promedios distintos del mismo reparto en la misma
// pantalla. Aquí se calculan igual que GraficoReparto: lo repartido entre los
// socios que reciben algo.
//
// Módulo puro (sin React), para poder probarlo desde server/tests como los
// demás utils del cliente.

/**
 * @param {object} reparto  Resultado de construirReparto (utils/reparto.js).
 * @returns {object|null}   Cifras de la cabecera; null sin reparto.
 *   - ganancia          lo que ganó el fondo (hecho contable, no se toca)
 *   - repartido         lo que de verdad reciben los socios
 *   - retenido          lo que se queda en el fondo (retención + descuentos)
 *   - rentabilidad      ganancia ÷ capital ponderado; null si no trabajó capital
 *   - rentabilidadSocios repartido ÷ capital ponderado; null si no trabajó capital
 *   - receptores        socios que reciben algo (utilidad > 0)
 *   - sinParte          socios con base de reparto pero que quedan en cero
 *                       (un descuento se llevó toda su parte)
 *   - promedio          repartido ÷ receptores — el mismo de la línea del gráfico
 */
export function indicadoresCabecera(reparto) {
    if (!reparto) return null;
    const filas = reparto.filas || [];
    const capital = Number(reparto.totalCapitalPonderado) || 0;
    const ganancia = Number(reparto.ganancia) || 0;
    const repartido = Number(reparto.totalRepartido) || 0;
    const receptores = filas.filter(f => f.utilidad > 0).length;
    const sinParte = filas.filter(f => f.base > 0 && !(f.utilidad > 0)).length;
    return {
        ganancia,
        repartido,
        retenido: Number(reparto.totalRetenido) || 0,
        rentabilidad: capital > 0 ? ganancia / capital : null,
        rentabilidadSocios: capital > 0 ? repartido / capital : null,
        receptores,
        sinParte,
        promedio: receptores > 0 ? repartido / receptores : 0,
    };
}

/** Porcentaje a la colombiana, con coma decimal; «—» cuando no hay cifra. */
export const pctCo = (x, d = 2) => (x == null || !Number.isFinite(Number(x)))
    ? '—'
    : `${(Number(x) * 100).toFixed(d).replace('.', ',')}%`;
