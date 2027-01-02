import React, { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../config/api';
import { scrollSuave } from '../../utils/movimiento';
import {
    Users, DollarSign, AlertTriangle, PiggyBank, BarChart3,
    Save, CheckCircle, XCircle, AlertCircle, X, RefreshCw, Database, TrendingUp, Landmark, Activity,
    ShieldCheck, FileDown, Clock, Calendar, ChevronDown, Edit2
} from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { useUi } from '../../context/UiContext';
import DataTable from '../../components/ui/DataTable';
import nuLogo from '../../assets/nu-logo.png';
import nuBg from '../../assets/nu-bg.png';
import logo from '../../assets/logo.jpg';
import YearMultiSelect from '../../components/admin/YearMultiSelect';
import BarraFiltros, { FiltroSelect } from '../../components/ui/BarraFiltros';
import { useAniosSeleccionados } from '../../utils/useAniosFondo';
import FinancialChart from '../../components/admin/FinancialChart';
import BandaFondo from '../../components/admin/BandaFondo';
import CarteraFondo from '../../components/admin/CarteraFondo';
import PuentePatrimonio from '../../components/admin/PuentePatrimonio';
import CascadaGanancia from '../../components/admin/CascadaGanancia';
import { COLOR_CONCEPTO } from '../../utils/graficos';
import RiskReturnIndicators from '../../components/admin/RiskReturnIndicators';
import TarjetaInteligente from '../../components/admin/TarjetaInteligente';
import TarjetasRetenido from '../../components/admin/TarjetasRetenido';
import DetalleTarjetaModal from '../../components/admin/DetalleTarjetaModal';
import { useVisibilidad } from '../../context/VisibilidadContext';
import { notifyUpdate } from '../../utils/sync';
import { pesos, miles } from '../../utils/pesos';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';
import { DIA_LIMITE_AHORRO } from '../../utils/miCuenta';
import { notaDisponible } from '../../utils/disponible';
import { TEMAS_FONDO, estadoAhorroMes, indicadoresFondo, pct, textoPct } from '../../utils/nuestroFondo';
import { patrimonioBase, ahorrosMensualesBase, aportesBase } from '../../utils/patrimonio';

// ─── Stat Card ────────────────────────────────────────────────────────────────
// La tarjeta inteligente vive en components/admin/TarjetaInteligente.jsx desde el 13 dic 2026: la usan este panel y
// la página «Nuestro Fondo» de los socios, así las dos pintan la misma tarjeta con el mismo semáforo.
const StatCard = TarjetaInteligente;

// ─── Tema de la pantalla ──────────────────────────────────────────────────────
// Cada tema es una sección con su pregunta, sus tarjetas y su gráfico. Es hijo directo del contenedor del informe y
// lleva data-pdf-section, así que el PDF corta entre temas y no por la mitad de uno.
const TEMA = Object.fromEntries(TEMAS_FONDO.map((t) => [t.id.replace('tema-', ''), t]));

const Tema = ({ id, titulo, pregunta, Icono, color, children }) => (
    <section id={id} data-pdf-section="true" className="scroll-mt-24 space-y-4 pt-2" aria-labelledby={`${id}-titulo`}>
        <div className="border-b border-gray-200 pb-2">
            <h2 id={`${id}-titulo`} className="text-lg font-bold text-brand-primary flex items-center gap-2">
                <Icono className={`w-5 h-5 ${color}`} aria-hidden="true" /> {titulo}
            </h2>
            <p className="text-xs text-gray-500 font-semibold mt-0.5">{pregunta}</p>
        </div>
        {children}
    </section>
);

// ─── Validate DB Modal ────────────────────────────────────────────────────────
// Cada paso de la revisión llega con su estado. Se muestran todos, también los
// que no encontraron nada: "revisé y estaba bien" es información, y sin ella un
// modal vacío no se distingue de una revisión que no corrió.
const PASO_ESTILO = {
    actualizado: { etiqueta: 'Actualizado', clase: 'bg-emerald-100 text-emerald-800', Icono: CheckCircle, color: 'text-emerald-500' },
    'al-dia': { etiqueta: 'Al día', clase: 'bg-gray-100 text-gray-600', Icono: CheckCircle, color: 'text-gray-400' },
    pendiente: { etiqueta: 'Por decidir', clase: 'bg-amber-100 text-amber-800', Icono: AlertCircle, color: 'text-amber-500' },
    error: { etiqueta: 'Error', clase: 'bg-red-100 text-red-800', Icono: XCircle, color: 'text-red-500' },
};

const ValidateModal = ({ result, onClose }) => {
    if (!result) return null;
    const pasos = result.pasos || [];
    const hayError = !result.ok || pasos.some(p => p.estado === 'error');
    const hayPendiente = result.pendientes > 0 || result.hasWarnings;
    const tono = hayError ? 'red' : hayPendiente ? 'amber' : 'emerald';
    const titulo = hayError ? 'La revisión terminó con errores'
        : result.correcciones > 0 ? (hayPendiente ? 'Base actualizada, con asuntos por decidir' : 'Base actualizada')
            : hayPendiente ? 'Sin cambios, con asuntos por decidir'
                : 'Todo estaba al día';
    const TONOS = {
        red: { cabecera: 'bg-red-50 border-b border-red-100', circulo: 'bg-red-100', icono: 'text-red-600' },
        amber: { cabecera: 'bg-amber-50 border-b border-amber-100', circulo: 'bg-amber-100', icono: 'text-amber-600' },
        emerald: { cabecera: 'bg-emerald-50 border-b border-emerald-100', circulo: 'bg-emerald-100', icono: 'text-emerald-600' },
    }[tono];

    const statusIcon = (status) => {
        if (status === 'OK') return <CheckCircle className="h-4 w-4 text-emerald-500" />;
        if (status === 'WARN') return <AlertCircle className="h-4 w-4 text-amber-500" />;
        return <XCircle className="h-4 w-4 text-red-500" />;
    };

    const statusBadge = (status) => {
        const map = {
            OK: 'bg-emerald-100 text-emerald-800',
            WARN: 'bg-amber-100 text-amber-800',
            ERROR: 'bg-red-100 text-red-800'
        };
        return `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${map[status] || map.ERROR}`;
    };

    const formattedTime = new Date(result.timestamp).toLocaleString('es-CO');

    return (
        <div className="fixed inset-0 bg-black/50 z-[80] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">

                {/* Header */}
                <div className={`p-6 flex items-center justify-between shrink-0 ${TONOS.cabecera}`}>
                    <div className="flex items-center gap-3">
                        <div className={`p-2.5 rounded-full ${TONOS.circulo}`}>
                            <Database className={`h-6 w-6 ${TONOS.icono}`} />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-brand-primary">{titulo}</h3>
                            <p className="text-xs text-gray-500 mt-0.5">{formattedTime}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1.5 rounded-full hover:bg-black/10 transition-colors">
                        <X className="h-5 w-5 text-gray-500" />
                    </button>
                </div>

                <div className="overflow-y-auto">
                    {/* Lo que hizo la revisión, paso por paso */}
                    {pasos.length > 0 && (
                        <ul className="divide-y divide-gray-100">
                            {pasos.map((p, i) => {
                                const e = PASO_ESTILO[p.estado] || PASO_ESTILO.error;
                                return (
                                    <li key={i} className="px-6 py-4">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-start gap-2.5 min-w-0">
                                                <e.Icono className={`h-4 w-4 mt-0.5 shrink-0 ${e.color}`} />
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold text-gray-900">{p.titulo}</p>
                                                    <p className="text-xs text-gray-600 mt-0.5">{p.resumen}</p>
                                                </div>
                                            </div>
                                            <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold ${e.clase}`}>{e.etiqueta}</span>
                                        </div>
                                        {p.detalle?.length > 0 && (
                                            <ul className="mt-2 ml-6 space-y-1">
                                                {p.detalle.map((linea, k) => (
                                                    <li key={k} className="text-xs text-gray-500 leading-snug">{linea}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {/* Conteo e integridad de las tablas */}
                    <table className="w-full text-sm border-t border-gray-200">
                        <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                            <tr>
                                <th className="px-6 py-3 text-left">Tabla</th>
                                <th className="px-6 py-3 text-center">Registros</th>
                                <th className="px-6 py-3 text-left">Detalle</th>
                                <th className="px-6 py-3 text-center">Estado</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {result.summary?.map((row, i) => (
                                <tr key={i} className="hover:bg-gray-50/50">
                                    <td className="px-6 py-3 font-medium text-gray-900">{row.table}</td>
                                    <td className="px-6 py-3 text-center">
                                        <span className="tabular-nums font-mono font-semibold text-gray-800">{row.count.toLocaleString()}</span>
                                    </td>
                                    <td className="px-6 py-3 text-gray-500 text-xs">{row.message}</td>
                                    <td className="px-6 py-3 text-center">
                                        <span className={statusBadge(row.status)}>
                                            {statusIcon(row.status)}
                                            {row.status}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end shrink-0">
                    <Button onClick={onClose} size="lg">
                        Aceptar
                    </Button>
                </div>
            </div>
        </div>
    );
};

const MoraModal = ({ details, onClose }) => {
    if (!details || details.length === 0) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200">
                {/* Header */}
                <div className="px-6 py-4 bg-red-600 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="h-6 w-6" />
                        <h3 className="text-xl font-bold">Detalle de Cartera en Mora</h3>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Content */}
                <div className="max-h-[70vh] overflow-y-auto p-0">
                    <div className="bg-red-50 px-6 py-3 border-b border-red-100 italic text-red-700 text-sm">
                        Socios con ahorros pendientes desde el 1 de enero hasta hoy
                    </div>
                    <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase font-bold tracking-wider">
                            <tr>
                                <th className="px-6 py-3">Socio / Cédula</th>
                                <th className="px-6 py-3 text-center">Meses Pendientes</th>
                                <th className="px-6 py-3 text-right">Penalización</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {details.map((socio) => (
                                <tr key={socio.clientId} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500">
                                                <Users className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-gray-900">{socio.nombre}</div>
                                                <div className="text-xs text-gray-500">{socio.cedula}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-100 text-red-700 font-bold text-sm">
                                            {socio.mesesPendientes.length}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="font-bold text-red-600">
                                            {pesos(socio.penalizacion)}
                                        </div>
                                        <div className="text-[10px] text-gray-400">
                                            {socio.diasDesdeDia11} días de mora
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                    <Button onClick={onClose} size="lg">
                        Cerrar Detalle
                    </Button>
                </div>
            </div>
        </div>
    );
};

const MoraEPModal = ({ details, onClose }) => {
    if (!details || details.length === 0) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200">
                {/* Header */}
                <div className="px-6 py-4 bg-red-600 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="h-6 w-6" />
                        <h3 className="text-xl font-bold">Detalle de Cartera en Mora EP</h3>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Content */}
                <div className="max-h-[70vh] overflow-y-auto p-0">
                    <div className="bg-red-50 px-6 py-3 border-b border-red-100 italic text-red-700 text-sm">
                        Registros de Cuotas Pendientes con fecha vencida
                    </div>
                    <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase font-bold tracking-wider">
                            <tr>
                                <th className="px-6 py-3">Socio / Cédula / Id VM</th>
                                <th className="px-6 py-3 text-center">Mes</th>
                                <th className="px-6 py-3 text-right">Monto Deuda</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {details.map((item, idx) => (
                                <tr key={idx} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500">
                                                <Users className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-gray-900">{item.nombre}</div>
                                                <div className="text-xs text-gray-500">{item.cedula}</div>
                                                <div className="text-[10px] text-gray-400 font-mono mt-0.5">ID: {item.idVm || '—'}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <div className="text-xs font-bold text-gray-700">{item.mes}</div>
                                        <div className="text-[10px] text-gray-400 font-mono">{item.fecha}</div>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="font-bold text-red-600">
                                            {pesos(Number(item.valor))}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                    <Button onClick={onClose} size="lg">
                        Cerrar Detalle
                    </Button>
                </div>
            </div>
        </div>
    );
};

const PenaltyModal = ({ details, onClose }) => {
    if (!details || details.length === 0) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200">
                {/* Header */}
                <div className="px-6 py-4 bg-amber-500 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                        <DollarSign className="h-6 w-6" />
                        <h3 className="text-xl font-bold">Detalle de Penalidades Pagadas</h3>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Content */}
                <div className="max-h-[70vh] overflow-y-auto p-0">
                    <div className="bg-amber-50 px-6 py-3 border-b border-amber-100 italic text-amber-700 text-sm">
                        Registros con penalización pagada en el año actual
                    </div>
                    <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase font-bold tracking-wider">
                            <tr>
                                <th className="px-6 py-3">Socio / Cédula</th>
                                <th className="px-6 py-3 text-center">Fecha / Mes</th>
                                <th className="px-6 py-3 text-right">Valor Penalizado</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {details.map((item) => (
                                <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500">
                                                <Users className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-gray-900">{item.nombre}</div>
                                                <div className="text-xs text-gray-500">{item.cedula}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <div className="text-xs font-bold text-gray-700">{item.mes}</div>
                                        <div className="text-[10px] text-gray-400 font-mono">{item.fecha}</div>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="font-bold text-amber-600">
                                            {pesos(item.valor)}
                                        </div>
                                        <div className="text-[10px] text-gray-400">
                                            {item.dias} días de penalización
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                    <Button onClick={onClose} size="lg" className="bg-amber-500 hover:bg-amber-600">
                        Cerrar Detalle
                    </Button>
                </div>
            </div>
        </div>
    );
};

// (Se retiró aquí el componente ComparativeChart. Comparaba el acumulado del año
// en curso contra el mismo tramo MEDIDO del año anterior, y cuando ese tramo era
// pequeño el porcentaje se disparaba: con los intereses reales de 2025 —$104.460
// hasta agosto frente a $1.206.913 del año completo— marcaba "+1.472,6%". Lo
// reemplaza components/admin/YearProgressCard.jsx, que compara contra el ritmo
// del año anterior y presenta el avance en lenguaje llano.)


// (Se retiró aquí el componente SavingsByYearChart: reemplazado por
// YearProgressCard, que ahora también rinde el gráfico de Ahorro de los
// Socios con el mismo formato que Préstamos/Patrimonio/Intereses/NU/Mora.)



// FinancialChart (Panel de Inteligencia Financiera & Actividad, con el
// comparador interanual y el diagnóstico) se extrajo a
// components/admin/FinancialChart.jsx: lo reutiliza también
// pages/admin/FinancialIntelligencePage.jsx, la página dedicada para
// socios, sin duplicar ~1160 líneas entre los dos archivos.

// Qué sigue a cada filtro. Todas las tarjetas salen de GET /admin/dashboard-stats, que recibe los dos filtros,
// pero el servidor no aplica los dos a todas las cifras; se dice aquí y en la tarjeta para que nadie lea una
// cifra quieta como si hubiera seguido el filtro (pedido del gerente, 12 dic 2026).
const NOTA_FILTROS = 'Los años cambian la cartera, los desembolsos, el recaudo y los intereses. La caja es un saldo a hoy y no cambia con ellos. '
    + 'Los ahorros, aportes, patrimonio y recargos cuentan todos los años (o el año en curso, si así lo dice la tarjeta). '
    + 'La mora de cartera sigue el estatus y los años (por la fecha en que venció cada cuota). '
    + 'El rendimiento NU es del año en curso, de todo el fondo y no cambia con ningún filtro.';

// ─── Dashboard Home ───────────────────────────────────────────────────────────
const DashboardHome = () => {
    const { esVisible } = useVisibilidad();
    const { toast, navigate } = useUi();
    const user = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    })();
    const isAdmin = user.role === 'admin';
    const [statusFilter, setStatusFilter] = useState('Activo');
    // Por defecto: del año en curso al último año con cuotas por cobrar (hoy 2028), leído de los datos.
    const [selectedYears, setSelectedYears, aniosFondo] = useAniosSeleccionados();
    const [availableStatuses, setAvailableStatuses] = useState([]);
    const [stats, setStats] = useState({
        clientsCount: 0,
        activeClientsCount: 0,
        inactiveClientsCount: 0,
        totalSavings: 0,
        ahorrosMensualesSinUtilidades: null,
        aportesSinUtilidades: null,
        carteraActiva: 0,
        carteraDia: 0,
        carteraDiaCount: 0,
        carteraActivaCount: 0,
        totalPrestamos: 0,
        totalPrestamosCount: 0,
        totalIntereses: 0,
        totalPrestamosMasIntereses: 0,
        totalCuotasPagadas: 0,
        recaudoCuotasCount: 0,
        totalInteresesPagados: 0,
        totalInitialContributions: 0,
        totalAhorradoGeneral: 0,
        utilidadesRepartidasEnPatrimonio: 0,
        patrimonioSinUtilidades: null,
        totalNetoActivos: 0,
        ahorroPorAnio: [],
        totalPenaltyDays: 0,
        totalPenaltyValue: 0,
        rentabilidadCajaNU: 0,
        saldoEnBanco: 0,
        retenidoReparto: 0,
        carteraMora: 0,
        moraCarteraEP: 0,
        moraCarteraEPFiltro: 0,
        moraCarteraEPFiltroCount: null,
        moraCarteraEPOtrosAnios: 0,
        sociosMoraCount: 0,
        detalleMora: [],
        detalleMoraEP: [],
        detallePenalidad: [],
        recentSavings: [],
        recentPayments: [],
        proximosVencimientos30d: { count: 0, monto: 0, socios: 0 },
        sociosAlDiaMes: { count: 0, total: 0 }
    });
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [lastUpdated, setLastUpdated] = useState(null);
    const [validateResult, setValidateResult] = useState(null);
    const [showModal, setShowModal] = useState(false);
    const [showMoraModal, setShowMoraModal] = useState(false);
    const [showMoraEPModal, setShowMoraEPModal] = useState(false);
    const [showPenaltyModal, setShowPenaltyModal] = useState(false);
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const [showNUModal, setShowNUModal] = useState(false);
    const [nuInputRaw, setNuInputRaw] = useState('');
    // Meta anual de ganancia: editable por el admin (AppSettings.metaGananciaAnual)
    const [showMetaModal, setShowMetaModal] = useState(false);
    const [metaInputRaw, setMetaInputRaw] = useState('');
    const [metaSaving, setMetaSaving] = useState(false);
    const [nuSaving, setNuSaving] = useState(false);
    const reportRef = useRef(null);

    // ── Load distinct statuses from clients table on mount ─────────────────────
    useEffect(() => {
        api.get('/admin/clients/list')
            .then(res => {
                if (res.data?.ok && Array.isArray(res.data.data)) {
                    const unique = [...new Set(
                        res.data.data
                            .map(c => c.estatus?.trim())
                            .filter(Boolean)
                    )].sort();
                    setAvailableStatuses(unique);
                }
            })
            .catch(() => {/* silently ignore: fallback rendered below */ });
    }, []);

    const fetchStats = useCallback(async () => {
        setLoading(true);
        try {
            const yearsParam = selectedYears.length > 0 ? `&years=${selectedYears.join(',')}` : '';
            const res = await api.get(`/admin/dashboard-stats?status=${encodeURIComponent(statusFilter)}${yearsParam}`);
            // Updated setStats to include new fields
            if (res.data) {
                setStats({
                    clientsCount: res.data.clientsCount || 0,
                    activeClientsCount: res.data.activeClientsCount || 0,
                    inactiveClientsCount: res.data.inactiveClientsCount || 0,
                    totalSavings: res.data.totalSavings || 0,
                    ahorrosMensualesSinUtilidades: res.data.ahorrosMensualesSinUtilidades ?? null,
                    aportesSinUtilidades: res.data.aportesSinUtilidades ?? null,
                    carteraActiva: res.data.carteraActiva || 0,
                    carteraDia: res.data.carteraDia || 0,
                    carteraDiaCount: res.data.carteraDiaCount || 0,
                    carteraActivaCount: res.data.carteraActivaCount || 0,
                    pendingInstallmentsCount: res.data.pendingInstallmentsCount || 0,
                    totalPrestamos: res.data.totalPrestamos || 0,
                    totalPrestamosCount: res.data.totalPrestamosCount || 0,
                    totalIntereses: res.data.totalIntereses || 0,
                    totalPrestamosMasIntereses: res.data.totalPrestamosMasIntereses || 0,
                    totalCuotasPagadas: res.data.totalCuotasPagadas || 0,
                    recaudoCuotasCount: res.data.recaudoCuotasCount || 0,
                    totalInteresesPagados: res.data.totalInteresesPagados || 0,
                    totalInitialContributions: res.data.totalInitialContributions || 0,
                    totalAhorradoGeneral: res.data.totalAhorradoGeneral || 0,
                    utilidadesRepartidasEnPatrimonio: res.data.utilidadesRepartidasEnPatrimonio || 0,
                    patrimonioSinUtilidades: res.data.patrimonioSinUtilidades ?? null,
                    totalNetoActivos: res.data.totalNetoActivos || 0,
                    ahorroPorAnio: res.data.ahorroPorAnio || [],
                    totalPenaltyDays: res.data.totalPenaltyDays || 0,
                    totalPenaltyValue: res.data.totalPenaltyValue || 0,
                    recargosMora: res.data.recargosMora ?? res.data.totalPenaltyValue ?? 0,
                    descuentoAnualVigente: res.data.descuentoAnualVigente || 0,
                    rentabilidadCajaNU: res.data.rentabilidadCajaNU || 0,
                    rendimientoNUEnCuenta: res.data.rendimientoNUEnCuenta ?? res.data.rentabilidadCajaNU ?? 0,
                    saldoEnBanco: res.data.saldoEnBanco || 0,
                    cuadre: res.data.cuadre || null,
                    // Lo retenido del reparto (suma de las tarjetas por destino): «Disponible total» lo resta.
                    // Faltaba en esta lista, así que en esta pantalla la resta daba siempre cero.
                    retenidoReparto: res.data.retenidoReparto || 0,
                    carteraMora: res.data.carteraMora || 0,
                    moraCarteraEP: res.data.moraCarteraEP || 0,
                    // La tarjeta lee la mora de los años y el estatus marcados; si el servidor aún no la manda
                    // (versión anterior), cae a la de todo el fondo.
                    moraCarteraEPFiltro: res.data.moraCarteraEPFiltro ?? res.data.moraCarteraEP ?? 0,
                    moraCarteraEPFiltroCount: res.data.moraCarteraEPFiltroCount ?? null,
                    moraCarteraEPOtrosAnios: res.data.moraCarteraEPOtrosAnios || 0,
                    sociosMoraCount: res.data.sociosMoraCount || 0,
                    detalleMora: res.data.detalleMora || [],
                    detalleMoraEP: res.data.detalleMoraEP || [],
                    detallePenalidad: res.data.detallePenalidad || [],
                    recentSavings: res.data.recentSavings || [],
                    recentPayments: res.data.recentPayments || [],
                    proximosVencimientos30d: res.data.proximosVencimientos30d || { count: 0, monto: 0, socios: 0 },
                    sociosAlDiaMes: res.data.sociosAlDiaMes || { count: 0, total: 0 },
                    // FIX: este objeto se venía perdiendo por completo — el backend ya calculaba
                    // baselines dinámicos (prestamos/intereses/mora desde la BD, patrimonio/meta/nu
                    // desde AppSettings) pero nunca llegaban al render, así que TODO baseline en
                    // esta página caía siempre al valor hardcodeado de respaldo en el JS, nunca al
                    // real. Con esto, stats.baselines.* refleja lo que de verdad calculó el backend.
                    baselines: res.data.baselines || {},
                    timestamp: res.data.timestamp
                });
            }
        } catch (error) {
            console.error('Error fetching dashboard stats:', error);
            toast.error('Error al cargar estadísticas del panel');
        } finally {
            setLoading(false);
            setLastUpdated(new Date());
        }
    }, [toast, statusFilter, selectedYears]);

    // Se espera a saber los años del fondo para no pedir dos veces (primero con los provisionales).
    useEffect(() => { if (aniosFondo.cargado) fetchStats(); }, [fetchStats, aniosFondo.cargado]);

    // Serie/eficiencia de recaudo del año en curso — misma fuente que ExecutivePanelPage,
    // para que "Estimado al cierre del año" nunca contradiga al Panel Ejecutivo.
    const [execStats, setExecStats] = useState(null);
    const [evol, setEvol] = useState(null);
    useEffect(() => {
        api.get('/admin/savings-evolution').then(r => setEvol(r.data)).catch(() => { /* sin historial: la banda va sin mini-gráfico y no sale el puente */ });
    }, []);
    useEffect(() => {
        api.get('/admin/executive-stats')
            .then(res => setExecStats(res.data))
            .catch(() => {/* la tabla usa optional chaining; sin esto solo pierde el rango de proyección */ });
    }, []);

    // Serie mensual por año — habilita comparar el año en curso contra años
    // anteriores AL MISMO CORTE del calendario. Sin esto, la única comparación
    // posible era "lo que llevamos" contra "un año completo", que siempre pinta
    // el año en curso como si fuera peor.
    const [yearCmp, setYearCmp] = useState(null);
    const [yearCmpError, setYearCmpError] = useState(false);
    // useCallback (no un efecto suelto) a propósito: así este fetch puede
    // engancharse a los MISMOS disparadores de refresco que fetchStats más abajo
    // (evento de mutación, sync entre pestañas, poll de 30s). Antes se pedía una
    // sola vez al montar y quedaba congelado el resto de la sesión — el resto
    // del panel se actualizaba solo pero este gráfico no, así que un pago o
    // desembolso nuevo no se reflejaba en la comparación sin recargar la página.
    const fetchYearCmp = useCallback(() => {
        api.get('/admin/year-comparison')
            .then(res => { setYearCmp(res.data); setYearCmpError(false); })
            .catch(() => {
                // Si esto falla, los indicadores que dependen del corte se declaran
                // "sin comparativo" en vez de caer al cociente engañoso contra el año
                // completo. Es preferible no dar un número a dar uno equivocado.
                setYearCmpError(true);
            });
    }, []);
    useEffect(() => { fetchYearCmp(); }, [fetchYearCmp]);

    // Actualizar stats ante cualquier mutación de datos en la app
    useEffect(() => {
        const handler = () => { fetchStats(); fetchYearCmp(); };
        const events = ['dataUpdated', 'paymentsUpdated', 'savingsUpdated', 'loansUpdated', 'clientsUpdated'];
        events.forEach(e => window.addEventListener(e, handler));
        return () => events.forEach(e => window.removeEventListener(e, handler));
    }, [fetchStats, fetchYearCmp]);

    // Detectar actualizaciones desde otras pestañas/rutas via localStorage
    useEffect(() => {
        const handler = (e) => {
            if (e.key === 'lastDataUpdate' || e.key === 'paymentsLastUpdate' ||
                e.key === 'savingsLastUpdate' || e.key === 'loansLastUpdate' || e.key === 'clientsLastUpdate') {
                fetchStats();
                fetchYearCmp();
                localStorage.setItem('dashboardLastFetched', e.newValue);
            }
        };
        // Chequeo inicial por si otra ruta actualizó antes de montar
        const lastUpdate = localStorage.getItem('lastDataUpdate');
        const lastFetched = localStorage.getItem('dashboardLastFetched');
        if (lastUpdate && lastUpdate !== lastFetched) {
            fetchStats();
            fetchYearCmp();
            localStorage.setItem('dashboardLastFetched', lastUpdate);
        }
        window.addEventListener('storage', handler);
        return () => window.removeEventListener('storage', handler);
    }, [fetchStats, fetchYearCmp]);

    // Auto-refresh cada 30 segundos como fallback
    useEffect(() => {
        const interval = setInterval(() => { fetchStats(); fetchYearCmp(); }, 30000);
        return () => clearInterval(interval);
    }, [fetchStats, fetchYearCmp]);

    // ── Filtros (pedido del gerente, 12 dic 2026) ──────────────────────────────
    // Los dos van a GET /admin/dashboard-stats, que alimenta todas las tarjetas. El estado arranca en «Activo»
    // y los años en el período por defecto del fondo; «Limpiar» vuelve a los dos.
    const ESTADO_POR_DEFECTO = 'Activo';
    const TODOS_LOS_SOCIOS = '__todos__';
    const filtrosActivos = (statusFilter !== ESTADO_POR_DEFECTO ? 1 : 0) + (aniosFondo.esPorDefecto ? 0 : 1);
    // Con «Todos», el servidor sigue sumando ahorros y aportes sólo de los activos (effectiveClientWhere).
    const etiquetaSociosAhorro = statusFilter === 'Todos' || statusFilter === ESTADO_POR_DEFECTO
        ? 'socios activos' : `socios en estado ${statusFilter}`;
    const limpiarFiltros = () => {
        setStatusFilter(ESTADO_POR_DEFECTO);
        aniosFondo.restablecer();
    };

    // ── Indicadores de los temas (utils/nuestroFondo.js) ──────────────────────
    // La ganancia del año es la MISMA de la banda y de la cascada (computeFundProjection); null mientras llega
    // executive-stats, y entonces la rentabilidad del patrimonio se muestra «—», nunca 0 %.
    const HOY = hoyISO();
    const ANIO_ACTUAL = Number(HOY.slice(0, 4));
    const MES_ACTUAL = new Date(`${HOY}T00:00:00`).toLocaleDateString('es-CO', { month: 'long' });
    const proyeccion = computeFundProjection({ exec: execStats, stats, anioActual: ANIO_ACTUAL });
    const gananciaAnio = proyeccion ? proyeccion.gananciaRealYtd : null;
    const ind = indicadoresFondo(stats, { gananciaAnio });
    const estadoAhorro = estadoAhorroMes(ind.sociosAlDia.pct, Number(HOY.slice(8, 10)), DIA_LIMITE_AHORRO);

    // Tarjetas con detalle por socio (Vladi, 31 dic 2026): en el Panel del administrador abren una ventana con el valor
    // de cada socio y la suma total; «Ver lista completa» conserva el salto a la lista de siempre. El socio, que no
    // puede ver nombres, sigue yendo a la lista.
    const [detalleTarjeta, setDetalleTarjeta] = useState(null);
    const abrirTarjeta = (clave, titulo, subtitulo, icono, path, params = {}) => () => {
        if (!isAdmin) { handleCardClick(path, params); return; }
        setDetalleTarjeta({ clave, titulo, subtitulo, icono, path, params });
    };

    const handleCardClick = (path, params = {}) => {
        const queryParams = new URLSearchParams(params);
        if (statusFilter !== 'Todos') {
            queryParams.append('status', statusFilter);
        }
        navigate(`${path}?${queryParams.toString()}`);
    };

    const handleSaveChanges = async () => {
        setSaving(true);
        try {
            // Aplica abonos y refresca el score de cada socio: tarda más que una
            // consulta, y los 15 s por defecto la cortarían a medio camino.
            // El cuerpo va como {} y no como null: axios serializa null a "null" y
            // el parser JSON del servidor lo rechaza con un 400 antes de llegar a la ruta.
            const res = await api.post('/admin/validate-db', {}, { timeout: 120000 });
            const d = res.data;
            setValidateResult(d);
            setShowModal(true);
            const hayError = !d.ok || (d.pasos || []).some(p => p.estado === 'error');
            if (hayError) {
                toast.error('La revisión terminó con errores. Mira el detalle.');
            } else if (d.correcciones > 0) {
                toast.success('Base actualizada. Mira el detalle de lo que cambió.');
            } else if (d.pendientes > 0 || d.hasWarnings) {
                toast.warning('No había nada que actualizar, pero hay asuntos por decidir.');
            } else {
                toast.success('Revisión completa: todo estaba al día.');
            }
            // Las cifras del panel salen de lo que la revisión acaba de escribir.
            notifyUpdate('data');
            fetchStats();
            fetchYearCmp();
        } catch (err) {
            console.error('validate-db error:', err);
            toast.error(err.response?.data?.error || 'No se pudo conectar con el servidor para revisar la base.');
        } finally {
            setSaving(false);
        }
    };

    const handleGenerateReport = async () => {
        if (!reportRef.current) return;
        setGeneratingPdf(true);
        try {
            const fechaHoy = new Date();
            const fechaStr = fechaHoy.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });
            const horaStr = fechaHoy.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

            // ── Convertir logo a base64 ─────────────────────────────────────────
            const getLogoBase64 = (url) => new Promise((resolve) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth; c.height = img.naturalHeight;
                    c.getContext('2d').drawImage(img, 0, 0);
                    resolve(c.toDataURL('image/jpeg'));
                };
                img.onerror = () => resolve(null);
                img.src = url;
            });
            const logoBase64 = await getLogoBase64(logo);

            // ── Medir fronteras de sección ANTES de capturar ─────────────────────
            // Combina hijos directos + elementos marcados con data-pdf-section
            // para detectar sub-secciones anidadas (FinancialChart, Comparativa, etc.)
            const SCALE = 3;
            const containerEl = reportRef.current;
            const containerRect = containerEl.getBoundingClientRect();
            const sectionBoundaries = (() => {
                const tops = [];
                Array.from(containerEl.children)
                    .filter(el => el.dataset.html2canvasIgnore !== 'true')
                    .forEach(el => tops.push(el.getBoundingClientRect().top));
                Array.from(containerEl.querySelectorAll('[data-pdf-section="true"]'))
                    .forEach(el => tops.push(el.getBoundingClientRect().top));
                return [...new Set(tops)]
                    .map(top => (top - containerRect.top) * SCALE)
                    .filter(pos => pos > 120)
                    .sort((a, b) => a - b);
            })();

            // ── Deshabilitar overflow-hidden de ancestros para que las SVG/Recharts no se clípen ──
            const overflowFixes = [];
            let ancestor = containerEl.parentElement;
            while (ancestor && ancestor !== document.body) {
                const cs = window.getComputedStyle(ancestor);
                if (cs.overflow !== 'visible' || cs.overflowX !== 'visible') {
                    overflowFixes.push({ el: ancestor, overflow: ancestor.style.overflow, overflowX: ancestor.style.overflowX });
                    ancestor.style.overflow = 'visible';
                    ancestor.style.overflowX = 'visible';
                }
                ancestor = ancestor.parentElement;
            }

            // ── Capturar dashboard excluyendo botones de acción ─────────────────
            const canvas = await html2canvas(reportRef.current, {
                scale: SCALE,
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#f8fafc',
                logging: false,
                imageTimeout: 30000,
                scrollX: 0,
                scrollY: -window.scrollY,
                windowWidth: containerEl.scrollWidth,
                ignoreElements: (el) => el.dataset.html2canvasIgnore === 'true',
            });

            // ── Restaurar overflow original ──────────────────────────────────────
            overflowFixes.forEach(({ el, overflow, overflowX }) => {
                el.style.overflow = overflow;
                el.style.overflowX = overflowX;
            });

            // ── Medidas del PDF ─────────────────────────────────────────────────
            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
            const pageW = pdf.internal.pageSize.getWidth();
            const pageH = pdf.internal.pageSize.getHeight();
            const margin = 7;
            const headerH = 36;   // más alto para acomodar título centrado
            const footerH = 11;
            const contentH = pageH - headerH - footerH - 3;

            const imgW = canvas.width;
            const imgH = canvas.height;
            const printW = pageW - margin * 2;
            const mmPerPx = printW / imgW;

            // ── Escaneo de fila clara (fallback) ──────────────────────────────────
            const ctxScan = canvas.getContext('2d');
            const findSafeCut = (idealY, tol = 200) => {
                const isLight = (y) => {
                    if (y < 5 || y >= imgH - 5) return false;
                    const d = ctxScan.getImageData(0, Math.floor(y), imgW, 1).data;
                    let light = 0, total = 0;
                    const step = Math.max(1, Math.floor(imgW / 250));
                    for (let x = 0; x < imgW; x += step, total++) {
                        if (d[x * 4] > 220 && d[x * 4 + 1] > 222 && d[x * 4 + 2] > 224) light++;
                    }
                    return light / total > 0.85;
                };
                for (let off = 0; off <= tol; off += 3) {
                    if (isLight(idealY - off)) return idealY - off;
                    if (off && isLight(idealY + off)) return idealY + off;
                }
                return idealY;
            };

            // ── Planificador de páginas por frontera de sección ───────────────────
            // Regla: si una sección nueva arranca en el último 38 % de la página
            // actual → cortamos justo antes para que inicie limpia en la hoja siguiente.
            // Esto evita partir gráficas o bloques de análisis a la mitad.
            const pageHpx = contentH / mmPerPx;
            const cutPoints = [0];
            let pos = 0;

            while (true) {
                if (imgH - pos <= pageHpx * 1.05) break;   // resto cabe en una hoja
                const idealEnd = pos + pageHpx;

                // Buscar la frontera de sección más temprana dentro del último 38 % de esta página
                const zoneStart = pos + pageHpx * 0.62;
                const targetBoundary = sectionBoundaries
                    .filter(b => b >= zoneStart && b <= idealEnd)
                    .sort((a, b) => a - b)[0];

                let cutAt;
                if (targetBoundary !== undefined) {
                    // Cortar justo antes del inicio de la sección → arranca fresca en la hoja siguiente
                    cutAt = Math.max(pos + pageHpx * 0.40, targetBoundary - 4);
                } else {
                    // Fallback: fila de píxeles claros cerca del corte ideal
                    cutAt = findSafeCut(idealEnd, 200);
                }

                const next = Math.min(Math.round(cutAt), imgH);
                cutPoints.push(next);
                pos = next;
                if (pos >= imgH) break;
            }
            cutPoints.push(imgH);
            const numPages = cutPoints.length - 1;
            // El detalle de mora EP es nominal (nombre + cédula + deuda de cada
            // socio), así que el backend ya no se lo envía a quien no es admin. Sin
            // esta condición el PDF del socio añadía igual la página y, al ver la
            // lista vacía, imprimía "No hay cartera en mora EP" en verde — junto a
            // la tarjeta "Mora de Cartera" del MISMO informe mostrando la mora real.
            // Un documento con el sello del fondo afirmando lo contrario de sus
            // propias cifras. Ausencia de permiso no es ausencia de mora: se omite
            // la página entera, no se rellena con una negación falsa.
            const incluirMoraEP = isAdmin;
            const totalPages = numPages + (incluirMoraEP ? 1 : 0);

            // ── Encabezado corporativo completo ─────────────────────────────────
            const drawHeader = (pageNum) => {
                // Fondo verde
                pdf.setFillColor(22, 101, 52);
                pdf.rect(0, 0, pageW, headerH, 'F');
                // Franja esmeralda inferior
                pdf.setFillColor(16, 185, 129);
                pdf.rect(0, headerH - 2.5, pageW, 2.5, 'F');

                // Logo circular
                if (logoBase64) {
                    pdf.setFillColor(255, 255, 255);
                    pdf.circle(margin + 9.5, 13.5, 9, 'F');
                    pdf.addImage(logoBase64, 'JPEG', margin + 1, 5, 17, 17);
                }

                // Nombre empresa (izquierda)
                const tx = logoBase64 ? margin + 23 : margin;
                pdf.setTextColor(255, 255, 255);
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(15);
                pdf.text('CREDIFUTURO', tx, 11);
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(7.5);
                pdf.setTextColor(167, 243, 208);
                pdf.text('Cooperativa Familiar de Crédito y Ahorro Solidario', tx, 17);

                // Fecha y página (derecha)
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(8);
                pdf.setTextColor(255, 255, 255);
                pdf.text(fechaStr, pageW - margin, 11, { align: 'right' });
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(7);
                pdf.setTextColor(167, 243, 208);
                pdf.text(`Hora: ${horaStr}`, pageW - margin, 17, { align: 'right' });
                pdf.setTextColor(255, 255, 255);
                pdf.text(`Pág. ${pageNum} / ${totalPages}`, pageW - margin, 23, { align: 'right' });

                // ─ Título centrado y resaltado ───────────────────────────────────
                const titleY = 30;
                // Cápsula de fondo blanco semitransparente
                const titleText = 'INFORME EJECUTIVO';
                pdf.setFontSize(11);
                const titleW = pdf.getTextWidth(titleText);
                const capsW = titleW + 10;
                const capsX = (pageW - capsW) / 2;
                pdf.setFillColor(255, 255, 255, 0.18); // blanco muy tenue (jsPDF ignora alpha, usamos workaround)
                pdf.setFillColor(10, 78, 39);
                pdf.roundedRect(capsX, titleY - 5.5, capsW, 8, 2, 2, 'F');
                pdf.setDrawColor(167, 243, 208);
                pdf.setLineWidth(0.5);
                pdf.roundedRect(capsX, titleY - 5.5, capsW, 8, 2, 2, 'S');
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(11);
                pdf.setTextColor(255, 255, 255);
                pdf.text(titleText, pageW / 2, titleY, { align: 'center' });
            };

            // ── Pie de página ───────────────────────────────────────────────────
            const drawFooter = () => {
                const fy = pageH - footerH;
                pdf.setFillColor(241, 245, 249);
                pdf.rect(0, fy, pageW, footerH, 'F');
                pdf.setDrawColor(203, 213, 225);
                pdf.setLineWidth(0.3);
                pdf.line(0, fy, pageW, fy);
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(6.5);
                pdf.setTextColor(100, 116, 139);
                pdf.text('CREDIFUTURO · Informe Financiero Confidencial · No distribuir sin autorización', margin, fy + 7);
                pdf.text(`Generado: ${fechaStr} · ${horaStr}`, pageW - margin, fy + 7, { align: 'right' });
            };

            // ── Componer páginas con cortes inteligentes ────────────────────────
            for (let p = 0; p < numPages; p++) {
                if (p > 0) pdf.addPage();
                drawHeader(p + 1);
                drawFooter();

                const srcY = cutPoints[p];
                const srcH = cutPoints[p + 1] - srcY;
                if (srcH <= 0) continue;

                const sliceCanvas = document.createElement('canvas');
                sliceCanvas.width = imgW;
                sliceCanvas.height = Math.ceil(srcH);
                const ctx = sliceCanvas.getContext('2d');
                ctx.fillStyle = '#f8fafc';
                ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
                ctx.drawImage(canvas, 0, -Math.floor(srcY));

                const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.98);
                const sliceHmm = srcH * mmPerPx;
                pdf.addImage(sliceData, 'JPEG', margin, headerH + 1.5, printW, sliceHmm);
            }

            // ── Página adicional: Detalle de Cartera en Mora EP (solo admin) ───
            if (incluirMoraEP) {
            pdf.addPage();
            drawHeader(totalPages);
            drawFooter();

            const moraData = stats.detalleMoraEP || [];
            let my = headerH + 8;

            // Título de sección
            pdf.setFillColor(220, 38, 38);
            pdf.roundedRect(margin, my, pageW - margin * 2, 9, 2, 2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(10);
            pdf.setTextColor(255, 255, 255);
            pdf.text('DETALLE DE CARTERA EN MORA EP', pageW / 2, my + 6, { align: 'center' });
            my += 13;

            if (moraData.length === 0) {
                // Mensaje de ausencia
                pdf.setFillColor(240, 253, 244);
                pdf.roundedRect(margin, my, pageW - margin * 2, 14, 2, 2, 'F');
                pdf.setDrawColor(134, 239, 172);
                pdf.setLineWidth(0.4);
                pdf.roundedRect(margin, my, pageW - margin * 2, 14, 2, 2, 'S');
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(10);
                pdf.setTextColor(21, 128, 61);
                pdf.text('No hay cartera en mora EP', pageW / 2, my + 9, { align: 'center' });
            } else {
                // Encabezados de tabla
                const cols = [
                    { label: 'Socio', x: margin, w: 55 },
                    { label: 'Cédula', x: margin + 55, w: 30 },
                    { label: 'ID VM', x: margin + 85, w: 22 },
                    { label: 'Mes', x: margin + 107, w: 22 },
                    { label: 'Fecha', x: margin + 129, w: 28 },
                    { label: 'Monto Deuda', x: margin + 157, w: 36 },
                ];
                const rowH = 8;

                // Fila de cabecera
                pdf.setFillColor(153, 27, 27);
                pdf.rect(margin, my, pageW - margin * 2, rowH, 'F');
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(7.5);
                pdf.setTextColor(255, 255, 255);
                cols.forEach(col => {
                    pdf.text(col.label, col.x + 1.5, my + 5.5);
                });
                my += rowH;

                // Filas de datos
                moraData.forEach((item, idx) => {
                    const isEven = idx % 2 === 0;
                    pdf.setFillColor(isEven ? 255 : 254, isEven ? 242 : 242, isEven ? 242 : 242);
                    pdf.rect(margin, my, pageW - margin * 2, rowH, 'F');
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(7);
                    pdf.setTextColor(30, 30, 30);

                    const formatMonto = (v) =>
                        pesos(v);

                    const cells = [
                        item.nombre || '',
                        String(item.cedula || ''),
                        String(item.idVm || ''),
                        item.mes || '',
                        item.fecha || '',
                        formatMonto(item.valor),
                    ];
                    cols.forEach((col, ci) => {
                        const txt = String(cells[ci] || '');
                        if (ci === cols.length - 1) {
                            pdf.setFont('helvetica', 'bold');
                            pdf.setTextColor(185, 28, 28);
                        } else {
                            pdf.setFont('helvetica', 'normal');
                            pdf.setTextColor(30, 30, 30);
                        }
                        pdf.text(txt, col.x + 1.5, my + 5.5);
                    });

                    // Línea separadora
                    pdf.setDrawColor(254, 202, 202);
                    pdf.setLineWidth(0.2);
                    pdf.line(margin, my + rowH, pageW - margin, my + rowH);
                    my += rowH;
                });

                // Total
                my += 3;
                const totalValor = moraData.reduce((acc, item) => acc + Number(item.valor || 0), 0);
                pdf.setFillColor(254, 226, 226);
                pdf.rect(margin, my, pageW - margin * 2, 9, 'F');
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(8);
                pdf.setTextColor(153, 27, 27);
                pdf.text('TOTAL EN MORA EP:', margin + 2, my + 6);
                pdf.text(pesos(totalValor), pageW - margin - 2, my + 6, { align: 'right' });
            }
            } // fin de incluirMoraEP

            const fileName = `Informe_Credifuturo_${fechaHoy.toISOString().slice(0, 10)}.pdf`;
            pdf.save(fileName);
            toast.success(`Informe generado: ${fileName}`);
        } catch (err) {
            console.error('Error generando PDF:', err);
            toast.error('Error al generar el informe. Intenta de nuevo.');
        } finally {
            setGeneratingPdf(false);
        }
    };

    return (
        <div className="space-y-6" ref={reportRef}>
            {/* Header with Save Button and Filter */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                    {/* Sin título ni descripción propios: los da el encabezado del
                        layout, distinto según se entre por "Panel de Administración"
                        o por "Nuestro Fondo". Queda el indicador de última carga. */}
                    <div className="flex items-center gap-2">
                        {/* Live indicator */}
                        <span className="inline-flex items-center gap-1.5">
                            <span className={`h-2 w-2 rounded-full ${loading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400 animate-pulse'}`} />
                            <span className="text-xs font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-md">
                                {loading ? 'Actualizando...' : lastUpdated
                                    ? `Actualizado: ${lastUpdated.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${lastUpdated.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                                    : 'En vivo'}
                            </span>
                        </span>
                    </div>
                </div>
            </div>

            {/* ── Filtros: arriba de todas las tarjetas, porque mandan sobre todas ──
                El estado de socio sólo lo ve el administrador; el socio que entra por «Nuestro Fondo» ve
                siempre los socios activos. «Generar Informe» y la revisión de la base son acciones. */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                nota={NOTA_FILTROS}
                acciones={(
                    <>
                        <button
                            onClick={handleGenerateReport}
                            disabled={generatingPdf || loading}
                            className={`
                                inline-flex h-9 items-center gap-2 px-4 rounded-xl font-semibold text-sm
                                shadow-sm 
                                transition-all duration-300 shrink-0
                                ${generatingPdf || loading
                                    ? 'bg-emerald-500/60 text-white cursor-not-allowed'
                                    : 'bg-gradient-to-br from-emerald-500 to-emerald-600 text-white hover:from-emerald-600 hover:to-emerald-700 active:scale-[0.97] border border-emerald-700/50'
                                }
                            `}
                        >
                            {generatingPdf
                                ? <><RefreshCw className="h-4 w-4 animate-spin" /> Generando...</>
                                : <><FileDown className="h-4 w-4" /> Generar Informe</>
                            }
                        </button>
                        {isAdmin && (
                            <button
                                id="save-db-button"
                                onClick={handleSaveChanges}
                                disabled={saving}
                                className={`
                                    inline-flex h-9 items-center gap-2 px-4 rounded-xl font-semibold text-sm
                                    shadow-sm
                                    transition-all duration-300 shrink-0
                                    ${saving
                                        ? 'bg-brand-primary/60 text-white cursor-not-allowed'
                                        : 'bg-gradient-to-br from-brand-primary to-brand-dark text-white hover:bg-brand-dark active:scale-[0.97] border border-brand-dark/50'
                                    }
                                `}
                            >
                                {/* Este botón tuvo dos vidas en falso. Primero decía "Guardar
                                    Cambios en la Base de Datos" y no guardaba nada; después
                                    pasó a decir "Revisar" y solo contaba registros, así que
                                    quien lo pulsaba esperando que los cálculos quedaran al día
                                    veía todo igual. Ahora hace lo que dice: POST /validate-db
                                    aplica los abonos a capital sin propagar, cierra los
                                    préstamos ya pagos, alinea el estado de las cuotas con su
                                    préstamo y refresca la foto del score — y el modal muestra
                                    qué cambió y qué quedó para decidir a mano. */}
                                {saving
                                    ? <><RefreshCw className="h-4 w-4 animate-spin" /> Revisando y actualizando...</>
                                    : <><Database className="h-4 w-4" /> Revisar y Actualizar la Base</>
                                }
                            </button>
                        )}
                    </>
                )}
            >
                {isAdmin && (
                    <FiltroSelect
                        label="Socios"
                        icon={Users}
                        value={statusFilter === ESTADO_POR_DEFECTO ? '' : statusFilter === 'Todos' ? TODOS_LOS_SOCIOS : statusFilter}
                        onChange={(v) => setStatusFilter(!v ? ESTADO_POR_DEFECTO : v === TODOS_LOS_SOCIOS ? 'Todos' : v)}
                        todos={ESTADO_POR_DEFECTO}
                        options={[
                            { value: TODOS_LOS_SOCIOS, label: 'Todos los socios' },
                            ...availableStatuses.filter(st => st !== ESTADO_POR_DEFECTO).map(st => ({ value: st, label: st })),
                        ]}
                    />
                )}
                <YearMultiSelect selectedYears={selectedYears} onChange={setSelectedYears} />
            </BarraFiltros>

            {/* ── Reordenación por temas (pedido del gerente, 13 dic 2026) ──────────────────────────────
                La pantalla se lee como el informe de un fondo de inversión: primero el resumen (cuatro cifras), luego
                un tema por pregunta — de dónde viene la plata, cuánta hay disponible, cuánto se prestó, cuánto está
                atrasado y cuánto se gana —, cada uno con sus tarjetas Y su gráfico juntos. Antes las tarjetas vivían
                al final, en «Indicadores por área», y repetían la banda: Patrimonio y Caja salían dos veces, «Cartera
                Total» era la suma de dos tarjetas vecinas y el «Índice de Mora» repetía la cartera vencida con otra
                fórmula. Cada cifra sale ahora una sola vez (ver utils/nuestroFondo.js).
                Es el mismo componente en /admin y en /dashboard/panel-principal: lo que cambia con `isAdmin` (filtro de
                socios, clics a los detalles, editar NU y meta, «Dónde está el dinero») sigue igual. ── */}
            <section data-pdf-section="true" className="space-y-3" aria-label="Resumen del fondo">
                <div className="flex items-center gap-3">
                    <span className="text-[11px] font-black uppercase tracking-widest text-gray-400">Resumen del fondo</span>
                    <div className="flex-1 h-px bg-gray-200" />
                </div>
                <BandaFondo stats={stats} execStats={execStats} evol={evol} />
                {/* Índice: los temas quedan a un clic. No sale en el PDF (allí van todos, en orden). */}
                <nav data-html2canvas-ignore="true" aria-label="Temas del fondo" className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs font-semibold text-gray-500">Ir a:</span>
                    {TEMAS_FONDO.map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => document.getElementById(t.id)?.scrollIntoView({ behavior: scrollSuave(), block: 'start' })}
                            className="inline-flex h-8 items-center rounded-full border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-600 shadow-sm transition-colors hover:border-brand-primary/40 hover:text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
                        >
                            {t.titulo}
                        </button>
                    ))}
                </nav>
            </section>

            {/* ── 1. Socios y ahorro: de dónde viene la plata. El patrimonio (ahorros + aportes) ya está en la banda;
                aquí van sus partes y la disciplina de ahorro del mes. ── */}
            <Tema {...TEMA.socios} Icono={PiggyBank} color={COLOR_CONCEPTO.ahorro.texto}>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
                    <StatCard
                        title="Socios del Fondo"
                        value={loading ? '...' : (stats?.clientsCount || 0)}
                        description={
                            statusFilter === 'Todos'
                                ? `${stats?.activeClientsCount || 0} activos · ${stats?.inactiveClientsCount || 0} inactivos`
                                : `Socios ${statusFilter}`
                        }
                        icon={Users}
                        color="text-gray-500"
                        onClick={abrirTarjeta('socios', 'Socios del Fondo', 'Los socios incluidos en el filtro de estatus', Users, '/admin/clients/list')}
                    />
                    <StatCard
                        title="Ahorros Mensuales"
                        value={loading ? '...' : `${pesos(ahorrosMensualesBase(stats))}`}
                        description={`${textoPct(pct(ahorrosMensualesBase(stats), patrimonioBase(stats)), 0)} del patrimonio · ${etiquetaSociosAhorro} · todos los años`}
                        icon={PiggyBank}
                        color={COLOR_CONCEPTO.ahorro.texto}
                        onClick={abrirTarjeta('ahorros', 'Ahorros Mensuales por socio', 'Lo ahorrado por cada socio, todos los años', PiggyBank, '/admin/savings/list', { type: 'Mensual' })}
                    />
                    <StatCard
                        title="Base Patrimonial"
                        value={loading ? '...' : `${pesos(aportesBase(stats))}`}
                        description={`Aportes iniciales · ${textoPct(pct(aportesBase(stats), patrimonioBase(stats)), 0)} del patrimonio · todos los años`}
                        icon={Database}
                        color={COLOR_CONCEPTO.aporte.texto}
                        onClick={abrirTarjeta('aportes', 'Base Patrimonial por socio', 'Aportes iniciales de cada socio, todos los años', Database, '/admin/initial-contributions/list')}
                    />
                    <StatCard
                        title={`Al día con el ahorro de ${MES_ACTUAL}`}
                        value={loading ? '...' : `${ind.sociosAlDia.count} de ${ind.sociosAlDia.total}`}
                        description={estadoAhorro === 'plazo-abierto'
                            ? `Socios activos que ya abonaron · el plazo vence el día ${DIA_LIMITE_AHORRO}`
                            : `Socios activos que ya abonaron · ${textoPct(ind.sociosAlDia.pct, 0)}`}
                        icon={CheckCircle}
                        color={COLOR_CONCEPTO.ahorro.texto}
                        estado={estadoAhorro}
                        unidades={loading ? null : { hechas: ind.sociosAlDia.count, total: ind.sociosAlDia.total }}
                        onClick={abrirTarjeta('alDia', `Al día con el ahorro de ${MES_ACTUAL}`, 'Qué socios activos ya abonaron este mes y cuánto', CheckCircle, '/admin/savings/list', { type: 'Mensual' })}
                    />
                </div>
                <PuentePatrimonio evol={evol} />
            </Tema>

            {/* ── 2. Liquidez: cuánto hay para devolver ahorros y prestar. La caja (y su % del patrimonio) ya está en la
                banda; aquí va lo que se suma a ella y lo que va a entrar. ── */}
            <Tema {...TEMA.liquidez} Icono={Landmark} color={COLOR_CONCEPTO.nu.texto}>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
                    <StatCard
                        title="Disponible Total"
                        value={loading ? '...' : pesos(ind.disponibleTotal)}
                        description={notaDisponible(stats, ANIO_ACTUAL)}
                        icon={nuLogo}
                        customBg="linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)"
                    />
                    <StatCard
                        title="Entradas en los Próximos 30 Días"
                        value={loading ? '...' : pesos(ind.entradas30d.monto)}
                        description={`${ind.entradas30d.cuotas} cuotas por vencer · ${ind.entradas30d.socios} socios activos`}
                        icon={Calendar}
                        color={COLOR_CONCEPTO.prestamo.texto}
                        onClick={abrirTarjeta('entradas30d', 'Entradas en los próximos 30 días', 'Lo que cada socio activo debe pagar en los próximos 30 días', Calendar, '/admin/payments/list', { estado: 'Pendiente' })}
                    />
                </div>
                {/* Caja frente a capital prestado y recaudo esperado: sólo admin (el endpoint responde 403 al socio). */}
                {isAdmin && <CarteraFondo stats={stats} />}
            </Tema>

            {/* ── 3. Cartera de créditos: cuánto se prestó y cómo se está pagando. «Cartera Total» (capital + intereses)
                era la suma de Capital Desembolsado e Intereses Proyectados; en su lugar va la cartera activa — lo que
                falta por cobrar —, con la parte al día adentro (antes eran dos tarjetas). ── */}
            <Tema {...TEMA.cartera} Icono={Activity} color={COLOR_CONCEPTO.prestamo.texto}>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    <StatCard
                        title="Capital Desembolsado"
                        value={loading ? '...' : `${pesos(stats?.totalPrestamos || 0)}`}
                        description={`${stats?.totalPrestamosCount || 0} préstamos entregados · años marcados`}
                        icon={DollarSign}
                        color={COLOR_CONCEPTO.prestamo.texto}
                        onClick={abrirTarjeta('desembolsado', 'Capital Desembolsado por socio', 'Préstamos entregados en los años marcados', DollarSign, '/admin/loans/list')}
                    />
                    <StatCard
                        title="Cartera Activa"
                        value={loading ? '...' : pesos(ind.carteraActiva)}
                        description={`Por cobrar (capital + intereses) · ${pesos(ind.carteraDia)} al día (${textoPct(ind.carteraDiaPct, 0)})`}
                        icon={TrendingUp}
                        color={COLOR_CONCEPTO.prestamo.texto}
                        progreso={ind.carteraDiaPct == null ? null : ind.carteraDiaPct / 100}
                        onClick={abrirTarjeta('cartera', 'Cartera Activa por socio', 'Cuotas por cobrar de cada socio en los años marcados', TrendingUp, '/admin/payments/list', { estadoPrestamo: 'Vigente' })}
                    />
                    <StatCard
                        title="Cuotas Recaudadas"
                        value={loading ? '...' : `${pesos(stats?.totalCuotasPagadas || 0)}`}
                        description={`${stats?.recaudoCuotasCount || 0} pagos completados · años marcados`}
                        icon={CheckCircle}
                        color={COLOR_CONCEPTO.prestamo.texto}
                        onClick={abrirTarjeta('recaudadas', 'Cuotas Recaudadas por socio', 'Lo realmente recibido de cada socio en los años marcados', CheckCircle, '/admin/payments/list')}
                    />
                </div>
            </Tema>

            {/* ── 4. Calidad de la cartera: cuánto está atrasado y qué tan cubierto está. El porcentaje de cartera
                vencida va en la banda (con su semáforo); aquí, el detalle en pesos y quién debe. ──
                Los modales de detalle (mora, socios en mora) listan nombre y cédula: sólo admin. Sin el onClick la
                tarjeta no se pinta clicable para el socio — un clic que no abre nada se percibe como página rota. */}
            <Tema {...TEMA.riesgo} Icono={ShieldCheck} color={COLOR_CONCEPTO.mora.texto}>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
                    <StatCard
                        title="Mora de Cartera"
                        value={loading ? '...' : `${pesos(stats?.moraCarteraEPFiltro || 0)}`}
                        description={stats?.moraCarteraEPOtrosAnios > 0
                            ? `Cuotas vencidas en los años marcados · ${pesos(stats.moraCarteraEPOtrosAnios)} más vencen en otros años`
                            : 'Cuotas vencidas en los años marcados'}
                        icon={AlertTriangle}
                        color={COLOR_CONCEPTO.mora.texto}
                        customBg="linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)"
                        onClick={isAdmin ? () => setShowMoraEPModal(true) : undefined}
                    />
                    <StatCard
                        title="Días en Retraso"
                        value={loading ? '...' : (stats?.totalPenaltyDays || 0)}
                        description="Mora en el pago del ahorro · año en curso"
                        icon={AlertCircle}
                        color={COLOR_CONCEPTO.mora.texto}
                        textColor={stats?.totalPenaltyDays > 0 ? COLOR_CONCEPTO.mora.texto : 'text-gray-900'}
                        onClick={() => handleCardClick('/admin/savings/list', { status: 'Penalizacion' })}
                    />
                </div>
                <RiskReturnIndicators
                    stats={stats}
                    loading={loading}
                    className=""
                    sinEncabezado
                    sinIndiceMora
                    onSociosMoraClick={isAdmin ? () => setShowMoraModal(true) : undefined}
                />
            </Tema>

            {/* ── 5. Rentabilidad: cuánto gana el fondo. La ganancia del año ya está en la banda y su desglose en la
                cascada; las tarjetas dicen de dónde sale cada peso y cuánto rinde el patrimonio. ── */}
            <Tema {...TEMA.rentabilidad} Icono={BarChart3} color={COLOR_CONCEPTO.ganancia.texto}>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    <StatCard
                        title="Intereses Proyectados"
                        value={loading ? '...' : `${pesos(stats?.totalIntereses || 0)}`}
                        description="Intereses de las cuotas de los años marcados"
                        icon={BarChart3}
                        color={COLOR_CONCEPTO.ganancia.texto}
                        onClick={abrirTarjeta('interesesProyectados', 'Intereses Proyectados por socio', 'Intereses de las cuotas de los años marcados', BarChart3, '/admin/payments/list')}
                    />
                    <StatCard
                        title="Intereses Cobrados"
                        value={loading ? '...' : `${pesos(stats?.totalInteresesPagados || 0)}`}
                        description={`${textoPct(ind.avanceInteresesPct, 0)} de los proyectados en los años marcados`}
                        icon={TrendingUp}
                        color={COLOR_CONCEPTO.ganancia.texto}
                        progreso={ind.avanceInteresesPct == null ? null : ind.avanceInteresesPct / 100}
                        onClick={abrirTarjeta('interesesCobrados', 'Intereses Cobrados por socio', 'Intereses de las cuotas ya pagadas en los años marcados', TrendingUp, '/admin/payments/list', { estado: 'Pago' })}
                    />
                    <StatCard
                        title="Intereses Pendientes"
                        value={loading ? '...' : pesos(ind.interesesPendientes)}
                        description="Proyectados que aún no se cobran · años marcados"
                        icon={Clock}
                        color={COLOR_CONCEPTO.ganancia.texto}
                        customBg="linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%)"
                        onClick={abrirTarjeta('interesesPendientes', 'Intereses Pendientes por socio', 'Proyectados que aún no se cobran, en los años marcados', Clock, '/admin/payments/list', { estado: 'Pendiente' })}
                    />
                    <StatCard
                        title="Recargos por Mora"
                        value={loading ? '...' : `${pesos(stats?.recargosMora ?? stats?.totalPenaltyValue ?? 0)}`}
                        description="Cobros por pagar tarde el ahorro · año en curso"
                        icon={DollarSign}
                        color={COLOR_CONCEPTO.mora.texto}
                        onClick={isAdmin ? () => setShowPenaltyModal(true) : undefined}
                        customBg="linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%)"
                    />
                    <div className="relative">
                        <StatCard
                            title="Rendimiento Cuenta NU"
                            value={loading ? '...' : `${pesos(stats?.rentabilidadCajaNU || 0)}`}
                            description={isAdmin ? `Lo que NU ha rendido en ${ANIO_ACTUAL} · clic para actualizarlo` : `Lo que NU ha rendido en ${ANIO_ACTUAL} · no cambia con los filtros`}
                            icon={nuLogo}
                            customBg="linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)"
                            onClick={isAdmin ? () => {
                                setNuInputRaw(String(stats?.rentabilidadCajaNU || ''));
                                setShowNUModal(true);
                            } : undefined}
                        />
                        {isAdmin && (
                            <div className="absolute bottom-3 left-3 flex items-center gap-1 text-[10px] text-violet-400 font-medium pointer-events-none">
                                <Edit2 className="w-3 h-3" /> Editar
                            </div>
                        )}
                    </div>
                    <StatCard
                        title={`Rentabilidad del Patrimonio ${ANIO_ACTUAL}`}
                        value={loading ? '...' : textoPct(ind.rentabilidadPatrimonioPct)}
                        description={gananciaAnio == null
                            ? 'Calculando la ganancia del año…'
                            : `Ganancia del año ${pesos(gananciaAnio)} ÷ patrimonio · año corrido`}
                        icon={TrendingUp}
                        color={COLOR_CONCEPTO.ganancia.texto}
                    />
                </div>
                {/* Lo retenido del reparto, una tarjeta por destino (13 dic 2026): igual para el admin y el socio. */}
                <TarjetasRetenido />
                <CascadaGanancia stats={stats} execStats={execStats} />
            </Tema>

            {/* Análisis financiero completo (el mismo de «Inteligencia Financiera»). Oculto por defecto; se prende
                desde «Cambios» (fondo.analisisFinanciero). Va al final: repite cifras de los temas de arriba. */}
            {esVisible('fondo.analisisFinanciero') && (
            <div id="fondo.analisisFinanciero" className="w-full" data-pdf-section="true">
                <Card className="border-none shadow-md">
                    <CardHeader className="bg-gray-50 border-b border-gray-100 pb-3 rounded-t-xl">
                        <CardTitle className="text-brand-primary flex items-center gap-2 font-black text-lg">
                            <Activity className="h-5 w-5 text-brand-primary" />
                            Panel de Inteligencia Financiera & Actividad
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="p-0 bg-white rounded-b-xl overflow-hidden">
                        <FinancialChart
                            stats={stats}
                            execStats={execStats}
                            yearCmp={yearCmp}
                            yearCmpError={yearCmpError}
                            selectedYears={selectedYears}
                            onEditMeta={isAdmin ? () => {
                                setMetaInputRaw(String(stats?.baselines?.metaGanancia || ''));
                                setShowMetaModal(true);
                            } : undefined}
                        />
                    </CardContent>
                </Card>
            </div>
            )}

            {/* Modals */}
            {detalleTarjeta && (
                <DetalleTarjetaModal
                    tarjeta={detalleTarjeta.clave} titulo={detalleTarjeta.titulo} subtitulo={detalleTarjeta.subtitulo} icono={detalleTarjeta.icono}
                    status={statusFilter} years={selectedYears}
                    onVerLista={() => { const d = detalleTarjeta; setDetalleTarjeta(null); handleCardClick(d.path, d.params); }}
                    onClose={() => setDetalleTarjeta(null)} />
            )}
            {showModal && <ValidateModal result={validateResult} onClose={() => setShowModal(false)} />}
            {showMoraModal && <MoraModal details={stats?.detalleMora} onClose={() => setShowMoraModal(false)} />}
            {showMoraEPModal && <MoraEPModal details={(stats?.detalleMoraEP || []).filter((d) => d.enFiltro !== false)} onClose={() => setShowMoraEPModal(false)} />}
            {showPenaltyModal && <PenaltyModal details={stats?.detallePenalidad} onClose={() => setShowPenaltyModal(false)} />}

            {/* Modal: Actualizar Rendimiento Cuenta NU */}
            {showNUModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => setShowNUModal(false)} />
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200">
                        <div className="px-6 py-4 flex items-center justify-between" style={{ background: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)' }}>
                            <div className="flex items-center gap-2">
                                <img src={nuLogo} alt="NU" className="h-7 w-auto object-contain" />
                                <h3 className="text-lg font-bold text-violet-800">Rendimiento Cuenta NU {ANIO_ACTUAL}</h3>
                            </div>
                            <button onClick={() => setShowNUModal(false)} className="p-1 hover:bg-violet-200 rounded-full transition-colors">
                                <X className="h-5 w-5 text-violet-600" />
                            </button>
                        </div>
                        <div className="px-6 py-5">
                            <p className="text-sm text-gray-500 mb-4">
                                Ingresa lo que la cuenta NU ha rendido en <strong>{ANIO_ACTUAL}</strong>, desde el 1 de enero. No sumes lo de {ANIO_ACTUAL - 1}: ese año ya quedó cerrado con su propio valor.
                            </p>
                            <label className="block text-xs font-semibold text-gray-600 mb-1 uppercase tracking-wide">
                                Monto en pesos colombianos
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">$</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className="w-full pl-7 pr-4 py-3 border-2 border-violet-200 rounded-xl text-xl font-bold text-violet-800 focus:outline-none focus:border-violet-500 transition-colors text-right"
                                    placeholder="0"
                                    value={nuInputRaw === '' ? '' : miles(nuInputRaw)}
                                    onChange={e => {
                                        const raw = e.target.value.replace(/\D/g, '');
                                        setNuInputRaw(raw === '' ? '' : raw);
                                    }}
                                    autoFocus
                                />
                            </div>
                            {nuInputRaw !== '' && (
                                <p className="text-xs text-violet-500 mt-1 text-right font-medium">
                                    {pesos(nuInputRaw)}
                                </p>
                            )}
                        </div>
                        <div className="px-6 pb-5 flex gap-3">
                            <Button
                                variant="outline"
                                className="flex-1"
                                onClick={() => setShowNUModal(false)}
                                disabled={nuSaving}
                            >
                                Cancelar
                            </Button>
                            <Button
                                className="flex-1 bg-violet-600 hover:bg-violet-700 text-white"
                                disabled={nuSaving || nuInputRaw === ''}
                                onClick={async () => {
                                    setNuSaving(true);
                                    try {
                                        await api.put('/admin/settings/rentabilidadCajaNU', { value: Number(nuInputRaw) });
                                        setShowNUModal(false);
                                        setNuInputRaw('');
                                        await fetchStats();
                                    } catch {
                                        toast.error('No se pudo guardar el valor. Intenta de nuevo.', 8000);
                                    } finally {
                                        setNuSaving(false);
                                    }
                                }}
                            >
                                {nuSaving ? 'Guardando…' : 'Actualizar'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: editar meta anual de ganancia (AppSettings.metaGananciaAnual) */}
            {showMetaModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => setShowMetaModal(false)} />
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200">
                        <div className="px-6 py-4 flex items-center justify-between" style={{ background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)' }}>
                            <div className="flex items-center gap-2">
                                <TrendingUp className="h-6 w-6 text-emerald-700" />
                                <h3 className="text-lg font-bold text-emerald-800">Meta Anual de Ganancia</h3>
                            </div>
                            <button onClick={() => setShowMetaModal(false)} className="p-1 hover:bg-emerald-200 rounded-full transition-colors">
                                <X className="h-5 w-5 text-emerald-600" />
                            </button>
                        </div>
                        <div className="px-6 py-5">
                            <p className="text-sm text-gray-500 mb-4">
                                Meta de ganancia del fondo para el año en curso (intereses + rendimientos + recargos), definida por el comité. Se usa en el Veredicto Ejecutivo y el KPI de cumplimiento.
                            </p>
                            <label className="block text-xs font-semibold text-gray-600 mb-1 uppercase tracking-wide">
                                Monto en pesos colombianos
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">$</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className="w-full pl-7 pr-4 py-3 border-2 border-emerald-200 rounded-xl text-xl font-bold text-emerald-800 focus:outline-none focus:border-emerald-500 transition-colors text-right"
                                    placeholder="0"
                                    value={metaInputRaw === '' ? '' : miles(metaInputRaw)}
                                    onChange={e => {
                                        const raw = e.target.value.replace(/\D/g, '');
                                        setMetaInputRaw(raw === '' ? '' : raw);
                                    }}
                                    autoFocus
                                />
                            </div>
                            {metaInputRaw !== '' && (
                                <p className="text-xs text-emerald-600 mt-1 text-right font-medium">
                                    {pesos(metaInputRaw)}
                                </p>
                            )}
                        </div>
                        <div className="px-6 pb-5 flex gap-3">
                            <Button
                                variant="outline"
                                className="flex-1"
                                onClick={() => setShowMetaModal(false)}
                                disabled={metaSaving}
                            >
                                Cancelar
                            </Button>
                            <Button
                                className="flex-1"
                                disabled={metaSaving || metaInputRaw === ''}
                                onClick={async () => {
                                    setMetaSaving(true);
                                    try {
                                        await api.put('/admin/settings/metaGananciaAnual', { value: Number(metaInputRaw) });
                                        setShowMetaModal(false);
                                        setMetaInputRaw('');
                                        await fetchStats();
                                    } catch {
                                        toast.error('No se pudo guardar la meta. Intenta de nuevo.', 8000);
                                    } finally {
                                        setMetaSaving(false);
                                    }
                                }}
                            >
                                {metaSaving ? 'Guardando…' : 'Actualizar'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};
export default DashboardHome;
