/**
 * Recargo por mora en las cuotas de préstamo: $1.500 por cada día de atraso.
 *
 * Lo aprobó el Tercer informe 2026 junto con la mora del ahorro, y Vladi fijó la
 * regla el 12 de diciembre de 2026: en préstamos corre «un día después de la
 * fecha máxima de pago de cada cuota». Pagar el mismo día del vencimiento no
 * cuesta nada; pagar el día siguiente es 1 día.
 *
 * Antes no existía ningún recargo en préstamos, así que solo cuentan los días de
 * atraso desde VIGENCIA_MORA_1500 (la misma fecha que la mora del ahorro): un
 * atraso que ya venía de antes no se cobra hacia atrás.
 *
 * El recargo NO es parte de la cuota. Si se sumara a `valorCuotaPago`, el motor
 * de abonos (services/abonoCapital.js) lo vería como dinero de más y lo abonaría
 * a capital. Por eso vive en su propia tabla (models/RecargoMoraCuota.js) y, de
 * lo que el socio pagó, primero se toma la cuota y lo que sobra paga el recargo
 * antes de que el motor lo vea: ver `repartirPagoConRecargo`.
 */
const { numeroDeDia, VIGENCIA_MORA_1500 } = require('./moraAhorro');

const RECARGO_DIARIO_PRESTAMO = 1500;

/** Días de atraso de una cuota pagada en `fechaPago` (0 si se pagó a tiempo). */
const diasAtrasoCuota = (fechaPagoMax, fechaPago) => {
    const vence = numeroDeDia(fechaPagoMax);
    const pago = numeroDeDia(fechaPago);
    if (Number.isNaN(vence) || Number.isNaN(pago)) return 0;
    return Math.max(0, pago - vence);
};

/**
 * Recargo de una cuota que vence en `fechaPagoMax` y se paga en `fechaPago`.
 * @returns {{ dias: number, diasCobrados: number, valor: number }}
 *   dias: todo el atraso; diasCobrados: los que caen desde la vigencia.
 */
const recargoCuota = (fechaPagoMax, fechaPago) => {
    const dias = diasAtrasoCuota(fechaPagoMax, fechaPago);
    if (dias === 0) return { dias: 0, diasCobrados: 0, valor: 0 };
    const pago = numeroDeDia(fechaPago);
    const primerDiaCobrable = Math.max(numeroDeDia(fechaPagoMax) + 1, numeroDeDia(VIGENCIA_MORA_1500));
    const diasCobrados = Math.max(0, pago - primerDiaCobrable + 1);
    return { dias, diasCobrados, valor: diasCobrados * RECARGO_DIARIO_PRESTAMO };
};

/**
 * Reparte lo que el socio pagó entre la cuota y el recargo. La cuota va primero
 * (un pago corto sigue siendo un pago corto de la cuota); lo que sobra paga el
 * recargo, y solo lo que sobra después de eso es excedente para el motor de abonos.
 * @returns {{ pagoCuota: number, recargoCobrado: number, recargoPendiente: number }}
 */
const repartirPagoConRecargo = (montoPagado, valorCuota, recargo) => {
    const monto = Math.max(0, Number(montoPagado) || 0);
    const cuota = Math.max(0, Number(valorCuota) || 0);
    const r = Math.max(0, Number(recargo) || 0);
    const recargoCobrado = Math.min(r, Math.max(0, monto - cuota));
    return {
        pagoCuota: monto - recargoCobrado,
        recargoCobrado,
        recargoPendiente: r - recargoCobrado,
    };
};

module.exports = {
    RECARGO_DIARIO_PRESTAMO,
    VIGENCIA_MORA_1500,
    diasAtrasoCuota,
    recargoCuota,
    repartirPagoConRecargo,
};
