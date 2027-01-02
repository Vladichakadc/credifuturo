// «Tus ganancias del fondo año a año» (pedido de Vladi, 13 dic 2026): la gráfica de ganancias año a año pasa de
// Nuestro Fondo a Mi Panel, porque «solo debe mostrar lo que le corresponde a cada socio». Sin React, para probarlo sin
// navegador (server/tests/misGananciasAnuales.test.js).
//
// Cada barra es lo de ESTE socio en un año:
//   · Años con una distribución acreditada («Distribucion Intereses Ahorros Mensuales» en sus ahorros, la misma cifra
//     de «Intereses recibidos» en Mi cuenta): lo que el fondo le devolvió ese año. Es la cifra real.
//   · Año en curso sin distribución todavía: su parte ESTIMADA del reparto (`GET /admin/my/utilidades`, la misma cifra
//     de «Tu parte de las utilidades»). Se dibuja clara y se dice que es estimada. En cuanto se acredita la
//     distribución del año, la cifra real reemplaza a la estimada.
//
// Cada barra se parte en las tres fuentes de la ganancia del fondo (intereses de préstamos, rendimiento NU y recargos
// por mora) EN LA MISMA PROPORCIÓN en que el fondo ganó ese año: el reparto entrega un solo valor, así que el desglose
// dice de dónde vino la ganancia, no un pago aparte por fuente. Un año sin esa mezcla queda en un solo tramo.
//
// Un año ESTIMADO no lleva variación: aún no cierra, y comparar dos días de enero con doce meses decía «−98,8 %».

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

export const FUENTES_GANANCIA = [
    { clave: 'intereses', etiqueta: 'Intereses de préstamos' },
    { clave: 'nu', etiqueta: 'Rendimiento cuenta NU' },
    { clave: 'mora', etiqueta: 'Recargos por mora de otros socios' },
];

/** Tramo de un año sin mezcla del fondo conocida: se dibuja entero, sin desglose. */
export const SIN_DESGLOSE = 'sinDesglose';

/** Parte `valor` en las fuentes con la proporción de `mezcla` ({intereses, nu, mora} del fondo). null sin mezcla. */
export function repartirPorFuente(valor, mezcla, fuentes = FUENTES_GANANCIA) {
    const total = fuentes.reduce((t, f) => t + Math.max(0, num(mezcla?.[f.clave])), 0);
    if (!(total > 0)) return null;
    return Object.fromEntries(fuentes.map((f) => [f.clave, (valor * Math.max(0, num(mezcla?.[f.clave]))) / total]));
}

/**
 * Filas de la gráfica, de la más antigua a la más nueva.
 * @param {object} p
 * @param {Array<{anio, total}>} p.recibidos  distribuciones acreditadas al socio, por año (utils/miCuenta agruparPorAnio)
 * @param {{anio, valor}|null} p.estimado     su parte estimada del año en curso (null si no hay o está oculta)
 * @param {Object<number, {intereses, nu, mora}>} p.mezclas  lo que ganó el fondo por fuente, por año
 * @param {string[]} [p.activas]              fuentes encendidas; el tramo sin desglose cuenta siempre
 * @returns {Array<{anio, tipo, valor, intereses, nu, mora, sinDesglose, total, previo, variacion}>}
 */
export function misGananciasPorAnio({ recibidos = [], estimado = null, mezclas = {}, activas, fuentes = FUENTES_GANANCIA } = {}) {
    const encendidas = activas || fuentes.map((f) => f.clave);
    const porAnio = new Map();
    (recibidos || []).forEach((r) => {
        const anio = Number(r?.anio);
        const v = num(r?.total);
        if (!Number.isInteger(anio) || !(v > 0)) return;
        porAnio.set(anio, { anio, tipo: 'recibido', valor: (porAnio.get(anio)?.valor || 0) + v });
    });
    const anioEst = Number(estimado?.anio);
    if (Number.isInteger(anioEst) && num(estimado?.valor) > 0 && !porAnio.has(anioEst)) {
        porAnio.set(anioEst, { anio: anioEst, tipo: 'estimado', valor: num(estimado.valor) });
    }

    const filas = [...porAnio.values()].sort((a, b) => a.anio - b.anio).map((f) => {
        const partes = repartirPorFuente(f.valor, mezclas?.[f.anio], fuentes);
        const fila = { ...f, [SIN_DESGLOSE]: partes ? 0 : f.valor };
        fuentes.forEach((x) => { fila[x.clave] = partes ? partes[x.clave] : 0; });
        fila.total = fila[SIN_DESGLOSE] + encendidas.reduce((t, k) => t + num(fila[k]), 0);
        return fila;
    });

    return filas.map((f, i) => {
        const prev = filas[i - 1];
        return { ...f, previo: prev ? prev.anio : null, variacion: f.tipo !== 'estimado' && prev && prev.total > 0 ? ((f.total - prev.total) / prev.total) * 100 : null };
    });
}
