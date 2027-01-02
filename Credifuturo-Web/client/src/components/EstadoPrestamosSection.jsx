import { fechaCorta } from '../utils/fechas';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    Calendar, CheckCircle, Activity, Loader2, DollarSign,
    BarChart3, AlertTriangle, PieChart, Clock, ChevronDown, ChevronLeft, ChevronRight,
    CalendarDays, FilterX, Download
} from 'lucide-react';
import { pesos } from '../utils/pesos';
import ListaMovil, { AccionMovil } from './ui/ListaMovil';

const ITEMS_PER_PAGE = 25;

const COLUMNAS = [
    { key: 'externalId',          label: 'ID',      align: '' },
    { key: 'idVm',                label: 'Préstamo',     align: '' },
    { key: 'itemQuantity',        label: 'Cuota',      align: 'text-center' },
    { key: 'estado',              label: 'Estado',       align: '' },
    { key: 'fechaPagoMax',        label: 'Vence',    align: '' },
    { key: 'valorCuotaVariable',  label: 'Valor',  align: 'text-right' },
    { key: 'valorCuotaPago',      label: 'Pagado', align: 'text-right' },
    { key: 'saldoFinal',          label: 'Saldo',  align: 'text-right' },
];

// La situación de una cuota y su insignia: las usan la tabla y las tarjetas del teléfono.
const situacionDeCuota = (payment, parseFecha) => {
    const isPaid = payment.estado === 'Pago';
    const fechaMax = parseFecha(payment.fechaPagoMax, payment.mesPago);
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const isLate = !!payment.estado?.toLowerCase().includes('mora') || (!isPaid && !!fechaMax && fechaMax < hoy);
    const isPending = !isLate && (payment.estado === 'Pendiente' || payment.estado === 'Vigente');
    return { isPaid, isLate, isPending };
};

const InsigniaEstado = ({ isPaid, isLate, isPending, texto }) => (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
        isPaid ? 'bg-emerald-100 text-emerald-700' :
        isLate ? 'bg-rose-100 text-rose-700' :
        isPending ? 'bg-amber-100 text-amber-700' :
        'bg-gray-100 text-gray-500'
    }`}>{texto || '—'}{isLate && !/mora/i.test(texto || '') ? ' · en mora' : ''}</span>
);

/**
 * EstadoPrestamosSection — réplica exacta de la sección "Lista Estado Préstamos
 * (Cuotas)" del Detalle de la Cuenta del admin (SavingsSummaryPage): mismos KPIs,
 * filtros, orden y tabla. La usa la Lista de Pagos del socio para que vea lo
 * mismo que ve el admin. (La Solicitud de Préstamos ya no la usa: su plan de
 * pagos simulado vive en components/user/PlanPagosTabla.jsx.)
 * Props: payments (cuotas del socio), loans (préstamos), loading, socioName,
 * descargarSoporte (opcional): si llega, la tabla suma la columna «Soporte» y la
 * llama con la cuota para bajar su comprobante. «Mis Créditos» la pasa (ruta del
 * socio, solo sus cuotas); la vista del admin no, y su tabla queda como estaba.
 */

const Card = ({ children, className = '', style }) => (
    <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-6 ${className}`} style={style}>{children}</div>
);

const PaymentStatCard = ({ title, value, description, icon: Icon, color, customBg }) => (
    <Card className="transition-all duration-200 overflow-hidden relative !p-3 sm:!p-5" style={customBg ? { background: customBg, border: 'none' } : {}}>
        <div className="flex flex-row items-center justify-between space-y-0 pb-2 relative z-10">
            <h3 className="text-[11px] font-bold text-gray-500 tracking-wide uppercase">{title}</h3>
            <Icon className={`h-4 w-4 ${color}`} />
        </div>
        <div className="relative z-10">
            <div className="text-base font-black tabular-nums text-gray-900 sm:text-xl">{value}</div>
            <p className="text-[10px] mt-1 text-gray-400 font-medium">{description}</p>
        </div>
    </Card>
);

