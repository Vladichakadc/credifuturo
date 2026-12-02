/**
 * La deuda de un socio con el fondo: lo que todavía le falta pagar de sus préstamos vigentes, con sus dos
 * partes a la vista — el CAPITAL que debe hoy y los INTERESES de las cuotas que faltan. La cifra que se
 * muestra es la suma (decisión del gerente, 2 dic 2026: la tarjeta de cada socio lleva la deuda pendiente
 * incluyendo intereses); el capital va aparte, porque es lo que se debe de verdad si se cancela hoy.
 *
 * Había dos cifras con el mismo nombre y ninguna decía lo que prometía:
 *   · la ficha del socio (admin) restaba «todo lo desembolsado alguna vez − todo lo pagado en cuotas».
 *     Mezcla préstamos ya cancelados, resta cuotas que incluyen intereses del capital y usa `monto`, un
 *     campo opcional que no todos los préstamos traen. Resultado: $11.143 de «deuda» en una socia sin
 *     deuda reconocible, y una cifra distinta para cada socio sin que nadie pudiera explicarla.
 *   · el panel del socio sumaba el valor de las cuotas pendientes (capital + intereses futuros), que es
 *     lo que pagaría si llegara hasta el final, no lo que debe hoy.
 *
 * Aquí es una sola definición para las dos rutas. Capital: el saldo con que arranca la primera cuota sin
 * pagar (`saldoInicial`), la misma que usa el retanqueo y el análisis de capacidad; ya descuenta los abonos a
 * capital porque el motor de abonos reescribe la cadena de saldos. Intereses: los de las cuotas sin pagar
 * (`valorInteresesAmortizados`). Lo ya abonado a una cuota que sigue pendiente se resta, porque ese dinero
 * el fondo ya lo tiene (la misma regla que el retanqueo).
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

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/**
 * Lo que falta de UN préstamo: `{capital, intereses, abonado, total}`. `total` = capital + intereses de las
 * cuotas sin pagar − lo ya abonado a ellas, sin bajar de cero. Sin cuotas devuelve null.
 */
const pendienteDePrestamo = (cuotas) => {
    const capital = capitalPendiente(cuotas);
    if (capital === null) return null;
    const sinPagar = cuotas.filter((c) => !esPagada(c));
    const intereses = sinPagar.reduce((t, c) => t + Math.max(0, num(c.valorInteresesAmortizados)), 0);
    const abonado = sinPagar.reduce((t, c) => t + Math.max(0, num(c.valorCuotaPago)), 0);
    return { capital, intereses, abonado, total: Math.max(0, capital + intereses - abonado) };
};

/**
 * Deuda del socio: `{ total, prestamos: [{idVm, saldo, estimado}] }`. Un préstamo vigente sin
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
        const d = pendienteDePrestamo(cuotas);
        if (d === null) {
            const capital = parseFloat(p.valorPrestado || p.monto || 0);
            salida.push({ idVm, capital, intereses: 0, abonado: 0, total: capital, estimado: true });
        } else salida.push({ idVm, ...d, estimado: false });
    }
    const suma = (k) => salida.reduce((t, x) => t + x[k], 0);
    return { total: suma('total'), capital: suma('capital'), intereses: suma('intereses'), prestamos: salida };
}

module.exports = { ESTADOS_VIGENTES, capitalPendiente, pendienteDePrestamo, deudaDelSocio };
