// El detalle de las tarjetas de la cabecera del Reparto de Utilidades (pedido de Vladi, 15 dic 2026: «mejorar las
// tarjetas gráficas para volverlas interactivas, dinámicas, e incluye los indicadores que consideres relevantes»).
//
// Cada tarjeta se puede abrir y muestra un desglose. Las cifras grandes siguen saliendo de indicadoresCabecera
// (utils/repartoIndicadores.js); aquí solo se calcula lo que la tarjeta abierta enseña. Ninguna función toca el
// cálculo del reparto: reciben las filas que construirReparto ya calculó (las que dejan ver los filtros) y las suman.
//
// Lo que NO está aquí, a propósito, porque ya lo cuenta «Lectura del reparto» (repartoAnalitica.js) y repetirlo sería
// decir lo mismo dos veces: la concentración, la mediana y el rango de rentabilidades, los tramos por lo que reciben,
// el capital por mes y la permanencia del saldo. Tampoco el capital ponderado: es el denominador de la rentabilidad.
//
// Módulo puro (sin React), para probarlo desde server/tests como los demás utils del cliente.

import { SITUACIONES, TIEMPOS } from './repartoFiltros.js';

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const suma = (filas, campo) => filas.reduce((s, f) => s + n(f[campo]), 0);

/**
 * A dónde va la ganancia: lo que llega a los socios y lo que se queda en el fondo, por cada camino.
 * Sin filtros, es la conciliación del acta (ganancia = repartido + retención + aportes + descuentos propios).
 * Con filtros, es la de los socios que se ven: su parte de la ganancia (participación × ganancia) y su parte de la
 * retención general en la misma proporción; lo que el redondeo deje va a la retención para que la suma cuadre.
 *
 * @returns {{ ganancia, tramos: [{ clave, etiqueta, monto, parte }] }}
 */
export function destinoGanancia(filas = [], reparto = null, { hayFiltro = false } = {}) {
    if (!reparto) return { ganancia: 0, tramos: [] };
    const ganancia = hayFiltro
        ? Math.round(suma(filas, 'participacion') * n(reparto.ganancia))
        : n(reparto.ganancia);
    const repartido = suma(filas, 'utilidad');
    // El aporte general y el descuento propio se topan juntos en la parte del socio (construirReparto): se cuenta
    // primero el aporte y lo que sobra del tope es el descuento propio, así nunca se cuenta dos veces.
    const aportes = filas.reduce((s, f) => s + Math.min(n(f.aporteGeneral), n(f.descuento)), 0);
    const propios = filas.reduce((s, f) => s + Math.max(0, n(f.descuento) - Math.min(n(f.aporteGeneral), n(f.descuento))), 0);
    const retencion = Math.max(0, ganancia - repartido - aportes - propios);
    const tramo = (clave, etiqueta, monto) => ({ clave, etiqueta, monto, parte: ganancia > 0 ? monto / ganancia : 0 });
    return {
        ganancia,
        tramos: [
            tramo('repartido', 'Llega a los socios', repartido),
            tramo('retencion', 'Reserva del fondo', retencion),
            tramo('aportes', 'Reserva del fondo, por socio', aportes),
            tramo('propios', 'Descuentos a socios', propios),
        ].filter((t) => t.clave === 'repartido' || t.monto > 0),
    };
}

/**
 * Lo que recibe cada grupo según cuánto tiempo trabajó su ahorro (los mismos grupos del filtro «Tiempo del ahorro»).
 * `rinde` es lo que recibió el grupo por cada peso que tuvo ahorrado (utilidad ÷ capital base): muestra en una línea
 * por qué dos socios con el mismo saldo no reciben lo mismo. `parte` es su porción de lo repartido entre los que se ven.
 */
export function porTiempo(filas = []) {
    const total = suma(filas, 'utilidad');
    return TIEMPOS.map((t) => {
        const grupo = filas.filter(t.prueba);
        const recibe = suma(grupo, 'utilidad');
        const capital = suma(grupo, 'capitalBase');
        return {
            value: t.value,
            etiqueta: t.label,
            socios: grupo.length,
            recibe,
            parte: total > 0 ? recibe / total : 0,
            rinde: capital > 0 ? recibe / capital : null,
        };
    });
}

/** Cuántos socios hay en cada situación (los mismos grupos del filtro «Situación»). Un socio puede estar en varias. */
export function porSituacion(filas = []) {
    return SITUACIONES.map((s) => ({ value: s.value, etiqueta: s.label, socios: filas.filter(s.prueba).length }));
}

/**
 * Lo que le llega a un socio por cada $1.000.000 que tuvo trabajando TODO el año: la rentabilidad para los socios
 * traducida a pesos, que se entiende sin saber qué es un capital ponderado. null si no trabajó capital.
 */
export const porMillon = (rentabilidadSocios) =>
    rentabilidadSocios == null || !Number.isFinite(Number(rentabilidadSocios)) ? null : Math.round(Number(rentabilidadSocios) * 1_000_000);

/**
 * Cuántos socios rindieron por encima y por debajo de lo que rindió el fondo para los socios, midiendo a cada uno
 * sobre el capital que de verdad trabajó (utilidad ÷ capital ponderado). Con un reparto proporcional todos deberían
 * quedar cerca: los que quedan lejos son los que tienen premio por permanencia (arriba) o descuentos (abajo).
 */
export function frenteAlFondo(filas = [], rentabilidadSocios = null) {
    if (rentabilidadSocios == null) return { arriba: 0, igual: 0, abajo: 0 };
    let arriba = 0, igual = 0, abajo = 0;
    for (const f of filas) {
        const cap = n(f.capitalPonderado);
        if (!(cap > 0)) continue;
        const r = n(f.utilidad) / cap;
        // Medio punto básico de tolerancia: el reparto se redondea a pesos enteros.
        if (Math.abs(r - rentabilidadSocios) <= 0.00005) igual += 1;
        else if (r > rentabilidadSocios) arriba += 1;
        else abajo += 1;
    }
    return { arriba, igual, abajo };
}