const PillSelect = ({ icon: Icon, value, onChange, options, width = 'w-44' }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const isActive = value && value !== 'Todos' && value !== '';
    const selected = options.find(o => o.value === value);

    return (
        <div className={`relative ${width}`} ref={ref}>
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${isActive ? 'bg-brand-primary/10 border-brand-primary/40' : 'bg-emerald-50 border-emerald-200'}`}
            >
                <Icon className={`h-4 w-4 flex-shrink-0 ${isActive ? 'text-brand-primary' : 'text-emerald-600'}`} />
                <span className={`flex-1 text-sm font-semibold truncate ${isActive ? 'text-gray-800' : 'text-gray-500'}`}>
                    {selected?.label || options[0]?.label}
                </span>
                <ChevronDown className={`h-4 w-4 text-gray-400 flex-shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-100 rounded-2xl shadow-2xl z-[60] overflow-hidden">
                    {options.map(opt => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => { onChange(opt.value); setOpen(false); }}
                            className={`w-full text-left px-4 py-2.5 flex items-center justify-between text-sm border-b border-gray-50 last:border-0 transition-colors ${opt.value === value ? 'bg-brand-primary/10 text-brand-primary font-bold' : 'text-gray-700 hover:bg-gray-50 font-medium'}`}
                        >
                            {opt.label}
                            {opt.value === value && <CheckCircle className="h-3.5 w-3.5 text-brand-primary flex-shrink-0" />}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

const fullMonthsLower = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthLabels = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const EstadoPrestamosSection = ({
    payments = [], loans = [], loading = false, socioName = '',
    title = 'Lista Estado Préstamos (Cuotas)', subtitle = null, descargarSoporte = null,
    // Mis Créditos (vista del socio) ya muestra sus propias tarjetas y filtros arriba de todo; con estas dos
    // banderas la sección queda solo como la tabla de cuotas, para no repetir cifras ni tener dos juegos de
    // filtros. El admin (SavingsSummaryPage) no las pasa y se ve igual que antes.
    sinTarjetas = false, sinFiltros = false,
}) => {
    const [descargandoId, setDescargandoId] = useState(null);
    const bajarSoporte = async (payment) => {
        if (!descargarSoporte || !payment.soporte || descargandoId) return;
        setDescargandoId(payment.id);
        try { await descargarSoporte(payment); } finally { setDescargandoId(null); }
    };
    const [paymentYearFilter, setPaymentYearFilter] = useState('Todos');
    const [paymentMonthFilter, setPaymentMonthFilter] = useState('Todos');
    const [paymentStatusFilter, setPaymentStatusFilter] = useState('Todos');
    const [paymentLoanStatusFilter, setPaymentLoanStatusFilter] = useState('Todos');
    const [paymentSortConfig, setPaymentSortConfig] = useState({ key: 'idVm', dir: 'desc' });
    const [currentPage, setCurrentPage] = useState(1);

    useEffect(() => { setCurrentPage(1); }, [paymentYearFilter, paymentMonthFilter, paymentStatusFilter, paymentLoanStatusFilter]);

    const activeFilterCount = [paymentYearFilter, paymentMonthFilter, paymentStatusFilter, paymentLoanStatusFilter].filter(v => v !== 'Todos').length;

    const clearFilters = () => {
        setPaymentYearFilter('Todos');
        setPaymentMonthFilter('Todos');
        setPaymentStatusFilter('Todos');
        setPaymentLoanStatusFilter('Todos');
    };

    const safeParseDate = useCallback((dateVal, mesRef) => {
        if (!dateVal) return null;
        let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
        if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];

        const parts = dateStr.split('-');
        if (parts.length !== 3) return new Date(dateStr + 'T00:00:00');

        const [p1, p2, p3] = parts.map(Number);
        if (String(parts[0]).length === 4) {
            const y = p1, m = p2, d = p3;
            if (mesRef) {
                const targetIdx = fullMonthsLower.indexOf(mesRef.toLowerCase().trim()) + 1;
                if (targetIdx > 0) {
                    if (m === targetIdx) return new Date(y, m - 1, d);
                    if (d === targetIdx) return new Date(y, d - 1, m);
                }
            }
            return new Date(y, m - 1, d);
        }
        return new Date(dateStr + 'T00:00:00');
    }, []);

    const getPaymentMonthLabel = useCallback((p) => {
        if (p.mesPago) {
            const idx = fullMonthsLower.indexOf(p.mesPago.toLowerCase().trim());
            if (idx >= 0) return monthLabels[idx];
        }
        if (p.fechaPagoMax) {
            const parts = p.fechaPagoMax.split('-');
            if (parts.length === 3) {
                const m = parseInt(parts[1], 10);
                if (m >= 1 && m <= 12) return monthLabels[m - 1];
            }
        }
        return null;
    }, []);

    const availablePaymentYears = useMemo(() => {
        const years = new Set();
        payments.forEach(p => {
            if (p.fechaPagoMax) {
                years.add(p.fechaPagoMax.split('-')[0]);
            }
        });
        return Array.from(years).sort((a, b) => b - a);
    }, [payments]);

    const filteredSocioPayments = useMemo(() => {
        return payments.filter(p => {
            if (paymentYearFilter !== 'Todos') {
                const y = p.fechaPagoMax ? p.fechaPagoMax.split('-')[0] : '';
                if (y !== paymentYearFilter) return false;
            }
            if (paymentMonthFilter !== 'Todos') {
                if (getPaymentMonthLabel(p) !== paymentMonthFilter) return false;
            }
            if (paymentStatusFilter !== 'Todos') {
                if ((p.estado || '').trim().toLowerCase() !== paymentStatusFilter.toLowerCase()) return false;
            }
            if (paymentLoanStatusFilter !== 'Todos') {
                const loan = loans.find(l => String(l.idVm) === String(p.idVm));
                if (loan) {
                    if ((loan.estado || '').trim().toLowerCase() !== paymentLoanStatusFilter.toLowerCase()) return false;
                } else {
                    return false;
                }
            }
            return true;
        });
    }, [payments, paymentYearFilter, paymentMonthFilter, paymentStatusFilter, paymentLoanStatusFilter, loans, getPaymentMonthLabel]);

    const sortedSocioPayments = useMemo(() => {
        const { key, dir } = paymentSortConfig;
        const extractNum = (val) => parseInt((val || '').replace(/\D/g, '') || '0');
        const numericPrefixKeys = ['externalId', 'idVm'];
        const numericKeys = ['itemQuantity', 'valorCuotaVariable', 'valorCuotaPago', 'saldoFinal'];
        const dateKeys = ['fechaPagoMax'];

        return [...filteredSocioPayments].sort((a, b) => {
            let av = a[key], bv = b[key];
            let cmp = 0;
            if (numericPrefixKeys.includes(key)) {
                cmp = extractNum(av) - extractNum(bv);
            } else if (numericKeys.includes(key)) {
                cmp = (parseFloat(av) || 0) - (parseFloat(bv) || 0);
            } else if (dateKeys.includes(key)) {
                cmp = new Date(av || 0) - new Date(bv || 0);
            } else {
                cmp = (av || '').toString().localeCompare((bv || '').toString(), 'es');
            }
            return dir === 'asc' ? cmp : -cmp;
        });
    }, [filteredSocioPayments, paymentSortConfig]);

    const handlePaymentSort = (key) => {
        setPaymentSortConfig(prev =>
            prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
        );
    };

    const totalPages = Math.max(1, Math.ceil(sortedSocioPayments.length / ITEMS_PER_PAGE));
    const pageStartIdx = (currentPage - 1) * ITEMS_PER_PAGE;
    const paginatedPayments = sortedSocioPayments.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE);

    const paymentStats = useMemo(() => {
        const today = new Date();
        const todayLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate());

        return filteredSocioPayments.reduce((acc, curr) => {
            acc.totalIntereses += parseFloat(curr.valorInteresesAmortizados || 0);
            acc.totalCuotas++;

            const valCuota = parseFloat(curr.valorCuotaVariable || 0);
            const valPago = parseFloat(curr.valorCuotaPago || 0);

            if (curr.idVm && !acc.loanIdsRef.has(curr.idVm)) {
                acc.loanIdsRef.add(curr.idVm);
                const loan = loans.find(l => String(l.idVm) === String(curr.idVm));
                acc.totalValorPrestado += loan ? parseFloat(loan.valorPrestado || 0) : 0;
            }

            const isPago = (curr.estado || '').trim().toLowerCase() === 'pago';
            const isPendiente = (curr.estado || '').trim().toLowerCase() === 'pendiente';

            if (isPago) {
                acc.cuotasPagadas++;
                acc.totalRecaudo += valPago;
            } else if (isPendiente) {
                acc.carteraActiva += valCuota;
                const dueDate = safeParseDate(curr.fechaPagoMax, curr.mesPago);
                if (dueDate && dueDate < todayLocal) {
                    acc.moraCartera += valCuota;
                }
            }
            return acc;
        }, {
            totalIntereses: 0,
            totalValorPrestado: 0,
            totalCuotas: 0,
            cuotasPagadas: 0,
            totalRecaudo: 0,
            carteraActiva: 0,
            moraCartera: 0,
            loanIdsRef: new Set()
        });
    }, [filteredSocioPayments, loans, safeParseDate]);

    if (!loading && payments.length === 0) return null;

    return (
        <div className="w-full mt-5 bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
            <div className="flex flex-col mb-4">
                <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2 mb-1">
                    <Activity className="h-5 w-5" /> {title}
                </h2>
                <p className="text-xs text-gray-400">
                    {subtitle || `${payments.length} cuota${payments.length !== 1 ? 's' : ''} registrada${payments.length !== 1 ? 's' : ''}${socioName ? ` · ${socioName}` : ''}`}
                </p>
            </div>

            {!sinTarjetas && <>
            {/* KPI Cards (Row 1) */}
            <div className="grid gap-3 lg:gap-4 grid-cols-2 lg:grid-cols-5 mb-4">
                <PaymentStatCard title="Total Valor Prestado" value={`${pesos(paymentStats.totalValorPrestado)}`} description="Suma bruta de préstamos" icon={DollarSign} color="text-emerald-500" />
                <PaymentStatCard title="Cartera Activa + intereses" value={`${pesos(paymentStats.carteraActiva)}`} description="Suma cuotas pendientes" icon={Activity} color="text-emerald-700" />
                <PaymentStatCard title="Total Recaudo + intereses" value={`${pesos(paymentStats.totalRecaudo)}`} description="Suma cuotas pagadas" icon={CheckCircle} color="text-blue-600" />
                <PaymentStatCard title="Total Intereses" value={`${pesos(paymentStats.totalIntereses)}`} description="Intereses amortizados" icon={BarChart3} color="text-amber-500" />
                <PaymentStatCard title="Cartera en Mora EP" value={`${pesos(paymentStats.moraCartera)}`} description="Pendiente con fecha vencida" icon={AlertTriangle} color="text-red-500" customBg="linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)" />
            </div>

            {/* KPI Cards (Row 2) */}
            <div className="grid gap-3 lg:gap-4 grid-cols-3 mb-6">
                <PaymentStatCard title="Cuotas Totales" value={paymentStats.totalCuotas} description="Registros actuales" icon={PieChart} color="text-gray-500" />
                <PaymentStatCard title="Cuotas Pagadas" value={paymentStats.cuotasPagadas} description="Estado 'Pago'" icon={CheckCircle} color="text-green-600" />
                <PaymentStatCard title="Cuotas Pendientes" value={paymentStats.totalCuotas - paymentStats.cuotasPagadas} description="Estado 'Pendiente'" icon={Clock} color="text-amber-600" />
            </div>
            </>}

            {/* Filters */}
            {!sinFiltros && (
            <div className="flex flex-wrap items-center gap-3 mb-4 p-3 bg-gray-50/50 border border-gray-100 rounded-xl print:hidden">
                <PillSelect icon={Calendar} value={paymentYearFilter} onChange={setPaymentYearFilter} options={[{ value: 'Todos', label: 'Año: Todos' }, ...availablePaymentYears.map(y => ({ value: y, label: String(y) }))]} />
                <PillSelect icon={CalendarDays} value={paymentMonthFilter} onChange={setPaymentMonthFilter} width="w-48" options={[{ value: 'Todos', label: 'Mes: Todos' }, ...monthLabels.map(m => ({ value: m, label: m }))]} />
                <PillSelect icon={CheckCircle} value={paymentStatusFilter} onChange={setPaymentStatusFilter} width="w-48" options={[{ value: 'Todos', label: 'Estado Pago (Todos)' }, { value: 'pago', label: 'Pago' }, { value: 'pendiente', label: 'Pendiente' }, { value: 'mora', label: 'Mora' }]} />
                <PillSelect icon={Activity} value={paymentLoanStatusFilter} onChange={setPaymentLoanStatusFilter} width="w-56" options={[{ value: 'Todos', label: 'Estado Préstamo (Todos)' }, { value: 'vigente', label: 'Vigente' }, { value: 'activo', label: 'Activo' }, { value: 'cancelado', label: 'Cancelado' }]} />

                {activeFilterCount > 0 && (
                    <button
                        type="button"
                        onClick={clearFilters}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 text-sm font-semibold hover:bg-rose-100 transition-colors"
                    >
                        <FilterX className="h-4 w-4" /> Limpiar filtros ({activeFilterCount})
                    </button>
                )}

                <span className="ml-auto text-xs text-gray-400 font-medium">
                    {sortedSocioPayments.length} resultado{sortedSocioPayments.length !== 1 ? 's' : ''}
                </span>
            </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center py-10"><Loader2 className="h-7 w-7 animate-spin text-brand-primary/30" /></div>
            ) : (
                <>
                <ListaMovil
                    etiqueta="Cuotas"
                    filas={paginatedPayments}
                    orden={{ opciones: COLUMNAS, config: paymentSortConfig, alOrdenar: handlePaymentSort }}
                    aTarjeta={(p) => {
                        const { isPaid, isLate, isPending } = situacionDeCuota(p, safeParseDate);
                        return {
                            franja: isPaid ? '#34d399' : isLate ? '#fb7185' : 'transparent',
                            titulo: `${p.idVm || '—'} · cuota ${p.itemQuantity || '—'} de ${p.cuotasPrestamo || '—'}`,
                            subtitulo: p.externalId || `#${p.id}`,
                            valor: p.valorCuotaVariable ? pesos(Number(p.valorCuotaVariable)) : '—',
                            nota: `vence ${fechaCorta(p.fechaPagoMax || p.date, p.mesPago)}`,
                            insignia: <InsigniaEstado {...{ isPaid, isLate, isPending }} texto={p.estado} />,
                            datos: [
                                { etiqueta: 'Pagado', valor: Number(p.valorCuotaPago) > 0 ? pesos(Number(p.valorCuotaPago)) : '—' },
                                { etiqueta: 'Saldo final', valor: p.saldoFinal !== null && p.saldoFinal !== undefined ? pesos(Number(p.saldoFinal)) : '—' },
                            ],
                            acciones: descargarSoporte && p.soporte
                                ? <AccionMovil icon={Download} label={`Descargar soporte ${p.soporte.name}`} onClick={() => bajarSoporte(p)} disabled={descargandoId === p.id} />
                                : null,
                        };
                    }}
                />
                <div className="hidden md:block print:block overflow-auto rounded-lg border border-gray-100 max-h-[480px] print:overflow-visible print:max-h-none print:border-gray-200">
                    <table className="text-xs border-collapse w-full">
                        <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left font-bold text-gray-500 uppercase tracking-wide text-[10px]">
                            <tr>
                                {COLUMNAS.map(col => (
                                    <th
                                        key={col.key}
                                        className={`px-3 py-2.5 whitespace-nowrap cursor-pointer select-none hover:bg-gray-100 transition-colors ${col.align}`}
                                        onClick={() => handlePaymentSort(col.key)}
                                    >
                                        <span className="inline-flex items-center gap-1">
                                            {col.label}
                                            <span className="text-[10px] leading-none">
                                                {paymentSortConfig.key === col.key
                                                    ? (paymentSortConfig.dir === 'asc' ? '▲' : '▼')
                                                    : <span className="text-gray-300">⇅</span>}
                                            </span>
                                        </span>
                                    </th>
                                ))}
                                {descargarSoporte && (
                                    <th className="px-3 py-2.5 whitespace-nowrap text-center">Soporte</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {paginatedPayments.map((payment, i) => {
                                const { isPaid, isLate, isPending } = situacionDeCuota(payment, safeParseDate);

                                return (
                                    <tr key={payment.id || i} className={`transition-colors hover:bg-brand-primary/5 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}>
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                            <span className="font-bold text-brand-primary bg-brand-primary/10 px-2 py-0.5 rounded text-[11px]">{payment.externalId || `#${payment.id}`}</span>
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600 font-bold">{payment.idVm || '—'}</td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-center text-gray-600 font-mono">{payment.itemQuantity || '—'} / {payment.cuotasPrestamo || '—'}</td>
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                            <InsigniaEstado {...{ isPaid, isLate, isPending }} texto={payment.estado} />
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{fechaCorta(payment.fechaPagoMax || payment.date, payment.mesPago)}</td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-gray-800 tabular-nums">
                                            {payment.valorCuotaVariable ? `${pesos(Number(payment.valorCuotaVariable))}` : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-emerald-600 tabular-nums">
                                            {payment.valorCuotaPago && Number(payment.valorCuotaPago) > 0 ? `${pesos(Number(payment.valorCuotaPago))}` : '—'}
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-gray-600 tabular-nums">
                                            {payment.saldoFinal !== null && payment.saldoFinal !== undefined ? `${pesos(Number(payment.saldoFinal))}` : '—'}
                                        </td>
                                        {descargarSoporte && (
                                            <td className="px-3 py-2.5 whitespace-nowrap text-center">
                                                {payment.soporte ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => bajarSoporte(payment)}
                                                        disabled={descargandoId === payment.id}
                                                        title={`Descargar ${payment.soporte.name}`}
                                                        aria-label={`Descargar soporte ${payment.soporte.name}`}
                                                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 min-h-[32px] text-[11px] font-bold text-brand-primary hover:bg-brand-primary/10 transition-colors disabled:opacity-60"
                                                    >
                                                        {descargandoId === payment.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                                        Descargar
                                                    </button>
                                                ) : (
                                                    <span className="text-[11px] text-gray-300">Sin soporte</span>
                                                )}
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                </>
            )}

            {!loading && sortedSocioPayments.length > 0 && totalPages > 1 && (
                <div className="flex justify-between items-center gap-2 pt-3 mt-1 print:hidden">
                    <span className="text-xs text-gray-500">
                        Mostrando <strong className="text-brand-primary">{pageStartIdx + 1}–{Math.min(pageStartIdx + ITEMS_PER_PAGE, sortedSocioPayments.length)}</strong> de <strong>{sortedSocioPayments.length}</strong> cuota{sortedSocioPayments.length !== 1 ? 's' : ''}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                        >
                            <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Anterior
                        </button>
                        <span className="text-xs text-gray-600 font-medium">
                            Página <span className="font-bold text-brand-primary bg-brand-primary/10 px-2 py-0.5 rounded">{currentPage}</span> de {totalPages}
                        </span>
                        <button
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                            className="flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                        >
                            Siguiente <ChevronRight className="h-3.5 w-3.5 ml-1" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default EstadoPrestamosSection;
