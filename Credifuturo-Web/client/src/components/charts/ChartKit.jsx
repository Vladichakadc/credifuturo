import { TEMA_GRAFICO, acomodarEtiqueta } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';

// Piezas comunes de todos los gráficos nuevos (marcas, tooltip, tabla gemela, barra segmentada, medidor), para que
// ninguno se vea de otra familia. Las reglas vienen del skill `dataviz`; los números, de ejecutar su validador.

/** Props de ejes: grilla horizontal sólida y recesiva (nunca punteada), sin línea vertical, texto secundario. */
export const PROPS_EJE_X = { tickLine: false, axisLine: { stroke: TEMA_GRAFICO.grilla }, tick: { fontSize: 11, fill: TEMA_GRAFICO.ejeTexto } };
export const PROPS_EJE_Y = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: TEMA_GRAFICO.ejeTexto }, width: 88 };
export const PROPS_GRILLA = { vertical: false, stroke: TEMA_GRAFICO.grilla, strokeDasharray: undefined };

/**
 * Etiqueta de valor encima de una barra, en pesos completos («$1.234.568»). Se usa como
 * `content={<EtiquetaBarraPesos cuantos={datos.length} />}` en un LabelList; ver
 * `acomodarEtiqueta` (utils/graficos.js) para cuando no cabe. Las props no se llaman `fill`,
 * `fontSize` ni `offset` porque el LabelList pasa las suyas con esos nombres y las pisaría.
 */
export const EtiquetaBarraPesos = ({ x, y, width, value, index, parentViewBox, cuantos = 0, tamano = 10, peso = 700, color = '#374151', separacion = 6, formato = pesos, mostrarCero = false }) => {
    const n = Number(value);
    if (!Number.isFinite(n) || (!n && !mostrarCero)) return null;
    const texto = formato(n);
    if (!texto) return null;
    const barra = Number(width) || 0;
    const { tamano: letra, subir } = acomodarEtiqueta({ texto, fontSize: tamano, index, cuantos, lienzo: Number(parentViewBox?.width) || 0, barra });
    return (
        <text x={Number(x) + barra / 2} y={Number(y) - separacion - subir} textAnchor="middle"
            fontSize={letra} fontWeight={peso} fill={color}>
            {texto}
        </text>
    );
};

/**
 * Tooltip: el VALOR manda (tinta fuerte) y la etiqueta acompaña; cada fila lleva una raya corta del color de la serie
 * en vez de una caja (a esta densidad una caja es tinta de datos haciendo trabajo de etiqueta). El texto nunca usa el
 * color de la serie. `filas`: `[{color, etiqueta, valor}]`; `pie` va tras un filete.
 */
export function TooltipGrafico({ titulo, filas = [], pie }) {
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs min-w-[150px]">
            {titulo && <div className="text-gray-500 font-semibold mb-1">{titulo}</div>}
            {filas.map((f) => (
                <div key={f.etiqueta} className="flex items-center justify-between gap-4 py-0.5">
                    <span className="flex items-center gap-1.5 text-gray-500">
                        <span className="inline-block w-3 h-[3px] rounded-full" style={{ background: f.color }} />{f.etiqueta}
                    </span>
                    <b className="text-gray-900 tabular-nums">{f.valor}</b>
                </div>
            ))}
            {pie && (
                <div className="flex items-center justify-between gap-4 border-t border-gray-100 mt-1 pt-1">
                    <span className="text-gray-500">{pie.etiqueta}</span><b className="text-gray-900 tabular-nums">{pie.valor}</b>
                </div>
            )}
        </div>
    );
}

/**
 * Tabla gemela del gráfico: lo que el gráfico dice, en filas. Un tooltip nunca es la única manera de leer un valor
 * (no existe en el teléfono ni en papel) y una tabla es lo que lee un lector de pantalla. Va plegada.
 * `columnas`: `[{clave, etiqueta, alinear?}]`; los valores de `filas` ya llegan formateados.
 */
