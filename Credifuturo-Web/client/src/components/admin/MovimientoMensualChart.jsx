import React, { useState } from 'react';
import {
    ResponsiveContainer, ComposedChart, Bar, Line, Cell, XAxis, YAxis,
    CartesianGrid, Tooltip as RechartsTooltip, ReferenceLine
} from 'recharts';
import { Activity, MousePointerClick } from 'lucide-react';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import SectionHeader from '../ui/SectionHeader';

/**
 * "Movimiento mensual" — abonos y retiros/devoluciones por mes, apilados desde
 * cero. Vivía dentro de Evolución de Ahorros; se traslada a Inteligencia
 * Financiera como componente propio (no un bloque inline) para que quien lo
 * necesite en otro lugar lo reutilice sin copiar la definición del gráfico.
 *
 * Interactivo (13 dic 2026, pedido de Vladi):
 *   · `onMesClick(fila)`: tocar una barra marca o desmarca ese mes en el filtro «Meses» de la página. Se
 *     resuelve con la barra tocada (su propio payload), nunca con el índice «activo» del gráfico, que en un
 *     teléfono va retrasado respecto al dedo (lección de la lista de pagos).
 *   · Las filas con `enFiltro === false` se atenúan en vez de desaparecer: el gráfico es el que sirve para
 *     elegir otro mes, así que no se recorta con su propio filtro.
 *   · `tipos` / `onTipoClick`: la leyenda es también el filtro «Movimiento» — tocar «Abonos» o «Retiros»
 *     hace lo mismo que marcarlo arriba.
 *   · «Ver neto» dibuja encima la línea del movimiento neto de cada mes.
 */

// Fuera del componente a propósito: definido dentro, Recharts lo vuelve a montar en cada render.
const TooltipMovimiento = ({ active, payload, label }) => {
    if (!active || !payload || !payload.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-3 shadow-xl text-xs text-left min-w-[170px]">
            <p className="text-gray-400 font-medium mb-1.5">{label}{d.esFuturo ? ' · abonado por adelantado' : ''}</p>
            {d.abonos > 0 && <p className="text-gray-200">Abonos: <span className="font-semibold text-green-400">{fmt(d.abonos)}</span></p>}
            {d.retiros < 0 && <p className="text-gray-200">Devolución / Recargo: <span className="font-semibold text-red-400">{fmt(d.retiros)}</span></p>}
            <div className="h-px bg-gray-800 my-1.5" />
            <p className="text-gray-200">Neto: <span className={`font-semibold ${d.flujo < 0 ? 'text-red-400' : 'text-gray-100'}`}>{fmt(d.flujo)}</span></p>
            {d.enFiltro === false && <p className="text-gray-500 mt-1">Fuera de los meses marcados</p>}
        </div>
    );
};

const LEYENDA = [
    { value: 'abonos', label: 'Abonos', color: '#166534' },
    { value: 'retiros', label: 'Retiros y devoluciones', color: '#dc2626' },
];

const MovimientoMensualChart = ({
    serie,
    subtitulo = 'Abonos en verde · retiros y devoluciones en rojo, hacia abajo ($ COP)',
    onMesClick,
    tipos = [],
    onTipoClick,
}) => {
    const [verNeto, setVerNeto] = useState(false);
    const tipoActivo = (t) => tipos.length === 0 || tipos.includes(t);
    const hayMarcados = (serie || []).some((f) => f.enFiltro === false);
    const opacidad = (f) => (f.enFiltro === false ? 0.25 : 1);
    const alTocar = onMesClick ? (d) => onMesClick(d?.payload ?? d) : undefined;
    const cursor = onMesClick ? { cursor: 'pointer' } : undefined;

    return (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5">
            {/* Encabezado compartido: antes usaba un icono suelto y un título más
                pequeño que el resto de secciones del mismo menú. */}
            <SectionHeader icono={Activity} titulo="Movimiento mensual" subtitulo={subtitulo} className="mb-3" />

            <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
                {LEYENDA.map((l) => {
                    const on = tipoActivo(l.value);
                    return (
                        <button
                            key={l.value}
                            type="button"
                            disabled={!onTipoClick}
                            aria-pressed={on}
                            onClick={() => onTipoClick?.(l.value)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                                on ? 'border-gray-300 bg-white text-gray-700' : 'border-gray-200 bg-gray-50 text-gray-400 line-through'
                            } ${onTipoClick ? 'hover:bg-gray-50' : 'cursor-default'}`}
                            title={onTipoClick ? 'Mostrar u ocultar este tipo de movimiento' : undefined}
                        >
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: l.color, opacity: on ? 1 : 0.35 }} aria-hidden="true" />
                            {l.label}
                        </button>
                    );
                })}
                <button
                    type="button"
                    aria-pressed={verNeto}
                    onClick={() => setVerNeto((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                        verNeto ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                    }`}
                >
                    <span className="h-0.5 w-3 rounded bg-blue-600" aria-hidden="true" /> Ver neto
                </button>
                {onMesClick && (
                    <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-gray-400">
                        <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" />
                        {hayMarcados ? 'Toca una barra para sumar o quitar ese mes' : 'Toca una barra para ver solo ese mes'}
                    </span>
                )}
            </div>

            {(!serie || serie.length === 0) ? (
                <div className="flex h-[230px] items-center justify-center text-sm text-gray-400">
                    No hay movimientos en los años marcados.
                </div>
            ) : (
                <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis dataKey="label" axisLine={false} tickLine={false}
                                tick={{ fill: '#94a3b8', fontSize: 9.5, fontWeight: 600 }} minTickGap={14} />
                            <YAxis axisLine={false} tickLine={false} tickFormatter={fmtCorto}
                                tick={{ fill: '#94a3b8', fontSize: 10 }} width={80} />
                            <RechartsTooltip content={<TooltipMovimiento />} cursor={{ fill: '#f1f5f9' }} />
                            <ReferenceLine y={0} stroke="#9ca3af" strokeWidth={1} />
                            <Bar dataKey="abonos" stackId="a" fill="#166534" radius={[3, 3, 0, 0]} maxBarSize={26}
                                isAnimationActive={false} onClick={alTocar} style={cursor}>
                                {serie.map((f) => <Cell key={`a-${f.key}`} fillOpacity={opacidad(f)} />)}
                            </Bar>
                            <Bar dataKey="retiros" stackId="a" fill="#dc2626" radius={[0, 0, 3, 3]} maxBarSize={26}
                                isAnimationActive={false} onClick={alTocar} style={cursor}>
                                {serie.map((f) => <Cell key={`r-${f.key}`} fillOpacity={opacidad(f)} />)}
                            </Bar>
                            {verNeto && (
                                <Line type="monotone" dataKey="flujo" stroke="#2563eb" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                            )}
                        </ComposedChart>
                    </ResponsiveContainer>
                </div>
            )}
        </div>
    );
};

export default MovimientoMensualChart;
