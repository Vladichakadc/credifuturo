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

/**
 * Temas de la página unificada «Inteligencia financiera» (pedido de Vladi, 13 dic 2026: unir el Panel ejecutivo
 * de los socios con esta página). Cada tema es un bloque de la página con su propio ancla `fi-<tema>`; desde
 * el 2 ene 2027 se eligen en el submenú de la página (utils/submenus.js, `nuestroFondo`), no con un filtro.
 */
export const TEMAS = [
    { value: 'ahorro', label: 'Ahorro y movimiento' },
    { value: 'credito', label: 'Crédito y cartera' },
    { value: 'rentabilidad', label: 'Rentabilidad' },
    { value: 'anio', label: 'Cómo va el año' },
    { value: 'diagnostico', label: 'Diagnóstico y alertas' },
];

/**
 * Qué bloques de FinancialChart pinta cada tema. FinancialChart sigue recibiendo `secciones`; la página
 * unificada le pasa solo las de su tema, así el mismo componente sirve al Panel Principal sin cambios.
 */
export const SECCIONES_POR_TEMA = {
    rentabilidad: ['kpis', 'composicion', 'ganancia'],
    anio: ['comparador', 'resultados'],
    diagnostico: ['diagnostico'],
};

/**
 * Lo que la página entera tiene de crédito para los años marcados, a partir de las series por año que ya
 * entrega /admin/executive-stats. Sin años marcados (o lista vacía) cuenta todos los años.
 *
 * Los intereses se separan en `cobrados` (cuotas en estado Pago o Abono) y `agendados` (Pendiente), con la misma
 * regla que utils/fundProjection.js, para que las dos cifras nunca se contradigan.
 *
 * @param {object} exec Respuesta de GET /admin/executive-stats.
 * @param {Array<number|string>} anios Años marcados en el filtro.
 * @returns {{ creditos: number, prestado: number, interesesCobrados: number, interesesAgendados: number,
 *   porAnio: Array<{ anio: number, creditos: number, prestado: number, cobrados: number, agendados: number }> }}
 */
export function actividadCredito(exec, anios = []) {
    const coloc = exec?.series?.colocacionPorAnio || [];
    const intereses = exec?.series?.interesesPorAnio || [];
    const porAnio = new Map();
    const fila = (anio) => {
        const a = Number(anio);
        if (!porAnio.has(a)) porAnio.set(a, { anio: a, creditos: 0, prestado: 0, cobrados: 0, agendados: 0 });
        return porAnio.get(a);
    };
    for (const c of coloc) {
        if (c?.anio == null || !seVe(anios, Number(c.anio))) continue;
        const f = fila(c.anio);
        f.creditos += Number(c.creditos) || 0;
        f.prestado += Number(c.total) || 0;
    }
    for (const r of intereses) {
        if (r?.anio == null || !seVe(anios, Number(r.anio))) continue;
        const f = fila(r.anio);
        const valor = Number(r.intereses) || 0;
        if (r.estado === 'Pago' || r.estado === 'Abono') f.cobrados += valor;
        else if (r.estado === 'Pendiente') f.agendados += valor;
    }
    const lista = [...porAnio.values()].sort((a, b) => a.anio - b.anio);
    return {
        creditos: lista.reduce((s, f) => s + f.creditos, 0),
        prestado: lista.reduce((s, f) => s + f.prestado, 0),
        interesesCobrados: lista.reduce((s, f) => s + f.cobrados, 0),
        interesesAgendados: lista.reduce((s, f) => s + f.agendados, 0),
        porAnio: lista,
    };
}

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
export function contarFiltrosPanel({ aniosPorDefecto = true, temas = [], secciones = [], indicadores = [], meses = [], tipos = [] } = {}) {
    return (aniosPorDefecto ? 0 : 1)
        + [temas, secciones, indicadores, meses, tipos].filter((v) => Array.isArray(v) && v.length > 0).length;
}

/** Las tarjetas del «Resumen del período» que abren una ventana con su detalle (pedido de Vladi, 13 dic 2026). */
export const DETALLES_RESUMEN = ['abonos', 'retiros', 'neto', 'mejorMes'];

const etiquetaMes = (f) => `${MESES_LARGOS[f.mes - 1]} ${f.anio}`;

