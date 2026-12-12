/**
 * Plan de pagos de un crédito que el socio está por solicitar.
 *
 * Es la MISMA aritmética con que el servidor arma el cronograma real al
 * desembolsar (routes/admin.js, POST de desembolso) y con que la Junta ve la
 * proyección de una solicitud (services/amortizacion.js → proyectarCronograma):
 *
 *   - Sistema del fondo: abono a capital fijo (monto / cuotas) más interés sobre
 *     el saldo que queda. Por eso la cuota baja cada mes.
 *   - Cada cifra se redondea a dos decimales, igual que en el servidor.
 *   - La última cuota amortiza lo que quede, no una porción teórica: repartir en
 *     partes iguales deja céntimos sueltos y el saldo no cerraría en cero.
 *
 * server/tests/planPagos.test.js compara este plan con proyectarCronograma cuota
 * a cuota: si una de las dos fórmulas cambia sin la otra, la prueba falla.
 *
 * Fechas: el fondo cobra el día del desembolso, con un mínimo del día 10
 * (diaVencimientoDe en routes/admin.js), a partir del mes siguiente, recortado
 * al último día del mes cuando ese día no existe. Como el desembolso real llega
 * después de la aprobación, aquí se toma `desde` (hoy) y las fechas son
 * estimadas.
 */

const num = (v) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};
const redondear = (n) => parseFloat(num(n).toFixed(2));

const aISO = (anio, mesIdx, dia) =>
    `${anio}-${String(mesIdx + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

/** Día de pago del fondo para un desembolso en `fecha`: ese día, nunca antes del 10. */
export const diaDePago = (fecha) => Math.max(10, fecha.getDate());

/** Fecha 'YYYY-MM-DD' de la cuota `k` (1 = la primera) para un desembolso en `desde`. */
export function fechaCuota(desde, k) {
    const total = desde.getMonth() + k;
    const anio = desde.getFullYear() + Math.floor(total / 12);
    const mesIdx = total % 12;
    const ultimoDelMes = new Date(anio, mesIdx + 1, 0).getDate();
    return aISO(anio, mesIdx, Math.min(diaDePago(desde), ultimoDelMes));
}

/**
 * @param {object} p
 * @param {number} p.monto      capital pedido, en pesos
 * @param {number} p.cuotas     número de cuotas mensuales
 * @param {number} p.tasa       tasa mensual en porcentaje (1.4) o en fracción (0.014)
 * @param {Date}   [p.desde]    fecha desde la que se cuentan las cuotas (hoy)
 */
export function planDePagos({ monto, cuotas, tasa, desde = new Date() }) {
    const P = num(monto);
    const n = parseInt(cuotas, 10);
    let i = num(tasa);
    if (i > 1) i = i / 100; // llegó en porcentaje

    if (!(P > 0) || !(n > 0) || i < 0) return null;

    const capitalPorCuota = P / n;
    const filas = [];
    let saldo = P;
    let totalInteres = 0;

    for (let k = 1; k <= n; k++) {
        const interes = redondear(saldo * i);
        const esUltima = k === n;
        const capital = redondear(esUltima ? saldo : capitalPorCuota);
        const saldoFinal = esUltima ? 0 : redondear(saldo - capital);
        filas.push({
            n: k,
            fecha: fechaCuota(desde, k),
            saldoInicial: redondear(saldo),
            capital,
            interes,
            cuota: redondear(capital + interes),
            saldoFinal,
        });
        totalInteres = redondear(totalInteres + interes);
        saldo = saldoFinal;
    }

    const primera = filas[0];
    const ultima = filas[filas.length - 1];
    const totalAPagar = redondear(P + totalInteres);

    return {
        monto: P,
        cuotas: n,
        tasaMensual: i,
        filas,
        totalCapital: P,
        totalInteres,
        totalAPagar,
        primeraCuota: primera.cuota,
        ultimaCuota: ultima.cuota,
        // Cuánto baja la cuota de un mes al siguiente: el interés del abono fijo.
        bajaMensual: n > 1 ? redondear(capitalPorCuota * i) : 0,
        // Lo que cuesta el crédito por cada $100 prestados.
        interesPor100: (totalInteres / P) * 100,
        fechaPrimera: primera.fecha,
        fechaUltima: ultima.fecha,
    };
}
