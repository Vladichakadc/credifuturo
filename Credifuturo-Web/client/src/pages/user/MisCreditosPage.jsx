import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useVisibilidad } from '../../context/VisibilidadContext';
import { scrollSuave } from '../../utils/movimiento';
import api from '../../config/api';
import {
    RefreshCw, CreditCard, Download, Hash, CalendarClock, CheckCircle2, AlertTriangle,
    CircleDollarSign, TrendingUp, Percent, ChevronDown, ChevronUp, Landmark, ListChecks, X,
} from 'lucide-react';
import { useUi } from '../../context/UiContext';
import * as XLSX from 'xlsx';
import { formatDate, darFormatoPesos } from '../../utils/excelUtils';
import AmortizacionCredito from '../../components/user/AmortizacionCredito';
import CalendarioPagos from '../../components/user/CalendarioPagos';
import EstadoPrestamosSection from '../../components/EstadoPrestamosSection';
import { pesos } from '../../utils/pesos';
import { hoyISO, fechaCorta } from '../../utils/fechas';
import { COLOR_CONCEPTO, COLOR_MARCA } from '../../utils/graficos';
import { Medidor } from '../../components/charts/ChartKit';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros } from '../../components/ui/BarraFiltros';
import {
    resumenCreditos, filtrarCreditos, estadoCuota, fechaCuota, ETIQUETA_ESTADO_CUOTA, tasaEfectivaAnual, idDe, esPrestamoVivo, cuotasDelElegido,
} from '../../utils/misCreditos';

// «Mis Créditos» — rediseño del 13 dic 2026.
//
// Antes eran dos pestañas («Mis Préstamos» y «Estado de Cuotas») que mostraban los mismos créditos desde dos lados
// y repetían cifras: la banda de arriba, las tarjetas de cada pestaña y el bloque verde de «Total desembolsado» decían
// lo mismo con nombres distintos (Cartera activa / Cartera activa + intereses, Recaudo total / Total recaudo…). Ahora
// es una sola vista, porque las preguntas del socio (¿cuánto debo?, ¿cuándo pago?, ¿estoy al día?) necesitan los
// préstamos y sus cuotas juntos:
//   1. Filtros arriba (todos de selección múltiple, Limpiar siempre presente).
//   2. Cuatro tarjetas que contestan esas preguntas: Deuda vigente · Próxima cuota · Estado de pagos · Avance.
//   3. Indicadores: total desembolsado, intereses pagados, intereses por pagar y tasa vigente.
//   4. «Mis préstamos»: una tarjeta por crédito con su avance; «Ver cuotas» elige ese crédito SOLO para la tabla
//      de cuotas: las tarjetas de préstamos, las cifras y las gráficas siguen iguales (pedido de Vladi, 13 dic 2026).
//   5. Gráficas: cómo se paga cada crédito y cuánto toca pagar los próximos 12 meses.
//   6. «Estado de cuotas»: la tabla de cuotas con su comprobante (columna Soporte, PR 152).
// Las cifras salen de utils/misCreditos.js (probado en server/tests/misCreditos.test.js), con la misma deuda de
// services/deuda.js. `?tab=cuotas` (enlace viejo de /dashboard/payments) sigue sirviendo: abre el tema «Cuotas».

const AZUL = COLOR_CONCEPTO.prestamo.hex;
const ORO = COLOR_MARCA.oro;
const VERDE = COLOR_MARCA.primario;

const pct = (r, dec = 0) => `${(Math.max(0, Number(r) || 0) * 100).toFixed(dec).replace('.', ',')} %`;

/** Estado del préstamo con ícono y palabra (nunca solo color). */
const EstadoPrestamo = ({ value }) => {
    const v = String(value || 'Sin estado').trim();
    const vivo = esPrestamoVivo({ estado: v });
    const cancelado = v.toLowerCase() === 'cancelado';
    const cls = vivo ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : cancelado ? 'bg-gray-100 text-gray-600 ring-gray-200' : 'bg-amber-50 text-amber-800 ring-amber-200';
    const Icono = vivo ? CreditCard : cancelado ? CheckCircle2 : CalendarClock;
    return (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}>
            <Icono className="h-3 w-3" aria-hidden="true" /> {cancelado ? 'Pagado' : v}
        </span>
    );
};

