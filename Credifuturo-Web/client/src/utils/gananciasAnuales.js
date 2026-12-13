// «Ganancias del fondo año a año» (pedido de Vladi, 13 dic 2026): los intereses que el fondo devolvió en 2025 frente
// a la utilidad de 2026 y de los años siguientes, para que cada socio vea cómo crecen las ganancias. Sin React, para
// probarlo sin navegador (server/tests/gananciasAnuales.test.js).
//
// Cada año se parte en las MISMAS tres fuentes de la ganancia del fondo (intereses de préstamos, rendimiento de la
// cuenta NU y recargos por mora del ahorro), así una barra se compara con otra sin trampa: el tramo de intereses de
// 2025 es lo que se devolvió en intereses ese año, y la barra entera es la utilidad total.
//   · Año base (2025): cerrado, con los valores de cierre guardados (`stats.baselines`), los mismos de «Cómo va el año».
//   · Año en curso: lo ganado hasta hoy, la misma cifra que «Ganancia del año» (`computeFundProjection`).
//   · Años siguientes: solo lo ya registrado (intereses agendados o cobrados por adelantado y el cierre NU si existe).
//     No es un resultado ni una proyección; la gráfica lo dibuja claro y lo dice.
//
// Sincronía con el filtro de años de la página: salen los años marcados que tengan datos. El año base sale siempre,
// porque es el punto de partida de la comparación; si no está marcado se avisa en la tarjeta.

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

export const FUENTES_GANANCIA = [
    { clave: 'intereses', etiqueta: 'Intereses de préstamos' },
    { clave: 'nu', etiqueta: 'Rendimiento cuenta NU' },
    { clave: 'mora', etiqueta: 'Recargos por mora' },
];

/**
 * Filas de la gráfica, de la más antigua a la más nueva.
 * @param {object} p
 * @param {{anio, intereses, nu, mora}} p.base       cierre del año base
 * @param {{anio, intereses, nu, mora}|null} p.actual lo ganado este año hasta hoy (null mientras carga)
 * @param {Array} p.siguientes   `yearCmp.siguientesAnios`: `{anio, intereses:{total}, nu|null}`
 * @param {number[]} p.aniosSeleccionados  años marcados en el filtro (vacío = todos)
 * @param {string[]} [p.fuentes]  fuentes que suman al total (las que el socio dejó encendidas); por defecto las tres
 * @returns {{filas: Array, baseFueraDelFiltro: boolean}}
 *   cada fila: `{anio, intereses, nu, mora, total, tipo:'cerrado'|'enCurso'|'agendado', variacion, previo}`
 *   `variacion`: % frente a la barra anterior visible (null si no hay anterior, si vale 0 o si el año es agendado:
 *   lo agendado no es un resultado y compararlo daría una caída falsa).
 */
export function gananciasPorAnio({ base, actual = null, siguientes = [], aniosSeleccionados = [], fuentes = FUENTES_GANANCIA.map((f) => f.clave) }) {
    const anioBase = Number(base?.anio);
    if (!Number.isFinite(anioBase)) return { filas: [], baseFueraDelFiltro: false };
    const fila = (anio, tipo, intereses, nu, mora) => {
        const f = { anio, tipo, intereses: Math.max(0, num(intereses)), nu: Math.max(0, num(nu)), mora: Math.max(0, num(mora)) };
        f.total = fuentes.reduce((t, k) => t + (f[k] || 0), 0);
        return f;
    };
    const todas = [fila(anioBase, 'cerrado', base.intereses, base.nu, base.mora)];
    const anioActual = Number(actual?.anio);
    if (actual && Number.isFinite(anioActual) && anioActual > anioBase) {
        todas.push(fila(anioActual, 'enCurso', actual.intereses, actual.nu, actual.mora));
    }
    const ultimo = todas[todas.length - 1].anio;
    (Array.isArray(siguientes) ? siguientes : [])
        .filter((x) => x && Number(x.anio) > ultimo)
        .sort((a, b) => Number(a.anio) - Number(b.anio))
        .forEach((x) => todas.push(fila(Number(x.anio), 'agendado', x.intereses?.total, x.nu, 0)));

    const marcados = (aniosSeleccionados || []).map(Number);
    const baseFueraDelFiltro = marcados.length > 0 && !marcados.includes(anioBase);
    const visibles = todas.filter((f) => f.anio === anioBase || marcados.length === 0 || marcados.includes(f.anio))
        // Un año futuro sin nada registrado no es una barra: sería un cero que parece una caída.
        .filter((f) => f.tipo !== 'agendado' || f.total > 0);

    const filas = visibles.map((f, i) => {
        const previo = i > 0 ? visibles[i - 1] : null;
        const variacion = f.tipo !== 'agendado' && previo && previo.total > 0 ? ((f.total - previo.total) / previo.total) * 100 : null;
        return { ...f, previo: previo ? previo.anio : null, variacion };
    });
    return { filas, baseFueraDelFiltro };
}
