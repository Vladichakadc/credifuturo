import { pesos } from './pesos.js';
/**
 * «Valor de la cuota»: lo que el cronograma le pide a una cuota frente a lo que
 * alguien escribió en el formulario.
 *
 * El caso que lo motivó (SOL26, 11 dic 2026): un socio pagó $160.000 sobre una
 * cuota que el cronograma valoraba en $156.571, y quien registraba el pago escribió
 * esos $160.000 también en «Valor de la cuota». Con valor y pago iguales el sistema
 * no ve ningún excedente: el abono de $3.429 desaparecía, el saldo final que el
 * formulario calculó con el pago ya no empalmaba con la cuota siguiente y el
 * préstamo entero quedó sin recalcular — también el pago de las dos últimas cuotas
 * que llegó después.
 *
 * Lo que el cronograma le pide a una cuota no se discute ni se escribe: sale de los
 * saldos con que arranca ella y la siguiente, más su interés. Es el mismo cálculo
 * que usa el servidor (`valorSegunCronograma` en el hallazgo de
 * services/amortizacion.js).
 *
 * Funciones puras, sin React: se prueban aparte (tests/valorCuota.test.js).
 */

const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};

const moneda = (n) => pesos(num(n));

/** Una cuota que sobró tras un abono grande: sin saldo ni valor, ya no forma parte del cronograma. */
const esCuotaCancelada = (c) => Boolean(c.esPrepago) && num(c.valorCuotaVariable) === 0;

/**
 * Lo que el cronograma le pide a la cuota `cuotaId`: saldo con que arranca, menos el
 * saldo con que arranca la siguiente, más su interés. `null` si es la última (no hay
 * siguiente que mida su amortización) o si faltan las cuotas del préstamo.
 */
export function valorSegunCronograma(cuotasDelPrestamo, cuotaId) {
    if (!Array.isArray(cuotasDelPrestamo) || cuotasDelPrestamo.length === 0) return null;
    const vivas = cuotasDelPrestamo
        .filter((c) => !esCuotaCancelada(c))
        .sort((a, b) => num(a.itemQuantity) - num(b.itemQuantity));
    const i = vivas.findIndex((c) => c.id === cuotaId);
    if (i < 0 || i === vivas.length - 1) return null;
    const actual = vivas[i];
    const siguiente = vivas[i + 1];
    const valor = num(actual.saldoInicial) - num(siguiente.saldoInicial) + num(actual.valorInteresesAmortizados);
    return valor > 0 ? Math.round(valor * 100) / 100 : null;
}

/**
 * ¿Hay que avisarle a quien edita que el valor que escribió esconde un pago de más?
 *
 * Solo cuando CAMBIÓ el valor de la cuota respecto al guardado: una cuota que ya traía
 * un valor raro de una carga histórica no dispara el aviso cada vez que se abre, solo
 * cuando alguien lo toca. Y solo cuando el pago supera lo que el cronograma pide, que es
 * el caso en que escribir el pago como valor hace desaparecer un abono.
 *
 * Devuelve `null` o `{ valorCronograma, pagado, sobra, texto }`.
 */
export function avisoValorEscrito({ cuotasDelPrestamo, cuotaId, valorGuardado, valorEscrito, pagado }) {
    const escrito = num(valorEscrito);
    const guardado = num(valorGuardado);
    const pago = num(pagado);
    if (!(pago > 0) || !(escrito > 0)) return null;
    if (Math.abs(escrito - guardado) <= 1) return null;            // no lo tocó

    const cronograma = valorSegunCronograma(cuotasDelPrestamo, cuotaId);
    if (cronograma === null) return null;
    if (Math.abs(escrito - cronograma) <= 1) return null;          // coincide con el cronograma: está bien
    const sobra = Math.round((pago - cronograma) * 100) / 100;
    if (!(sobra > 1)) return null;                                  // no esconde ningún pago de más

    return {
        valorCronograma: cronograma,
        pagado: pago,
        sobra,
        texto: `El cronograma le pide ${moneda(cronograma)} a esta cuota y escribiste ${moneda(escrito)}. `
            + `Si el socio pagó ${moneda(pago)}, deja el valor en ${moneda(cronograma)} y anota ${moneda(pago)} en «Cuánto pagó»: `
            + `los ${moneda(sobra)} de más se abonan a capital. Con el valor igual al pago ese abono desaparece y el préstamo queda sin poder recalcularse.`,
    };
}
