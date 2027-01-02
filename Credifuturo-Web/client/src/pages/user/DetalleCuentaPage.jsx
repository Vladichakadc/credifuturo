import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import api from '../../config/api';
import { cn } from '../../utils/cn';
import { calcVerdict } from '../../utils/loanCapacity';
import { useUi } from '../../context/UiContext';
import { useVisibilidad } from '../../context/VisibilidadContext';
import ChartExpandModal, { analyzeMonthlyTrend } from '../../components/ChartExpandModal';
import { MonthlySavingsTrendChart } from '../admin/SavingsSummaryPage';
import * as XLSX from 'xlsx';
import {
    PiggyBank, FileSpreadsheet, Scale, CalendarClock, AlertTriangle, HandCoins, ChevronRight, Loader2, Info, Download,
    TrendingUp, TrendingDown, Maximize2, Activity, CheckCircle2, Wallet, Coins, Timer, CalendarDays, Paperclip, UserX,
} from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { hoyISO } from '../../utils/fechas';
import { darFormatoPesos } from '../../utils/excelUtils';
import { COLOR_MARCA } from '../../utils/graficos';
import { Medidor } from '../../components/charts/ChartKit';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros } from '../../components/ui/BarraFiltros';
import EvolucionSaldo from '../../components/user/EvolucionSaldo';
import CascadaSaldo from '../../components/user/CascadaSaldo';
import MapaPuntualidad from '../../components/user/MapaPuntualidad';
import {
    MESES_ABR, parseMes, isoDia, clasificarMovimiento, construirMovimientos, filtrarMovimientos, agruparPorAnio,
    resumenCuenta, saldoDelPeriodo, evolucionSaldo, pasosCascada, ahorroDelAnio, mapaPuntualidad, estadoAhorro,
    rachaAhorro, anioDe, TIPOS_MOVIMIENTO, OPCIONES_PUNTUALIDAD, OPCIONES_SOPORTE, totalesExtracto,
} from '../../utils/miCuenta';

// «Mi cuenta» (vista del socio) — rediseño del 13 dic 2026, con los mismos conceptos de «Mis Créditos».
//
// Antes la misma cifra salía varias veces con nombres distintos: la banda verde sumaba ahorros, aportes, intereses,
// devoluciones y «Penalizaciones»; la tarjeta «Recargos por mora» daba OTRA cifra para la misma pregunta; «Composición
// del Patrimonio» volvía a pintar ahorros y aportes; «Tendencia mensual» y «Mi ahorro mes a mes» eran el mismo gráfico
// con dos fechas distintas, y «Evolución por año» repetía lo que ya mostraban los dos; «Próxima cuota» es de Mis
// Créditos. Ahora cada cifra está una sola vez:
//   1. Filtros arriba, todos de selección múltiple (año, mes, movimiento, puntualidad, soporte) y Limpiar.
//   2. Cuatro tarjetas: Patrimonio neto · Ahorro del año (frente al mismo corte del año anterior) · Estado de mi
//      ahorro (al día / por pagar / pendiente, con ícono y palabra) · Puntualidad.
//   3. Indicadores: capital aportado, intereses recibidos (por cada $100), parte estimada de la utilidad (solo si el
//      comité la publica), lo que costó pagar tarde (descuento anual + recargos, antes dos cifras) y cupo disponible.
//   4. Gráficas: evolución del saldo, cómo se formó el saldo (cascada), ahorro mes a mes y mapa de puntualidad.
//   5. Extracto con saldo corrido y la columna Soporte (PR 152), igual que antes.
// Las cifras salen de utils/miCuenta.js (probado en server/tests/miCuenta.test.js). El saldo corrido se calcula sobre
// TODO el historial: los filtros deciden qué se ve, nunca cambian lo que el socio tiene.

const fmt = pesos;
const fmtSigned = (n) => {
    const v = Math.round(Number(n) || 0);
    return `${v < 0 ? '−' : ''}${pesos(Math.abs(v))}`;
};
const MESES_NOMBRE = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** '2026-03-05' → '5 Mar 2026'. Se lee del texto: un Date que pasa por una zona horaria corre el día. */
const fmtFecha = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${MESES_ABR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '—');
const pct = (r) => `${Math.round((Number(r) || 0) * 100)} %`;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// ── Estilo por tipo de movimiento ──────────────────────────────────────
// Cada tipo tiene un color propio porque el socio los vive como cosas distintas: verde lo que ahorra, dorado lo que
// aportó, azul los intereses que le distribuye el fondo, rojo lo que el fondo le devuelve y naranja lo que se le
// descuenta por pagar tarde (lo contrario de una devolución). Un negativo con un estado que no se reconoce es una
// «salida» y no se le pone nombre.
const TIPO_META = {
    ahorro:       { label: 'Ahorro',       chip: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
    aporte:       { label: 'Aporte',       chip: 'bg-amber-50 text-amber-700',     dot: 'bg-amber-400' },
    distribucion: { label: 'Distribución', chip: 'bg-sky-50 text-sky-700',         dot: 'bg-sky-500' },
    devolucion:   { label: 'Devolución',   chip: 'bg-red-50 text-red-600',         dot: 'bg-red-500' },
    descuento:    { label: 'Descuento',    chip: 'bg-orange-50 text-orange-700',   dot: 'bg-orange-500' },
    salida:       { label: 'Salida',       chip: 'bg-gray-100 text-gray-600',      dot: 'bg-gray-400' },
};

// Cabecera de resumen de un tipo de movimiento en el extracto (total grande, explicación y desglose por año). La
// comparten Distribución, Devolución y Descuentos para que las tres no puedan divergir en presentación.
const TONOS_RESUMEN = {
    sky:     { fondo: 'bg-sky-50/50',     rotulo: 'text-sky-700',     cifra: 'text-sky-900',     borde: 'border-sky-100' },
    emerald: { fondo: 'bg-emerald-50/40', rotulo: 'text-emerald-700', cifra: 'text-emerald-800', borde: 'border-emerald-100' },
    orange:  { fondo: 'bg-orange-50/50',  rotulo: 'text-orange-700',  cifra: 'text-orange-900',  borde: 'border-orange-100' },
};

const ResumenPestana = ({ tono, rotulo, total, explicacion, tarjetas = [], nota }) => {
    const c = TONOS_RESUMEN[tono];
    return (
        <div className={cn('px-5 py-4 border-b border-gray-100', c.fondo)}>
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <div>
                    <p className={cn('text-[10px] font-black uppercase tracking-widest', c.rotulo)}>{rotulo}</p>
                    <p className={cn('text-2xl font-black tabular-nums leading-none mt-1', c.cifra)}>{fmt(total)}</p>
                </div>
                <p className="text-[11px] text-gray-500 max-w-md leading-snug">{explicacion}</p>
            </div>
            {tarjetas.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mt-3">
                    {tarjetas.map(t => (
                        <div key={t.clave} className={cn('bg-white rounded-xl border px-3 py-2.5', c.borde)}>
                            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{t.titulo}</p>
                            <p className="text-sm font-black text-gray-900 tabular-nums mt-0.5">{fmt(t.valor)}</p>
                            <p className="text-[10px] text-gray-400">{t.detalle}</p>
                        </div>
                    ))}
                </div>
            )}
            {nota && <p className="text-[11px] text-gray-500 mt-3">{nota}</p>}
        </div>
    );
};

