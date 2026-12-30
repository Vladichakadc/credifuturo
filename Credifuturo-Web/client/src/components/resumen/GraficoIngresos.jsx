import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico } from '../charts/ChartKit';
import { TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { CONCEPTOS } from '../../utils/ingresosSocio';
import { pesos } from '../../utils/pesos';

// ─── «De dónde viene y a dónde va el ahorro» (Resumen Total Socio) ─────────────
// Una barra por año de la cuota (o por mes si hay años marcados), partida por CONCEPTO: ahorro mensual, aporte inicial,
// aporte anual, distribución… Lo que sale del ahorro (devoluciones, penalización) baja de la línea del cero.
//
// Interactivo: la leyenda enciende y apaga conceptos (la cifra de arriba de cada barra y la tabla gemela siguen lo que
// se ve); tocar una barra marca ese año (o ese mes) en los filtros de la pantalla; pasar el cursor abre el desglose.
// Marcas con un hueco de 2 px entre segmentos, cifra completa sobre la barra (se achica o se escalona si no cabe, nunca
// se oculta) y una tabla gemela plegada: el tooltip no existe en el teléfono ni en papel.

const ConceptoLeyenda = ({ concepto, total, activo, onClick }) => (
    <button type="button" onClick={onClick} aria-pressed={activo}
        title={`${concepto.ayuda} Toca para ${activo ? 'ocultarlo' : 'mostrarlo'} en el gráfico.`}
        className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors
            ${activo ? 'border-gray-200 bg-white text-gray-800 hover:border-brand-primary/40' : 'border-dashed border-gray-300 bg-gray-50 text-gray-400'}`}>
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: activo ? concepto.color : '#d1d5db' }} aria-hidden="true" />
        {concepto.corto}
        <span className={`tabular-nums ${activo ? 'text-gray-500' : 'text-gray-400'}`}>{pesos(total)}</span>
    </button>
);

// A nivel de módulo: definido dentro del componente se remonta en cada render.
const TipIngresos = ({ active, payload, presentes }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    const filas = presentes.filter((c) => d.valores[c.id]).map((c) => ({ color: c.color, etiqueta: c.corto, valor: pesos(d.valores[c.id]) }));
    return <TooltipGrafico titulo={d.etiqueta} filas={filas} pie={{ etiqueta: `Neto · ${d.registros} mov.`, valor: pesos(d.neto) }} />;
};

/**
 * @param {object} p
 * @param {{nivel:'anio'|'mes', barras:Array}} p.serie   salida de serieIngresos
 * @param {(barra:object)=>void} [p.onBarra]             tocar una barra (marca su año o su mes)
 * @param {string[]} [p.marcadas]                        claves de barra marcadas en los filtros (las demás se atenúan)
 */
export default function GraficoIngresos({ serie, onBarra, hayFiltroDeBarra = false }) {
    const [ocultos, setOcultos] = useState([]);
    const barras = useMemo(() => serie?.barras || [], [serie]);

    const presentes = useMemo(() => CONCEPTOS.filter((c) => barras.some((b) => b.valores[c.id])).map((c) => ({
        ...c, total: barras.reduce((t, b) => t + (b.valores[c.id] || 0), 0),
    })), [barras]);
    const visibles = presentes.filter((c) => !ocultos.includes(c.id));
    const positivos = visibles.filter((c) => barras.some((b) => (b.valores[c.id] || 0) > 0));
    const negativos = visibles.filter((c) => barras.some((b) => (b.valores[c.id] || 0) < 0));

    const datos = useMemo(() => barras.map((b) => {
        const fila = { ...b, techo: 1 };
        let arriba = 0; let abajo = 0;
        for (const c of presentes) {
            const v = ocultos.includes(c.id) ? 0 : (b.valores[c.id] || 0);
            fila[c.id] = v;
            if (v > 0) arriba += v; else abajo += v;
        }
        fila.arriba = arriba; fila.abajo = abajo;
        return fila;
    }), [barras, presentes, ocultos]);

    if (!barras.length) {
        return <p className="py-10 text-center text-sm text-gray-500">Con estos filtros no hay movimientos para graficar.</p>;
    }

    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.map((d) => d.arriba)));
    const minimoDatos = Math.min(0, ...datos.map((d) => d.abajo));
    // Con salidas, el eje baja de cero en los mismos pasos «bonitos» que sube (no en un número suelto como -$80.000).
    const paso = ticks.length > 1 ? ticks[1] - ticks[0] : 0;
    const minimo = minimoDatos < 0 && paso > 0 ? -Math.ceil(-minimoDatos / paso) * paso : minimoDatos;
    const marcas = minimo < 0 && paso > 0 ? [...Array.from({ length: Math.round(-minimo / paso) }, (_, i) => minimo + i * paso), ...ticks] : ticks;
    const alTocar = onBarra ? (d) => onBarra(d?.payload ?? d) : undefined;
    const alternar = (id) => setOcultos((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Conceptos del gráfico">
                {presentes.map((c) => (
                    <ConceptoLeyenda key={c.id} concepto={c} total={c.total} activo={!ocultos.includes(c.id)} onClick={() => alternar(c.id)} />
                ))}
            </div>

            {visibles.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500">Todos los conceptos están ocultos. Toca uno de arriba para mostrarlo.</p>
            ) : (
                <div className="h-72 sm:h-80" role="img" aria-label="Barras apiladas del ahorro del socio por concepto">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={datos} stackOffset="sign" margin={{ top: 34, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                            <CartesianGrid {...PROPS_GRILLA} />
                            <XAxis dataKey="etiqueta" {...PROPS_EJE_X} interval={0} />
                            <YAxis {...PROPS_EJE_Y} ticks={marcas} domain={[minimo, tope]} tickFormatter={(v) => pesos(v)} />
                            <Tooltip content={<TipIngresos presentes={presentes} />} cursor={{ fill: TEMA_GRAFICO.grilla }} />
                            {minimo < 0 && <ReferenceLine y={0} stroke={TEMA_GRAFICO.ejeTexto} />}
                            {[...positivos, ...negativos].map((c) => (
                                <Bar key={c.id} dataKey={c.id} name={c.corto} stackId="ahorro" fill={c.color} maxBarSize={36}
                                    stroke={TEMA_GRAFICO.superficie} strokeWidth={2} isAnimationActive={false}
                                    onClick={alTocar} style={onBarra ? { cursor: 'pointer' } : undefined}>
                                    {datos.map((d) => <Cell key={d.clave} fillOpacity={d.enFiltro === false ? 0.25 : 1} />)}
                                </Bar>
                            ))}
                            {/* Una sola etiqueta por barra, en una serie propia de valor 1 (nunca 0: Recharts no dibuja la etiqueta de un 0). */}
                            <Bar dataKey="techo" stackId="ahorro" fill="transparent" stroke="none" maxBarSize={36} isAnimationActive={false}
                                onClick={alTocar} legendType="none">
                                <LabelList dataKey="arriba" content={<EtiquetaBarraPesos cuantos={datos.length} color="#1f2937" />} />
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}

            <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-gray-500">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                {serie.nivel === 'anio' ? 'Una barra por año de la cuota' : 'Una barra por mes de la cuota'}
                {onBarra && <> · toca una barra para {serie.nivel === 'anio' ? 'ver solo ese año' : 'ver solo ese mes'}{hayFiltroDeBarra ? ' (o para quitarlo)' : ''}</>}
                · la cifra de arriba es lo que entra al ahorro; lo que sale baja del cero.
            </p>

            <TablaDeDatos
                columnas={[{ clave: 'periodo', etiqueta: serie.nivel === 'anio' ? 'Año' : 'Mes' },
                    ...visibles.map((c) => ({ clave: c.id, etiqueta: c.corto, alinear: 'der' })),
                    { clave: 'neto', etiqueta: 'Neto', alinear: 'der' }]}
                filas={datos.map((d) => ({
                    periodo: d.etiqueta,
                    ...Object.fromEntries(visibles.map((c) => [c.id, d[c.id] ? pesos(d[c.id]) : '—'])),
                    neto: pesos(d.arriba + d.abajo),
                }))}
            />
        </div>
    );
}
