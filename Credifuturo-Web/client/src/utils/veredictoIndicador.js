/** Antes de un mes corrido, cualquier ritmo se dispara: no se juzga (la misma regla en todo el panel). */
export const FRACCION_MINIMA = 0.08;

/**
 * Veredicto de un indicador frente al año anterior, el mismo que pinta la tarjeta: contra el ritmo (flujo) o contra
 * el cierre (saldo). Se exporta para que el resumen de «Resultados del año» diga exactamente lo mismo que cada
 * tarjeta, sin repetir la cuenta.
 */
export const calcularVeredicto = ({ totalPrev, actual, fraccionAnio, tipo = 'flujo', masEsMejor = true }) => {
    const prev = Number(totalPrev) || 0;
    const act = Number(actual) || 0;
    const esperadoAhora = (tipo === 'flujo' && prev > 0 && fraccionAnio > 0) ? prev * fraccionAnio : null;
    const prematuro = tipo === 'flujo' && fraccionAnio > 0 && fraccionAnio < FRACCION_MINIMA;
    const ritmoPct = esperadoAhora > 0 && !prematuro ? (act / esperadoAhora) * 100 - 100 : null;
    const saldoPct = (tipo === 'saldo' && prev > 0) ? (act / prev) * 100 - 100 : null;
    const cambio = tipo === 'saldo' ? saldoPct : ritmoPct;
    const bueno = cambio === null ? null : (masEsMejor ? cambio >= 0 : cambio <= 0);
    return { prev, act, esperadoAhora, cambio, bueno, prematuro };
};

