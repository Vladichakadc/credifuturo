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
import { pesos } from './pesos.js';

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

/** Lo que NU rindió en años ya cerrados y sigue en la cuenta (no es ganancia del año en curso). */
export const nuDeAniosCerrados = (stats) => Math.max(0, nuEnCuenta(stats) - num(stats?.rentabilidadCajaNU));

/**
 * De qué se compone el disponible, en palabras. Lo de NU va separado por año: decir «rendimiento NU $2.049.026» a secas en
 * enero de 2027 se leía como ganado en 2027, y era de 2026 (Vladi, 2 ene 2027).
 * `anio` = año en curso. La caja se lleva desde 2026, así que lo anterior es «2026» o «2026 a <año pasado>».
 */
export const notaDisponible = (stats, anio) => {
    const cerrado = nuDeAniosCerrados(stats);
    const deCuando = anio - 1 > 2026 ? `2026 a ${anio - 1}` : '2026';
    const ret = retenidoReparto(stats);
    return `Caja ${pesos(num(stats?.saldoEnBanco))}`
        + (cerrado > 0 ? ` + NU de ${deCuando}, que sigue en la cuenta, ${pesos(cerrado)}` : '')
        + ` + NU de ${anio} ${pesos(num(stats?.rentabilidadCajaNU))}`
        + (ret > 0 ? ` − retenido del reparto ${pesos(ret)}` : '');
};