// Estado vacío de un tipo de movimiento. Que esté vacío no siempre es una carencia: no haber solicitado devolución es
// lo normal, y el texto lo dice así.
const VacioPestana = ({ titulo, detalle }) => (
    <div className="px-5 py-6 border-b border-gray-100">
        <p className="text-sm text-gray-500">{titulo}</p>
        <p className="text-[11px] text-gray-400 mt-1">{detalle}</p>
    </div>
);

// "Pagado (bruto)" es lo que el socio consignó de su bolsillo: solo el ahorro mensual y el aporte inicial. La
// distribución, la devolución, el descuento y las salidas las mueve el fondo.
const tieneBruto = (tipo) => tipo === 'ahorro' || tipo === 'aporte';

// Tipos que abren el extracto con su propio resumen (y explican por sí solos cuando no hay nada).
const PESTANAS_CON_RESUMEN = new Set(['distribucion', 'devolucion', 'descuento']);

/** Una tarjeta de cifra con el estilo del fondo (la misma de Mis Créditos). Con `to`, toda la tarjeta es un enlace. */
const Tarjeta = ({ etiqueta, icono: Icono, valor, sub, children, acento = 'text-gray-900', className = '', to }) => {
    const cuerpo = (
        <div className={`bg-white rounded-2xl border border-gray-200 shadow-sm p-4 flex flex-col gap-1 h-full ${to ? 'transition-shadow hover:shadow-md' : ''} ${className}`}>
            <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-500">{etiqueta}</p>
                {to ? <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden="true" /> : Icono && <Icono className="h-4 w-4 text-gray-400" aria-hidden="true" />}
            </div>
            {valor !== undefined && <p className={`text-xl font-black tabular-nums leading-tight ${acento}`}>{valor}</p>}
            {sub && <p className="text-[11px] text-gray-500 leading-snug">{sub}</p>}
            {children}
        </div>
    );
    return to ? <Link to={to} className="block h-full">{cuerpo}</Link> : cuerpo;
};

// Celda «Soporte» del extracto: botón de descarga si el movimiento tiene comprobante, y «Sin soporte» si no.
const BotonSoporte = ({ fila, descargando, onDescargar, compacto = false }) => {
    if (!fila.soporte) return <span className="text-[11px] text-gray-300">Sin soporte</span>;
    return (
        <button
            type="button"
            onClick={() => onDescargar(fila)}
            disabled={descargando}
            title={`Descargar ${fila.soporte.name}`}
            aria-label={`Descargar soporte ${fila.soporte.name}`}
            className={cn(
                'inline-flex items-center gap-1 rounded-md font-bold text-brand-primary hover:bg-brand-primary/10 transition-colors disabled:opacity-60',
                compacto ? 'mt-1 text-[10px] px-1.5 py-1 min-h-[32px]' : 'text-xs px-2 py-1.5 min-h-[36px]'
            )}
        >
            {descargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Descargar
        </button>
    );
};

const OPCIONES_MES = MESES_NOMBRE.map((m, i) => ({ value: String(i + 1), label: m[0].toUpperCase() + m.slice(1) }));

const variantesGrupo = { hidden: {}, visible: { transition: { staggerChildren: 0.06 } } };
const variantesItem = { hidden: { opacity: 0, y: 10 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] } } };

