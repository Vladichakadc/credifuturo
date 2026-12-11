import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, cascada, ticksBonitos } from '../../utils/graficos';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// De dónde sale la ganancia del año. Los tres componentes son los MISMOS de `computeFundProjection`
// (`gananciaRealYtd` = intereses cobrados + recargos por mora + rendimiento NU), así que la barra final es exactamente la
// cifra de «Ganancia» de la banda y del reparto de utilidades: si dos pantallas mostraran totales distintos nadie sabría
// cuál es la real.
//
// Colores (validados con el validador de paletas, verde + oro + morado: ΔE ≥ 14 bajo daltonismo, contraste ≥ 3:1): la
// marca enmarca el gráfico (total en verde profundo, intereses en verde corporativo, recargos en el oro de marca) y NU
// conserva su morado porque es el de su propio logo. El dorado CLARO de la marca queda fuera de las barras porque no
// llega a 3:1 sobre blanco. Aquí NO va el rojo de «mora»: en una cascada de ganancia todo es ingreso y un rojo se leería
// como pérdida.
const COLOR_PASO = {
    intereses: COLOR_MARCA.primario,
    recargos: COLOR_MARCA.oro,
    nu: COLOR_CONCEPTO.nu.hex,
    total: COLOR_MARCA.profundo,
};
const SegmentoPaso = crearSegmento({ serie: 'valor', orden: ['valor'], relleno: (d) => COLOR_PASO[d.clave] || COLOR_MARCA.primario });

const TooltipCascada = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.etiqueta} filas={[{ color: COLOR_PASO[d.clave], etiqueta: d.total ? 'Total del año' : 'Aporta', valor: fmt(d.delta) }]}
        pie={d.total ? undefined : { etiqueta: 'Acumulado', valor: fmt(d.acum) }} />;
};

export default function CascadaGanancia({ stats, execStats }) {
    const anio = Number(hoyISO().slice(0, 4));
    const proy = computeFundProjection({ exec: execStats, stats, anioActual: anio });
    const meta = Number(stats?.baselines?.metaGanancia) || 0;

    const datos = useMemo(() => {
        if (!proy) return null;
        return cascada([
            { clave: 'intereses', etiqueta: 'Intereses de préstamos', valor: proy.intCobradosAnio },
            { clave: 'recargos', etiqueta: 'Recargos por mora', valor: proy.moraYtdReal },
            { clave: 'nu', etiqueta: 'Rendimiento NU', valor: Number(stats?.rentabilidadCajaNU) || 0 },
        ]);
    }, [proy, stats?.rentabilidadCajaNU]);

    const tope = Math.max(datos?.total || 0, meta);
    const { ticks, tope: topeEje } = ticksBonitos(tope);

    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-3 min-w-0" aria-label="De dónde sale la ganancia">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900">De dónde sale la ganancia de {anio}</h3>
                    <p className="text-[11px] text-gray-500">Lo cobrado en el año, por origen. Pesos COP.</p>
                </div>
                {datos && (
                    <div className="text-right">
                        <div className="text-xs text-gray-500">Ganancia total</div>
                        <div className="text-2xl font-semibold tracking-tight text-gray-900">{fmt(datos.total)}</div>
                    </div>
                )}
            </div>
            {datos ? (
                <>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                        <div className="md:col-span-3 h-52">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={datos.barras} margin={{ top: 30, right: 4, bottom: 0, left: 0 }} barCategoryGap="35%">
                                    <CartesianGrid {...PROPS_GRILLA} />
                                    <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                                    <YAxis ticks={ticks} domain={[0, topeEje]} tickFormatter={fmtCorto} {...PROPS_EJE_Y} />
                                    <Tooltip content={<TooltipCascada />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                                    {meta > 0 && <ReferenceLine y={meta} stroke={COLOR_MARCA.lima} strokeWidth={2} strokeDasharray="5 4" label={{ value: `Meta ${fmtCorto(meta)}`, position: 'insideTopRight', fontSize: 10, fill: COLOR_MARCA.primario }} />}
                                    <Bar dataKey="base" stackId="c" fill="transparent" isAnimationActive={false} />
                                    <Bar dataKey="valor" stackId="c" maxBarSize={24} isAnimationActive={false} shape={SegmentoPaso}>
                                        {/* Cada barra dice cuánto aporta (y la última, el total) sin pasar el cursor. */}
                                        <LabelList dataKey="delta" content={<EtiquetaBarraPesos tamano={11} peso={600} color={TEMA_GRAFICO.tinta} cuantos={datos.barras.length} />} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <ul className="md:col-span-2 flex flex-col gap-2 text-xs justify-center">
                            {datos.barras.filter(b => !b.total).map((b) => (
                                <li key={b.clave} className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2 text-gray-600"><span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: COLOR_PASO[b.clave] }} />{b.etiqueta}</span>
                                    <span className="tabular-nums font-semibold text-gray-900">{fmtCorto(b.delta)}<span className="text-gray-400 font-normal ml-1">{datos.total > 0 ? `${Math.round((b.delta / datos.total) * 100)} %` : ''}</span></span>
                                </li>
                            ))}
                            <li className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2 font-semibold text-gray-900">
                                <span>Ganancia total</span><span className="tabular-nums">{fmtCorto(datos.total)}</span>
                            </li>
                            {meta > 0 && <li className="text-[11px] text-gray-500">{Math.round((datos.total / meta) * 100)} % de la meta anual de {fmtCorto(meta)}.</li>}
                        </ul>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'origen', etiqueta: 'Origen' }, { clave: 'monto', etiqueta: 'Monto', alinear: 'der' }, { clave: 'acum', etiqueta: 'Acumulado', alinear: 'der' }]}
                        filas={datos.barras.map(b => ({ origen: b.etiqueta, monto: fmt(b.delta), acum: fmt(b.acum) }))} />
                </>
            ) : <div className="h-52 rounded-lg bg-gray-100 animate-pulse" />}
        </section>
    );
}
