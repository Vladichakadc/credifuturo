import ListaMovil from '../../components/ui/ListaMovil';
import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import api from '../../config/api';
import {
    Users, PiggyBank, CheckCircle, CreditCard,
    TrendingUp, Layers, ArrowLeftRight, ListChecks,
    ChevronRight, Loader2, RefreshCw, X, Search,
    Download, Calendar, ChevronDown, Maximize2
} from 'lucide-react';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { CampoBusqueda, contarFiltros } from '../../components/ui/BarraFiltros';
import GraficoIngresos from '../../components/resumen/GraficoIngresos';
import TablaIngresos from '../../components/resumen/TablaIngresos';
import TarjetasSocio from '../../components/resumen/TarjetasSocio';
import UtilidadesDelSocio from '../../components/resumen/UtilidadesDelSocio';
import {
    CONCEPTO, CONCEPTOS, SENTIDOS, conceptoDe, filtrarIngresos, repartosDelSocio, resumenIngresos, serieIngresos, tablaIngresos,
} from '../../utils/ingresosSocio';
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
import { hoyISO, fechaCorta } from '../../utils/fechas';
import {
    MESES_NOMBRE, netoDeAhorro, periodoDeAhorro, filtrarAhorros, crecimientoMismoTramo, tendenciaMensualSocio,
    aniosDeAhorros, resumenAhorros,
} from '../../utils/gestionAhorros';
import { useAniosFondo } from '../../utils/useAniosFondo';
import { pesos, pesosOGuion } from '../../utils/pesos';

// ─── Shared Components ───────────────────────────────────────────────────────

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

// Un enlace directo a la ruta llegaba sin la sesión y el servidor lo rechazaba: se pide con el cliente de la API.
const bajarSoporteAhorro = async (row) => {
    try {
        const res = await api.get(`/admin/savings/${row.id}/soporte`, { responseType: 'blob' });
        const url = window.URL.createObjectURL(new Blob([res.data]));
        const a = document.createElement('a');
        a.href = url;
        a.download = row.soporte?.name || 'soporte';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
    } catch (err) {
        console.error('No se pudo descargar el soporte:', err);
    }
};

const SAVINGS_COLS = [
    { key: 'externalId',         label: 'ID',                  minW: 100 },
    { key: 'status',             label: 'Estado',                 minW: 110 },
    { key: 'date',               label: 'Fecha de pago',             minW: 120 },
    { key: 'year',               label: 'Año de pago',               minW: 80  },
    { key: 'month',              label: 'Mes de pago',               minW: 110 },
    { key: 'penalizacion',       label: 'Con recargo',           minW: 110 },
    { key: 'diasPenalizacion',   label: 'Días de retraso',      minW: 110 },
    { key: 'amount',             label: 'Valor pagado',          minW: 130, isCur: true },
    { key: 'valorAPenalizar',    label: 'Recargo',      minW: 130, isCur: true },
    { key: 'valorAhorrado',      label: 'Ahorrado (neto)',         minW: 130, isCur: true },
    { key: 'banco',              label: 'Banco',                  minW: 140 },
    { key: 'numeroTransaccion',  label: '# Transacción',          minW: 140 },
    { key: 'origen',             label: 'Cuenta de origen',   minW: 180 },
    { key: 'type',               label: 'Tipo',         minW: 130 },
    { key: 'observaciones',      label: 'Observaciones',          minW: 200 },
    { key: 'soporte',            label: 'Soporte',                minW: 100 },
];

