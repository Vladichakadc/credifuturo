import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../../config/api';
import { MESES, fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, ticksBonitos } from '../../utils/graficos';

// Dos preguntas que la banda de cifras no contesta: ¿dónde está el dinero del fondo? y ¿cuánto se espera cobrar
// los próximos meses? Las dos leen `GET /admin/fund/cartera` (definiciones en services/carteraFondo.js); la caja
// viene de `stats.saldoEnBanco`, la misma cifra de la tarjeta «Caja Disponible».
const COLOR_CAPITAL = COLOR_CONCEPTO.prestamo.hex;
const COLOR_INTERES = COLOR_CONCEPTO.ganancia.hex;
const COLOR_VENCIDO = COLOR_CONCEPTO.mora.hex;

// A nivel de módulo: definido dentro del componente se remontaría en cada render.
const TooltipRecaudo = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
            <div className="font-black text-gray-700 mb-1">{d.etiqueta}</div>
            <div className="flex justify-between gap-4"><span style={{ color: d.vencido ? COLOR_VENCIDO : COLOR_CAPITAL }}>Capital</span><b className="font-mono">{fmt(d.capital)}</b></div>
            <div className="flex justify-between gap-4"><span style={{ color: COLOR_INTERES }}>Intereses</span><b className="font-mono">{fmt(d.interes)}</b></div>
            <div className="flex justify-between gap-4 border-t border-gray-100 mt-1 pt-1"><span className="text-gray-500">Total · {d.n} cuota{d.n === 1 ? '' : 's'}</span><b className="font-mono">{fmt(d.total)}</b></div>
        </div>
    );
};

