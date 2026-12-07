import { useMemo } from 'react';
import { Bar, BarChart, Cell, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, cascada, ticksBonitos } from '../../utils/graficos';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';

// De dónde sale la ganancia del año. Los tres componentes son los MISMOS de `computeFundProjection`
// (`gananciaRealYtd` = intereses cobrados + recargos por mora + rendimiento NU), así que la barra final es
// exactamente la cifra de «Ganancia» de la banda y del reparto de utilidades: si dos pantallas mostraran
// totales distintos nadie sabría cuál es la real.
//
// Colores: la marca enmarca el gráfico (total en verde profundo, intereses en verde corporativo, recargos en el
// dorado corporativo, meta en lima) y NU conserva su morado porque es el de su propio logo. Aquí NO va el rojo de
// «mora»: en una cascada de ganancia todo es ingreso, y un rojo se leería como pérdida.
const COLOR_PASO = {
    intereses: COLOR_MARCA.primario,
    recargos: COLOR_MARCA.dorado,
    nu: COLOR_CONCEPTO.nu.hex,
    total: COLOR_MARCA.profundo,
};

const TooltipCascada = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
            <div className="font-black text-gray-700">{d.etiqueta}</div>
            <div className="font-mono font-bold">{fmt(d.delta)}</div>
            {!d.total && <div className="text-gray-500">Acumulado: {fmt(d.acum)}</div>}
        </div>
    );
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
                    <h3 className="text-sm font-black" style={{ color: COLOR_MARCA.profundo }}>De dónde sale la ganancia de {anio}</h3>
                    <p className="text-[11px] text-gray-500">Lo cobrado en el año, por origen. Pesos COP.</p>
                </div>
                {datos && <span className="text-xs font-black font-mono tabular-nums" style={{ color: COLOR_MARCA.primario }}>{fmt(datos.total)}</span>}
            </div>
            {datos ? (
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                    <div className="md:col-span-3 h-52">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={datos.barras} margin={{ top: 20, right: 4, bottom: 0, left: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                                <XAxis dataKey="etiqueta" tick={{ fontSize: 10 }} tickLine={false} interval={0} />
                                <YAxis ticks={ticks} domain={[0, topeEje]} tickFormatter={fmtCorto} tick={{ fontSize: 11 }} width={48} tickLine={false} axisLine={false} />
                                <Tooltip content={<TooltipCascada />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                                {meta > 0 && <ReferenceLine y={meta} stroke={COLOR_MARCA.lima} strokeWidth={2} strokeDasharray="5 4" label={{ value: `Meta ${fmtCorto(meta)}`, position: 'insideTopRight', fontSize: 10, fill: COLOR_MARCA.primario }} />}
                                <Bar dataKey="base" stackId="c" fill="transparent" isAnimationActive={false} />
                                <Bar dataKey="valor" stackId="c" isAnimationActive={false}>
                                    {datos.barras.map((b) => <Cell key={b.clave} fill={COLOR_PASO[b.clave] || COLOR_MARCA.primario} />)}
                                    {/* Cada barra dice cuánto aporta (y la última, el total) sin pasar el cursor. */}
                                    <LabelList dataKey="delta" position="top" formatter={fmtCorto} style={{ fontSize: 11, fontWeight: 800, fill: COLOR_MARCA.profundo }} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <ul className="md:col-span-2 flex flex-col gap-2 text-xs justify-center">
                        {datos.barras.filter(b => !b.total).map((b) => (
                            <li key={b.clave} className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-2 text-gray-600"><span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: COLOR_PASO[b.clave] }} />{b.etiqueta}</span>
                                <span className="font-mono tabular-nums font-bold text-gray-800">{fmtCorto(b.delta)}<span className="text-gray-400 font-sans font-semibold ml-1">{datos.total > 0 ? `${Math.round((b.delta / datos.total) * 100)} %` : ''}</span></span>
                            </li>
                        ))}
                        <li className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2 font-black" style={{ color: COLOR_MARCA.profundo }}>
                            <span>Ganancia total</span><span className="font-mono tabular-nums">{fmtCorto(datos.total)}</span>
                        </li>
                        {meta > 0 && <li className="text-[11px] text-gray-500">{Math.round((datos.total / meta) * 100)} % de la meta anual de {fmtCorto(meta)}.</li>}
                    </ul>
                </div>
            ) : <div className="h-52 rounded-lg bg-gray-100 animate-pulse" />}
        </section>
    );
}