/**
 * El detalle que abre cada tarjeta del «Resumen del período», con la misma cuenta que la tarjeta: solo las filas
 * `enFiltro` de `filtrarMovimiento`, así el total de la ventana es siempre la cifra de la tarjeta.
 *
 * @param {'abonos'|'retiros'|'neto'|'mejorMes'} clave
 * @param {Array} filas `filtrarMovimiento(...)`.
 * @param {object} opciones `{ serieCompleta }` (sin filtrar) para comparar cada mes con el mismo mes un año antes.
 * @returns {{ filas: Array, total: object, mesesSin?: number }} Filas en orden de calendario, salvo `mejorMes`,
 *   que va de más a menos abonos (los 5 primeros). Una fila: `{ key, label, abonos, retiros, neto, adelantado,
 *   ... }` más lo propio de cada tarjeta.
 */
export function detalleResumen(clave, filas, { serieCompleta = null } = {}) {
    const dentro = (filas || []).filter((f) => f.enFiltro);
    const base = (f) => ({
        key: Number(f.key),
        label: etiquetaMes(f),
        abonos: f.abonos,
        retiros: f.retiros,
        neto: f.abonos + f.retiros,
        adelantado: !!f.esFuturo && (f.abonos !== 0 || f.retiros !== 0),
    });
    const abonosTotal = dentro.reduce((s, f) => s + f.abonos, 0);

    if (clave === 'abonos') {
        const porKey = Array.isArray(serieCompleta)
            ? new Map(serieCompleta.map((f) => [Number(f.key), Number(f.abonos) || 0]))
            : new Map();
        const lista = dentro.map((f) => {
            const k = Number(f.key) - 12;
            const anterior = porKey.has(k) ? porKey.get(k) : null;
            return { ...base(f), anterior, diferencia: anterior === null ? null : f.abonos - anterior };
        });
        const conBase = lista.filter((f) => f.anterior !== null);
        const anterior = conBase.reduce((s, f) => s + f.anterior, 0);
        return {
            filas: lista,
            total: {
                abonos: abonosTotal,
                // La misma comparación que la tarjeta (resumenMovimiento.vsAnterior): todo lo abonado frente a los
                // mismos meses un año antes; sin base (o base en cero) no hay comparación.
                anterior: conBase.length && anterior > 0 ? anterior : null,
                diferencia: conBase.length && anterior > 0 ? abonosTotal - anterior : null,
                promedio: lista.length ? abonosTotal / lista.length : 0,
            },
        };
    }

    if (clave === 'retiros') {
        const lista = dentro.filter((f) => f.retiros < 0).map((f) => ({
            ...base(f),
            // Qué parte de lo abonado ese mes salió en retiros (null si ese mes no hubo abonos).
            pctDeAbonos: f.abonos > 0 ? (Math.abs(f.retiros) / f.abonos) * 100 : null,
        }));
        const retiros = lista.reduce((s, f) => s + f.retiros, 0);
        return {
            filas: lista,
            total: { retiros, pctDeAbonos: abonosTotal > 0 ? (Math.abs(retiros) / abonosTotal) * 100 : null },
            mesesSin: dentro.length - lista.length,
        };
    }

    if (clave === 'neto') {
        let acumulado = 0;
        const lista = dentro.map((f) => {
            const fila = base(f);
            acumulado += fila.neto;
            return { ...fila, acumulado };
        });
        const retiros = lista.reduce((s, f) => s + f.retiros, 0);
        return {
            filas: lista,
            total: {
                abonos: abonosTotal,
                retiros,
                neto: abonosTotal + retiros,
                promedio: lista.length ? (abonosTotal + retiros) / lista.length : 0,
            },
        };
    }

    if (clave === 'mejorMes') {
        const lista = dentro
            .filter((f) => f.abonos > 0)
            .sort((a, b) => (b.abonos - a.abonos) || (Number(a.key) - Number(b.key)))
            .slice(0, 5)
            .map((f, i) => ({ ...base(f), puesto: i + 1, pctDelPeriodo: abonosTotal > 0 ? (f.abonos / abonosTotal) * 100 : 0 }));
        return { filas: lista, total: { abonos: abonosTotal, meses: dentro.length } };
    }

    return { filas: [], total: {} };
}
