// Filtros del «Panel de Inteligencia Financiera & Actividad» (pedido de Vladi, 13 dic 2026: más interactivo,
// con filtros de selección múltiple).
//
// Módulo puro (sin React) para que las tarjetas del «Resumen del período» y el gráfico «Movimiento mensual»
// salgan de la MISMA cuenta y una prueba del servidor pueda fijarla (tests/inteligenciaFiltros.test.js).
//
// Contrato de los filtros, igual que MultiSelect: un arreglo vacío significa «sin filtro» (todo). Nunca hay un
// estado «nada marcado = no mostrar nada».

export const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Bloques del panel que se pueden mostrar u ocultar con el filtro «Secciones». */
export const SECCIONES = [
    { value: 'resumen', label: 'Resumen del período' },
    { value: 'riesgo', label: 'Riesgo y rendimiento' },
    { value: 'kpis', label: 'Indicadores clave' },
    { value: 'composicion', label: 'Capital y rentabilidad' },
    { value: 'ganancia', label: '¿Cuánto gana el fondo?' },
    { value: 'comparador', label: 'Comparar con años anteriores' },
    { value: 'resultados', label: 'Resultados del año' },
    { value: 'diagnostico', label: 'Diagnóstico financiero' },
    { value: 'movimiento', label: 'Movimiento mensual' },
];

/** Tarjetas de «Resultados del año» que se pueden elegir con el filtro «Indicadores». */
export const INDICADORES = [
    { value: 'ahorro', label: 'Ahorro de los socios' },
    { value: 'prestamos', label: 'Préstamos entregados' },
    { value: 'patrimonio', label: 'Patrimonio del fondo' },
    { value: 'intereses', label: 'Ganancias por intereses' },
    { value: 'nu', label: 'Rendimiento cuenta NU' },
    { value: 'mora', label: 'Cobros por pagos tardíos' },
];

export const OPCIONES_MESES = MESES_LARGOS.map((label, i) => ({ value: i + 1, label }));

export const TIPOS_MOVIMIENTO = [
    { value: 'abonos', label: 'Abonos' },
    { value: 'retiros', label: 'Retiros y devoluciones' },
];

/** ¿Se ve este valor con esta selección? Vacío (o sin selección) = se ve todo. */
export function seVe(seleccion, valor) {
    if (!Array.isArray(seleccion) || seleccion.length === 0) return true;
    return seleccion.some((s) => String(s) === String(valor));
}

/**
 * Las filas del «Movimiento mensual» con los filtros aplicados.
 *
 * @param {Array} serie  `buildSerieMensual(...).serie`: una fila por mes con `key = año*12 + (mes-1)`,
 *                       `abonos` (≥ 0), `retiros` (≤ 0) y `esFuturo`.
 * @param {object} filtros `{ anios, meses, tipos }`.
 * @returns {Array} Solo los meses de los años marcados (el año sí recorta el gráfico). Cada fila trae `anio`,
 *   `mes`, `enFiltro` (si su mes está entre los marcados) y los montos sin el tipo que se quitó. Los meses no
 *   marcados NO se quitan: el gráfico los atenúa, porque es el que sirve para elegir otro mes (la misma regla
 *   que la lista de pagos: un gráfico no se recorta con el filtro que él mismo maneja).
 */
export function filtrarMovimiento(serie, { anios = [], meses = [], tipos = [] } = {}) {
    if (!Array.isArray(serie)) return [];
    const conAbonos = seVe(tipos, 'abonos');
    const conRetiros = seVe(tipos, 'retiros');
    return serie
        .map((f) => {
            const anio = Math.floor(Number(f.key) / 12);
            const mes = (Number(f.key) % 12) + 1;
            const abonos = conAbonos ? Number(f.abonos) || 0 : 0;
            const retiros = conRetiros ? Number(f.retiros) || 0 : 0;
            return { ...f, anio, mes, abonos, retiros, flujo: abonos + retiros, enFiltro: seVe(meses, mes) };
        })
        .filter((f) => seVe(anios, f.anio));
}

/**
 * Lo que dicen las tarjetas del «Resumen del período»: se cuentan solo las filas `enFiltro`.
 *
 * `serieCompleta` (opcional, sin filtrar) permite comparar contra los MISMOS meses un año antes; si ese tramo
 * no tiene abonos, `vsAnterior` queda en `null` (sin base no hay comparación, no un «+100 %»).
 */
export function resumenMovimiento(filas, { serieCompleta = null, tipos = [] } = {}) {
    const dentro = (filas || []).filter((f) => f.enFiltro);
    const abonos = dentro.reduce((s, f) => s + f.abonos, 0);
    const retiros = dentro.reduce((s, f) => s + f.retiros, 0);
    const neto = abonos + retiros;
    const meses = dentro.length;
    const mesesConRetiro = dentro.filter((f) => f.retiros < 0).length;
    const mesesAdelantados = dentro.filter((f) => f.esFuturo && (f.abonos !== 0 || f.retiros !== 0)).length;

    let mejorMes = null;
    for (const f of dentro) {
        if (f.abonos > 0 && (!mejorMes || f.abonos > mejorMes.abonos)) mejorMes = f;
    }

    let vsAnterior = null;
    if (Array.isArray(serieCompleta) && seVe(tipos, 'abonos') && meses > 0) {
        const porKey = new Map(serieCompleta.map((f) => [Number(f.key), Number(f.abonos) || 0]));
        let anterior = 0;
        let hayBase = false;
        for (const f of dentro) {
            const k = Number(f.key) - 12;
            if (porKey.has(k)) { anterior += porKey.get(k); hayBase = true; }
        }
        if (hayBase && anterior > 0) {
            vsAnterior = { anterior, diferencia: abonos - anterior, pct: ((abonos / anterior) - 1) * 100 };
        }
    }

    return {
        abonos,
        retiros,
        neto,
        meses,
        promedioNeto: meses > 0 ? neto / meses : 0,
        mesesConRetiro,
        mesesAdelantados,
        mejorMes: mejorMes ? { anio: mejorMes.anio, mes: mejorMes.mes, abonos: mejorMes.abonos, label: `${MESES_LARGOS[mejorMes.mes - 1]} ${mejorMes.anio}` } : null,
        vsAnterior,
    };
}

/** Cuántos filtros del panel están puestos (los años cuentan solo si no son los de por defecto). */
export function contarFiltrosPanel({ aniosPorDefecto = true, secciones = [], indicadores = [], meses = [], tipos = [] } = {}) {
    return (aniosPorDefecto ? 0 : 1)
        + [secciones, indicadores, meses, tipos].filter((v) => Array.isArray(v) && v.length > 0).length;
}