export function TablaDeDatos({ titulo = 'Ver como tabla', columnas, filas }) {
    return (
        <details className="group text-xs">
            <summary className="cursor-pointer select-none text-gray-500 font-semibold hover:text-gray-700 list-none flex items-center gap-1">
                <span className="inline-block transition-transform group-open:rotate-90" aria-hidden="true">›</span>{titulo}
            </summary>
            <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-gray-100">
                <table className="w-full text-left">
                    <thead className="bg-gray-50 text-gray-500 sticky top-0">
                        <tr>{columnas.map((c) => <th key={c.clave} scope="col" className={`px-2 sm:px-3 py-1.5 font-semibold ${c.alinear === 'der' ? 'text-right' : ''}`}>{c.etiqueta}</th>)}</tr>
                    </thead>
                    <tbody>
                        {filas.map((f, i) => (
                            <tr key={i} className="border-t border-gray-100">
                                {columnas.map((c) => <td key={c.clave} className={`px-2 sm:px-3 py-1.5 text-gray-800 ${c.alinear === 'der' ? 'text-right tabular-nums' : ''}`}>{f[c.clave]}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}

/**
 * Forma de un segmento de barra apilada (`shape` de <Bar>). Especificación: el extremo de DATOS redondeado a 4 px y el
 * lado de la línea base cuadrado; un hueco de 2 px del color de la superficie separa segmentos que se tocan (no un
 * borde). `orden` = las series de abajo a arriba; solo el segmento que queda arriba del todo se redondea. Un segmento
 * "pendiente" se dibuja claro y con contorno del color de la serie, así que el estado no depende solo del tono.
 *   · relleno(payload) → color de la serie en esa fila  · pendiente(payload) → true si se dibuja como por-pagar
 */
export function crearSegmento({ serie, orden, relleno, pendiente = () => false }) {
    return function Segmento(p) {
        const { x, y, width, height, payload } = p;
        if (!(height > 0) || !(width > 0)) return null;
        const color = relleno(payload);
        const claro = pendiente(payload);
        const esTope = orden.slice(orden.indexOf(serie) + 1).every((k) => !(Number(payload?.[k]) > 0));
        const r = esTope ? Math.min(4, width / 2, height) : 0;
        const d = r > 0
            ? `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`
            : `M${x},${y} h${width} v${height} h${-width} Z`;
        return claro
            ? <path d={d} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={1.25} />
            : <path d={d} fill={color} stroke={TEMA_GRAFICO.superficie} strokeWidth={2} paintOrder="stroke" />;
    };
}

/**
 * Barra segmentada alta: un todo partido en partes (≤ 6), cada parte su bloque con esquinas de 4 px y 2 px de hueco, su
 * porcentaje impreso al inicio del bloque cuando CABE (si no cabe no se imprime: se lee en la leyenda y la tabla), y una
 * leyenda de nombres con las cifras. ≤ 28 px de alto. `partes`: `[{clave, etiqueta, valor, color, texto}]`.
 */
export function BarraSegmentada({ partes, ariaLabel, formato }) {
    const validas = partes.filter((p) => Number(p.valor) > 0);
    const total = validas.reduce((t, p) => t + Number(p.valor), 0);
    if (!(total > 0)) return null;
    return (
        <div>
            <div className="flex gap-[2px] h-7" role="img" aria-label={ariaLabel}>
                {validas.map((p) => {
                    const pct = (Number(p.valor) / total) * 100;
                    return (
                        <div key={p.clave} title={`${p.etiqueta}: ${formato ? formato(p.valor) : p.valor}`} style={{ width: `${pct}%`, background: p.color }}
                            className="rounded-[4px] flex items-center pl-2 text-[11px] font-bold text-white overflow-hidden">
                            {pct >= 14 ? `${Math.round(pct)} %` : ''}
                        </div>
                    );
                })}
            </div>
            <dl className="grid gap-2 mt-2 text-xs" style={{ gridTemplateColumns: `repeat(${validas.length}, minmax(0, 1fr))` }}>
                {validas.map((p) => (
                    <div key={p.clave}>
                        <dt className="flex items-center gap-1.5 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />{p.etiqueta}</dt>
                        <dd className="font-semibold text-gray-900 tabular-nums">{formato ? formato(p.valor) : p.valor}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

/**
 * Medidor de una fila: nombre, barra y cifra alineados. El relleno lleva la severidad y la pista es un paso MÁS CLARO
 * del mismo color (15 %), así el estado se lee en toda la barra. 8 px, extremos totalmente redondeados.
 */
export function Medidor({ etiqueta, cifra, ratio, color, titulo, sinTexto = false }) {
    const pct = Math.max(0, Math.min(1, Number(ratio) || 0)) * 100;
    return (
        <div title={titulo}>
            {!sinTexto && (
                <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-gray-600 truncate">{etiqueta}</span>
                    <span className="font-semibold text-gray-900 tabular-nums shrink-0">{cifra}</span>
                </div>
            )}
            <div className={`h-2 rounded-full overflow-hidden ${sinTexto ? '' : 'mt-1'}`} style={{ background: `${color}26` }} role="progressbar" aria-label={etiqueta} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
            </div>
        </div>
    );
}
