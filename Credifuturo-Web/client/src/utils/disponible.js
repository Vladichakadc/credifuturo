/**
 * «Disponible total» del fondo: la caja más los rendimientos de la cuenta NU, MENOS lo retenido del reparto de
 * utilidades (fondo de reserva, gastos, tributarios…). Pedido de Vladi, 13 dic 2026: «a la tarjeta de disponible
 * total réstale lo del fondo reserva gastos tributarios». Esa plata sigue en la cuenta, pero ya tiene destino, así
 * que no está disponible para prestar ni para devolver ahorros.
 *
 * `retenidoReparto` lo manda GET /admin/dashboard-stats: la misma suma de las tarjetas por destino (todos los años,
 * solo lo vigente). Un solo lugar para la fórmula, porque la tarjeta sale en varias pantallas y antes cada una la
 * sumaba por su cuenta.
 */
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/** Lo retenido del reparto que se descuenta del disponible (nunca negativo). */
export const retenidoReparto = (stats) => Math.max(0, num(stats?.retenidoReparto));

/**
 * Lo que la cuenta NU ha dejado en el fondo (años cerrados + el actual). La ganancia del año vuelve a $0 cada 1 de enero;
 * el dinero no se va, así que el disponible suma esto y no `rentabilidadCajaNU`, que es solo lo ganado este año.
 */
export const nuEnCuenta = (stats) => num(stats?.rendimientoNUEnCuenta ?? stats?.rentabilidadCajaNU);

/** Caja + rendimientos NU − lo retenido del reparto. */
export const disponibleTotal = (stats) =>
    num(stats?.saldoEnBanco) + nuEnCuenta(stats) - retenidoReparto(stats);