const DetalleCuentaPage = () => {
    const submenu = useSubmenu('extracto');
    const { toast } = useUi();
    const { esVisible } = useVisibilidad();
    const [loading, setLoading] = useState(true);
    const [profile, setProfile] = useState(null);
    const [savings, setSavings] = useState([]);
    const [aportes, setAportes] = useState([]);
    const [capacity, setCapacity] = useState(null);
    const [utilidades, setUtilidades] = useState(null);

    // Filtros (selección múltiple; [] = sin filtro).
    const [fAnios, setFAnios] = useState([]);
    const [fMeses, setFMeses] = useState([]);
    const [fTipos, setFTipos] = useState([]);
    const [fPuntualidad, setFPuntualidad] = useState([]);
    const [fSoporte, setFSoporte] = useState([]);
    const activos = contarFiltros(fAnios, fMeses, fTipos, fPuntualidad, fSoporte);
    const hayFiltros = activos > 0;
    const textoAnios = fAnios.length === 0 ? null : [...fAnios].sort().join(', ');
    // Un solo tipo elegido: el extracto abre con el resumen de ese tipo.
    const tipoUnico = fTipos.length === 1 ? fTipos[0] : null;
    // La tendencia mes a mes y su análisis entienden «un año o Todos».
    const yearFilter = fAnios.length === 1 ? fAnios[0] : 'Todos';
    const [verTodo, setVerTodo] = useState(false);
    const [expandTrend, setExpandTrend] = useState(false);

    useEffect(() => {
        const fetchAll = async () => {
            const results = await Promise.allSettled([
                api.get('/admin/my/profile'),
                api.get('/admin/my/savings'),
                api.get('/admin/my/initial-contributions'),
                api.get('/admin/my/loan-capacity'),
                api.get('/admin/my/utilidades-estimadas'),
            ]);
            const [pfRes, sRes, aRes, cRes, uRes] = results;
            if (pfRes.status === 'fulfilled') setProfile(pfRes.value.data?.data ?? pfRes.value.data ?? null);
            if (sRes.status === 'fulfilled') setSavings(sRes.value.data?.data || []);
            if (aRes.status === 'fulfilled') setAportes(aRes.value.data?.data || []);
            if (cRes.status === 'fulfilled') setCapacity(cRes.value.data);
            if (uRes.status === 'fulfilled') setUtilidades(uRes.value.data?.data || null);
            if (results.every(r => r.status === 'rejected')) {
                toast.error('No se pudo cargar tu información. Intenta de nuevo.');
            }
            setLoading(false);
        };
        fetchAll();
    }, [toast]);

    const hoy = hoyISO();
    const currentYear = Number(hoy.slice(0, 4));

    const socio = profile || (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
    const nombreCompleto = `${socio?.name || 'Socio'} ${socio?.surname1 || ''} ${socio?.surname2 || ''}`.replace(/\s+/g, ' ').trim();
    const inicio = isoDia(profile?.fechaIngreso);
    const retirado = Boolean(profile?.estatus) && String(profile.estatus).toLowerCase() !== 'activo';

    // ── Extracto unificado con saldo corrido sobre el historial completo ──
    const movimientos = useMemo(() => construirMovimientos(savings, aportes), [savings, aportes]);
    const filtros = useMemo(() => ({ anios: fAnios, meses: fMeses, tipos: fTipos, puntualidad: fPuntualidad, soporte: fSoporte }),
        [fAnios, fMeses, fTipos, fPuntualidad, fSoporte]);
    const visibles = useMemo(() => filtrarMovimientos(movimientos, filtros), [movimientos, filtros]);
    const resumen = useMemo(() => resumenCuenta(visibles), [visibles]);
    const totalExtracto = useMemo(() => totalesExtracto(visibles), [visibles]);

    // ── Tendencia mes a mes por MES ABONADO (solo el ahorro mensual: lo que mueve el fondo tiene su lugar en el extracto) ──
    const trendInfo = useMemo(() => {
        const src = [];
        savings.forEach(s => {
            if (s.type && s.type !== 'Mensual') return;
            const bruto = Number(s.amount || 0);
            const acreditado = Number(s.valorAhorrado ?? s.amount ?? 0);
            if (clasificarMovimiento(s.status, bruto < 0 || acreditado < 0)) return;
            const fecha = isoDia(s.date);
            const mi = parseMes(s.mesAbonado) || Number(s.monthInt) || (fecha ? Number(fecha.slice(5, 7)) : null);
            const yr = String(s.anioAbonado || s.year || (fecha ? fecha.slice(0, 4) : '') || '');
            if (!mi || mi < 1 || mi > 12 || !yr) return;
            src.push({ mi, yr, neto: acreditado });
        });
        const years = [...new Set(src.map(r => r.yr))].sort((a, b) => Number(b) - Number(a));
        const rows = MESES_ABR.map((name) => {
            const base = { name, monto: 0 };
            years.forEach(y => { base[y] = 0; });
            return base;
        });
        src.forEach(r => {
            if (fAnios.length && !fAnios.includes(r.yr)) return;
            rows[r.mi - 1].monto += r.neto;
            if (rows[r.mi - 1][r.yr] !== undefined) rows[r.mi - 1][r.yr] += r.neto;
        });
        return { rows, years };
    }, [savings, fAnios]);
    const aniosGrafico = useMemo(
        () => (fAnios.length > 1 ? trendInfo.years.filter(y => fAnios.includes(String(y))) : trendInfo.years),
        [trendInfo.years, fAnios]);

    // Años del filtro: años de consignación y años abonados.
    const availableYears = useMemo(() => {
        const ys = new Set(trendInfo.years);
        movimientos.forEach(r => { const y = anioDe(r); if (y) ys.add(y); });
        return [...ys].sort((a, b) => Number(b) - Number(a));
    }, [trendInfo.years, movimientos]);

    // ── Tarjetas ──
    const saldo = useMemo(() => saldoDelPeriodo(movimientos, fAnios), [movimientos, fAnios]);
    const anioFoco = fAnios.length ? Math.max(...fAnios.map(Number)) : currentYear;
    const ahorroAnio = useMemo(() => ahorroDelAnio(movimientos, anioFoco, hoy), [movimientos, anioFoco, hoy]);
    const mapaCompleto = useMemo(() => mapaPuntualidad(movimientos, { hoyISO: hoy, inicio, retirado }), [movimientos, hoy, inicio, retirado]);
    const mapa = useMemo(() => (fAnios.length ? mapaCompleto.filter(x => fAnios.includes(String(x.anio))) : mapaCompleto), [mapaCompleto, fAnios]);
    const racha = useMemo(() => rachaAhorro(mapaCompleto), [mapaCompleto]);
    const estado = useMemo(() => estadoAhorro(movimientos, { hoyISO: hoy, inicio, retirado }), [movimientos, hoy, inicio, retirado]);

    // ── Gráficas ──
    const evolucion = useMemo(() => evolucionSaldo(movimientos, fAnios), [movimientos, fAnios]);
    const pasos = useMemo(() => pasosCascada(visibles), [visibles]);

    // ── Resúmenes por tipo para el extracto ──
    const distribucionesPorAnio = resumen.distribuciones;
    const devolucionesPorAnio = resumen.devoluciones;
    const descuentosResumen = resumen.descuentos;
    // Las tarjetas por año del descuento agrupan también los recargos (filas de ahorro con recargo).
    const descuentosPorAnio = useMemo(() => agruparPorAnio(
        visibles.filter(r => r.tipo === 'descuento' || r.recargo > 0).map(r => ({ ...r, neto: r.tipo === 'descuento' ? Math.abs(r.neto) : r.recargo }))
    ), [visibles]);

    const cupo = useMemo(() => (capacity ? calcVerdict(capacity, { audience: 'user' }) : null), [capacity]);
    const mostrarParteEstimada = esVisible('miPosicion.parteEstimada');

    const limpiarFiltros = () => { setFAnios([]); setFMeses([]); setFTipos([]); setFPuntualidad([]); setFSoporte([]); setVerTodo(false); };
    const cambiar = (set) => (v) => { set([...v].map(String)); setVerTodo(false); };

    const FILAS_INICIALES = 30;
    const visiblesLimitados = verTodo ? visibles : visibles.slice(0, FILAS_INICIALES);

    // Descarga el soporte de un movimiento propio. Pasa por la API con el token del socio (no es un enlace público): el
    // servidor solo entrega soportes de movimientos suyos.
    const [descargando, setDescargando] = useState(null);
    const descargarSoporte = async (r) => {
        if (!r.soporte || !r.savingId || descargando) return;
        setDescargando(r.id);
        try {
            const res = await api.get(`/admin/my/savings/${r.savingId}/soporte`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data], { type: r.soporte.mimeType || undefined }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', r.soporte.name || 'soporte');
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            toast.error(err?.response?.status === 404
                ? 'Este soporte ya no está disponible. Consulta con la administración.'
                : 'No se pudo descargar el soporte. Intenta de nuevo.');
        } finally {
            setDescargando(null);
        }
    };

    // Excel: los movimientos que pasan los filtros (sin filtros, el libro completo). El saldo acumulado es el del
    // historial completo, como en pantalla.
    const exportarExcel = () => {
        if (visibles.length === 0) { toast.error('No hay movimientos para exportar.'); return; }
        const cronologico = [...visibles].reverse();
        const data = cronologico.map(r => ({
            'Fecha': r.fecha || '',
            'Tipo': TIPO_META[r.tipo]?.label || r.tipo,
            'Concepto': r.concepto,
            'Periodo abonado': r.periodo,
            'Id_VM': r.externalId,
            'Estado': r.estado,
            'Valor Bruto': tieneBruto(r.tipo) ? r.bruto : '',
            'Recargo': r.recargo > 0 ? -r.recargo : '',
            'Días de atraso': r.dias > 0 ? r.dias : '',
            'Valor Neto': r.neto,
            'Saldo Acumulado': r.saldo,
            'Banco': r.banco,
            'Observaciones': r.observaciones,
            'Soporte': r.soporte ? 'Sí' : 'No',
        }));
        const ws = XLSX.utils.json_to_sheet(data);
        darFormatoPesos(ws, ['Valor Bruto', 'Recargo', 'Valor Neto', 'Saldo Acumulado']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Mis Ahorros');
        XLSX.writeFile(wb, `Mis_Ahorros_${hoy}.xlsx`);
        toast.success('Excel exportado exitosamente');
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[300px] gap-4">
                <Loader2 className="h-10 w-10 animate-spin text-brand-primary/40" />
                <p className="text-sm text-gray-400 font-semibold animate-pulse uppercase tracking-widest">Preparando tu estado de cuenta...</p>
            </div>
        );
    }

    // Estado de mi ahorro HOY (no sigue los filtros): ícono y palabra, nunca solo color.
    const nombreMes = (m) => MESES_NOMBRE[m - 1];
    const estadoCard = {
        al_dia: {
            icono: CheckCircle2, palabra: 'Al día', color: 'text-emerald-700',
            sub: `No tienes meses de ahorro sin pagar en ${estado.anio}.${estado.adelantados > 0 ? ` Llevas ${plural(estado.adelantados, 'mes pagado', 'meses pagados')} por adelantado.` : ''}`,
        },
        por_pagar: {
            icono: CalendarClock, palabra: 'Por pagar', color: 'text-amber-700',
            sub: estado.porVencer ? `El ahorro de ${nombreMes(estado.porVencer)} se paga sin recargo hasta el 10 de ${nombreMes(estado.porVencer)}.` : '',
        },
        pendiente: {
            icono: AlertTriangle, palabra: estado.pendientes.length > 1 ? `${estado.pendientes.length} meses sin pagar` : 'Mes sin pagar', color: 'text-red-700',
            sub: `Sin abono: ${estado.pendientes.map(nombreMes).join(', ')} de ${estado.anio}. El recargo por mora corre por cada día de atraso.`,
        },
        retirado: { icono: UserX, palabra: 'Retirado', color: 'text-gray-700', sub: 'Ya no aportas ahorro mensual al fondo.' },
    }[estado.estado];

    const puntualidad = resumen.puntualidad;
    const colorPuntualidad = puntualidad.pct === null || puntualidad.pct >= 0.9 ? '#059669' : '#d97706';
    const etiquetaFiltros = hayFiltros ? 'con los filtros' : 'en todo tu historial';
    const subAhorroAnio = ahorroAnio.pct === null
        ? `Sin ahorro en ${ahorroAnio.anio - 1}${ahorroAnio.enCurso ? ' a esta fecha' : ''} para comparar.`
        : `${ahorroAnio.pct >= 0 ? '+' : '−'}${Math.abs(Math.round(ahorroAnio.pct))} % frente a ${ahorroAnio.enCurso ? `lo ahorrado a esta fecha de ${ahorroAnio.anio - 1}` : `${ahorroAnio.anio - 1} completo`} (${fmt(ahorroAnio.previo)}).`;

    return (
        <div className="space-y-6 pb-10">
            {/* CSS de impresión: el layout usa contenedores con overflow que recortan el contenido al imprimir. */}
            <style>{`
                @media print {
                    @page { size: A4 portrait; margin: 12mm 14mm; }
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: white !important; }
                    * { overflow: visible !important; max-height: none !important; }
                    .print\\:hidden { display: none !important; }
                    .shadow-sm, .shadow-md, .shadow-card { box-shadow: none !important; }
                    tr, .rounded-2xl { page-break-inside: avoid !important; }
                    thead { display: table-header-group !important; }
                    .recharts-responsive-container { width: 100% !important; }
                }
            `}</style>

            {/* Encabezado solo para el PDF impreso */}
            <div className="hidden print:block mb-4 pb-3 border-b-4 border-brand-primary">
                <h1 className="text-2xl font-black uppercase tracking-widest text-brand-primary">Estado de Cuenta</h1>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    Credifuturo · {nombreCompleto}{socio?.cedula ? ` · C.C. ${socio.cedula}` : ''} · generado el {fmtFecha(hoy)} · valores netos de recargos
                </p>
            </div>

            <p className="text-gray-500 text-sm print:hidden">Datos al {fmtFecha(hoy)}</p>

            {/* ── FILTROS ── arriba de todo y de selección múltiple. Mandan sobre las cifras, las gráficas y el extracto;
                Excel e Informe PDF salen de lo filtrado. */}
            <BarraFiltros
                activos={activos}
                onLimpiar={limpiarFiltros}
                nota={hayFiltros ? `${visibles.length} de ${plural(movimientos.length, 'movimiento', 'movimientos')}` : undefined}
                acciones={<>
                    <button
                        type="button"
                        onClick={exportarExcel}
                        className="inline-flex h-9 items-center gap-2 rounded-xl border-2 border-brand-primary/20 bg-white px-3 text-xs font-bold uppercase tracking-widest text-brand-primary transition-all hover:border-brand-primary/50 active:scale-95"
                    >
                        <FileSpreadsheet className="h-4 w-4" /> Excel
                    </button>
                    <button
                        type="button"
                        onClick={() => { setVerTodo(true); submenu.conTodo(() => window.print()); }}
                        className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand-primary px-3 text-xs font-bold uppercase tracking-widest text-white shadow-lg shadow-brand-primary/20 transition-all hover:bg-brand-dark active:scale-95"
                    >
                        <Download className="h-4 w-4" /> Informe PDF
                    </button>
                </>}
            >
                <MultiSelect label="Año" icon={CalendarDays} selected={fAnios} onChange={cambiar(setFAnios)}
                    options={availableYears.map(y => ({ value: String(y), label: String(y) }))} />
                <MultiSelect label="Mes" icon={CalendarClock} selected={fMeses} onChange={cambiar(setFMeses)} options={OPCIONES_MES} />
                <MultiSelect label="Movimiento" icon={Activity} selected={fTipos} onChange={cambiar(setFTipos)} options={TIPOS_MOVIMIENTO} />
                <MultiSelect label="Puntualidad" icon={Timer} selected={fPuntualidad} onChange={cambiar(setFPuntualidad)} options={OPCIONES_PUNTUALIDAD} />
                <MultiSelect label="Soporte" icon={Paperclip} selected={fSoporte} onChange={cambiar(setFSoporte)} options={OPCIONES_SOPORTE} />
            </BarraFiltros>

            <SubmenuPagina sub={submenu} secundario />

            <PanelTema sub={submenu} id="movimientos">
            {/* ── LO PRINCIPAL ── cuánto tengo, cuánto llevo este año, si estoy al día y qué tan puntual soy. */}
            {esVisible('miCuenta.kpis') && (
                <motion.div initial="hidden" animate="visible" variants={variantesGrupo} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <motion.div variants={variantesItem}>
                        <div className="h-full rounded-2xl shadow-md p-4 relative overflow-hidden" style={{ background: `linear-gradient(135deg, ${COLOR_MARCA.profundo} 0%, ${COLOR_MARCA.primario} 55%, #1a7a42 100%)` }}>
                            <div className="absolute top-3 right-3 rounded-xl p-1.5" style={{ backgroundColor: 'rgba(251,191,36,0.2)' }}>
                                <Wallet className="h-5 w-5" style={{ color: COLOR_MARCA.dorado }} aria-hidden="true" />
                            </div>
                            <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#86efac' }}>
                                {fAnios.length === 0 ? 'Patrimonio neto' : 'Saldo al cierre del período'}
                            </p>
                            <p className="text-2xl font-black text-white tabular-nums leading-tight mt-1">{fmt(saldo.saldo)}</p>
                            <p className="text-[11px] mt-1 leading-snug" style={{ color: '#bbf7d0' }}>
                                {fAnios.length === 0
                                    ? 'Todo lo que tienes en el fondo hoy, neto de recargos.'
                                    : `Tu saldo al ${fmtFecha(saldo.fecha)}, último movimiento de ${textoAnios}.`}
                            </p>
                            <p className="text-[10px] mt-1 truncate" style={{ color: '#86efac' }}>
                                {nombreCompleto}{resumen.ultimoAporte ? ` · último ahorro el ${fmtFecha(resumen.ultimoAporte)}` : ''}
                            </p>
                        </div>
                    </motion.div>
                    <motion.div variants={variantesItem}>
                        <Tarjeta etiqueta={`Ahorro de ${ahorroAnio.anio}`} icono={ahorroAnio.pct !== null && ahorroAnio.pct < 0 ? TrendingDown : TrendingUp}
                            valor={fmt(ahorroAnio.actual)}
                            sub={subAhorroAnio}
                            acento="text-gray-900" />
                    </motion.div>
                    <motion.div variants={variantesItem}>
                        <Tarjeta etiqueta="Estado de mi ahorro" sub={`${estadoCard.sub}${hayFiltros ? ' Es tu estado de hoy: no cambia con los filtros.' : ''}`}>
                            <p className={`flex items-center gap-2 text-xl font-black leading-tight ${estadoCard.color}`}>
                                <estadoCard.icono className="h-5 w-5" aria-hidden="true" /> {estadoCard.palabra}
                            </p>
                        </Tarjeta>
                    </motion.div>
                    <motion.div variants={variantesItem}>
                        <Tarjeta etiqueta="Puntualidad" icono={Timer}
                            valor={puntualidad.pct === null ? '—' : pct(puntualidad.pct)}
                            sub={puntualidad.total === 0
                                ? 'Sin abonos de ahorro con los filtros elegidos.'
                                : `${puntualidad.aTiempo} de ${plural(puntualidad.total, 'abono', 'abonos')} sin recargo ${etiquetaFiltros}${racha > 1 ? ` · racha de ${racha} meses` : ''}.`}>
                            {puntualidad.pct !== null && <div className="mt-1"><Medidor etiqueta="Abonos pagados a tiempo" ratio={puntualidad.pct} color={colorPuntualidad} sinTexto /></div>}
                        </Tarjeta>
                    </motion.div>
                </motion.div>
            )}

            {/* ── INDICADORES ── lo que pusiste, lo que te ha dado el fondo, lo que te costó pagar tarde y lo que puedes pedir. */}
            <div className={`grid grid-cols-2 gap-3 ${mostrarParteEstimada ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
                <Tarjeta etiqueta="Capital aportado" icono={PiggyBank} valor={fmt(resumen.capitalPropio)}
                    sub={`Ahorros ${fmt(resumen.ahorros)} + aportes iniciales ${fmt(resumen.aportes)}${hayFiltros ? ' con los filtros' : ''}.`} />
                <Tarjeta etiqueta="Intereses recibidos" icono={HandCoins} valor={fmt(resumen.distribuciones.total)} acento="text-sky-800"
                    sub={resumen.rendimiento && resumen.distribuciones.total > 0
                        ? `Por cada $100 que pusiste, el fondo te ha distribuido $${(resumen.rendimiento * 100).toFixed(1).replace('.', ',')}.`
                        : 'Cada año el fondo reparte entre los socios los intereses que generó.'} />
                {mostrarParteEstimada && (
                    <Tarjeta etiqueta={`Parte estimada ${utilidades?.anio || currentYear}`} icono={Coins}
                        valor={utilidades ? fmt(utilidades.valorEstimado) : '—'}
                        sub={utilidades
                            ? `${utilidades.participacionPct.toFixed(2).replace('.', ',')} % de la utilidad acumulada del año. Es una estimación, no una cifra aprobada ni distribuida.`
                            : 'Aún no hay utilidad acumulada en el año.'} />
                )}
                <Tarjeta etiqueta="Costo de pagar tarde" icono={AlertTriangle}
                    valor={fmt(descuentosResumen.total)}
                    acento={descuentosResumen.total > 0 ? 'text-red-700' : 'text-emerald-700'}
                    sub={descuentosResumen.total > 0
                        ? `Descuento anual ${fmt(descuentosResumen.anual)} + recargos ${fmt(descuentosResumen.recargos)} en ${plural(descuentosResumen.vecesRecargo, 'abono tarde', 'abonos tarde')}.`
                        : hayFiltros ? 'Sin recargos ni descuentos con los filtros.' : 'Nunca has pagado recargos ni descuentos.'} />
                <Tarjeta etiqueta="Cupo disponible" icono={Scale} to="/dashboard/solicitud-prestamo"
                    valor={cupo ? fmt(Math.max(0, cupo.capacidadDisponible)) : '—'}
                    sub={cupo ? 'Crédito sin votación (regla 3×). Toca para simular.' : 'Análisis no disponible.'} />
            </div>

            {/* ── EXTRACTO ── movimientos con saldo corrido y su comprobante. */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100">
                    <h2 className="text-base font-bold text-gray-800">Extracto de movimientos</h2>
                    <p className="text-[11px] text-gray-400">
                        Tus movimientos con el fondo en una sola línea de tiempo, con saldo corrido{hayFiltros ? ' · con los filtros' : ''} · {plural(visibles.length, 'registro', 'registros')}
                    </p>
                </div>

                {/* Resumen del tipo de movimiento cuando se elige uno solo. Sigue los demás filtros, igual que la tabla. */}
                {(() => {
                    const notaFiltros = hayFiltros && activos > 1 ? 'Resumen con los mismos filtros del detalle de abajo.' : null;
                    const enLosAnios = textoAnios ? ` en ${textoAnios}` : '';
                    const tarjetasDe = (res) => res.lista.map(d => ({
                        clave: d.anio ?? 'sin-fecha',
                        titulo: d.anio ?? 'Sin fecha',
                        valor: d.total,
                        detalle: plural(d.veces, 'movimiento', 'movimientos'),
                    }));

                    if (tipoUnico === 'distribucion') {
                        return distribucionesPorAnio.lista.length === 0 ? (
                            <VacioPestana
                                titulo={hayFiltros && activos > 1 ? `Sin intereses distribuidos${enLosAnios}.` : 'Todavía no tienes intereses distribuidos.'}
                                detalle="Cada año el fondo reparte entre los socios los intereses que generó el ahorro."
                            />
                        ) : (
                            <ResumenPestana tono="sky" rotulo="Total de intereses distribuidos" total={distribucionesPorAnio.total}
                                explicacion="Es tu parte de los intereses que generó el fondo. Se reparte entre todos los socios según lo que cada uno tenga ahorrado."
                                tarjetas={tarjetasDe(distribucionesPorAnio)} nota={notaFiltros} />
                        );
                    }
                    if (tipoUnico === 'devolucion') {
                        return devolucionesPorAnio.lista.length === 0 ? (
                            <VacioPestana
                                titulo={hayFiltros && activos > 1 ? `Sin devoluciones de ahorros${enLosAnios}.` : 'No has solicitado devolución de ahorros.'}
                                detalle="Aquí aparecerá el valor que el fondo te entregue el año en que la solicites."
                            />
                        ) : (
                            <ResumenPestana tono="emerald" rotulo="Total devuelto por el fondo" total={devolucionesPorAnio.total}
                                explicacion="Es el ahorro que pediste que te devolvieran. En el detalle de abajo va en negativo porque sale de tu saldo acumulado."
                                tarjetas={tarjetasDe(devolucionesPorAnio)} nota={notaFiltros} />
                        );
                    }
                    if (tipoUnico === 'descuento') {
                        return descuentosResumen.total === 0 ? (
                            <VacioPestana
                                titulo={hayFiltros && activos > 1 ? `Sin recargos ni descuentos${enLosAnios}.` : 'Nunca has pagado recargos.'}
                                detalle="Ni descuentos anuales ni recargos por pagar tarde."
                            />
                        ) : (
                            <ResumenPestana tono="orange" rotulo="Lo que te ha costado pagar tarde" total={descuentosResumen.total}
                                explicacion="Suma el descuento anual y los recargos que se le restaron a cada abono. Es dinero que perdiste, no algo que el fondo te haya entregado."
                                tarjetas={[
                                    { clave: 'anual', titulo: 'Descuento anual', valor: descuentosResumen.anual, detalle: plural(descuentosResumen.vecesAnual, 'movimiento', 'movimientos') },
                                    {
                                        clave: 'recargos', titulo: 'Recargos por mora', valor: descuentosResumen.recargos,
                                        detalle: descuentosResumen.vecesRecargo > 0 ? `${plural(descuentosResumen.vecesRecargo, 'abono tarde', 'abonos tarde')} · ${plural(descuentosResumen.dias, 'día', 'días')}` : 'Ninguno',
                                    },
                                    ...tarjetasDe(descuentosPorAnio),
                                ]}
                                nota={notaFiltros} />
                        );
                    }
                    return null;
                })()}

                {visibles.length === 0 ? (
                    PESTANAS_CON_RESUMEN.has(tipoUnico) ? null : (
                        <div className="p-10 text-center text-sm text-gray-400">
                            {!hayFiltros ? 'Sin movimientos todavía.' : 'Ningún movimiento pasa los filtros.'}
                        </div>
                    )
                ) : (
                    <>
                        {/* Desktop: tabla */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="bg-gray-50 text-left text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                                        <th className="px-5 py-3">Fecha</th>
                                        <th className="px-3 py-3">Movimiento</th>
                                        <th className="px-3 py-3 text-right">Pagado (bruto)</th>
                                        <th className="px-3 py-3 text-right">Penalizaciones</th>
                                        <th className="px-3 py-3 text-right">Acreditado (neto)</th>
                                        <th className="px-3 py-3 text-right">Saldo</th>
                                        <th className="px-5 py-3 text-center">Soporte</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visiblesLimitados.map((r, i) => {
                                        const meta = TIPO_META[r.tipo];
                                        return (
                                            <tr key={r.id} className={`border-t border-gray-50 ${i % 2 === 1 ? 'bg-gray-50/40' : ''}`}>
                                                <td className="px-5 py-2.5 whitespace-nowrap text-gray-500 text-xs">{fmtFecha(r.fecha)}</td>
                                                <td className="px-3 py-2.5">
                                                    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.chip}`}>
                                                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                                                        {meta.label}
                                                    </span>
                                                    <span className="ml-2 text-xs text-gray-700">{r.concepto}</span>
                                                </td>
                                                <td className="px-3 py-2.5 text-right text-gray-600 tabular-nums">{tieneBruto(r.tipo) ? fmt(r.bruto) : '—'}</td>
                                                <td className={`px-3 py-2.5 text-right tabular-nums ${r.recargo > 0 ? 'text-red-600 font-semibold' : 'text-gray-300'}`}>
                                                    {r.recargo > 0 ? `−${fmt(r.recargo)}` : '—'}
                                                    {r.recargo > 0 && r.dias > 0 && <span className="block text-[10px] font-normal text-red-400">{r.dias} día(s) tarde</span>}
                                                </td>
                                                <td className={`px-3 py-2.5 text-right font-bold tabular-nums ${r.neto < 0 ? 'text-red-600' : 'text-gray-800'}`}>{fmtSigned(r.neto)}</td>
                                                <td className="px-3 py-2.5 text-right font-black text-brand-primary tabular-nums">{fmt(r.saldo)}</td>
                                                <td className="px-5 py-2.5 text-center">
                                                    <BotonSoporte fila={r} descargando={descargando === r.id} onDescargar={descargarSoporte} />
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                {/* Total de todo lo que pasa los filtros (no solo las filas visibles). El saldo es un acumulado: no se suma. */}
                                <tfoot>
                                    <tr className="border-t-2 border-gray-200 bg-gray-50 font-bold text-gray-800" data-testid="total-extracto">
                                        <td className="px-5 py-3 text-xs uppercase tracking-wider" colSpan={2}>
                                            Total · {plural(totalExtracto.registros, 'registro', 'registros')}{hayFiltros ? ' (con los filtros)' : ''}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums">{fmt(totalExtracto.bruto)}</td>
                                        <td className={`px-3 py-3 text-right tabular-nums ${totalExtracto.penalizaciones > 0 ? 'text-red-600' : 'text-gray-400'}`}>
                                            {totalExtracto.penalizaciones > 0 ? `−${fmt(totalExtracto.penalizaciones)}` : '—'}
                                        </td>
                                        <td className={`px-3 py-3 text-right tabular-nums ${totalExtracto.neto < 0 ? 'text-red-600' : ''}`}>{fmtSigned(totalExtracto.neto)}</td>
                                        <td className="px-3 py-3" colSpan={2} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>

                        {/* Móvil: tarjetas */}
                        <div className="md:hidden divide-y divide-gray-50">
                            {visiblesLimitados.map(r => {
                                const meta = TIPO_META[r.tipo];
                                return (
                                    <div key={r.id} className="px-4 py-3 flex items-start gap-3">
                                        <span className={`mt-0.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${meta.chip}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                                            {meta.label}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-semibold text-gray-800 leading-tight">{r.concepto}</p>
                                            <p className="text-[10px] text-gray-400 mt-0.5">{fmtFecha(r.fecha)}</p>
                                            {r.recargo > 0 && (
                                                <p className="text-[10px] text-red-500 mt-0.5">Penalizaciones −{fmt(r.recargo)}{r.dias > 0 ? ` · ${r.dias} día(s) tarde` : ''}</p>
                                            )}
                                        </div>
                                        <div className="text-right shrink-0">
                                            <p className={`text-sm font-black tabular-nums ${r.neto < 0 ? 'text-red-600' : 'text-gray-800'}`}>{fmtSigned(r.neto)}</p>
                                            <p className="text-[10px] text-gray-400 tabular-nums">Saldo {fmt(r.saldo)}</p>
                                            {r.soporte && (
                                                <BotonSoporte fila={r} descargando={descargando === r.id} onDescargar={descargarSoporte} compacto />
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Móvil: el mismo total, al final de las tarjetas */}
                        <div className="md:hidden px-4 py-3 border-t-2 border-gray-200 bg-gray-50 flex items-center justify-between gap-3">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                                Total · {plural(totalExtracto.registros, 'registro', 'registros')}
                            </p>
                            <div className="text-right">
                                <p className={`text-sm font-black tabular-nums ${totalExtracto.neto < 0 ? 'text-red-600' : 'text-gray-800'}`}>{fmtSigned(totalExtracto.neto)}</p>
                                {totalExtracto.penalizaciones > 0 && <p className="text-[10px] text-red-500 tabular-nums">Penalizaciones −{fmt(totalExtracto.penalizaciones)}</p>}
                            </div>
                        </div>

                        {!verTodo && visibles.length > FILAS_INICIALES && (
                            <div className="px-5 py-3 border-t border-gray-100 text-center print:hidden">
                                <button
                                    onClick={() => setVerTodo(true)}
                                    className="text-xs font-bold text-brand-primary hover:text-brand-dark underline min-h-[36px] px-4"
                                >
                                    Ver los {visibles.length - FILAS_INICIALES} movimiento(s) restantes
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Definiciones */}
            <div className="bg-gray-50 rounded-2xl border border-gray-100 p-4 flex items-start gap-3">
                <Info className="h-4 w-4 text-gray-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-gray-500 leading-relaxed">
                    <b className="text-gray-600">Definiciones:</b> <b>Pagado (bruto)</b> = valor que consignaste. <b>Acreditado (neto)</b> = lo que suma a tu patrimonio (bruto menos recargos por mora).
                    El ahorro de cada mes se paga sin recargo hasta el <b>día 10</b>; la <b>puntualidad</b> cuenta los abonos pagados sin recargo y el <b>mapa de puntualidad</b> lo muestra mes por mes, por mes abonado.
                    La <b>distribución de intereses</b> es tu parte de lo que rindió el fondo y la reciben todos los socios; la <b>devolución de ahorros</b> solo la recibe quien la solicita.
                    El <b>costo de pagar tarde</b> reúne el descuento anual y los recargos de cada abono.
                    El saldo corrido se calcula sobre tu historial completo: los filtros cambian qué movimientos, cifras y gráficas ves, no el saldo de cada fila. El <b>estado de mi ahorro</b> y el <b>cupo</b> son de hoy y no cambian con los filtros.
                    El <b>soporte</b> es el comprobante que la administración adjuntó al registro; si un movimiento no lo tiene, la columna dice «Sin soporte».
                </p>
            </div>
            </PanelTema>

            <PanelTema sub={submenu} id="graficas">
            {/* ── GRÁFICAS ── */}
            {movimientos.length > 0 && (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <EvolucionSaldo puntos={evolucion}
                        nota={fAnios.length ? `Solo ${textoAnios}, con el saldo real de cada mes. Los demás filtros no cambian el saldo.` : null} />
                    <CascadaSaldo pasos={pasos} etiquetaTotal={hayFiltros ? 'Movimiento del período' : 'Saldo de hoy'}
                        subtitulo={hayFiltros ? 'Lo que sumaron y restaron los movimientos que pasan los filtros. Pesos COP.' : undefined} />

                    {trendInfo.years.length > 0 && (
                        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col min-w-0" style={{ height: aniosGrafico.length > 1 && yearFilter === 'Todos' ? 440 : 380 }} aria-label="Mi ahorro mes a mes">
                            <div className="flex items-start gap-2 mb-2">
                                <div>
                                    <h2 className="text-base font-bold text-brand-primary flex items-center gap-2"><TrendingUp className="h-5 w-5" /> Mi ahorro mes a mes</h2>
                                    <p className="text-[11px] text-gray-500">Lo acreditado por mes abonado (el período que cubre cada pago){textoAnios ? `, ${textoAnios}` : ''}.</p>
                                </div>
                                <button onClick={() => setExpandTrend(true)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-primary text-white text-xs font-bold shadow-md shadow-brand-primary/30 hover:bg-brand-dark active:scale-95 transition-all print:hidden" title="Ampliar y analizar">
                                    <Maximize2 className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">Ampliar y analizar</span>
                                </button>
                            </div>
                            <div className="flex-1 min-h-[220px]">
                                <MonthlySavingsTrendChart data={trendInfo.rows} availableYears={aniosGrafico} selectedYear={yearFilter} />
                            </div>
                        </section>
                    )}
                    <MapaPuntualidad mapa={mapa} racha={racha} />
                </div>
            )}
            <ChartExpandModal
                isOpen={expandTrend}
                onClose={() => setExpandTrend(false)}
                title="Ahorro Mensual — Tendencia por Mes Abonado"
                analysisResult={analyzeMonthlyTrend(trendInfo.rows, yearFilter, aniosGrafico, savings, { name: nombreCompleto, customerId: socio?.customerId })}
            >
                <MonthlySavingsTrendChart data={trendInfo.rows} availableYears={aniosGrafico} selectedYear={yearFilter} />
            </ChartExpandModal>
            </PanelTema>
        </div>
    );
};

export default DetalleCuentaPage;
