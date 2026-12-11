// Las tres tarjetas «Cómo va el año del fondo» de la vista de administración
// del Reparto de Utilidades: comparativo con el año anterior, de dónde sale la
// ganancia y el riesgo que la afecta.
//
// No hay «Proyección al cierre» a propósito: el 8 de diciembre de 2026 el
// gerente quitó el «Estimado al cierre del año» de los paneles, y el 11 pidió
// quitarlo también de aquí. Nada en este módulo debe volver a mostrar un
// estimado del cierre del año.
//
// Ninguna cifra se calcula de nuevo aquí. Todas salen de las fuentes únicas que
// ya usan el Panel Principal y el Panel Ejecutivo —utils/fundProjection.js y
// utils/fondoIndicadores.js— para que la pantalla del reparto no diga un
// comparativo, unas fuentes o una mora distintos de los de esos paneles. Este
// módulo solo elige qué mostrar y lo deja listo para pintar.
//
// Módulo puro (sin React), para poder probarlo desde server/tests como los
// demás utils del cliente.

const num = (x) => Number(x) || 0;

/** Mismos umbrales que el indicador de riesgo del Panel Principal (FinancialChart). */
export const nivelRiesgo = (pct) => (pct <= 3 ? 'bajo' : pct <= 5 ? 'aceptable' : 'atencion');

/**
 * @param {object} ind              Resultado de computeFondoIndicadores.
 * @param {object} stats            Respuesta de GET /admin/dashboard-stats.
 * @returns {object|null} Datos de las tres tarjetas; null si falta `ind` o `stats`.
 */
export function tarjetasDelFondo({ ind, stats }) {
    if (!ind || !stats) return null;
    const p = ind.proyeccion || null;

    // ── 1. Comparativo con el año anterior ────────────────────────────────────
    // Contra el RITMO del año anterior (su total prorrateado al día de hoy),
    // nunca contra sus 12 meses completos: esa es la regla de fondoIndicadores.
    const gananciaPrev = num(ind.gananciaAnioPrev);
    const comparativo = {
        anioPrev: ind.baselineAnio,
        gananciaPrev,
        variacion: ind.crecimientoVsRitmo ?? null,
        diferencia: ind.diferenciaVsRitmo ?? null,
        prematura: !!ind.comparacionPrematura,
        sinDatos: gananciaPrev <= 0,
    };

    // ── 2. De dónde sale la ganancia ──────────────────────────────────────────
    // Las tres fuentes que suman la «Ganancia del fondo» de la cabecera, con la
    // misma prioridad que fundProjection (gananciaRealYtd). Sin el Panel
    // Ejecutivo se usan los totales de dashboard-stats, igual que la cabecera.
    const intereses = p ? num(p.intCobradosAnio) : num(stats.totalInteresesPagados);
    const nu = num(stats.rentabilidadCajaNU);
    const mora = p ? num(p.moraYtdReal) : num(stats.totalPenaltyValue);
    const totalFuentes = intereses + nu + mora;
    const parte = (v) => (totalFuentes > 0 ? v / totalFuentes : 0);
    const fuentes = {
        total: totalFuentes,
        aproximado: !p,
        filas: [
            { clave: 'intereses', etiqueta: 'Intereses de créditos', valor: intereses, parte: parte(intereses) },
            { clave: 'nu', etiqueta: 'Rendimiento cuenta NU', valor: nu, parte: parte(nu) },
            { clave: 'mora', etiqueta: 'Recargos por mora', valor: mora, parte: parte(mora) },
        ],
    };

    // ── 3. Riesgo que afecta la ganancia ──────────────────────────────────────
    // Cuotas de crédito vencidas sin pagar (moraCarteraEP) sobre el capital del
    // fondo: el mismo «índice de riesgo» del Panel Principal.
    const riesgoPct = num(ind.riskIndex);
    const riesgo = {
        cuotasVencidas: num(stats.moraCarteraEP),
        pctCapital: riesgoPct,
        nivel: nivelRiesgo(riesgoPct),
        interesesPorCobrar: p ? num(p.intAgendadosAnio) : null,
        sociosAtrasadosAhorro: num(stats.sociosMoraCount),
    };

    return { comparativo, fuentes, riesgo };
}