export default function CarteraFondo({ stats }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        api.get('/admin/fund/cartera').then(r => setData(r.data)).catch(() => setError(true));
    }, []);

    const caja = Math.max(0, Number(stats?.saldoEnBanco) || 0);
    const capital = Number(data?.capitalEnLaCalle?.capital) || 0;
    const total = caja + capital;
    const pctCaja = total > 0 ? (caja / total) * 100 : 0;

    const barras = useMemo(() => {
        if (!data?.recaudo) return [];
        const { vencido, meses } = data.recaudo;
        return [
            ...(vencido.total > 0 ? [{ ...vencido, etiqueta: 'Vencido', vencido: true }] : []),
            ...meses.map(m => ({ ...m, etiqueta: `${MESES[m.mes - 1]} ${String(m.anio).slice(2)}`, vencido: false })),
        ];
    }, [data]);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...barras.map(b => b.total)));
    const totalEsperado = barras.filter(b => !b.vencido).reduce((t, b) => t + b.total, 0);

    if (error) {
        return <div className="text-xs text-gray-500 bg-white rounded-xl border border-gray-100 p-4">No se pudo cargar la cartera del fondo. Recarga la página para intentarlo de nuevo.</div>;
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <section className="lg:col-span-2 bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-3 min-w-0" aria-label="Dónde está el dinero del fondo">
                <div>
                    <h3 className="text-sm font-black text-gray-800">Dónde está el dinero del fondo</h3>
                    <p className="text-[11px] text-gray-500">Lo que está disponible en caja frente a lo que está prestado a los socios.</p>
                </div>
                {data ? (
                    <>
                        <div className="flex h-8 rounded-lg overflow-hidden bg-gray-100" role="img" aria-label={`Caja ${pctCaja.toFixed(0)} por ciento, prestado ${(100 - pctCaja).toFixed(0)} por ciento`}>
                            <div style={{ width: `${pctCaja}%`, background: COLOR_CONCEPTO.nu.hex }} className="flex items-center justify-center text-[11px] font-black text-white">{pctCaja >= 12 ? `${pctCaja.toFixed(0)} %` : ''}</div>
                            <div style={{ width: `${100 - pctCaja}%`, background: COLOR_CAPITAL }} className="flex items-center justify-center text-[11px] font-black text-white">{100 - pctCaja >= 12 ? `${(100 - pctCaja).toFixed(0)} %` : ''}</div>
                        </div>
                        <dl className="grid grid-cols-2 gap-2 text-xs">
                            <div><dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_CONCEPTO.nu.hex }} />En caja</dt><dd className="font-black font-mono tabular-nums text-gray-800">{fmt(caja)}</dd></div>
                            <div><dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_CAPITAL }} />Prestado (capital)</dt><dd className="font-black font-mono tabular-nums text-gray-800">{fmt(capital)}</dd></div>
                        </dl>
                        <p className="text-[11px] text-gray-500 leading-snug">
                            El capital prestado es lo que los socios deben hoy, sin intereses. No incluye los intereses por cobrar ni el rendimiento de la cuenta NU.
                            {data.capitalEnLaCalle.estimados > 0 && ` ${data.capitalEnLaCalle.estimados} préstamo${data.capitalEnLaCalle.estimados === 1 ? '' : 's'} sin cuotas cargadas cuenta${data.capitalEnLaCalle.estimados === 1 ? '' : 'n'} por lo prestado.`}
                        </p>
                    </>
                ) : <div className="h-24 rounded-lg bg-gray-100 animate-pulse" />}
            </section>

            <section className="lg:col-span-3 bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-2 min-w-0" aria-label="Recaudo esperado">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                        <h3 className="text-sm font-black text-gray-800">Recaudo esperado, próximos 6 meses</h3>
                        <p className="text-[11px] text-gray-500">Cuotas sin pagar de préstamos vigentes, por mes de vencimiento. Pesos COP.</p>
                    </div>
                    {data && <span className="text-xs font-black font-mono tabular-nums text-gray-800">{fmtCorto(totalEsperado)} <span className="font-sans font-semibold text-gray-500">en 6 meses</span></span>}
                </div>
                {data ? (
                    <>
                        <div className="h-48">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={barras} margin={{ top: 18, right: 4, bottom: 0, left: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                                    <XAxis dataKey="etiqueta" tick={{ fontSize: 11 }} tickLine={false} />
                                    <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} tick={{ fontSize: 11 }} width={48} tickLine={false} axisLine={false} />
                                    <Tooltip content={<TooltipRecaudo />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                                    <Bar dataKey="capital" stackId="a" isAnimationActive={false} fill={COLOR_CAPITAL}
                                        shape={(p) => <rect x={p.x} y={p.y} width={p.width} height={p.height} fill={p.payload.vencido ? COLOR_VENCIDO : COLOR_CAPITAL} />} />
                                    <Bar dataKey="interes" stackId="a" isAnimationActive={false} fill={COLOR_INTERES}>
                                        {/* Etiqueta = el TOTAL del mes, encima de la pila: se lee sin pasar el cursor. */}
                                        <LabelList dataKey="total" position="top" formatter={fmtCorto} style={{ fontSize: 10, fontWeight: 700, fill: '#374151' }} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_CAPITAL }} />Capital</span>
                            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_INTERES }} />Intereses</span>
                            {data.recaudo.vencido.total > 0 && <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_VENCIDO }} />Vencido: {fmt(data.recaudo.vencido.total)} en {data.recaudo.vencido.n} cuota{data.recaudo.vencido.n === 1 ? '' : 's'}, ya debió llegar</span>}
                            {data.recaudo.masAdelante.total > 0 && <span>Más adelante: {fmt(data.recaudo.masAdelante.total)}</span>}
                            {data.recaudo.sinUbicar > 0 && <span className="text-amber-700">{data.recaudo.sinUbicar} cuota{data.recaudo.sinUbicar === 1 ? '' : 's'} con fecha ilegible no se cuenta{data.recaudo.sinUbicar === 1 ? '' : 'n'}</span>}
                        </div>
                    </>
                ) : <div className="h-48 rounded-lg bg-gray-100 animate-pulse" />}
            </section>
        </div>
    );
}
