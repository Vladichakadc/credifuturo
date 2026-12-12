/**
 * Valor de la mora del ahorro mensual: cuánto se cobra por los días de atraso.
 *
 * El Tercer informe 2026 aprobó subir la penalización de $1.000 a $1.500 por día
 * (votación: $1.500 con 10 votos, $2.000 con 6). El cambio rige solo hacia
 * adelante: cada día de atraso se cobra con la tarifa vigente ESE día. Vladi lo
 * fijó el 12 de diciembre de 2026: «a partir del día 11 la penalización sube a
 * $1.500 diarios», así que la mora de diciembre (que corre desde el día 11, como
 * siempre) ya se cobra entera a $1.500. Un ahorro de un mes anterior que siga sin
 * pagar paga a $1.000 los días anteriores al 11 de diciembre y a $1.500 los demás.
 *
 * Los días de atraso son los últimos `dias` días que terminan en la fecha de pago
 * (el día de pago cuenta, como siempre: pagar el 11 es 1 día). Así no hace falta
 * saber desde dónde se contaron, y cada cálculo que ya existía conserva su conteo.
 *
 * El cliente tiene la misma regla en client/src/utils/moraAhorro.js;
 * tests/moraAhorro.test.js comprueba que los dos lados dan lo mismo.
 */
const MORA_DIARIA_ANTERIOR = 1000;
const MORA_DIARIA = 1500;
const VIGENCIA_MORA_1500 = '2026-12-11';

const MS_DIA = 24 * 60 * 60 * 1000;

// Número de día del calendario, sin zona horaria. Un Date se lee por sus
// componentes locales (así los construyen los cálculos de mora); un texto
// 'YYYY-MM-DD' se lee tal cual.
const numeroDeDia = (fecha) => {
    if (fecha instanceof Date) {
        return Math.floor(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / MS_DIA);
    }
    const [y, m, d] = String(fecha || '').slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return NaN;
    return Math.floor(Date.UTC(y, m - 1, d) / MS_DIA);
};

/**
 * @param {number} dias días de atraso
 * @param {Date|string} fechaPago último día de atraso (la fecha del pago)
 * @returns {number} pesos a cobrar
 */
const valorMoraAhorro = (dias, fechaPago) => {
    const n = Math.max(0, Math.floor(Number(dias) || 0));
    if (n === 0) return 0;
    const fin = numeroDeDia(fechaPago);
    if (Number.isNaN(fin)) return n * MORA_DIARIA;
    // Días del tramo [fin-n+1, fin] que caen en la vigencia nueva.
    const nuevos = Math.min(n, Math.max(0, fin - numeroDeDia(VIGENCIA_MORA_1500) + 1));
    return nuevos * MORA_DIARIA + (n - nuevos) * MORA_DIARIA_ANTERIOR;
};

module.exports = { valorMoraAhorro, numeroDeDia, MORA_DIARIA, MORA_DIARIA_ANTERIOR, VIGENCIA_MORA_1500 };
