import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_MARCA, ticksBonitos } from '../../utils/graficos';

// «¿Cómo ha crecido mi ahorro?» — el total acumulado mes a mes. El último punto es el «Total ahorrado» de la
// tarjeta (todas las filas del socio, aportes y devoluciones incluidos), y se escribe en grande: una línea sin su
// cifra final obliga a adivinarla. Verde de la marca, porque es ahorro.
const TooltipAcum = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
            <div className="font-black text-gray-700">{d.label}</div>
            <div className="flex justify-between gap-4"><span className="text-gray-500">Acumulado</span><b className="font-mono">{fmt(d.acum)}</b></div>
            <div className="flex justify-between gap-4"><span className="text-gray-500">Ese mes</span><b className="font-mono">{d.flujo >= 0 ? '' : '−'}{fmt(Math.abs(d.flujo))}</b></div>
        </div>
    );
};

export default function AhorroAcumulado({ acumulado }) {
    const serie = acumulado?.serie || [];
    if (serie.length < 2) return null;
    const { ticks, tope } = ticksBonitos(Math.max(0, ...serie.map(s => s.acum)));
    const primero = serie[0], ultimo = serie[serie.length - 1];
    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3 mt-8" aria-label="Cómo ha crecido tu ahorro">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-bold" style={{ color: COLOR_MARCA.profundo }}>Cómo ha crecido tu ahorro</h3>
                    <p className="text-[11px] text-gray-500">Total acumulado mes a mes, de {primero.label} a {ultimo.label}. Pesos COP.</p>
                </div>
                <div className="text-right">
                    <div className="text-[10px] font-black uppercase tracking-wider text-gray-400">Total ahorrado</div>
                    <div className="text-xl font-black font-mono tabular-nums" style={{ color: COLOR_MARCA.primario }}>{fmt(acumulado.total)}</div>
                </div>
            </div>
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={serie} margin={{ top: 8, right: 22, bottom: 0, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} tickLine={false} interval={serie.length > 14 ? Math.ceil(serie.length / 8) - 1 : 0} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} tick={{ fontSize: 11 }} width={48} tickLine={false} axisLine={false} />
                        <Tooltip content={<TooltipAcum />} />
                        <Area type="monotone" dataKey="acum" stroke={COLOR_MARCA.primario} fill={COLOR_MARCA.primario} fillOpacity={0.15} strokeWidth={2.5} isAnimationActive={false}
                            dot={serie.length <= 14 ? { r: 3, fill: COLOR_MARCA.primario } : false} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </section>
    );
}
