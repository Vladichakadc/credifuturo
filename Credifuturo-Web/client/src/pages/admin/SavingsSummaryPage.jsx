import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import api from '../../config/api';
import {
    Users, PiggyBank, BarChart3, CheckCircle, CreditCard,
    AlertTriangle, Database, TrendingUp, Landmark,
    ChevronRight, Loader2, RefreshCw, X, Search,
    ShieldAlert, Download, Calendar, ChevronDown, Maximize2
} from 'lucide-react';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros } from '../../components/ui/BarraFiltros';
import ChartExpandModal, { analyzeMonthlyTrend } from '../../components/ChartExpandModal';
import { useUi } from '../../context/UiContext';
import LoanCapacityWidget from '../../components/admin/LoanCapacityWidget';
import EstadoPrestamosSection from '../../components/EstadoPrestamosSection';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip,
    ResponsiveContainer, Cell, LineChart, Line, LabelList, ReferenceLine,
} from 'recharts';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TooltipGrafico, TablaDeDatos } from '../../components/charts/ChartKit';
import { COLOR_MARCA, COLOR_CONCEPTO, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { hoyISO } from '../../utils/fechas';
import {
    MESES_NOMBRE, netoDeAhorro, periodoDeAhorro, estadoDe, filtrarAhorros, crecimientoMismoTramo, tendenciaMensualSocio,
    aniosDeAhorros, resumenAhorros,
} from '../../utils/gestionAhorros';
import { useAniosFondo } from '../../utils/useAniosFondo';
import { pesos, pesosOGuion } from '../../utils/pesos';

// ─── Shared Components ───────────────────────────────────────────────────────

const VerticalStatCard = ({ title, value, description, icon: Icon, color, bgColor, active, onClick, destacada }) => (
    // Antes «Total Ahorrado» se pintaba con el morado de Nu, que en la app significa «dinero en Nu», no «total».
    // Ahora la tarjeta principal (`destacada`) usa el verde de la marca y todas comparten el mismo sistema.
    <button
        type="button"
        onClick={onClick}
        aria-pressed={!!active}
        className={`w-full text-left px-5 py-4 rounded-xl border-2 transition-all duration-200 group flex items-center gap-4 print:break-inside-avoid
            ${active
                ? 'border-brand-primary bg-brand-primary/5 shadow-md shadow-brand-primary/10'
                : destacada
                ? 'border-brand-primary/20 bg-brand-primary/[0.04] hover:border-brand-primary/40 hover:shadow-sm'
                : 'border-gray-100 bg-white hover:border-brand-primary/30 hover:shadow-sm hover:bg-gray-50/80'
            }`}
    >
        <div className={`shrink-0 w-11 h-11 rounded-xl flex items-center justify-center transition-colors
            ${active || destacada ? 'bg-brand-primary/15' : bgColor || 'bg-gray-100'}`}>
            <Icon className={`h-5 w-5 ${active || destacada ? 'text-brand-primary' : color}`} />
        </div>
        <div className="flex-1 min-w-0">
            <p className={`text-[11px] font-semibold uppercase tracking-wide mb-0.5 ${active ? 'text-brand-primary' : 'text-gray-500'}`}>
                {title}
            </p>
            <p className={`text-lg font-bold tabular-nums truncate leading-tight ${active || destacada ? 'text-brand-dark' : 'text-gray-800'}`}>
                {value}
            </p>
            {description && (
                <p className={`text-[11px] mt-0.5 truncate ${active ? 'text-brand-primary/80' : 'text-gray-500'}`}>
                    {description}
                </p>
            )}
        </div>
        {onClick && (
            <ChevronRight className={`h-4 w-4 shrink-0 transition-all duration-200
                ${active ? 'text-brand-primary translate-x-0.5' : 'text-gray-300 group-hover:text-brand-primary/60'}`}
            />
        )}
    </button>
);

const SocioSelect = ({ clients, selectedSocio, onSelect }) => {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef(null);

    useEffect(() => {
        const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const filtered = clients
        .filter(c => c.estatus === 'Activo')
        .filter(c => {
            const full = `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''} ${c.cedula || ''} ${c.customerId || ''}`.toLowerCase();
            return full.includes(search.toLowerCase());
        });

    const label = selectedSocio
        ? `${selectedSocio.name} ${selectedSocio.surname1} ${selectedSocio.surname2 || ''}`.trim()
        : 'Socio: Seleccionar...';

    return (
        <div className="relative w-full" ref={ref}>
            {/* Trigger */}
            <button
                type="button"
                onClick={() => { setOpen(o => !o); setSearch(''); }}
                className={`w-full h-11 flex items-center gap-2 px-3 rounded-xl border transition-colors text-left ${selectedSocio ? 'bg-brand-primary/10 border-brand-primary/40' : 'bg-emerald-50 border-emerald-200'}`}
            >
                <Users className={`h-4 w-4 flex-shrink-0 ${selectedSocio ? 'text-brand-primary' : 'text-emerald-600'}`} />
                <span className={`flex-1 text-sm font-semibold truncate ${selectedSocio ? 'text-gray-800' : 'text-gray-500'}`}>{label}</span>
                {selectedSocio && (
                    <span className="text-[10px] font-bold text-brand-primary/70 bg-brand-primary/10 px-1.5 py-0.5 rounded-full flex-shrink-0">
                        {selectedSocio.customerId || selectedSocio.cedula}
                    </span>
                )}
                <ChevronDown className={`h-4 w-4 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown */}
            {open && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-100 rounded-2xl shadow-2xl z-[60] overflow-hidden">
                    {/* Buscador */}
                    <div className="p-3 border-b border-gray-100">
                        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                            <Search className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                            <input
                                autoFocus
                                aria-label="Buscar socio por nombre o cédula"
                                type="text"
                                placeholder="Buscar por nombre o cédula..."
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                className="flex-1 bg-transparent text-sm outline-none text-gray-700 placeholder:text-gray-400"
                            />
                            {search && (
                                <button onClick={() => setSearch('')} className="text-gray-400 hover:text-gray-600">
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Lista */}
                    <div className="max-h-64 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <p className="text-center text-sm text-gray-400 py-6">Sin resultados</p>
                        ) : filtered.map(c => {
                            const fullName = `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim();
                            const isSelected = selectedSocio?.id === c.id;
                            return (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => { onSelect(c); setOpen(false); setSearch(''); }}
                                    className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors border-b border-gray-50 last:border-0 ${isSelected ? 'bg-brand-primary/8' : 'hover:bg-gray-50'}`}
                                >
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-black ${isSelected ? 'bg-brand-primary text-white' : 'bg-gray-100 text-gray-500'}`}>
                                        {(c.name || '?')[0].toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className={`text-sm font-bold truncate ${isSelected ? 'text-brand-primary' : 'text-gray-800'}`}>{fullName}</p>
                                        <p className="text-[10px] text-gray-400 font-mono">{c.customerId || ''}{c.cedula ? ` · C.C. ${c.cedula}` : ''}</p>
                                    </div>
                                    {isSelected && <CheckCircle className="h-4 w-4 text-brand-primary flex-shrink-0" />}
                                </button>
                            );
                        })}
                    </div>

                    {/* Footer con conteo */}
                    <div className="px-4 py-2 bg-gray-50 border-t border-gray-100">
                        <p className="text-[10px] text-gray-400 font-semibold">{filtered.length} socio{filtered.length !== 1 ? 's' : ''} encontrado{filtered.length !== 1 ? 's' : ''}</p>
                    </div>
                </div>
            )}
        </div>
    );
};

