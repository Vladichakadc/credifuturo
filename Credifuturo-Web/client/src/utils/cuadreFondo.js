// «Dónde está el dinero del fondo» frente a «Patrimonio de socios» (Vladi, 2 ene 2027: «hay diferencias»).
//
// Son dos lados de la misma cuenta. De un lado, DÓNDE ESTÁ el dinero: caja + cuenta NU + capital prestado. Del otro, DE QUIÉN
// ES: casi todo es ahorro de los socios; el resto es plata del fondo (lo retenido del reparto y la ganancia que aún no se ha
// repartido). La diferencia nunca es un faltante por sí sola: aquí se dice con nombre, y lo que no se pueda explicar sale
// como «Por aclarar» en vez de esconderse.
//
// Los recargos por mora del ahorro van restando: el socio los pagó dentro de su consignación, así que su ahorro bruto ya los
// trae, y a la vez son ganancia del fondo. Sin restarlos se contarían dos veces.
import { nuEnCuenta, retenidoReparto } from './disponible.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** @returns {null|{caja,nu,prestado,total,patrimonio,diferencia,filas:Array<{clave,etiqueta,valor}>,porAclarar:number}} */
export function cuadreFondo(stats, capitalPrestado) {
    const caja = num(stats?.saldoEnBanco);
    const nu = nuEnCuenta(stats);
    const prestado = num(capitalPrestado);
    const total = Math.round(caja + nu + prestado);
    const patrimonio = Math.round(num(stats?.totalAhorradoGeneral));
    const c = stats?.cuadre;
    if (!c) return null;
    const retenido = retenidoReparto(stats);
    const recargosAhorro = num(c.recargosAhorro);
    const sinRepartir = num(c.intereses) + num(c.recargosCuota) + recargosAhorro + nu - num(c.repartido) - retenido;
    const filas = [
        { clave: 'retenido', etiqueta: 'Retenido del reparto', valor: Math.round(retenido) },
        { clave: 'sinRepartir', etiqueta: 'Ganancia que aún no se reparte', valor: Math.round(sinRepartir) },
        { clave: 'recargos', etiqueta: 'Recargos por mora que ya están dentro del ahorro', valor: -Math.round(recargosAhorro) },
        // Entró una vez, como cuota pagada de más, y la caja la suma otra vez al pasarla al ahorro del socio.
        { clave: 'saldosAFavor', etiqueta: 'Saldos a favor pasados al ahorro (la caja los cuenta dos veces)', valor: Math.round(num(c.saldosAFavor)) },
    ].filter((f) => f.valor !== 0);
    const diferencia = total - patrimonio;
    const resto = diferencia - filas.reduce((t, f) => t + f.valor, 0);
    const porAclarar = Math.abs(resto) <= 5 ? 0 : resto; // hasta $5 es redondeo de cuotas con centavos
    return { caja, nu, prestado, total, patrimonio, diferencia, filas, porAclarar };
}
