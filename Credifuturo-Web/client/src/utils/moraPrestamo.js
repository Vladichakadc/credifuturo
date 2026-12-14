/**
 * Penalización por mora de las cuotas de préstamo: $1.500 por cada día después de
 * la fecha máxima de pago de la cuota, desde el 1 de enero de 2027.
 *
 * Es la misma regla que server/services/moraPrestamo.js (Vladi, 12 de diciembre
 * de 2026); tests/moraPrestamo.test.js comprueba que los dos lados dan lo mismo.
 * Pagar el mismo día del vencimiento no cuesta nada; solo cuentan los días de
 * atraso desde la vigencia.
 *
 * La penalización no es parte de la cuota: del valor pagado primero se toma la
 * cuota, luego la penalización, y solo lo que sobra es abono a capital.
 */
import { numeroDeDia, VIGENCIA_MORA_1500 } from './moraAhorro.js';

export const RECARGO_DIARIO_PRESTAMO = 1500;
export const VIGENCIA_MORA_PRESTAMO = VIGENCIA_MORA_1500;

/**
 * @param {string} fechaPagoMax vencimiento de la cuota (YYYY-MM-DD)
 * @param {string} fechaPago día del pago (YYYY-MM-DD)
 * @returns {{ dias: number, diasCobrados: number, valor: number }}
 */
export const recargoCuota = (fechaPagoMax, fechaPago) => {
    const vence = numeroDeDia(fechaPagoMax);
    const pago = numeroDeDia(fechaPago);
    if (Number.isNaN(vence) || Number.isNaN(pago) || pago <= vence) return { dias: 0, diasCobrados: 0, valor: 0 };
    const primerDiaCobrable = Math.max(vence + 1, numeroDeDia(VIGENCIA_MORA_PRESTAMO));
    const diasCobrados = Math.max(0, pago - primerDiaCobrable + 1);
    return { dias: pago - vence, diasCobrados, valor: diasCobrados * RECARGO_DIARIO_PRESTAMO };
};

/**
 * Cómo se reparte lo pagado: la cuota primero, luego la penalización, y lo que
 * sobre es excedente (abono a capital o cuotas siguientes).
 */
export const repartirPagoConRecargo = (montoPagado, valorCuota, recargo) => {
    const monto = Math.max(0, Number(montoPagado) || 0);
    const cuota = Math.max(0, Number(valorCuota) || 0);
    const r = Math.max(0, Number(recargo) || 0);
    const recargoCobrado = Math.min(r, Math.max(0, monto - cuota));
    return { pagoCuota: monto - recargoCobrado, recargoCobrado, recargoPendiente: r - recargoCobrado };
};