const fmtCur = (v) => pesosOGuion(parseFloat(v));
const fmtVal = (v) => (v === null || v === undefined || v === '') ? <span className="text-gray-300 text-xs italic">—</span> : v;

const SAVINGS_COLS = [
    { key: 'externalId',         label: 'Id_VM',                  minW: 100 },
    { key: 'status',             label: 'Estado',                 minW: 110 },
    { key: 'date',               label: 'Fecha Pago',             minW: 120 },
    { key: 'year',               label: 'Año pago',               minW: 80  },
    { key: 'month',              label: 'Mes pago',               minW: 110 },
    { key: 'penalizacion',       label: 'Penalización',           minW: 110 },
    { key: 'diasPenalizacion',   label: 'Días Penalización',      minW: 110 },
    { key: 'amount',             label: 'Valor Mensual',          minW: 130, isCur: true },
    { key: 'valorAPenalizar',    label: 'Valor a Penalizar',      minW: 130, isCur: true },
    { key: 'valorAhorrado',      label: 'Valor Ahorrado',         minW: 130, isCur: true },
    { key: 'banco',              label: 'Banco',                  minW: 140 },
    { key: 'numeroTransaccion',  label: '# Transacción',          minW: 140 },
    { key: 'origen',             label: 'Desde Cuenta Ahorros',   minW: 180 },
    { key: 'type',               label: 'Tipo de Ahorro',         minW: 130 },
    { key: 'observaciones',      label: 'Observaciones',          minW: 200 },
    { key: 'soporte',            label: 'Soporte',                minW: 100 },
];

const APORTES_COLS = [
    { key: 'externalId',        label: 'Id_AI',                  minW: 80  },
    { key: 'clientCustomerId',  label: 'Customer_id',            minW: 100 },
    { key: 'clientName',        label: 'Nombre',                 minW: 120 },
    { key: 'clientSurname',     label: 'Apellido',               minW: 120 },
    { key: 'status',            label: 'Estado',                 minW: 100 },
    { key: 'date',              label: 'Fecha Pago',             minW: 110 },
    { key: 'year',              label: 'Año',                    minW: 80  },
    { key: 'month',             label: 'Mes',                    minW: 100 },
    { key: 'amount',            label: 'Valor',                  minW: 120, isCur: true },
    { key: 'itemQuantity',      label: 'Item_Quantity',          minW: 100 },
    { key: 'banco',             label: 'Banco',                  minW: 120 },
    { key: 'numeroTransaccion', label: '# Transacción',          minW: 130 },
    { key: 'origen',            label: 'Desde Cuenta de Ahorros', minW: 180 },
];

