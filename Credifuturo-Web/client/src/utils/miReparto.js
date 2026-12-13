// ─── «Tu reparto»: cuentas de la pantalla del socio ─────────────────────────────
//
// Pedido de Vladi (13 dic 2026): el Reparto de Utilidades sale de beta y cada socio ve solo lo suyo. El servidor manda
// la fila del socio y agregados del fondo (GET /admin/my/reparto, server/services/miReparto.js); aquí van las cuentas
// que la pantalla hace con eso. Módulo puro (sin React), para probarlo desde server/tests.

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/**
 * «¿Y si ahorro un poco más?» sin la fila de los demás.
 *
 * El abono simulado agranda la base del socio y TAMBIÉN la del fondo, así que la participación sube menos de lo que
 * sugiere la intuición: (base + extra) / (total + extra). La ganancia del fondo se deja fija (ya se generó), y lo que
 * se aparta del reparto (retención, aporte o descuento propio) se aplica en la misma proporción que hoy al socio.
 *
 * @param {object} p
 * @param {object} p.yo         fila del socio: base, participacion, utilidad
 * @param {number} p.totalBase  suma de las bases de reparto de todos
 * @param {number} p.monto      ganancia del fondo que se reparte
 * @param {number} p.aRepartir  lo que queda tras la retención general
 * @param {number} p.extra      capital ponderado que añade el abono (valor × peso del día)
 * @returns {{participacion:number, utilidad:number}|null}
 */
export function simularAbonoSocio({ yo, totalBase, monto, aRepartir, extra }) {
    if (!yo) return null;
    const b = Math.max(0, num(yo.base));
    const T = Math.max(b, num(totalBase));
    const e = Math.max(0, num(extra));
    if (!(T + e > 0)) return { participacion: 0, utilidad: 0 };
    const participacion = (b + e) / (T + e);
    const bolsa = num(aRepartir) || num(monto);
    // Qué fracción de su cuota le llega hoy al socio, después de su aporte o descuento.
    const brutaHoy = num(yo.participacion) * bolsa;
    const queLlega = brutaHoy > 0 ? Math.min(1, num(yo.utilidad) / brutaHoy) : 1;
    return { participacion, utilidad: Math.round(participacion * bolsa * queLlega) };
}

/**
 * Comparativo de rendimiento año a año: lo que le rindió al socio lo que ahorró, frente al promedio del fondo.
 *
 * Las dos cifras se miden igual —ganancia sobre lo AHORRADO, no sobre lo ponderado— porque sobre lo ponderado todos
 * rinden exactamente lo mismo (así se reparte) y la comparación no diría nada. Sobre lo ahorrado, la diferencia es la
 * que el socio puede mover: cuándo entró su dinero y si lo dejó todo el año.
 *
 * @param {object} p
 * @param {Array<{anio, tipo, valor}>} p.ganancias  lo del socio por año (misGananciasPorAnio): recibido o estimado
 * @param {Array<{anio, capitalBase, totalCapitalBase}>} p.historial  capital del socio y del fondo por año
 * @param {Object<number, number>} p.gananciaFondo  lo que el fondo repartió (o ganó) cada año, si se conoce
 * @returns {Array<{anio, tipo, tu, fondo, diferencia}>}  rendimientos en fracción (0,084 = 8,4 %)
 */
export function rendimientoPorAnio({ ganancias = [], historial = [], gananciaFondo = {} } = {}) {
    const capital = new Map((historial || []).map((h) => [Number(h.anio), h]));
    return (ganancias || [])
        .map((g) => {
            const anio = Number(g.anio);
            const h = capital.get(anio);
            const base = num(h?.capitalBase);
            const totalBase = num(h?.totalCapitalBase);
            const ganado = num(g.valor);
            const delFondo = gananciaFondo?.[anio];
            const tu = base > 0 && ganado > 0 ? ganado / base : null;
            const fondo = totalBase > 0 && num(delFondo) > 0 ? num(delFondo) / totalBase : null;
            return { anio, tipo: g.tipo, tu, fondo, diferencia: tu != null && fondo != null ? tu - fondo : null };
        })
        .filter((f) => f.tu != null || f.fondo != null)
        .sort((a, b) => a.anio - b.anio);
}

/**
 * Filtra las filas de la gráfica año a año y les añade el acumulado.
 * @param {Array} filas  salida de misGananciasPorAnio
 * @param {object} f
 * @param {number|null} f.desde            primer año que se muestra (null: todos)
 * @param {boolean} [f.incluirEstimado]    false deja fuera el año en curso estimado
 * @returns {{filas: Array, total: number, recibido: number, estimado: number}}
 */
export function filtrarYAcumular(filas = [], { desde = null, incluirEstimado = true } = {}) {
    let acumulado = 0;
    let recibido = 0;
    let estimado = 0;
    const visibles = (filas || [])
        .filter((f) => (desde == null || Number(f.anio) >= Number(desde)) && (incluirEstimado || f.tipo !== 'estimado'))
        .map((f) => {
            acumulado += num(f.total);
            if (f.tipo === 'estimado') estimado += num(f.total); else recibido += num(f.total);
            return { ...f, acumulado };
        });
    return { filas: visibles, total: acumulado, recibido, estimado };
}
