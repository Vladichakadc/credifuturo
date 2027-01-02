/**
 * En qué año cuenta el recargo por mora de un ahorro: el año en que se COBRÓ (Vladi, 2 ene 2027).
 *
 * La cuota de diciembre de 2026 pagada el 2 de enero de 2027 (AM583) se guarda con año 2026, que es el de la cuota, y su
 * recargo de $4.000 no entraba en la ganancia de 2027 ni podía entrar en la de 2026, que ya se repartió. Ahora el recargo
 * va al año de la fecha de pago, igual que el de las cuotas de préstamo. El ahorro sigue contando en el año de la cuota.
 *
 * Rige para lo cobrado desde VIGENCIA: lo anterior conserva su año, para no mover ganancias ya repartidas. El «Descuento
 * Total Anual Penalizacion» tampoco cambia: lleva su valor en `amount` (valorAPenalizar = 0) y es del año que acredita.
 */
const { Op } = require('sequelize');

const VIGENCIA = '2027-01-01';
const ANIO_VIGENCIA = Number(VIGENCIA.slice(0, 4));

/** Condición de Sequelize: filas de Saving cuyo recargo (y sus días) cuentan en `anio`. */
function recargoDelAnio(anio) {
    const y = Number(anio);
    const sinRecargo = { valorAPenalizar: { [Op.or]: [null, 0] } };
    const porFecha = y >= ANIO_VIGENCIA
        ? { date: { [Op.between]: [`${y}-01-01`, `${y}-12-31`] } }
        : { year: y, date: { [Op.or]: [null, { [Op.lt]: VIGENCIA }] } };
    return { [Op.or]: [{ valorAPenalizar: { [Op.gt]: 0 }, ...porFecha }, { year: y, ...sinRecargo }] };
}

// Lo mismo para las consultas en SQL que agrupan por período acreditado.
const COBRADO_EN_VIGENCIA = `(valorAPenalizar > 0 AND date >= '${VIGENCIA}')`;
const SQL_ANIO_RECARGO = `CAST(CASE WHEN ${COBRADO_EN_VIGENCIA} THEN strftime('%Y', date) ELSE anioAbonado END AS INTEGER)`;
const SQL_MES_RECARGO = `CAST(CASE WHEN ${COBRADO_EN_VIGENCIA} THEN strftime('%m', date) ELSE COALESCE(NULLIF(mesAbonado, ''), monthInt) END AS INTEGER)`;

module.exports = { recargoDelAnio, SQL_ANIO_RECARGO, SQL_MES_RECARGO, VIGENCIA };