const SavingsDetail = ({ title, icon: Icon, data, loading, emptyMsg, sinTitulo = false, conSoporte = true }) => {
    // El enlace del soporte apunta a la ruta del administrador; el socio descarga el suyo desde el extracto de «Mi cuenta».
    const cols = conSoporte ? SAVINGS_COLS : SAVINGS_COLS.filter(c => c.key !== 'soporte');
    return (
        <>
            <div className="flex items-center justify-between mb-4 shrink-0">
                <div>
                    {!sinTitulo && (
                        <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2">
                            <Icon className="h-5 w-5" /> {title}
                        </h2>
                    )}
                    <p className="text-xs text-gray-400 mt-0.5">Mostrando todos los registros ({data.length}) para el periodo seleccionado</p>
                </div>
            </div>
            {loading ? <div className="flex items-center justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-primary/30" /></div> : data.length === 0 ? <div className="text-center py-16 text-gray-400">{emptyMsg || 'Sin registros para mostrar'}</div> : (
                <>
                {/* Teléfono: una tarjeta por movimiento (una tabla de 16 columnas obliga a arrastrar en horizontal). */}
                <ul className="sm:hidden print:hidden flex flex-col gap-2 max-h-[520px] overflow-y-auto" aria-label="Movimientos">
                    {data.map((row, i) => {
                        const n = netoDeAhorro(row);
                        const c = CONCEPTO[conceptoDe(row)];
                        return (
                            <li key={row.id || i} className="rounded-xl border border-gray-100 bg-white p-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="flex items-center gap-1.5 text-xs font-bold text-gray-800"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: c.color }} aria-hidden="true" />{c.etiqueta}</p>
                                        <p className="mt-0.5 text-[11px] text-gray-500">{row.externalId || '—'} · {fechaCorta(row.date)}</p>
                                    </div>
                                    <p className={`shrink-0 text-sm font-black tabular-nums ${n < 0 ? 'text-red-600' : 'text-gray-900'}`}>{pesos(n)}</p>
                                </div>
                                {(parseInt(row.diasPenalizacion, 10) > 0 || row.banco) && (
                                    <p className="mt-1 text-[11px] text-gray-500">
                                        {parseInt(row.diasPenalizacion, 10) > 0 && <span className="font-semibold text-red-600">{row.diasPenalizacion} día(s) tarde · </span>}{row.banco || ''}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <div className="hidden sm:block print:block overflow-auto print:overflow-visible rounded-lg border border-gray-100 print:border-0 max-h-[500px] print:max-h-none">
                    <table className="text-xs border-collapse w-full" style={{ minWidth: `100%` }}>
                        <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left font-semibold text-gray-500 uppercase tracking-wide text-[10px]">
                            <tr>{cols.map(col => <th key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2.5 whitespace-nowrap border-r border-gray-100 last:border-r-0">{col.label}</th>)}</tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {data.map((row, i) => {
                                let rowClass = `transition-colors hover:bg-brand-primary/5 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`;
                                if (row.status === 'Distribucion Intereses Ahorros Mensuales') rowClass = 'transition-colors bg-brand-primary/10 hover:bg-brand-primary/20';
                                else if (row.status === 'Aporte Anual') rowClass = 'transition-colors bg-cyan-50 hover:bg-cyan-100';
                                else if (row.status === 'Descuento Total Anual Penalizacion') rowClass = 'transition-colors bg-amber-100 hover:bg-amber-200';
                                else if (row.status?.trim() === 'Devolucion Total Intereses Ahorros Mensuales' || row.status?.includes('Devolucion Total Intereses')) rowClass = 'transition-colors bg-purple-100 hover:bg-purple-200';

                                return (
                                <tr key={row.id || i} className={rowClass}>
                                    {cols.map(col => (
                                        <td key={col.key} style={{ minWidth: col.minW }} className="px-3 py-2 whitespace-nowrap border-r border-gray-50 last:border-r-0">
                                            {col.isCur ? <span className="font-medium text-gray-800 tabular-nums">{fmtCur(row[col.key])}</span> : 
                                             col.key === 'soporte' ? (
                                                 row.soporte ? (
                                                     <button type="button" onClick={() => bajarSoporteAhorro(row)} title={`Descargar ${row.soporte.name || 'soporte'}`} className="inline-flex items-center gap-1 text-brand-primary hover:text-brand-dark transition-colors font-medium tooltip-trigger">
                                                         <Download className="h-4 w-4" /> Descargar
                                                     </button>
                                                 ) : <span className="text-gray-300 italic text-xs">—</span>
                                             ) :
                                             col.key === 'externalId' || col.key === 'clientCustomerId' ? <span className="font-semibold text-brand-primary">{fmtVal(row[col.key])}</span> : col.key === 'status' ? <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${row[col.key] === 'Abono' ? 'bg-green-100 text-green-700' : row[col.key] === 'Distribucion Intereses Ahorros Mensuales' ? 'bg-brand-primary/20 text-brand-dark' : row[col.key] === 'Aporte Anual' ? 'bg-cyan-100 text-cyan-800' : row[col.key] === 'Descuento Total Anual Penalizacion' ? 'bg-amber-200 text-amber-900' : (row[col.key]?.trim() === 'Devolucion Total Intereses Ahorros Mensuales' || row[col.key]?.includes('Devolucion Total Intereses')) ? 'bg-purple-200 text-purple-900' : 'bg-amber-100 text-amber-700'}`}>{row[col.key] || '—'}</span> : <span className="text-gray-700">{col.key === 'date' ? fechaCorta(row.date) : fmtVal(row[col.key])}</span>}
                                        </td>
                                    ))}
                                </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                </>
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

// `mio`: la misma ficha para el propio socio dentro de «Mi Panel» (pedido de Vladi, 31 dic 2026). Lee SOLO las rutas /my/*
// —que ya devuelven únicamente lo del socio de la sesión—, no ofrece elegir otro socio y no enlaza el soporte del admin.
// La vista del administrador no cambia: sin `mio` todo corre exactamente como antes.
const SavingsSummaryPage = ({ socioId = null, onSocioChange = null, mio = false }) => {
    const submenu = useSubmenu('fichaSocio');
    const { toast } = useUi();
    const [detalleAbierto, setDetalleAbierto] = useState(true);
    const [soloPenalizadas, setSoloPenalizadas] = useState(false);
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
    const [selectedConceptos, setSelectedConceptos] = useState([]);
    const [selectedSentidos, setSelectedSentidos] = useState([]);
    const [busqueda, setBusqueda] = useState('');
    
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

    // Load initial client list (skip if socio is locked)
    useEffect(() => {
        if (mio) return;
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
            if (mio) {
                const [resSavings, resAportes] = await Promise.all([
                    api.get('/admin/my/savings'),
                    api.get('/admin/my/initial-contributions')
                ]);
                mySavings = resSavings.data?.ok && Array.isArray(resSavings.data.data) ? resSavings.data.data : [];
                myAportes = resAportes.data?.ok && Array.isArray(resAportes.data.data) ? resAportes.data.data : [];
            } else {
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
    }, [toast, mio]);

    const handleSelectSocio = ( socio ) => {
        setSelectedSocio(socio);
        setSocioSearch(`${socio.name} ${socio.surname1} ${socio.surname2 || ''}`.trim());
        setShowSocioList(false);
        setSelectedYears([]);
        setSelectedMonths([]);
        setSelectedConceptos([]);
        setSelectedSentidos([]);
        setBusqueda('');
        setSoloPenalizadas(false);
        fetchData(socio.cedula);
        if (onSocioChange) onSocioChange(socio);

        {
            // Fetch loans for this socio (admin endpoints; el socio, las suyas)
            setSocioLoans([]);
            setLoadingLoans(true);
            api.get(mio ? '/admin/my/loans' : '/admin/disbursed-loans/list')
                .then(res => {
                    const all = res.data?.ok && Array.isArray(res.data.data) ? res.data.data : [];
                    setSocioLoans(all.filter(l => l.clientId === socio.id || String(l.clientCedula) === String(socio.cedula)));
                })
                .catch(() => {})
                .finally(() => setLoadingLoans(false));

            // Fetch loan payments for this socio
            setSocioPayments([]);
            setLoadingPayments(true);
            api.get(mio ? '/admin/my/payments' : `/admin/payments/list?clientId=${socio.id}`)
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
        api.get(mio ? '/admin/my/loan-capacity' : `/admin/clients/${socio.id}/loan-capacity`)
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

    // En «Mi Panel» el socio es quien tiene la sesión: se carga su perfil y se elige solo.
    useEffect(() => {
        if (!mio) return;
        let vivo = true;
        api.get('/admin/my/profile')
            .then(res => { if (vivo) handleSelectSocio(res.data?.data ?? res.data); })
            .catch(() => { if (vivo) toast.error('No se pudo cargar tu información. Intenta de nuevo.'); });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mio]);

    const filteredClients = clients.filter(c => {
        const fullName = `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.toLowerCase();
        const search = socioSearch.toLowerCase();
        return fullName.includes(search) || (c.cedula && c.cedula.includes(search));
    });

    // Filtros activos. Año y mes miran el periodo de la cuota; concepto y sentido (entra / sale) clasifican cada movimiento
    // (utils/ingresosSocio.js). Todo —tarjetas, gráfico, tabla y detalle— sale de las MISMAS filas filtradas. El gráfico
    // de tendencia omite el filtro de mes (lo atenúa en vez de recortarlo) para que se vea el año completo.
    const filtros = React.useMemo(() => ({ anios: selectedYears, meses: selectedMonths, conceptos: selectedConceptos, sentidos: selectedSentidos, busqueda }),
        [selectedYears, selectedMonths, selectedConceptos, selectedSentidos, busqueda]);
    const todas = React.useMemo(() => [...rawSavings, ...rawAportes], [rawSavings, rawAportes]);
    const nombreDe = React.useCallback((r) => `${r.numeroTransaccion || ''} ${r.banco || ''} ${r.status || ''}`, []);
    const ordenarAhorros = (arr) => arr.sort((a, b) => {
        const dateA = a.date ? new Date(a.date).getTime() : 0;
        const dateB = b.date ? new Date(b.date).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;
        const pa = periodoDeAhorro(a); const pb = periodoDeAhorro(b);
        if ((pb.anio || 0) !== (pa.anio || 0)) return (pb.anio || 0) - (pa.anio || 0);
        return (pb.mes || 0) - (pa.mes || 0);
    });
    const filtradas = React.useMemo(() => ordenarAhorros([...filtrarIngresos(todas, filtros, { nombreDe })]), [todas, filtros, nombreDe]);
    const tabla = React.useMemo(() => tablaIngresos(filtradas), [filtradas]);
    const serie = React.useMemo(() => serieIngresos(filtrarIngresos(todas, filtros, { omitir: ['anios', 'meses'], nombreDe }),
        { anios: selectedYears, meses: selectedMonths }, hoy), [todas, filtros, nombreDe, selectedYears, selectedMonths, hoy]);
    // La utilidad de un reparto se arma con TODAS sus líneas: el aporte anual de la utilidad 2026 está acreditado a 2027,
    // y con el año 2026 marcado quedaría fuera. Por eso estas filas no se recortan por año, mes, concepto ni sentido.
    const repartos = React.useMemo(() => repartosDelSocio(filtrarIngresos(todas, filtros, { omitir: ['anios', 'meses', 'conceptos', 'sentidos'], nombreDe }))
        .filter(r => !selectedYears.length || selectedYears.includes(String(r.anio))), [todas, filtros, nombreDe, selectedYears]);
    const resumen = React.useMemo(() => ({ ...resumenIngresos(filtradas), repartos, ultimoReparto: repartos.length ? repartos[repartos.length - 1] : null }), [filtradas, repartos]);
    const conceptosDisponibles = React.useMemo(() => CONCEPTOS.map(c => ({
        value: c.id, label: c.etiqueta, hint: `${todas.filter(r => conceptoDe(r) === c.id).length}`,
    })).filter(o => o.hint !== '0'), [todas]);
    const hayFiltroBusqueda = busqueda.trim().length > 0;
    const filtrosActivos = contarFiltros(selectedYears, selectedMonths, selectedConceptos, selectedSentidos, hayFiltroBusqueda ? busqueda : '') + (soloPenalizadas ? 1 : 0);
    const limpiarFiltros = () => { setSelectedYears([]); setSelectedMonths([]); setSelectedConceptos([]); setSelectedSentidos([]); setBusqueda(''); setSoloPenalizadas(false); };
    const alternarMes = (m) => { if (!m) return; setSelectedMonths(prev => prev.map(Number).includes(Number(m)) ? prev.filter(x => Number(x) !== Number(m)) : [...prev, String(m)]); };
    const alternarAnio = (a) => { if (!a) return; setSelectedYears(prev => prev.map(String).includes(String(a)) ? prev.filter(x => String(x) !== String(a)) : [...prev, String(a)]); };
    // Tocar una celda, un concepto o un año de la tabla marca esos filtros (y tocarlo de nuevo los quita).
    const alSeleccionar = ({ concepto, anio }) => {
        if (concepto && anio) {
            const yaEsta = selectedConceptos.length === 1 && selectedConceptos[0] === concepto && selectedYears.length === 1 && selectedYears[0] === String(anio);
            setSelectedConceptos(yaEsta ? [] : [concepto]); setSelectedYears(yaEsta ? [] : [String(anio)]);
        } else if (concepto) {
            setSelectedConceptos(selectedConceptos.length === 1 && selectedConceptos[0] === concepto ? [] : [concepto]);
        } else if (anio) alternarAnio(anio);
        setDetalleAbierto(true);
    };
    const alTocarBarra = (b) => { if (b?.mes) alternarMes(b.mes); else if (b?.anio) alternarAnio(b.anio); };

    const userStats = React.useMemo(() => {
        // Penalidades: siguen los filtros. Sin filtros, todo el historial.
        // Tendencia: filtra y agrupa por el MISMO campo (periodo de la cuota). Antes filtraba por `year` y agrupaba por
        // `anioAbonado`, así una cuota de dic. pagada en enero caía en un año que el filtro no mostraba.
        const filasTendencia = filtrarAhorros(rawSavings, filtros, { omitir: ['meses'] });
        const monthlyTrend = tendenciaMensualSocio(filasTendencia, availableYears);
        // El promedio y el crecimiento miden el ahorro mensual: no se mueven con el filtro de concepto ni de movimiento.
        const rs = resumenAhorros(filtrarIngresos(rawSavings, filtros, { omitir: ['conceptos', 'sentidos'], nombreDe }));
        const crecimiento = crecimientoMismoTramo(filtrarAhorros(rawSavings, filtros, { omitir: ['anios'] }), hoy,
            selectedYears.length ? Math.max(...selectedYears.map(Number)) : null);
        return { monthlyTrend, promedioMensual: rs.promedioMensual, mesesConAhorro: rs.mesesConAhorro, crecimiento };
    }, [rawSavings, filtros, nombreDe, availableYears, selectedYears, hoy]);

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

    // El detalle muestra exactamente los movimientos que suman las cifras de arriba (con «solo cuotas con penalización»
    // cuando se toca esa tarjeta).
    const detalleFilas = React.useMemo(() => (soloPenalizadas
        ? filtradas.filter(s => (parseInt(s.diasPenalizacion, 10) > 0) || (parseFloat(s.valorAPenalizar) > 0)) : filtradas), [filtradas, soloPenalizadas]);
    const tituloDetalle = soloPenalizadas ? 'Cuotas con penalización'
        : selectedConceptos.length ? selectedConceptos.map(id => CONCEPTOS.find(c => c.id === id)?.etiqueta).filter(Boolean).join(' + ') : 'Movimientos del socio';

    return (
        <div className="space-y-5">
            {/* Título de página */}
            {!mio && <div className="flex items-center gap-3 print:hidden">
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
            </div>}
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
                nota={!selectedSocio ? 'Elige un socio para ver su estado de cuenta' : 'Año y mes de la cuota, concepto y movimiento · tocar una barra, un concepto o una cifra de la tabla también filtra'}
                acciones={<>
                    <button
                        onClick={() => submenu.conTodo(() => window.print())}
                        className="bg-brand-primary hover:bg-brand-dark text-white px-4 h-9 rounded-xl font-bold text-xs uppercase tracking-widest shadow-lg shadow-brand-primary/20 transition-all active:scale-95 flex items-center gap-2 group"
                    >
                        <Download className="h-4 w-4 group-hover:-translate-y-1 transition-transform" /> Informe PDF
                    </button>
                    <button onClick={() => selectedSocio && fetchData(selectedSocio.cedula)} title="Recargar" className="h-9 px-3 rounded-xl bg-brand-primary text-white hover:bg-brand-dark transition-all shadow-lg shadow-brand-primary/20 active:scale-95"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
                </>}
            >
                {!mio && <SocioSelect clients={clients} selectedSocio={selectedSocio} onSelect={handleSelectSocio} />}
                <MultiSelect label="Año" icon={Calendar} selected={selectedYears} onChange={setSelectedYears}
                    options={opcionesAnio.map(y => ({ value: y, label: y }))} />
                <MultiSelect label="Mes" icon={Calendar} selected={selectedMonths} onChange={setSelectedMonths}
                    options={MESES_NOMBRE.map((m, i) => ({ value: String(i + 1), label: m }))} />
                <MultiSelect label="Concepto" icon={Layers} selected={selectedConceptos} onChange={setSelectedConceptos}
                    options={conceptosDisponibles} />
                <MultiSelect label="Movimiento" icon={ArrowLeftRight} selected={selectedSentidos} onChange={setSelectedSentidos}
                    options={SENTIDOS.map(x => ({ value: x.id, label: x.etiqueta }))} />
                <CampoBusqueda value={busqueda} onChange={setBusqueda} label="Buscar movimiento" placeholder="ID, # transacción o banco…" />
            </BarraFiltros>

            {!selectedSocio ? (
                <Card className="py-20"><DefaultDetail /></Card>
            ) : (
                <>
                    <SubmenuPagina sub={submenu} secundario={mio} />

                    <p className="text-[11px] font-semibold text-gray-500 print:hidden" aria-live="polite">
                        {filtradas.length === todas.length
                            ? `${todas.length} movimientos · ${periodoTxt}`
                            : `Mostrando ${filtradas.length} de ${todas.length} movimientos · ${periodoTxt}`}
                        {submenu.activa === 'resumen' && (
                            <button type="button" onClick={() => { setDetalleAbierto(true); submenu.cambiar('ingresos'); }}
                                className="ml-2 font-bold text-brand-primary underline-offset-2 hover:underline">Ver los movimientos</button>
                        )}
                    </p>

            <PanelTema sub={submenu} id="resumen">
                    <TarjetasSocio resumen={resumen} crecimiento={userStats.crecimiento} promedioMensual={userStats.promedioMensual}
                        mesesConAhorro={userStats.mesesConAhorro} periodo={periodoTxt} cargando={loading} mio={mio}
                        filtros={{ sentidos: selectedSentidos, conceptos: selectedConceptos }}
                        onFiltros={({ sentidos, conceptos }) => { if (sentidos) setSelectedSentidos(sentidos); if (conceptos) setSelectedConceptos(conceptos); setSoloPenalizadas(false); }}
                        soloPenalizadas={soloPenalizadas}
                        onPenalizadas={() => { setSoloPenalizadas(v => !v); setDetalleAbierto(true); submenu.cambiar('ingresos'); }} />

                    <Card className="print:break-inside-avoid">
                        <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-brand-primary sm:text-lg"><ArrowLeftRight className="h-5 w-5" />De dónde viene y a dónde va su ahorro</h2>
                        <p className="mb-3 text-xs text-gray-500">Cada barra se parte por concepto: ahorro mensual, aporte inicial, aporte anual, distribución de utilidades… Apaga conceptos con la leyenda o toca una barra para filtrar.</p>
                        <GraficoIngresos serie={serie} onBarra={alTocarBarra} hayFiltroDeBarra={serie.nivel === 'anio' ? selectedYears.length > 0 : selectedMonths.length > 0} />
                    </Card>

                    <UtilidadesDelSocio repartos={repartos}
                        onConcepto={(id) => { setSelectedConceptos([id]); setDetalleAbierto(true); submenu.cambiar('ingresos'); }} />
            </PanelTema>

            <PanelTema sub={submenu} id="ingresos">
                    <Card className="print:break-inside-avoid">
                        <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-brand-primary sm:text-lg"><Layers className="h-5 w-5" />Ingresos y salidas por concepto</h2>
                        <p className="mb-3 text-xs text-gray-500">La tabla de ingresos del socio: cada concepto por año de la cuota, con lo que entra, lo que sale y el neto. Toca una cifra, un concepto o un año para ver sus movimientos abajo.</p>
                        <TablaIngresos tabla={tabla} conceptosMarcados={selectedConceptos} aniosMarcados={selectedYears} onSeleccion={alSeleccionar} />
                    </Card>

                    {userStats.monthlyTrend.some(d => d.monto) && (
                        <div className="w-full print:break-inside-avoid">
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-6 flex flex-col print:h-[400px] print:shadow-none print:border-gray-200 transition-all duration-500"
                                style={{ height: trendChartHeight }}>
                                <h2 className="text-base sm:text-lg font-bold text-brand-primary mb-4 flex items-center gap-2">
                                    <TrendingUp className="h-5 w-5" /> Ahorro por mes de la cuota
                                    <button onClick={() => setExpandTrendChart(true)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-xs font-bold shadow-sm active:scale-95 transition-all duration-200 print:hidden" title="Ampliar y analizar">
                                        <Maximize2 className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Ampliar y analizar</span>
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

                    {/* Detalle: exactamente los movimientos que suman las cifras de arriba */}
                    <Card className="print:hidden">
                        <button type="button" onClick={() => setDetalleAbierto(v => !v)} aria-expanded={detalleAbierto}
                            className="flex w-full min-h-[40px] items-center justify-between gap-3 text-left">
                            <span className="flex items-center gap-2 text-base font-bold text-brand-primary sm:text-lg"><ListChecks className="h-5 w-5" />Detalle: {tituloDetalle}
                                <span className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-[11px] font-bold text-brand-primary">{detalleFilas.length}</span></span>
                            <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition-transform ${detalleAbierto ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>
                        {detalleAbierto && (
                            <div className="mt-4">
                                <SavingsDetail sinTitulo title={tituloDetalle} icon={ListChecks} data={detalleFilas} loading={loading}
                                    emptyMsg="Ningún movimiento pasa los filtros" conSoporte={!mio} />
                            </div>
                        )}
                    </Card>
            </PanelTema>

            <PanelTema sub={submenu} id="prestamos">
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
                                <>
                                <ListaMovil
                                    etiqueta="Préstamos"
                                    filas={socioLoans}
                                    aTarjeta={(l) => ({
                                        titulo: l.idVm || l.externalId || `#${l.id}`,
                                        subtitulo: `desembolsado ${fechaCorta(l.fechaPrestamo || l.fechaDesembolso || l.date)}`,
                                        valor: l.valorPrestado ? pesos(l.valorPrestado) : '—',
                                        nota: `${l.numeroCuotas || l.cuotas || '—'} cuotas`,
                                        insignia: <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${['Activo', 'Vigente'].includes(l.estado) ? 'bg-emerald-100 text-emerald-700' : ['Cancelado', 'Pagado'].includes(l.estado) ? 'bg-gray-100 text-gray-600' : 'bg-amber-100 text-amber-700'}`}>{l.estado || '—'}</span>,
                                        datos: [
                                            { etiqueta: 'Interés mensual', valor: l.interesMensual !== null && l.interesMensual !== undefined ? `${parseFloat((Number(l.interesMensual) * 100).toFixed(2))} %` : '—' },
                                            { etiqueta: 'Banco', valor: l.banco || l.modalidad || '—' },
                                        ],
                                    })}
                                />
                                <p className="mt-2 rounded-xl bg-gray-100 p-3 text-sm font-semibold text-gray-700 md:hidden print:hidden">
                                    Total desembolsado: {pesos(socioLoans.reduce((s, l) => s + parseFloat(l.valorPrestado || 0), 0))}
                                </p>
                                <div className="hidden overflow-auto rounded-lg border border-gray-100 max-h-[480px] md:block print:block print:overflow-visible print:max-h-none print:border-gray-200">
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
                                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{fechaCorta(loan.fechaPrestamo || loan.fechaDesembolso || loan.date)}</td>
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
                                </>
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

                    {/* Analizador de Capacidad de Préstamo */}
                    {(loadingAnalysis || loanAnalysis) && (
                        <LoanCapacityWidget analysis={loanAnalysis} loading={loadingAnalysis} />
                    )}

                    {!loadingLoans && !loadingPayments && !loadingAnalysis && socioLoans.length === 0 && socioPayments.length === 0 && !loanAnalysis && (
                        <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">Sin préstamos registrados.</p>
                    )}
            </PanelTema>

                    {/* SOLO IMPRESIÓN: Tabla forzada de Capital Ahorrado que abarca todo el ancho necesario */}
                    <div className="hidden print:block w-full mt-8 break-before-auto">
                        <div className="bg-white rounded-2xl print:border-none print:shadow-none">
                            <SavingsDetail
                                title="Movimientos del socio - Lista Completa"
                                icon={PiggyBank}
                                data={filtradas}
                                loading={loading}
                                emptyMsg="Sin registros de ahorro para este socio"
                                conSoporte={!mio}
                            />
                        </div>
                    </div>


                </>
            )}
        </div>
    );
};

const Card = ({ children, className = '', style }) => <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-6 ${className}`} style={style}>{children}</div>;

export default SavingsSummaryPage;
