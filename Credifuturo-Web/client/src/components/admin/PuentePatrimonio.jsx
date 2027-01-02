import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, patrimonioMensual } from '../../utils/savingsSeries';
import { puentePatrimonio } from '../../utils/puentePatrimonio';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { hoyISO } from '../../utils/fechas';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// «¿Por qué cambió?»: el gráfico de puente de ChikidsTV aplicado al patrimonio de los socios. El mini-gráfico de la banda
// dice QUE creció; este dice cuándo. Una salida va en gris con su signo «−», no en rojo: aquí el rojo significa mora.
const colorDe = (d) => (d.total ? COLOR_MARCA.profundo : d.negativo ? '#64748b' : COLOR_CONCEPTO.ahorro.hex);
const conSigno = (b) => (b.total ? fmt(b.delta) : `${b.delta < 0 ? '−' : '+'}${fmt(Math.abs(b.delta))}`);
const Segmento = crearSegmento({ serie: 'valor', orden: ['valor'], relleno: colorDe });

// El tramo arriba y el año debajo: en el celular las seis etiquetas en un renglón se montan unas sobre otras.
const EtiquetaTramo = ({ x, y, payload }) => {
    const [tramo, anio] = String(payload.value).split(' ');
    return (
        <text x={x} y={y} textAnchor="middle" fontSize={10} fill={TEMA_GRAFICO.ejeTexto}>
            <tspan x={x} dy={10}>{tramo}</tspan>{anio && <tspan x={x} dy={12}>20{anio}</tspan>}
        </text>
    );
};

const TooltipPuente = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.etiqueta} filas={[{ color: colorDe(d), etiqueta: d.total ? 'Patrimonio' : d.negativo ? 'Salió' : 'Entró', valor: fmt(Math.abs(d.delta)) }]}
        pie={d.total ? undefined : { etiqueta: 'Patrimonio al cierre', valor: fmt(d.acum) }} />;
};

export default function PuentePatrimonio({ evol }) {
    const [ancho, setAncho] = useState(1000);
    const angosto = ancho < 480; // sin eje Y: cada barra ya lleva su cifra
    const hoy = hoyISO();
    const p = useMemo(() => puentePatrimonio(patrimonioMensual(evol?.patrimonio?.porMes, Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)))), [evol, hoy]);
    if (!p) return null;
    const { ticks, tope } = ticksBonitos(Math.max(...p.barras.map((b) => b.base + b.valor)));
    const sube = p.cambio >= 0;
    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-3 min-w-0" aria-label="Por qué cambió el patrimonio">
            <div>
                <h3 className="text-base font-bold text-gray-900">
                    {p.cambio === 0 ? `El patrimonio está igual que hace ${p.meses} meses` : `En ${p.meses} meses el patrimonio ${sube ? 'creció' : 'bajó'} ${fmt(Math.abs(p.cambio))}`}
                </h3>
                <p className="text-xs text-gray-500">
                    Ahorros y aportes de los socios activos, por el día en que entró o salió la plata. Pesos COP.
                    {p.mejor.delta > 0 && ` Lo que más sumó: ${p.mejor.etiqueta}, con ${fmt(p.mejor.delta)}.`}
                </p>
            </div>
            <div className="h-60">
                <ResponsiveContainer width="100%" height="100%" onResize={(w) => setAncho(w)}>
                    <BarChart data={p.barras} margin={{ top: 34, right: angosto ? 10 : 4, bottom: 0, left: angosto ? 10 : 0 }} barCategoryGap="25%">
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} height={34} tick={<EtiquetaTramo />} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmt} {...PROPS_EJE_Y} hide={angosto} />
                        <Tooltip content={<TooltipPuente />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                        <Bar dataKey="base" stackId="p" fill="transparent" isAnimationActive={false} />
                        <Bar dataKey="valor" stackId="p" maxBarSize={44} isAnimationActive={false} shape={Segmento}>
                            {/* El signo sale de la propia barra: «+» entró, «−» salió. */}
                            <LabelList dataKey={(b) => b.delta} content={<EtiquetaBarraPesos tamano={angosto ? 9 : 11} peso={600} color={TEMA_GRAFICO.tinta} cuantos={p.barras.length}
                                formato={(v) => { const b = p.barras.find((x) => x.delta === v); return b ? conSigno(b) : fmt(v); }} />} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                {[['Patrimonio', COLOR_MARCA.profundo], ['Entró', COLOR_CONCEPTO.ahorro.hex], ...(p.barras.some((b) => b.negativo) ? [['Salió', '#64748b']] : [])].map(([t, c]) => (
                    <li key={t} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{t}</li>
                ))}
            </ul>
            <TablaDeDatos
                columnas={[{ clave: 't', etiqueta: 'Tramo' }, { clave: 'd', etiqueta: 'Entró o salió', alinear: 'der' }, { clave: 'a', etiqueta: 'Patrimonio', alinear: 'der' }]}
                filas={p.barras.map((b) => ({ t: b.etiqueta, d: b.total ? '' : conSigno(b), a: fmt(b.acum) }))} />
        </section>
    );
}
