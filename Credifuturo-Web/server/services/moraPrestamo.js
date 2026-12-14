/**
 * Recargo por mora en las cuotas de préstamo: $1.500 por cada día de atraso.
 *
 * Lo aprobó el Tercer informe 2026 junto con la mora del ahorro, y Vladi fijó la
 * regla el 12 de diciembre de 2026: en préstamos corre «un día después de la
 * fecha máxima de pago de cada cuota». Pagar el mismo día del vencimiento no
 * cuesta nada; pagar el día siguiente es 1 día.
 *
 * Rige desde el 1 de enero de 2027 (Vladi, 12 de diciembre de 2026: «Estos
 * cambios aplican desde el 1 de enero del 2027»), la misma fecha que la mora de
 * $1.500 del ahorro (VIGENCIA_MORA_1500). Antes no existía ningún recargo en
 * préstamos, así que solo cuentan los días de atraso desde esa fecha: una cuota
 * que vence el 31 de diciembre de 2026 y se paga el 3 de enero de 2027 paga 3
 * días ($4.500); un atraso que cae todo en 2026 no paga nada.
 *
 * El recargo NO es parte de la cuota. Si se sumara a `valorCuotaPago`, el motor
 * de abonos (services/abonoCapital.js) lo vería como dinero de más y lo abonaría
 * a capital. Por eso vive en su propia tabla (models/RecargoMoraCuota.js) y, de
 * lo que el socio pagó, primero se toma la cuota y lo que sobra paga el recargo
 * antes de que el motor lo vea: ver `repartirPagoConRecargo`.
 */
const { numeroDeDia, VIGENCIA_MORA_1500 } = require('./moraAhorro');

const RECARGO_DIARIO_PRESTAMO = 1500;

/** Primer día que se cobra. */
const VIGENCIA_MORA_PRESTAMO = VIGENCIA_MORA_1500;
// Se lee al calcular, no al cargar el módulo: el banco HTTP
// (pruebas_mora_prestamos.js) la corre hacia atrás, porque antes del 1 de enero
// de 2027 ninguna fecha de pago de hoy puede caer en la vigencia.
const vigencia = () => module.exports.VIGENCIA_MORA_PRESTAMO;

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
    const primerDiaCobrable = Math.max(numeroDeDia(fechaPagoMax) + 1, numeroDeDia(vigencia()));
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
    VIGENCIA_MORA_PRESTAMO,
    diasAtrasoCuota,
    recargoCuota,
    repartirPagoConRecargo,
};