/** Una tarjeta de cifra con el estilo del fondo (blanca, etiqueta en versalitas, cifra en negro). */
const Tarjeta = ({ etiqueta, icono: Icono, valor, sub, children, acento = 'text-gray-900', className = '' }) => (
    <div className={`bg-white rounded-2xl border border-gray-200 shadow-sm p-4 flex flex-col gap-1 ${className}`}>
        <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-500">{etiqueta}</p>
            {Icono && <Icono className="h-4 w-4 text-gray-400" aria-hidden="true" />}
        </div>
        {valor !== undefined && <p className={`text-xl font-black tabular-nums leading-tight ${acento}`}>{valor}</p>}
        {sub && <p className="text-[11px] text-gray-500 leading-snug">{sub}</p>}
        {children}
    </div>
);

const textoDias = (dias) => {
    if (dias === null || dias === undefined) return '';
    if (dias === 0) return 'vence hoy';
    if (dias === 1) return 'vence mañana';
    if (dias > 0) return `en ${dias} días`;
    return `venció hace ${-dias} día${dias === -1 ? '' : 's'}`;
};

const variantesGrupo = { hidden: {}, visible: { transition: { staggerChildren: 0.06 } } };
const variantesItem = { hidden: { opacity: 0, y: 10 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] } } };