const SavingsDetail = ({ title, icon: Icon, data, loading, emptyMsg }) => {
    return (
        <>
            <div className="flex items-center justify-between mb-4 shrink-0">
                <div>
                    <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2">
                        <Icon className="h-5 w-5" /> {title}
                    </h2>
                    <p className="text-xs text-gray-400 mt-0.5">Mostrando todos los registros ({data.length}) para el periodo seleccionado</p>
                </div>
            </div>
            {loading ? <div className="flex items-center justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-primary/30" /></div> : data.length === 0 ? <div className="text-center py-16 text-gray-400">{emptyMsg || 'Sin registros para mostrar'}</div> : (
                <div className="overflow-auto print:overflow-visible rounded-lg border border-gray-100 print:border-0 max-h-[500px] print:max-h-none">
                    <table className="text-xs border-collapse w-full" style={{ minWidth: `100%` }}>
                        <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left font-semibold text-gray-500 uppercase tracking-wide text-[10px]">
                            <tr>{SAVINGS_COLS.map(col => <th key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2.5 whitespace-nowrap border-r border-gray-100 last:border-r-0">{col.label}</th>)}</tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {data.map((row, i) => {
                                let rowClass = `transition-colors hover:bg-brand-primary/5 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`;
                                if (row.status === 'Distribucion Intereses Ahorros Mensuales') rowClass = 'transition-colors bg-brand-primary/10 hover:bg-brand-primary/20';
                                else if (row.status === 'Descuento Total Anual Penalizacion') rowClass = 'transition-colors bg-amber-100 hover:bg-amber-200';
                                else if (row.status?.trim() === 'Devolucion Total Intereses Ahorros Mensuales' || row.status?.includes('Devolucion Total Intereses')) rowClass = 'transition-colors bg-purple-100 hover:bg-purple-200';

                                return (
                                <tr key={row.id || i} className={rowClass}>
                                    {SAVINGS_COLS.map(col => (
                                        <td key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2 whitespace-nowrap border-r border-gray-50 last:border-r-0">
                                            {col.isCur ? <span className="font-medium text-gray-800 tabular-nums">{fmtCur(row[col.key])}</span> : 
                                             col.key === 'soporte' ? (
                                                 row.soporte ? (
                                                     <a href={`${api.defaults.baseURL}/admin/savings/${row.id}/soporte`} target="_blank" rel="noreferrer" title={`Descargar soporte`} className="inline-flex items-center gap-1 text-brand-primary hover:text-brand-dark transition-colors font-medium tooltip-trigger">
                                                         <Download className="h-4 w-4" /> Ver
                                                     </a>
                                                 ) : <span className="text-gray-300 italic text-xs">—</span>
                                             ) :
                                             col.key === 'externalId' || col.key === 'clientCustomerId' ? <span className="font-semibold text-brand-primary">{fmtVal(row[col.key])}</span> : col.key === 'status' ? <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${row[col.key] === 'Abono' ? 'bg-green-100 text-green-700' : row[col.key] === 'Distribucion Intereses Ahorros Mensuales' ? 'bg-brand-primary/20 text-brand-dark' : row[col.key] === 'Descuento Total Anual Penalizacion' ? 'bg-amber-200 text-amber-900' : (row[col.key]?.trim() === 'Devolucion Total Intereses Ahorros Mensuales' || row[col.key]?.includes('Devolucion Total Intereses')) ? 'bg-purple-200 text-purple-900' : 'bg-amber-100 text-amber-700'}`}>{row[col.key] || '—'}</span> : <span className="text-gray-700">{fmtVal(row[col.key])}</span>}
                                        </td>
                                    ))}
                                </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </>
    );
};

const AportesDetail = ({ data, loading }) => {
    return (
        <>
            <div className="flex items-center justify-between mb-4 shrink-0">
                <div>
                    <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2"><Database className="h-5 w-5" /> Total Aportes Iniciales</h2>
                    <p className="text-xs text-gray-400 mt-0.5">{data.length} registros · aportes iniciales detectados</p>
                </div>
            </div>
            {loading ? <div className="flex items-center justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-primary/30" /></div> : data.length === 0 ? <div className="text-center py-16 text-gray-400">Sin aportes iniciales para este socio</div> : (
                <div className="overflow-auto print:overflow-visible rounded-lg border border-gray-100 print:border-0 max-h-[500px] print:max-h-none">
                    <table className="text-xs border-collapse w-full" style={{ minWidth: `100%` }}>
                        <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left font-semibold text-gray-500 uppercase tracking-wide text-[10px]">
                            <tr>{APORTES_COLS.map(col => <th key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2.5 whitespace-nowrap border-r border-gray-100 last:border-r-0">{col.label}</th>)}</tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {data.map((row, i) => (
                                <tr key={row.id || i} className={`transition-colors hover:bg-brand-primary/5 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`}>
                                    {APORTES_COLS.map(col => (
                                        <td key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2 whitespace-nowrap border-r border-gray-50 last:border-r-0">
                                            {col.isCur ? <span className="font-medium text-gray-800 tabular-nums">{fmtCur(row[col.key])}</span> : col.key === 'externalId' || col.key === 'clientCustomerId' ? <span className="font-semibold text-brand-primary">{fmtVal(row[col.key])}</span> : col.key === 'status' ? <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${row[col.key] === 'Abono' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{row[col.key] || '—'}</span> : <span className="text-gray-700">{fmtVal(row[col.key])}</span>}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </>
    );
};

const PALETA_ANIOS = ['#166534', '#d97706', '#0891b2', '#be185d'];

const TooltipTendencia = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return (
        <TooltipGrafico titulo={label}
            filas={payload.filter((p) => p.value !== null && p.value !== undefined).map((p) => ({
                color: p.value < 0 ? COLOR_CONCEPTO.mora.hex : (p.color || p.payload?.color || COLOR_MARCA.primario),
                etiqueta: p.name, valor: pesos(p.value),
            }))} />
    );
};

export const MonthlySavingsTrendChart = ({ data, availableYears, selectedYear, mesesMarcados = [], onMesClick }) => {
    const filas = data || [];
    const variosAnios = selectedYear === 'Todos' && (availableYears || []).length > 1;
    const anios = useMemo(() => [...(availableYears || [])].map(String).sort((a, b) => Number(b) - Number(a)), [availableYears]);
    const anioUnico = selectedYear !== 'Todos' ? String(selectedYear) : (anios.length === 1 ? anios[0] : null);
    const lineas = variosAnios ? anios.slice(0, 4) : [];
    const colorDe = (anio) => PALETA_ANIOS[anios.indexOf(String(anio))] || '#6b7280';
    const marcado = (m) => !mesesMarcados.length || mesesMarcados.map(Number).includes(Number(m));

    const clave = anioUnico && filas.some((d) => d[anioUnico] !== undefined) ? anioUnico : 'monto';
    const valores = variosAnios ? filas.flatMap((d) => lineas.map((y) => d[y] || 0)) : filas.map((d) => d[clave] || 0);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...valores));
    const minimo = Math.min(0, ...valores);
    const { maxIdx, lastIdx } = useMemo(() => {
        let maxIdx = -1; let lastIdx = -1; let max = 0;
        filas.forEach((d, i) => { const v = d[clave] || 0; if (v > max) { max = v; maxIdx = i; } if (v) lastIdx = i; });
        return { maxIdx, lastIdx };
    }, [filas, clave]);

    if (!filas.length) return null;

    const etiquetaSelectiva = ({ x, y, width, value, index }) => {
        if (!value || (index !== maxIdx && index !== lastIdx)) return null;
        return (
            <text x={Number(x) + Number(width) / 2} y={Number(y) - 8} textAnchor="middle" fontSize={10} fontWeight={700} fill={TEMA_GRAFICO.tinta}>
                {pesos(value)}
            </text>
        );
    };
    const alTocar = onMesClick ? (d) => onMesClick((d?.payload ?? d)?.monthInt) : undefined;

    return (
        <div className="w-full h-full flex flex-col">
            {variosAnios && (
                <div className="flex flex-wrap items-center gap-3 mb-2 text-[11px] font-semibold text-gray-600" aria-label="Años">
                    {lineas.map((y) => (
                        <span key={y} className="inline-flex items-center gap-1.5">
                            <span className="inline-block w-4 h-[3px] rounded-full" style={{ background: colorDe(y) }} aria-hidden="true" />{y}
                        </span>
                    ))}
                    {anios.length > 4 && <span className="text-gray-400">· {anios.length - 4} año(s) más en la tabla</span>}
                </div>
            )}
            <div className="flex-1 min-h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                    {variosAnios ? (
                        <LineChart data={filas} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                            <CartesianGrid {...PROPS_GRILLA} />
                            <XAxis dataKey="name" {...PROPS_EJE_X} interval={0} />
                            <YAxis {...PROPS_EJE_Y} ticks={minimo < 0 ? undefined : ticks} domain={[minimo, tope]} tickFormatter={(v) => pesos(v)} />
                            <RechartsTooltip content={<TooltipTendencia />} cursor={{ stroke: TEMA_GRAFICO.cursor }} />
                            {minimo < 0 && <ReferenceLine y={0} stroke={TEMA_GRAFICO.ejeTexto} />}
                            {[...lineas].reverse().map((y) => (
                                <Line key={y} type="monotone" dataKey={y} name={`Año ${y}`} stroke={colorDe(y)} strokeWidth={2}
                                    dot={{ r: 4, fill: colorDe(y), stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
                            ))}
                        </LineChart>
                    ) : (
                        <BarChart data={filas} margin={{ top: 28, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                            <CartesianGrid {...PROPS_GRILLA} />
                            <XAxis dataKey="name" {...PROPS_EJE_X} interval={0} />
                            <YAxis {...PROPS_EJE_Y} ticks={minimo < 0 ? undefined : ticks} domain={[minimo, tope]} tickFormatter={(v) => pesos(v)} />
                            <RechartsTooltip content={<TooltipTendencia />} cursor={{ fill: TEMA_GRAFICO.grilla }} />
                            {minimo < 0 && <ReferenceLine y={0} stroke={TEMA_GRAFICO.ejeTexto} />}
                            <Bar dataKey={clave} name={anioUnico ? `Año ${anioUnico}` : 'Ahorro mensual'} radius={[4, 4, 0, 0]} maxBarSize={24}
                                isAnimationActive={false} onClick={alTocar} style={onMesClick ? { cursor: 'pointer' } : undefined}>
                                {filas.map((d) => (
                                    <Cell key={d.name} fill={(d[clave] || 0) < 0 ? COLOR_CONCEPTO.mora.hex : COLOR_MARCA.primario}
                                        fillOpacity={marcado(d.monthInt) ? 1 : 0.25} />
                                ))}
                                <LabelList dataKey={clave} content={etiquetaSelectiva} />
                            </Bar>
                        </BarChart>
                    )}
                </ResponsiveContainer>
            </div>
            <div className="mt-2 print:hidden">
                <TablaDeDatos
                    columnas={[{ clave: 'mes', etiqueta: 'Mes' }, ...(variosAnios ? anios : [anioUnico || 'monto']).map((y) => ({
                        clave: y, etiqueta: y === 'monto' ? 'Ahorro' : y, alinear: 'der',
                    }))]}
                    filas={filas.map((d) => {
                        const f = { mes: d.name };
                        (variosAnios ? anios : [clave]).forEach((y) => { f[y === clave && !variosAnios ? (anioUnico || 'monto') : y] = pesos(d[y] || 0); });
                        return f;
                    })}
                />
            </div>
        </div>
    );
};

const DefaultDetail = () => (
    <div className="flex flex-col items-center justify-center h-full py-24 text-center">
        <div className="w-16 h-16 rounded-full bg-brand-primary/10 flex items-center justify-center mb-4"><ChevronRight className="h-8 w-8 text-brand-primary/40" /></div>
        <h3 className="text-lg font-semibold text-gray-500 mb-2">Análisis de Ahorros</h3>
        <p className="text-sm text-gray-400 max-w-xs">Selecciona un socio para ver su resumen financiero completo.</p>
    </div>
);

// ─── Main SavingsSummaryPage ───────────────────────────────────────────────────

const SavingsSummaryPage = ({ socioId = null, onSocioChange = null }) => {
    const { toast } = useUi();
    const [activeCard, setActiveCard] = useState(null);
    const [loading, setLoading] = useState(false);
    // Años marcados (selección múltiple); [] = todos (components/ui/MultiSelect). `selectedYear` queda como la lectura
    // «un año o Todos» que entienden el gráfico de tendencia y su análisis; con varios años marcados se les pasa 'Todos'
    // y solo los años marcados (`aniosGrafico`), de modo que el gráfico dibuja una línea por cada uno.
    const [selectedYears, setSelectedYears] = useState([]);
    const selectedYear = selectedYears.length === 1 ? selectedYears[0] : 'Todos';
    const textoAnios = selectedYears.length === 0 ? null : [...selectedYears].sort().join(' + ');
    const [availableYears, setAvailableYears] = useState([]);
    // El filtro de año ofrece también los años del fondo que aún no tienen ahorro del socio (2027, 2028…): así se
    // ve de una vez que un año futuro está vacío o qué cuotas adelantadas ya tiene. El gráfico, sin año marcado,
    // dibuja solo los años con ahorro para no llenarse de líneas en cero.
    const fondo = useAniosFondo();
    const opcionesAnio = React.useMemo(() => [...new Set([...availableYears.map(String), ...fondo.anios.map(String)])]
        .sort((a, b) => Number(b) - Number(a)), [availableYears, fondo.anios]);
    // Filtros nuevos (15 dic 2026), también de selección múltiple: mes y estado de la cuota. Todos los filtros miran
    // el PERIODO DE LA CUOTA (anioAbonado/mesAbonado), no la fecha de consignación: así coinciden con Gestión de Ahorros.
    const [selectedMonths, setSelectedMonths] = useState([]);
    const [selectedEstados, setSelectedEstados] = useState([]);
    
    // Partner Selection
    const [clients, setClients] = useState([]);
    const [selectedSocio, setSelectedSocio] = useState(null);
    const [socioSearch, setSocioSearch] = useState('');
    const [showSocioList, setShowSocioList] = useState(false);

    const [rawSavings, setRawSavings] = useState([]);
    const [rawAportes, setRawAportes] = useState([]);
    const [socioLoans, setSocioLoans] = useState([]);
    const [loadingLoans, setLoadingLoans] = useState(false);
    const [socioPayments, setSocioPayments] = useState([]);
    const [loadingPayments, setLoadingPayments] = useState(false);
    
    // Loan Analysis State
    const [loanAnalysis, setLoanAnalysis] = useState(null);
    const [loadingAnalysis, setLoadingAnalysis] = useState(false);

    const [expandTrendChart, setExpandTrendChart] = useState(false);
    // Año en curso por el reloj de Bogotá (antes salía del reloj del equipo).
    const hoy = hoyISO();
    const currentYear = Number(hoy.slice(0, 4));

    const fmt = pesos;

    // Load initial client list (skip if socio is locked)
    useEffect(() => {
        const fetchClients = async () => {
            try {
                const res = await api.get('/admin/clients/list');
                if (res.data?.ok && Array.isArray(res.data.data)) setClients(res.data.data.filter(c => c.estatus === 'Activo'));
            } catch (err) { console.error('Error fetching clients:', err.message); }
        };
        fetchClients();
    }, []);


    // Fetch data for selected socio
    const fetchData = useCallback(async (cedula) => {
        if (!cedula) return;
        setLoading(true);
        try {
            let mySavings, myAportes;
            {
                const [resSavings, resAportes] = await Promise.all([
                    api.get('/admin/savings/list'),
                    api.get('/admin/savings/list?type=Aporte Inicial')
                ]);

                const allSavings = resSavings.data?.ok && Array.isArray(resSavings.data.data) ? resSavings.data.data : [];
                const allAportes = resAportes.data?.ok && Array.isArray(resAportes.data.data) ? resAportes.data.data : [];

                const socioFilter = (arr) => arr.filter(s => 
                    String(s.clientCedula) === String(cedula) || 
                    String(s.clientCustomerId) === String(cedula)
                );

                mySavings = socioFilter(allSavings.filter(s => s.type !== 'Aporte Inicial'));
                myAportes = socioFilter(allAportes);
            }

            setRawSavings(mySavings);
            setRawAportes(myAportes);

            const years = new Set();
            // Años por periodo de la cuota, igual que el filtro.
            aniosDeAhorros([...mySavings, ...myAportes]).forEach(y => years.add(String(y)));
            setAvailableYears(Array.from(years).sort((a, b) => b - a));
        } catch (err) {
            toast.error('Error al cargar datos del socio');
            console.error('Error fetching socio data:', err.message);
        } finally {
            setLoading(false);
        }
    }, [toast]);

    const handleSelectSocio = ( socio ) => {
        setSelectedSocio(socio);
        setSocioSearch(`${socio.name} ${socio.surname1} ${socio.surname2 || ''}`.trim());
        setShowSocioList(false);
        setSelectedYears([]);
        setSelectedMonths([]);
        setSelectedEstados([]);
        setActiveCard('savings');
        fetchData(socio.cedula);
        if (onSocioChange) onSocioChange(socio);

        {
            // Fetch loans for this socio (admin endpoints)
            setSocioLoans([]);
            setLoadingLoans(true);
            api.get('/admin/disbursed-loans/list')
                .then(res => {
                    const all = res.data?.ok && Array.isArray(res.data.data) ? res.data.data : [];
                    setSocioLoans(all.filter(l => l.clientId === socio.id || String(l.clientCedula) === String(socio.cedula)));
                })
                .catch(() => {})
                .finally(() => setLoadingLoans(false));

            // Fetch loan payments for this socio
            setSocioPayments([]);
            setLoadingPayments(true);
            api.get(`/admin/payments/list?clientId=${socio.id}`)
                .then(res => {
                    const all = res.data?.ok && Array.isArray(res.data.data) ? res.data.data : [];
                    setSocioPayments(all.filter(p => p.clientId === socio.id || String(p.clientCedula) === String(socio.cedula)));
                })
                .catch(() => {})
                .finally(() => setLoadingPayments(false));
        }

        // Fetch loan capacity analysis
        setLoanAnalysis(null);
        setLoadingAnalysis(true);
        api.get(`/admin/clients/${socio.id}/loan-capacity`)
            .then(res => setLoanAnalysis(res.data))
            .catch(() => {})
            .finally(() => setLoadingAnalysis(false));
    };

    // El socio llega por la dirección (?socio=<id>, desde la tabla de supervisión): se elige en cuanto carga la lista.
    useEffect(() => {
        if (!socioId || !clients.length) return;
        if (selectedSocio && String(selectedSocio.id) === String(socioId)) return;
        const socio = clients.find(c => String(c.id) === String(socioId));
        if (socio) handleSelectSocio(socio);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [socioId, clients]);

    const filteredClients = clients.filter(c => {
        const fullName = `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.toLowerCase();
        const search = socioSearch.toLowerCase();
        return fullName.includes(search) || (c.cedula && c.cedula.includes(search));
    });

    // Filtros activos. Año, mes y estado miran el periodo de la cuota; el gráfico de tendencia omite el filtro de mes
    // (lo atenúa en vez de recortarlo) para que se vea el año completo.
    const filtros = React.useMemo(() => ({ anios: selectedYears, meses: selectedMonths, estados: selectedEstados }),
        [selectedYears, selectedMonths, selectedEstados]);
    const ordenarAhorros = (arr) => arr.sort((a, b) => {
        const dateA = a.date ? new Date(a.date).getTime() : 0;
        const dateB = b.date ? new Date(b.date).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;
        const pa = periodoDeAhorro(a); const pb = periodoDeAhorro(b);
        if ((pb.anio || 0) !== (pa.anio || 0)) return (pb.anio || 0) - (pa.anio || 0);
        return (pb.mes || 0) - (pa.mes || 0);
    });
    const filteredSavings = React.useMemo(() => ordenarAhorros(filtrarAhorros(rawSavings, filtros)), [rawSavings, filtros]);
    const filteredAportes = React.useMemo(() => filtrarAhorros(rawAportes, filtros), [rawAportes, filtros]);
    const estadosDisponibles = React.useMemo(() => {
        const m = new Map();
        [...rawSavings, ...rawAportes].forEach(r => { const e = estadoDe(r); m.set(e, (m.get(e) || 0) + 1); });
        return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => ({ value: e, label: e, hint: `${n}` }));
    }, [rawSavings, rawAportes]);
    const filtrosActivos = contarFiltros(selectedYears, selectedMonths, selectedEstados);
    const limpiarFiltros = () => { setSelectedYears([]); setSelectedMonths([]); setSelectedEstados([]); };
    const alternarMes = (m) => { if (!m) return; setSelectedMonths(prev => prev.map(Number).includes(Number(m)) ? prev.filter(x => Number(x) !== Number(m)) : [...prev, String(m)]); };

    const userStats = React.useMemo(() => {
        // Sumas en NETO (lo que de verdad queda ahorrado: valorAhorrado, o bruto menos penalidad si falta).
        // Antes se tomaba `valorAhorrado || amount`, que con un neto de 0 tomaba el bruto.
        const sumNeto = (arr) => arr.reduce((acc, s) => acc + netoDeAhorro(s), 0);
        const totalSavings = sumNeto(filteredSavings);
        const totalInitialContributions = sumNeto(filteredAportes);
        // Cada estado suma el neto de SUS filas. Antes sumaba el bruto y metía todas las penalidades en un estado
        // inventado «Descuento Total Anual Penalizacion», que además juntaba filas de otros estados en su detalle.
        const statusMap = {};
        [...filteredSavings, ...filteredAportes].forEach(item => {
            const st = estadoDe(item);
            statusMap[st] = (statusMap[st] || 0) + netoDeAhorro(item);
        });
        // Penalidades: siguen los filtros. Sin filtros, todo el historial (antes miraba en silencio solo el año del equipo).
        let totalDiasPenalizacion = 0;
        let totalValorPenalizarAnual = 0;
        filteredSavings.forEach(s => {
            totalDiasPenalizacion += parseInt(s.diasPenalizacion || 0, 10) || 0;
            totalValorPenalizarAnual += Math.max(0, parseFloat(s.valorAPenalizar || 0) || 0);
        });
        // Tendencia: filtra y agrupa por el MISMO campo (periodo de la cuota). Antes filtraba por `year` y agrupaba por
        // `anioAbonado`, así una cuota de dic. pagada en enero caía en un año que el filtro no mostraba.
        const filasTendencia = filtrarAhorros(rawSavings, filtros, { omitir: ['meses'] });
        const monthlyTrend = tendenciaMensualSocio(filasTendencia, availableYears);
        const resumen = resumenAhorros(filteredSavings);
        const crecimiento = crecimientoMismoTramo(filtrarAhorros(rawSavings, filtros, { omitir: ['anios'] }), hoy,
            selectedYears.length ? Math.max(...selectedYears.map(Number)) : null);

        return {
            totalSavings,
            totalInitialContributions,
            totalAhorradoGeneral: totalSavings + totalInitialContributions,
            monthlyTrend,
            statusMap,
            totalDiasPenalizacion,
            totalValorPenalizarAnual,
            promedioMensual: resumen.promedioMensual,
            mesesConAhorro: resumen.mesesConAhorro,
            crecimiento,
        };
    }, [filteredSavings, filteredAportes, rawSavings, filtros, availableYears, selectedYears, hoy]);

    // Años que dibuja el gráfico cuando se mira «Todos»: todos, o solo los marcados si son varios.
    const aniosGrafico = React.useMemo(
        () => (selectedYears.length > 1 ? availableYears.filter(y => selectedYears.includes(String(y))) : availableYears),
        [availableYears, selectedYears]);

    // Altura dinámica del gráfico de tendencia: crece con más años y con picos más altos
    const trendChartHeight = React.useMemo(() => {
        const trend = userStats?.monthlyTrend;
        if (!trend?.length) return 340;

        const nYears = selectedYear === 'Todos' ? aniosGrafico.length : 1;
        const maxVal = trend.reduce((max, d) => {
            const v = selectedYear === 'Todos'
                ? aniosGrafico.reduce((m, yr) => Math.max(m, d[yr] || 0), 0)
                : (d.monto || 0);
            return Math.max(max, v);
        }, 0);

        let h = 300;
        if (nYears >= 2) h += (nYears - 1) * 55;  // espacio extra por serie adicional
        if (maxVal > 300000)  h += 50;              // picos altos necesitan más eje Y
        if (maxVal > 800000)  h += 60;
        if (maxVal > 1500000) h += 40;

        return Math.min(Math.max(h, 300), 620);     // entre 300px y 620px
    }, [userStats?.monthlyTrend, aniosGrafico, selectedYear]);

    const periodoTxt = [
        textoAnios,
        selectedMonths.length ? [...selectedMonths].map(Number).sort((a, b) => a - b).map(m => MESES_NOMBRE[m - 1]?.slice(0, 3)).join(', ') : null,
    ].filter(Boolean).join(' · ') || 'Todo el historial';
    const cre = userStats.crecimiento;
    const cards = [
        { id: 'totalAhorrado', title: 'Total Ahorrado', value: loading ? '…' : fmt(userStats.totalAhorradoGeneral), description: `Cuotas + aportes · ${periodoTxt}`, icon: PiggyBank, color: 'text-brand-primary', bgColor: 'bg-brand-primary/10', destacada: true },
        { id: 'savings', title: 'Capital Ahorrado', value: loading ? '…' : fmt(userStats.totalSavings), description: 'Cuotas mensuales, neto', icon: PiggyBank, color: 'text-emerald-600', bgColor: 'bg-emerald-50', panel: 'savings' },
        { id: 'aportes', title: 'Total Aportes Iniciales', value: loading ? '…' : fmt(userStats.totalInitialContributions), icon: Database, color: 'text-amber-600', bgColor: 'bg-amber-50', panel: 'aportes' },
        { id: 'promedioMensual', title: 'Promedio mensual', value: loading ? '…' : fmt(userStats.promedioMensual), description: `${userStats.mesesConAhorro} mes(es) con ahorro`, icon: BarChart3, color: 'text-sky-700', bgColor: 'bg-sky-50' },
        { id: 'crecimiento', title: `Crecimiento ${cre.anio} vs ${cre.anioPrevio}`, value: loading ? '…' : (cre.pct === null ? 'Sin base' : `${cre.pct >= 0 ? '+' : ''}${cre.pct.toFixed(1)} %`), description: cre.pct === null ? `Sin ahorro en ${cre.anioPrevio} para comparar` : `Mismo tramo: ${cre.tramo}`, icon: TrendingUp, color: cre.pct !== null && cre.pct < 0 ? 'text-rose-600' : 'text-emerald-600', bgColor: cre.pct !== null && cre.pct < 0 ? 'bg-rose-50' : 'bg-emerald-50' },
        { id: 'penalizacion', title: 'Penalización', value: loading ? '…' : fmt(userStats.totalValorPenalizarAnual), description: `${userStats.totalDiasPenalizacion} días de mora · ${periodoTxt}`, icon: ShieldAlert, color: 'text-rose-600', bgColor: 'bg-rose-50', panel: 'penalizacion' },
    ];

    const statusCards = Object.keys(userStats.statusMap || {}).filter(n => n !== 'Activo' && n !== 'Abono').map(stName => {
        let style = { icon: AlertTriangle, color: 'text-slate-500', bgColor: 'bg-slate-50' };
        if (stName === 'Abono') style = { icon: CheckCircle, color: 'text-emerald-600', bgColor: 'bg-emerald-50' };
        else if (stName === 'Distribucion Intereses Ahorros Mensuales') style = { icon: Landmark, color: 'text-amber-700', bgColor: 'bg-amber-50' };
        return { 
            id: `status-${stName}`,
            panel: `status-${stName}`,
            title: stName, 
            value: fmt(userStats.statusMap[stName]), 
            description: `Neto · ${periodoTxt}`,
            ...style 
        };
    });

    const renderDetail = () => {
        if (!selectedSocio) return <DefaultDetail />;
        
        if (activeCard === 'savings') {
            return <SavingsDetail title="Capital Ahorrado" icon={PiggyBank} data={filteredSavings} loading={loading} emptyMsg="Sin registros de ahorro para este socio" />;
        }
        
        if (activeCard === 'aportes') {
            return <AportesDetail data={filteredAportes} loading={loading} />;
        }

        if (activeCard === 'penalizacion') {
            const recordsWithPenalty = filteredSavings.filter(s => 
                (parseInt(s.diasPenalizacion) > 0) || (parseFloat(s.valorAPenalizar) > 0)
            );
            const title = 'Cuotas con penalización';
            const icon = ShieldAlert;

            return (
                <SavingsDetail 
                    title={title} 
                    icon={icon} 
                    data={recordsWithPenalty}  
                    loading={loading} 
                    emptyMsg="No hay registros con penalizaciones en este periodo" 
                />
            );
        }

        if (activeCard && activeCard.startsWith('status-')) {
            const stName = activeCard.replace('status-', '');
            // Merge both datasets to find records with this status
            const allRecords = [...filteredSavings, ...filteredAportes];
            // El detalle muestra exactamente las filas que suma la tarjeta.
            const recordsWithStatus = allRecords.filter(r => estadoDe(r) === stName);
            const style = statusCards.find(c => c.title === stName) || { icon: AlertTriangle };

            return (
                <SavingsDetail 
                    title={`Detalle: ${stName}`} 
                    icon={style.icon} 
                    data={recordsWithStatus}  
                    loading={loading} 
                    emptyMsg={`No hay registros con estado "${stName}"`} 
                />
            );
        }

        return <DefaultDetail />;
    };

    return (
        <div className="space-y-5">
            {/* Título de página */}
            <div className="flex items-center gap-3 print:hidden">
                <div className="p-2 bg-brand-primary rounded-xl shadow-sm shadow-brand-primary/20">
                    <PiggyBank className="h-5 w-5 text-white" />
                </div>
                <div>
                    {/* Sin título propio: lo da el encabezado del layout. Queda el
                        nombre del socio consultado, que es justo lo que cambia de
                        una consulta a otra y el encabezado no puede saber. */}
                    <h1 className="text-xl font-black text-gray-900 leading-none">{selectedSocio ? `${selectedSocio.name || ''} ${selectedSocio.surname1 || ''} ${selectedSocio.surname2 || ''}`.trim() : 'Elige un socio'}</h1>
                    <p className="text-[11px] text-gray-400 font-semibold mt-0.5 uppercase tracking-wide">Estado de cuenta individual</p>
                </div>
            </div>
            <style>{`
                @media print {
                    @page { size: A4 landscape; margin: 12mm 15mm; }
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: white !important; font-family: 'Inter', sans-serif !important; }

                    /* ── Hide UI ── */
                    .print\\:hidden { display: none !important; }

                    /* ── Layout: remove specific overflow/height clipping ONLY for main scrolling containers ── */
                    .overflow-y-auto, .overflow-auto, .max-h-\\[640px\\], .max-h-\\[500px\\], .max-h-\\[480px\\] {
                        overflow: visible !important; 
                        max-height: none !important; 
                    }
                    main, main > div { max-width: none !important; width: 100% !important; }

                    /* ── Spacing: collapse margins/paddings for density ── */
                    .space-y-5 > * + * { margin-top: 12px !important; }
                    .mt-5 { margin-top: 12px !important; }
                    .mt-4 { margin-top: 8px !important; }
                    .mb-4 { margin-bottom: 8px !important; }
                    .mb-6 { margin-bottom: 12px !important; }
                    .p-6  { padding: 12px !important; }
                    .p-5  { padding: 10px !important; }
                    .py-4 { padding-top: 8px !important; padding-bottom: 8px !important; }
                    .gap-5 { gap: 12px !important; }
                    .gap-4 { gap: 8px !important; }
                    .gap-3 { gap: 6px !important; }

                    /* ── Charts: fixed compact height ── */
                    .recharts-responsive-container { width: 100% !important; min-width: auto !important; }
                    .h-\\[320px\\], .print\\:h-\\[300px\\] { height: 220px !important; }

                    /* ── Typography & Elements ── */
                    .text-lg { font-size: 14px !important; }
                    .text-base { font-size: 13px !important; }
                    .text-sm { font-size: 12px !important; }
                    .text-xs { font-size: 11px !important; }
                    .text-\\[11px\\] { font-size: 10px !important; }
                    .text-\\[10px\\] { font-size: 9px !important; }
                    
                    /* ── Modern Borders & Cards ── */
                    .border { border-color: #e2e8f0 !important; }
                    .rounded-2xl, .rounded-xl, .rounded-lg { border-radius: 8px !important; }
                    .shadow-sm, .shadow-md, .shadow-lg { box-shadow: none !important; }
                    .bg-white { background: white !important; }
                    .bg-gray-50 { background: #f8fafc !important; }

                    /* ── Tables: Executive styling ── */
                    table { width: 100% !important; border-collapse: collapse !important; }
                    thead { display: table-header-group !important; }
                    th { background-color: #f1f5f9 !important; color: #334155 !important; font-weight: 700 !important; border-bottom: 2px solid #cbd5e1 !important; padding: 6px 8px !important; }
                    td { padding: 6px 8px !important; border-bottom: 1px solid #f1f5f9 !important; color: #475569 !important; }
                    tr { page-break-inside: avoid !important; }
                    tr:nth-child(even) td { background-color: #f8fafc !important; }

                    /* ── Avoid Page Breaks inside Cards ── */
                    .rounded-2xl { page-break-inside: avoid !important; }
                    .print\\:break-inside-avoid { page-break-inside: avoid !important; }

                    /* ── Colors ── */
                    .bg-brand-primary { background-color: #14532d !important; color: white !important; }
                    .text-brand-primary { color: #14532d !important; }
                }
            `}</style>
            
            {/* INFORME HEADER - SOLO PARA IMPRESIÓN */}
            <div className="hidden print:flex justify-between items-end mb-6 pb-4 border-b-4 border-brand-primary break-inside-avoid">
                <div>
                    <h1 className="text-3xl font-black uppercase tracking-widest text-brand-primary mb-1">Informe de Estado de Cuenta</h1>
                    <p className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Credifuturo - Resumen Financiero Ejecutivo</p>
                </div>
                {selectedSocio && (
                    <div className="text-right">
                        <h2 className="text-xl font-bold text-gray-900 flex items-center justify-end gap-2">
                            <Users className="h-5 w-5 text-brand-primary" />
                            {selectedSocio.name} {selectedSocio.surname1} {selectedSocio.surname2 || ''}
                        </h2>
                        <p className="text-gray-500 font-mono text-sm font-semibold mt-1">C.C. {selectedSocio.cedula}</p>
                    </div>
                )}
            </div>
            
            {/* Filtros: el socio (sujeto de la página), año, mes y estado (selección múltiple), arriba de las tarjetas,
                gráficas y detalle; todos los recortan a la vez. «Limpiar» quita año, mes y estado pero deja al socio elegido: sin socio la página queda vacía, y elegir
                a otro es cambiar de pantalla, no quitar un filtro. */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                className="relative z-50"
                nota={!selectedSocio ? 'Elige un socio para ver su estado de cuenta' : 'Año, mes y estado de la cuota · tocar un mes del gráfico también filtra'}
                acciones={<>
                    <button
                        onClick={() => window.print()}
                        className="bg-brand-primary hover:bg-brand-dark text-white px-4 h-9 rounded-xl font-bold text-xs uppercase tracking-widest shadow-lg shadow-brand-primary/20 transition-all active:scale-95 flex items-center gap-2 group"
                    >
                        <Download className="h-4 w-4 group-hover:-translate-y-1 transition-transform" /> Informe PDF
                    </button>
                    <button onClick={() => selectedSocio && fetchData(selectedSocio.cedula)} title="Recargar" className="h-9 px-3 rounded-xl bg-brand-primary text-white hover:bg-brand-dark transition-all shadow-lg shadow-brand-primary/20 active:scale-95"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
                </>}
            >
                <SocioSelect clients={clients} selectedSocio={selectedSocio} onSelect={handleSelectSocio} />
                <MultiSelect label="Año" icon={Calendar} selected={selectedYears} onChange={setSelectedYears}
                    options={opcionesAnio.map(y => ({ value: y, label: y }))} />
                <MultiSelect label="Mes" icon={Calendar} selected={selectedMonths} onChange={setSelectedMonths}
                    options={MESES_NOMBRE.map((m, i) => ({ value: String(i + 1), label: m }))} />
                <MultiSelect label="Estado" icon={CheckCircle} selected={selectedEstados} onChange={setSelectedEstados}
                    searchable options={estadosDisponibles} />
            </BarraFiltros>

            {!selectedSocio ? (
                <Card className="py-20"><DefaultDetail /></Card>
            ) : (
                <>
                    {userStats.totalAhorradoGeneral > 0 && (
                        <div className="w-full print:break-inside-avoid">
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 flex flex-col print:h-[400px] print:shadow-none print:border-gray-200 transition-all duration-500"
                                style={{ height: trendChartHeight }}>
                                <h2 className="text-lg font-bold text-brand-primary mb-4 flex items-center gap-2">
                                    <TrendingUp className="h-5 w-5" /> Ahorro por mes de la cuota
                                    <button onClick={() => setExpandTrendChart(true)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-xs font-bold shadow-sm active:scale-95 transition-all duration-200 print:hidden" title="Ampliar y analizar">
                                        <Maximize2 className="h-3.5 w-3.5" />
                                        <span>Ampliar y analizar</span>
                                    </button>
                                </h2>
                                <div className="flex-1 min-h-[300px]"><MonthlySavingsTrendChart data={userStats.monthlyTrend} availableYears={aniosGrafico} selectedYear={selectedYear} mesesMarcados={selectedMonths} onMesClick={alternarMes} /></div>
                            </div>
                        </div>
                    )}
                    <ChartExpandModal
                        isOpen={expandTrendChart}
                        onClose={() => setExpandTrendChart(false)}
                        title="Ahorro Mensual — Tendencia por Mes Consignado"
                        analysisResult={analyzeMonthlyTrend(
                            userStats.monthlyTrend,
                            selectedYear,
                            aniosGrafico,
                            rawSavings,
                            { name: `${selectedSocio?.name || ''} ${selectedSocio?.surname1 || ''}`.trim(), customerId: selectedSocio?.customerId }
                        )}
                    >
                        <MonthlySavingsTrendChart data={userStats.monthlyTrend} availableYears={aniosGrafico} selectedYear={selectedYear} mesesMarcados={selectedMonths} />
                    </ChartExpandModal>

                    <div className="flex flex-col lg:flex-row print:block items-start gap-5 min-h-[580px] print:min-h-0 w-full mt-4">
                        <div className="w-full lg:w-72 print:w-full shrink-0 flex flex-col print:block gap-3">
                            <div className="space-y-3 print:space-y-0 print:grid print:grid-cols-3 print:gap-4 print:mb-6">
                                {cards.map(card => (
                                    <VerticalStatCard key={card.id} {...card} active={!!card.panel && activeCard === card.panel}
                                        onClick={card.panel ? () => setActiveCard(activeCard === card.panel ? null : card.panel) : undefined} />
                                ))}
                            </div>
                            <div className="mt-4 mb-2 flex items-center gap-2 px-1 print:mt-6 print:mb-4"><div className="h-px bg-gray-100 print:bg-gray-300 flex-1" /><span className="text-[10px] font-bold text-gray-400 print:text-gray-600 uppercase tracking-widest whitespace-nowrap">Resumen Histórico del Socio</span><div className="h-px bg-gray-100 print:bg-gray-300 flex-1" /></div>
                            <div className="grid grid-cols-1 print:grid-cols-3 gap-3 print:gap-4">
                                {statusCards.map((card, i) => (
                                    <VerticalStatCard 
                                        key={i} 
                                        {...card} 
                                        active={activeCard === card.panel} 
                                        onClick={() => activeCard === card.panel ? setActiveCard(null) : setActiveCard(card.panel)} 
                                    />
                                ))}
                            </div>
                        </div>
                        <div className="flex-1 min-w-0 bg-white rounded-2xl border border-gray-100 shadow-sm p-6 overflow-y-auto print:hidden max-h-[640px]">{renderDetail()}</div>
                    </div>

                    {/* ── Préstamos del Socio ──────────────────────────────── */}
                    {(loadingLoans || socioLoans.length > 0) && (
                        <div className="w-full mt-5 bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2">
                                        <CreditCard className="h-5 w-5" /> Préstamos del Socio
                                    </h2>
                                    <p className="text-xs text-gray-400 mt-0.5">
                                        {socioLoans.length} préstamo{socioLoans.length !== 1 ? 's' : ''} registrado{socioLoans.length !== 1 ? 's' : ''} · {selectedSocio?.name} {selectedSocio?.surname1}
                                    </p>
                                </div>
                            </div>
                            {loadingLoans ? (
                                <div className="flex items-center justify-center py-10"><Loader2 className="h-7 w-7 animate-spin text-brand-primary/30" /></div>
                            ) : (
                                <div className="overflow-auto rounded-lg border border-gray-100 max-h-[480px] print:overflow-visible print:max-h-none print:border-gray-200">
                                    <table className="text-xs border-collapse w-full">
                                        <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left font-bold text-gray-500 uppercase tracking-wide text-[10px]">
                                            <tr>
                                                <th className="px-3 py-2.5 whitespace-nowrap">ID</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap">Estado</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap">Fecha Desembolso</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap">Año</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap text-right">Valor Prestado</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap text-center">Cuotas</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap text-center">Interés</th>
                                                <th className="px-3 py-2.5 whitespace-nowrap">Banco</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {socioLoans.map((loan, i) => {
                                                const isActive = loan.estado === 'Activo' || loan.estado === 'Vigente';
                                                const isCanceled = loan.estado === 'Cancelado' || loan.estado === 'Pagado';
                                                return (
                                                    <tr key={loan.id || i} className={`transition-colors hover:bg-brand-primary/5 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}>
                                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                                            <span className="font-bold text-brand-primary bg-brand-primary/10 px-2 py-0.5 rounded text-[11px]">{loan.idVm || loan.externalId || `#${loan.id}`}</span>
                                                        </td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                isActive ? 'bg-emerald-100 text-emerald-700' :
                                                                isCanceled ? 'bg-gray-100 text-gray-500' :
                                                                'bg-amber-100 text-amber-700'
                                                            }`}>{loan.estado || '—'}</span>
                                                        </td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{loan.fechaPrestamo || loan.fechaDesembolso || loan.date || '—'}</td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600 font-mono">{loan.anioDesembolso || '—'}</td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-gray-800 tabular-nums">
                                                            {loan.valorPrestado ? `${pesos(loan.valorPrestado)}` : '—'}
                                                        </td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-center text-gray-600">{loan.numeroCuotas || loan.cuotas || '—'}</td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-center text-gray-600">
                                                            {loan.interesMensual !== null && loan.interesMensual !== undefined ? `${parseFloat((Number(loan.interesMensual) * 100).toFixed(2))}%` : '—'}
                                                        </td>
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{loan.banco || loan.modalidad || '—'}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr className="bg-gray-100 border-t-2 border-gray-200">
                                                <td colSpan={4} className="px-3 py-2 text-[10px] font-black text-gray-600 uppercase">Total desembolsado</td>
                                                <td className="px-3 py-2 text-right font-black text-brand-primary tabular-nums text-sm">
                                                    {pesos(socioLoans.reduce((s, l) => s + parseFloat(l.valorPrestado || 0), 0))}
                                                </td>
                                                <td colSpan={3}></td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── Estado de Préstamos (Cuotas) ────────────────────────── */}
                    {(loadingPayments || socioPayments.length > 0) && (
                        <EstadoPrestamosSection
                            payments={socioPayments}
                            loans={socioLoans}
                            loading={loadingPayments}
                            socioName={`${selectedSocio?.name || ''} ${selectedSocio?.surname1 || ''}`.trim()}
                        />
                    )}

                    {/* SOLO IMPRESIÓN: Tabla forzada de Capital Ahorrado que abarca todo el ancho necesario */}
                    <div className="hidden print:block w-full mt-8 break-before-auto">
                        <div className="bg-white rounded-2xl print:border-none print:shadow-none">
                            <SavingsDetail
                                title="Capital Ahorrado - Lista Completa"
                                icon={PiggyBank}
                                data={filteredSavings}
                                loading={loading}
                                emptyMsg="Sin registros de ahorro para este socio"
                            />
                        </div>
                    </div>


                    {/* Analizador de Capacidad de Préstamo */}
                    {(loadingAnalysis || loanAnalysis) && (
                        <LoanCapacityWidget analysis={loanAnalysis} loading={loadingAnalysis} />
                    )}

                </>
            )}
        </div>
    );
};

const Card = ({ children, className = '', style }) => <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-6 ${className}`} style={style}>{children}</div>;

export default SavingsSummaryPage;
