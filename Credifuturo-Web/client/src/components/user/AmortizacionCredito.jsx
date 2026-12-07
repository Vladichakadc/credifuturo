import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, amortizacionDePrestamo, ticksBonitos } from '../../utils/graficos';

// «¿Cómo se paga mi crédito?» — cada barra es una cuota: abajo el capital que devuelves, arriba los intereses.
// Color fuerte = ya pagada; color claro = por pagar. Capital en el azul de «préstamo» (el mismo de todas las
// pantallas) e intereses en el dorado de la marca. Solo se pintan créditos VIGENTES (el estado real del préstamo,
// no la copia que trae cada cuota): una cuota de un crédito cancelado no se va a pagar.
const VIVOS = ['vigente', 'activo', 'desembolsado'];
const AZUL = COLOR_CONCEPTO.prestamo.hex;
const AZUL_CLARO = '#bfdbfe';
const DORADO = COLOR_MARCA.dorado;
const DORADO_CLARO = '#fef3c7';

// El valor de la cuota se escribe una sola vez por barra, sobre la serie de intereses que tenga algo en esa cuota
// (pagada → `interesPagado`, por pagar → `interesPendiente`). Recharts no dibuja la etiqueta de una barra en cero y
// REINDEXA las que sí dibuja, así que el texto sale de `p.value` (el `valor` de esa cuota), nunca de `barras[p.index]`.
function EtiquetaCuota(p) {
    if (!(Number(p.value) > 0)) return null;
    return <text x={p.x + p.width / 2} y={p.y - 4} textAnchor="middle" style={{ fontSize: 10, fontWeight: 700, fill: '#374151' }}>{fmtCorto(p.value)}</text>;
}

// A nivel de módulo: dentro del componente se remontaría en cada render.
const TooltipCuota = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
            <div className="font-black text-gray-700 mb-1">Cuota {d.n} · {d.etiqueta} · {d.pagada ? 'pagada' : 'por pagar'}</div>
            <div className="flex justify-between gap-4"><span style={{ color: AZUL }}>Capital</span><b className="font-mono">{fmt(d.capital)}</b></div>
            <div className="flex justify-between gap-4"><span className="text-amber-600">Intereses</span><b className="font-mono">{fmt(d.interes)}</b></div>
            <div className="flex justify-between gap-4 border-t border-gray-100 mt-1 pt-1"><span className="text-gray-500">Cuota</span><b className="font-mono">{fmt(d.valor)}</b></div>
        </div>
    );
};

export default function AmortizacionCredito({ payments }) {
    const porCredito = useMemo(() => {
        const mapa = new Map();
        for (const p of payments || []) {
            if (!VIVOS.includes(String(p.estadoPrestamoVivo ?? '').trim().toLowerCase())) continue;
            const id = String(p.idVm ?? '').trim();
            if (!id) continue;
            if (!mapa.has(id)) mapa.set(id, []);
            mapa.get(id).push(p);
        }
        return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
    }, [payments]);

    const [elegido, setElegido] = useState(null);
    const idActivo = porCredito.some(([id]) => id === elegido) ? elegido : porCredito[porCredito.length - 1]?.[0];
    const cuotas = porCredito.find(([id]) => id === idActivo)?.[1];
    const datos = useMemo(() => (cuotas ? amortizacionDePrestamo(cuotas) : null), [cuotas]);
    if (!datos || datos.total === 0) return null;

    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.barras.map(b => b.valor)));
    const conEtiquetas = datos.barras.length <= 14;

    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3" aria-label="Cómo se paga tu crédito">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-bold" style={{ color: COLOR_MARCA.profundo }}>Cómo se paga tu crédito {idActivo}</h3>
                    <p className="text-[11px] text-gray-500">Cada barra es una cuota: capital que devuelves e intereses. Color fuerte = pagada, claro = por pagar. Pesos COP.</p>
                </div>
                {porCredito.length > 1 && (
                    <div className="flex gap-1 flex-wrap" role="tablist" aria-label="Crédito">
                        {porCredito.map(([id]) => (
                            <button key={id} type="button" role="tab" aria-selected={id === idActivo} onClick={() => setElegido(id)}
                                className={`px-2.5 py-1 rounded-md text-xs font-bold border ${id === idActivo ? 'text-white border-transparent' : 'text-gray-600 border-gray-200 bg-white'}`}
                                style={id === idActivo ? { background: COLOR_MARCA.primario } : undefined}>{id}</button>
                        ))}
                    </div>
                )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-gray-50 p-2"><div className="text-[10px] font-black uppercase tracking-wider text-gray-400">Cuotas pagadas</div><div className="font-black font-mono text-gray-800">{datos.pagadas} de {datos.total}</div></div>
                <div className="rounded-lg bg-gray-50 p-2"><div className="text-[10px] font-black uppercase tracking-wider text-gray-400">Capital por pagar</div><div className="font-black font-mono" style={{ color: AZUL }}>{fmt(datos.capitalPendiente)}</div></div>
                <div className="rounded-lg bg-gray-50 p-2"><div className="text-[10px] font-black uppercase tracking-wider text-gray-400">Intereses por pagar</div><div className="font-black font-mono text-amber-600">{fmt(datos.interesPendiente)}</div></div>
            </div>
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={datos.barras} margin={{ top: 18, right: 4, bottom: 0, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                        <XAxis dataKey="etiqueta" tick={{ fontSize: 10 }} tickLine={false} interval={datos.barras.length > 14 ? 1 : 0} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} tick={{ fontSize: 11 }} width={48} tickLine={false} axisLine={false} />
                        <Tooltip content={<TooltipCuota />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                        <Bar dataKey="capitalPagado" stackId="c" fill={AZUL} isAnimationActive={false} />
                        <Bar dataKey="capitalPendiente" stackId="c" fill={AZUL_CLARO} isAnimationActive={false} />
                        <Bar dataKey="interesPagado" stackId="c" fill={DORADO} isAnimationActive={false}>
                            {conEtiquetas && <LabelList dataKey="valor" content={EtiquetaCuota} />}
                        </Bar>
                        <Bar dataKey="interesPendiente" stackId="c" fill={DORADO_CLARO} stroke={DORADO} strokeWidth={1} isAnimationActive={false}>
                            {conEtiquetas && <LabelList dataKey="valor" content={EtiquetaCuota} />}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL }} />Capital</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: DORADO }} />Intereses</span>
            </div>
        </section>
    );
}
