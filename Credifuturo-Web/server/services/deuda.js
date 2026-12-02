/**
 * La deuda de un socio con el fondo: el CAPITAL que todavía debe de sus préstamos vigentes.
 *
 * Había dos cifras con el mismo nombre y ninguna decía lo que prometía:
 *   · la ficha del socio (admin) restaba «todo lo desembolsado alguna vez − todo lo pagado en cuotas».
 *     Mezcla préstamos ya cancelados, resta cuotas que incluyen intereses del capital y usa `monto`, un
 *     campo opcional que no todos los préstamos traen. Resultado: $11.143 de «deuda» en una socia sin
 *     deuda reconocible, y una cifra distinta para cada socio sin que nadie pudiera explicarla.
 *   · el panel del socio sumaba el valor de las cuotas pendientes (capital + intereses futuros), que es
 *     lo que pagaría si llegara hasta el final, no lo que debe hoy.
 *
 * Aquí es una sola definición, y la misma que ya usa el retanqueo y el análisis de capacidad: por cada
 * préstamo vigente, el saldo con que arranca su primera cuota sin pagar (`saldoInicial`). Ese saldo ya
 * descuenta los abonos a capital, porque el motor de abonos reescribe la cadena de saldos.
 *
 * `capitalPendiente` es pura (sin datos) para probarla en `tests/deuda.test.js`.
 */
const ESTADOS_VIGENTES = ['Vigente', 'Activo', 'Desembolsado'];

const esPagada = (c) => String(c.estado ?? '').trim().toLowerCase() === 'pago' || c.esPrepago === true || c.esPrepago === 1;

/** Capital pendiente de UN préstamo a partir de sus cuotas. Sin cuotas devuelve null: no se puede saber. */
const capitalPendiente = (cuotas) => {
    if (!cuotas || !cuotas.length) return null;
    const orden = [...cuotas].sort((a, b) => (Number(a.itemQuantity) || 0) - (Number(b.itemQuantity) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
    const primera = orden.find((c) => !esPagada(c));
    if (!primera) return 0;
    const n = parseFloat(primera.saldoInicial);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Deuda de capital del socio: `{ total, prestamos: [{idVm, saldo, estimado}] }`. Un préstamo vigente sin
 * cuotas cargadas cuenta por lo prestado y se marca `estimado`, para que se vea y no se disfrace de dato.
 */
async function deudaDelSocio(clientId) {
    const { DisbursedLoan, LoanPayment } = require('../models');
    const { Op } = require('sequelize');
    const prestamos = await DisbursedLoan.findAll({ where: { clientId, estado: { [Op.in]: ESTADOS_VIGENTES } } });
    const salida = [];
    for (const p of prestamos) {
        const idVm = String(p.idVm ?? '').trim();
        const cuotas = idVm
            ? (await LoanPayment.findAll({ where: { clientId, idVm }, raw: true })).filter((c) => String(c.idVm ?? '').trim() === idVm)
            : [];
        const saldo = capitalPendiente(cuotas);
        if (saldo === null) salida.push({ idVm, saldo: parseFloat(p.valorPrestado || p.monto || 0), estimado: true });
        else salida.push({ idVm, saldo, estimado: false });
    }
    return { total: salida.reduce((s, x) => s + x.saldo, 0), prestamos: salida };
}

module.exports = { ESTADOS_VIGENTES, capitalPendiente, deudaDelSocio };