const MisCreditosPage = () => {
    const { esVisible } = useVisibilidad();
    const user = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    })();
    const nombre = !user?.name ? '' : `${user.name} ${user.surname1 || ''} ${user.surname2 || ''}`.trim();

    const { toast } = useUi();
    const [searchParams] = useSearchParams();
    // `?tab=cuotas`: enlace de los avisos de la campana y de /dashboard/payments.
    const submenu = useSubmenu('misCreditos', { inicial: searchParams.get('tab') === 'cuotas' ? 'cuotas' : null });
    const refCuotas = useRef(null);

    const [loans, setLoans] = useState([]);
    const [payments, setPayments] = useState([]);
    const [tasaAsignada, setTasaAsignada] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [verCancelados, setVerCancelados] = useState(false);

    // Filtros (selección múltiple; [] = sin filtro). Los tres primeros eligen préstamos; los dos últimos, cuotas.
    const [fPrestamos, setFPrestamos] = useState([]);
    const [fEstados, setFEstados] = useState([]);
    const [fAnios, setFAnios] = useState([]);
    const [fEstadosCuota, setFEstadosCuota] = useState([]);
    const [fAniosCuota, setFAniosCuota] = useState([]);
    // Préstamo elegido con «Ver cuotas»: solo cambia la tabla de cuotas, no las tarjetas ni las cifras.
    const [cuotasDeId, setCuotasDeId] = useState('');

    const hoy = hoyISO();

    // Descarga el soporte (comprobante) de una cuota propia. Pasa por la API con el token
    // del socio; el servidor solo entrega soportes de cuotas suyas.
    const descargarSoporte = useCallback(async (payment) => {
        try {
            const res = await api.get(`/admin/my/payments/${payment.id}/soporte`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data], { type: payment.soporte?.mimeType || undefined }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', payment.soporte?.name || 'soporte');
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            toast.error(err?.response?.status === 404
                ? 'Este soporte ya no está disponible. Consulta con la administración.'
                : 'No se pudo descargar el soporte. Intenta de nuevo.');
        }
    }, [toast]);

    const fetchAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [loanRes, payRes, capRes] = await Promise.allSettled([
                api.get('/admin/my/loans'),
                api.get('/admin/my/payments'),
                api.get('/admin/my/loan-capacity'),
            ]);
            if (loanRes.status === 'fulfilled' && loanRes.value.data?.ok) {
                setLoans(loanRes.value.data.data || []);
            } else {
                throw new Error(loanRes.value?.data?.error || 'Error del servidor al cargar préstamos');
            }
            setPayments(payRes.status === 'fulfilled' && payRes.value.data?.ok ? (payRes.value.data.data || []) : []);
            // Tasa mensual (en %) que el comité tiene fijada hoy para este socio: la misma del Simulador.
            setTasaAsignada(capRes.status === 'fulfilled' ? (capRes.value.data?.tasaAsignada ?? null) : null);
        } catch (err) {
            setError(err.message || 'Error al conectar');
            setLoans([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchAll(); }, [fetchAll]);

    // Cada cuota lleva el estado REAL de su préstamo (la copia que trae la cuota se queda vieja). La gráfica
    // «Cómo se paga tu crédito» lo necesita: sin esto no salía nunca en esta página.
    const paymentsConEstado = useMemo(() => {
        const estadoPorId = new Map(loans.map((l) => [idDe(l), l.estado]));
        return payments.map((p) => ({ ...p, estadoPrestamoVivo: estadoPorId.get(idDe(p)) ?? p.estadoPrestamo }));
    }, [loans, payments]);

    // ── Opciones de los filtros ──
    const opcionesPrestamo = useMemo(() => [...loans]
        .sort((a, b) => String(b.fechaPrestamo || '').localeCompare(String(a.fechaPrestamo || '')))
        .map((l) => ({ value: idDe(l), label: idDe(l) || '—', hint: `${l.estado || 'Sin estado'} · ${pesos(l.valorPrestado)}` }))
        .filter((o) => o.value), [loans]);
    const opcionesEstado = useMemo(() => [...new Set(loans.map((l) => String(l.estado || '').trim() || 'Sin estado'))].sort()
        .map((e) => ({ value: e, label: e })), [loans]);
    const opcionesAnio = useMemo(() => [...new Set(loans.map((l) => String(l.fechaPrestamo || '').slice(0, 4)).filter((a) => /^\d{4}$/.test(a)))]
        .sort((a, b) => b.localeCompare(a)).map((a) => ({ value: a, label: a })), [loans]);
    const opcionesEstadoCuota = ['por_pagar', 'vencida', 'pagada'].map((k) => ({ value: k, label: ETIQUETA_ESTADO_CUOTA[k] }));
    const opcionesAnioCuota = useMemo(() => [...new Set(payments.map((p) => fechaCuota(p).slice(0, 4)).filter(Boolean))]
        .sort((a, b) => b.localeCompare(a)).map((a) => ({ value: a, label: a })), [payments]);

    const activos = contarFiltros(fPrestamos, fEstados, fAnios, fEstadosCuota, fAniosCuota);
    const hayFiltrosCuota = contarFiltros(fEstadosCuota, fAniosCuota) > 0;
    const limpiar = () => { setFPrestamos([]); setFEstados([]); setFAnios([]); setFEstadosCuota([]); setFAniosCuota([]); setCuotasDeId(''); };

    const filtrado = useMemo(() => filtrarCreditos(loans, paymentsConEstado, {
        prestamos: fPrestamos, estados: fEstados, anios: fAnios, estadosCuota: fEstadosCuota, aniosCuota: fAniosCuota,
    }, hoy), [loans, paymentsConEstado, fPrestamos, fEstados, fAnios, fEstadosCuota, fAniosCuota, hoy]);
    const r = useMemo(() => resumenCreditos(filtrado.loans, filtrado.payments, hoy), [filtrado, hoy]);
    const vivosIds = useMemo(() => new Set(r.filas.filter((f) => f.vivo).map((f) => f.idVm)), [r]);
    const filasVivas = r.filas.filter((f) => f.vivo);
    const filasCerradas = r.filas.filter((f) => !f.vivo);
    const mostrarCerradas = verCancelados || filasVivas.length === 0;

    // Cuotas de la tabla: las de los filtros de arriba y, si se tocó «Ver cuotas», solo las de ese préstamo.
    const vistaCuotas = useMemo(() => cuotasDelElegido(filtrado.cuotas, cuotasDeId, filtrado.loans), [filtrado, cuotasDeId]);

    // «Ver cuotas» alterna: elige el préstamo para la tabla de cuotas (y baja a ella) o lo suelta.
    const verCuotasDe = (idVm) => {
        if (vistaCuotas.elegido === idVm) { setCuotasDeId(''); return; }
        setCuotasDeId(idVm);
        submenu.cambiar('cuotas');
        setTimeout(() => refCuotas.current?.scrollIntoView({ behavior: scrollSuave(), block: 'start' }), 50);
    };

    const handleExport = () => {
        if (!filtrado.loans.length && !filtrado.cuotas.length) { toast.error('No hay datos para exportar.'); return; }
        const hojaPrestamos = XLSX.utils.json_to_sheet(r.filas.map((f) => ({
            'Préstamo': f.idVm, 'Estado': f.estado, 'Desembolso': formatDate(f.fechaPrestamo),
            'Valor prestado': f.prestado, 'Capital pagado': f.capitalPagado, 'Capital pendiente': f.capitalPendiente,
            'Intereses pagados': f.interesesPagados, 'Intereses por pagar': f.interesesPorPagar, 'Deuda (capital + intereses)': f.deuda,
            'Cuotas pagadas': f.cuotasPagadas, 'Cuotas': f.cuotasTotal, 'Avance capital': Math.round(f.avance * 1000) / 10,
            'Tasa mensual (%)': Math.round(f.tasaMensual * 10000) / 100, 'Última cuota': formatDate(f.fechaFin),
            'Banco': f.banco, 'Observaciones': f.observaciones,
        })));
        darFormatoPesos(hojaPrestamos, ['Valor prestado', 'Capital pagado', 'Capital pendiente', 'Intereses pagados', 'Intereses por pagar', 'Deuda (capital + intereses)']);
        const hojaCuotas = XLSX.utils.json_to_sheet(vistaCuotas.cuotas.map((p) => ({
            'ID Pago': p.externalId, 'Préstamo': p.idVm, 'Cuota #': p.itemQuantity,
            'Estado': ETIQUETA_ESTADO_CUOTA[estadoCuota(p, hoy)], 'Fecha máx. pago': formatDate(p.fechaPagoMax),
            'Valor cuota': p.valorCuotaVariable, 'Valor pagado': p.valorCuotaPago, 'Intereses': p.valorInteresesAmortizados, 'Saldo final': p.saldoFinal,
        })));
        darFormatoPesos(hojaCuotas, ['Valor cuota', 'Valor pagado', 'Intereses', 'Saldo final']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, hojaPrestamos, 'Préstamos');
        XLSX.utils.book_append_sheet(wb, hojaCuotas, 'Cuotas');
        XLSX.writeFile(wb, 'Mis_Creditos.xlsx');
        toast.success('Exportado exitosamente');
    };

    if (error) return <div className="p-8 text-center text-red-500">{error}</div>;

    const sinDatos = !loading && loans.length === 0 && payments.length === 0;
    const tasaMensual = tasaAsignada != null ? Number(tasaAsignada) / 100 : null;

    // Estado de pagos: ícono + palabra; el rojo de mora solo cuando hay algo vencido.
    const estadoPagos = {
        sin_deuda: { palabra: 'Sin deuda', icono: CheckCircle2, color: 'text-gray-700', sub: r.prestamos ? 'Ningún préstamo vigente con saldo.' : 'No tienes préstamos.' },
        al_dia: { palabra: 'Al día', icono: CheckCircle2, color: 'text-emerald-700', sub: 'Ninguna cuota vencida.' },
        vencido: { palabra: 'Vencido', icono: AlertTriangle, color: 'text-red-700', sub: `${r.vencido.n} cuota${r.vencido.n !== 1 ? 's' : ''} vencida${r.vencido.n !== 1 ? 's' : ''} por ${pesos(r.vencido.monto)}.` },
    }[r.estadoPagos];

    return (
        <div className="space-y-6">
            {!loading && !sinDatos && <SubmenuPagina sub={submenu} />}

            {/* ── FILTROS ── arriba de todo y de selección múltiple. Préstamo, estado y año de desembolso eligen los
                créditos (y las cuotas los siguen); estado y año de la cuota solo recortan la tabla de cuotas. */}
            <BarraFiltros
                activos={activos}
                onLimpiar={limpiar}
                nota={!loading && (activos > 0
                    ? `${filtrado.loans.length} de ${loans.length} préstamo${loans.length !== 1 ? 's' : ''} · ${filtrado.cuotas.length} de ${payments.length} cuota${payments.length !== 1 ? 's' : ''}${hayFiltrosCuota ? ' · los filtros de cuota solo cambian la tabla de cuotas' : ''}`
                    : undefined)}
                acciones={<>
                    <button
                        type="button"
                        onClick={handleExport}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-primary px-3 text-sm font-bold text-white transition-colors hover:bg-brand-dark"
                    >
                        <Download className="h-4 w-4" /> Exportar
                    </button>
                    <button
                        type="button"
                        onClick={fetchAll}
                        aria-label="Actualizar"
                        title="Actualizar"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gray-100 text-gray-700 transition-colors hover:bg-gray-200"
                    >
                        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                </>}
            >
                <MultiSelect label="Préstamo" icon={Hash} searchable selected={fPrestamos} onChange={(v) => setFPrestamos([...v].map(String))} options={opcionesPrestamo} />
                <MultiSelect label="Estado del préstamo" icon={CreditCard} selected={fEstados} onChange={(v) => setFEstados([...v].map(String))} options={opcionesEstado} />
                <MultiSelect label="Año desembolso" selected={fAnios} onChange={(v) => setFAnios([...v].map(String))} options={opcionesAnio} />
                <MultiSelect label="Estado de la cuota" icon={ListChecks} selected={fEstadosCuota} onChange={(v) => setFEstadosCuota([...v].map(String))} options={opcionesEstadoCuota} />
                <MultiSelect label="Año de la cuota" icon={CalendarClock} selected={fAniosCuota} onChange={(v) => setFAniosCuota([...v].map(String))} options={opcionesAnioCuota} />
            </BarraFiltros>

            {loading ? (
                <div className="p-12 text-center text-gray-400 animate-pulse">Cargando...</div>
            ) : sinDatos ? (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-12 text-center text-gray-500">No tienes préstamos registrados.</div>
            ) : (
                <>
            <PanelTema sub={submenu} id="creditos">
                    {/* ── LO PRINCIPAL ── cuánto debo, cuándo pago, si estoy al día y cuánto llevo. */}
                    {esVisible('misCreditos.kpis') && (
                        <motion.div initial="hidden" animate="visible" variants={variantesGrupo} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <motion.div variants={variantesItem}>
                                <div className="h-full rounded-2xl shadow-md p-4 relative overflow-hidden" style={{ background: `linear-gradient(135deg, ${COLOR_MARCA.profundo} 0%, ${COLOR_MARCA.primario} 55%, #1a7a42 100%)` }}>
                                    <div className="absolute top-3 right-3 rounded-xl p-1.5" style={{ backgroundColor: 'rgba(251,191,36,0.2)' }}>
                                        <Landmark className="h-5 w-5" style={{ color: COLOR_MARCA.dorado }} aria-hidden="true" />
                                    </div>
                                    <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#86efac' }}>Deuda vigente</p>
                                    <p className="text-2xl font-black text-white tabular-nums leading-tight mt-1">{pesos(r.deuda.total)}</p>
                                    <p className="text-[11px] mt-1 leading-snug" style={{ color: '#bbf7d0' }}>
                                        Capital {pesos(r.deuda.capital)} + intereses {pesos(r.deuda.intereses)}{r.deuda.abonado > 0 ? ` − abonado ${pesos(r.deuda.abonado)}` : ''}
                                    </p>
                                    <p className="text-[10px] mt-1" style={{ color: '#86efac' }}>
                                        {r.vivos} préstamo{r.vivos !== 1 ? 's' : ''} vigente{r.vivos !== 1 ? 's' : ''}{r.estimado ? ' · uno sin cuotas cargadas: se cuenta por lo prestado' : ''}
                                    </p>
                                </div>
                            </motion.div>
                            <motion.div variants={variantesItem}>
                                <Tarjeta className="h-full" etiqueta="Próxima cuota" icono={CalendarClock}
                                    valor={r.proxima ? pesos(r.proxima.valor) : '—'}
                                    acento={r.proxima && r.proxima.dias < 0 ? 'text-red-700' : 'text-gray-900'}
                                    sub={r.proxima
                                        ? `${fechaCorta(r.proxima.fecha)} · ${textoDias(r.proxima.dias)} · préstamo ${r.proxima.idVm}`
                                        : 'No tienes cuotas por pagar.'} />
                            </motion.div>
                            <motion.div variants={variantesItem}>
                                <Tarjeta className="h-full" etiqueta="Estado de pagos" sub={estadoPagos.sub}>
                                    <p className={`flex items-center gap-2 text-xl font-black leading-tight ${estadoPagos.color}`}>
                                        <estadoPagos.icono className="h-5 w-5" aria-hidden="true" /> {estadoPagos.palabra}
                                    </p>
                                </Tarjeta>
                            </motion.div>
                            <motion.div variants={variantesItem}>
                                <Tarjeta className="h-full" etiqueta="Avance del capital" icono={TrendingUp}
                                    valor={r.avance === null ? '—' : pct(r.avance)}
                                    sub={r.avance === null ? 'Sin préstamos vigentes.' : `Has devuelto ${pesos(r.capitalPagadoVivo)} de ${pesos(r.prestadoVivo)} prestados.`}>
                                    {r.avance !== null && <div className="mt-1"><Medidor etiqueta="Avance del capital" ratio={r.avance} color={VERDE} sinTexto /></div>}
                                </Tarjeta>
                            </motion.div>
                        </motion.div>
                    )}

                    {/* ── INDICADORES ── lo que el crédito te ha costado y te va a costar, y la tasa de hoy. */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <Tarjeta etiqueta="Total desembolsado" icono={CircleDollarSign} valor={pesos(r.totalDesembolsado)}
                            sub={`${r.prestamos} préstamo${r.prestamos !== 1 ? 's' : ''}${activos > 0 ? ' con los filtros' : ' en total'} · ${r.cuotasPagadas} de ${r.cuotasTotal} cuotas pagadas`} />
                        <Tarjeta etiqueta="Intereses pagados" icono={CheckCircle2} valor={pesos(r.interesesPagados)} sub="Lo que ya pagaste en intereses (cuotas pagadas)." />
                        <Tarjeta etiqueta="Intereses por pagar" icono={CalendarClock} valor={pesos(r.interesesPorPagar)} sub="Intereses de las cuotas que faltan en tus préstamos vigentes." />
                        <Tarjeta etiqueta="Tasa vigente" icono={Percent}
                            valor={tasaMensual != null ? `${(tasaMensual * 100).toFixed(2).replace('.', ',')} % m.v.` : '—'}
                            sub={tasaMensual != null
                                ? `${pct(tasaEfectivaAnual(tasaMensual), 1)} efectivo anual · la fija el comité para tus próximos créditos; no cambia con los filtros.`
                                : 'El comité no tiene una tasa fijada para ti.'} />
                    </div>

                    {/* ── MIS PRÉSTAMOS ── una tarjeta por crédito: vigentes primero; los pagados, plegados. */}
                    <section aria-label="Mis préstamos" className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2"><CreditCard className="h-5 w-5" /> Mis préstamos</h2>
                            {filasVivas.length > 0 && filasCerradas.length > 0 && (
                                <button type="button" onClick={() => setVerCancelados((v) => !v)}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900">
                                    {verCancelados ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                    {verCancelados ? 'Ocultar' : 'Ver'} {filasCerradas.length} préstamo{filasCerradas.length !== 1 ? 's' : ''} pagado{filasCerradas.length !== 1 ? 's' : ''} o cerrado{filasCerradas.length !== 1 ? 's' : ''}
                                </button>
                            )}
                        </div>
                        {r.filas.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-500">Ningún préstamo pasa los filtros.</div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                {[...filasVivas, ...(mostrarCerradas ? filasCerradas : [])].map((f) => {
                                    const elegido = Boolean(f.idVm) && f.idVm === vistaCuotas.elegido;
                                    return (
                                    <article key={f.idVm || f.fechaPrestamo}
                                        className={`bg-white rounded-2xl border shadow-sm p-4 flex flex-col gap-3 ${elegido ? 'border-brand-primary ring-2 ring-brand-primary/30' : 'border-gray-200'}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <p className="text-sm font-black text-emerald-900">Préstamo {f.idVm || '—'}</p>
                                                <p className="text-[11px] text-gray-500">Desembolso {fechaCorta(f.fechaPrestamo)} · {pesos(f.prestado)}</p>
                                            </div>
                                            <EstadoPrestamo value={f.estado} />
                                        </div>
                                        <div>
                                            <div className="flex items-baseline justify-between text-xs">
                                                <span className="text-gray-600">Capital devuelto</span>
                                                <span className="font-semibold text-gray-900 tabular-nums">{pct(f.avance)}</span>
                                            </div>
                                            <div className="mt-1"><Medidor etiqueta={`Capital devuelto del préstamo ${f.idVm}`} ratio={f.avance} color={VERDE} sinTexto /></div>
                                        </div>
                                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                                            <div><dt className="text-gray-500">Debes hoy</dt><dd className="font-semibold text-gray-900 tabular-nums">{f.vivo ? pesos(f.deuda) : '—'}</dd></div>
                                            <div><dt className="text-gray-500">Cuotas pagadas</dt><dd className="font-semibold text-gray-900 tabular-nums">{f.cuotasPagadas} de {f.cuotasTotal}</dd></div>
                                            <div>
                                                <dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL }} />Capital pendiente</dt>
                                                <dd className="font-semibold text-gray-900 tabular-nums">{pesos(f.capitalPendiente)}</dd>
                                            </div>
                                            <div>
                                                <dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: ORO }} />Intereses pagados</dt>
                                                <dd className="font-semibold text-gray-900 tabular-nums">{pesos(f.interesesPagados)}</dd>
                                            </div>
                                            <div><dt className="text-gray-500">Tasa</dt><dd className="font-semibold text-gray-900 tabular-nums">{f.tasaMensual > 0 ? `${(f.tasaMensual * 100).toFixed(2).replace('.', ',')} % m.v.` : '—'}</dd></div>
                                            <div><dt className="text-gray-500">Última cuota</dt><dd className="font-semibold text-gray-900 tabular-nums">{f.fechaFin ? fechaCorta(f.fechaFin) : '—'}</dd></div>
                                        </dl>
                                        {f.vivo && f.proxima && (
                                            <p className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs ${f.vencido.n > 0 ? 'bg-red-50 text-red-800' : 'bg-gray-50 text-gray-700'}`}>
                                                {f.vencido.n > 0 ? <AlertTriangle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" /> : <CalendarClock className="h-3.5 w-3.5 text-gray-500" aria-hidden="true" />}
                                                {f.vencido.n > 0
                                                    ? `Vencido: ${pesos(f.vencido.monto)} en ${f.vencido.n} cuota${f.vencido.n !== 1 ? 's' : ''}`
                                                    : `Próxima: ${pesos(f.proxima.valor)} el ${fechaCorta(f.proxima.fecha)}`}
                                            </p>
                                        )}
                                        {f.estimado && <p className="text-[11px] text-amber-800">Aún no tiene cuotas cargadas: el saldo se cuenta por lo prestado.</p>}
                                        {(f.banco || f.observaciones) && (
                                            <p className="text-[11px] text-gray-500 truncate" title={[f.banco, f.observaciones].filter(Boolean).join(' · ')}>
                                                {[f.banco, f.observaciones].filter(Boolean).join(' · ')}
                                            </p>
                                        )}
                                        <button type="button" onClick={() => verCuotasDe(f.idVm)} disabled={!f.idVm} aria-pressed={elegido}
                                            className={`mt-auto inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold disabled:opacity-50 ${elegido
                                                ? 'border-brand-primary bg-brand-primary text-white hover:bg-brand-dark'
                                                : 'border-brand-primary/30 text-brand-primary hover:bg-brand-primary/10'}`}>
                                            {elegido ? <><CheckCircle2 className="h-3.5 w-3.5" /> Viendo sus cuotas</> : <><ListChecks className="h-3.5 w-3.5" /> Ver cuotas</>}
                                        </button>
                                    </article>
                                    );
                                })}
                            </div>
                        )}
                    </section>
            </PanelTema>

            <PanelTema sub={submenu} id="proximos">
                    {/* ── GRÁFICAS ── */}
                    {vivosIds.size > 0 && (
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                            <AmortizacionCredito payments={filtrado.payments} />
                            <CalendarioPagos payments={filtrado.payments} vivos={vivosIds} hoy={hoy} />
                        </div>
                    )}
                    {vivosIds.size === 0 && (
                        <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">No tienes cuotas por pagar en lo filtrado.</p>
                    )}
            </PanelTema>

            <PanelTema sub={submenu} id="cuotas">
                    {/* ── ESTADO DE CUOTAS ── la tabla de cuotas (antes era otra pestaña), con su comprobante. */}
                    <div ref={refCuotas} id="cuotas" className="scroll-mt-4 space-y-2">
                        {vistaCuotas.elegido && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-primary/30 bg-white px-3 py-2 text-sm">
                                <span className="text-gray-700">Cuotas del préstamo <span className="font-bold text-emerald-900">{vistaCuotas.elegido}</span></span>
                                <button type="button" onClick={() => setCuotasDeId('')}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-primary hover:text-brand-dark">
                                    <X className="h-3.5 w-3.5" /> Ver todas las cuotas
                                </button>
                            </div>
                        )}
                        {vistaCuotas.cuotas.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-500">
                                {vistaCuotas.elegido ? 'Este préstamo no tiene cuotas con los filtros elegidos.'
                                    : activos > 0 && payments.length > 0 ? 'Ninguna cuota pasa los filtros.' : 'No tienes cuotas registradas.'}
                            </div>
                        ) : (
                            <EstadoPrestamosSection
                                payments={vistaCuotas.cuotas} loans={filtrado.loans} loading={false} socioName={nombre}
                                descargarSoporte={descargarSoporte} sinTarjetas sinFiltros
                                title="Estado de cuotas"
                                subtitle={`${vistaCuotas.cuotas.length} cuota${vistaCuotas.cuotas.length !== 1 ? 's' : ''}${vistaCuotas.elegido ? ` del préstamo ${vistaCuotas.elegido}` : ''}${activos > 0 ? ' con los filtros' : ''} · ordena con un clic en cada columna · «Soporte» descarga tu comprobante`} />
                        )}
                    </div>
            </PanelTema>

                </>
            )}
        </div>
    );
};

export default MisCreditosPage;
