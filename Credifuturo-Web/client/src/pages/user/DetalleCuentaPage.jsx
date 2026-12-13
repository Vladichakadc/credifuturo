import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../../config/api';
import { cn } from '../../utils/cn';
import { calcVerdict } from '../../utils/loanCapacity';
import { useUi } from '../../context/UiContext';
import ChartExpandModal, { analyzeMonthlyTrend, analyzeSavingsComposition } from '../../components/ChartExpandModal';
import { AccountSummaryChart, MonthlySavingsTrendChart } from '../admin/SavingsSummaryPage';
import * as XLSX from 'xlsx';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid,
    Tooltip as RTooltip, LabelList, LineChart, Line, ReferenceLine
} from 'recharts';
import {
    PiggyBank,
    FileSpreadsheet,
    Scale,
    CalendarClock,
    ArrowDownCircle,
    ArrowUpCircle,
    AlertTriangle,
    HandCoins,
    ChevronRight,
    Loader2,
    Info,
    Download,
    BarChart3,
    TrendingUp,
    Maximize2,
    CreditCard,
    Activity,
} from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { darFormatoPesos } from '../../utils/excelUtils';
import { EtiquetaBarraPesos } from '../../components/charts/ChartKit';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros, FiltroSelect } from '../../components/ui/BarraFiltros';

/**
 * DetalleCuentaPage — vista única de Ahorros del socio.
 * Fusiona tres páginas: "Detalle de la Cuenta" (gráficos analíticos + préstamos),
 * "Detalle de Cuenta (beta)" (extracto con saldo corrido, recargos, relación con
 * el fondo) y "Lista de Ahorros" (KPIs de comportamiento, Excel, filtros).
 * Un solo lugar, sin datos repetidos.
 */

const fmt = pesos;
const fmtSigned = (n) => {
    const v = Math.round(Number(n) || 0);
    return `${v < 0 ? '−' : ''}${pesos(Math.abs(v))}`;
};

const MESES_ABR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_NOMBRE = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// mesAbonado puede venir numérico (7) o como nombre ("Julio") según el origen del dato
const parseMes = (m) => {
    if (m == null) return null;
    const n = Number(m);
    if (!isNaN(n) && n >= 1 && n <= 12) return n;
    const idx = MESES_NOMBRE.indexOf(String(m).trim().toLowerCase());
    return idx >= 0 ? idx + 1 : null;
};

const parseFecha = (f) => {
    if (!f) return null;
    const s = String(f).split('T')[0];
    const d = new Date(s + 'T00:00:00');
    return isNaN(d) ? null : d;
};

const fmtFecha = (d) => d ? `${d.getDate()} ${MESES_ABR[d.getMonth()]} ${d.getFullYear()}` : '—';

// ── Estilo por tipo de movimiento ──────────────────────────────────────
// Cada tipo tiene un color propio porque el socio los vive como cosas distintas:
// verde lo que ahorra, dorado lo que aportó, azul los intereses que le distribuye
// el fondo, rojo lo que el fondo le devuelve y naranja lo que se le descuenta.
const TIPO_META = {
    ahorro:       { label: 'Ahorro',       chip: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
    aporte:       { label: 'Aporte',       chip: 'bg-amber-50 text-amber-700',     dot: 'bg-amber-400' },
    distribucion: { label: 'Distribución', chip: 'bg-sky-50 text-sky-700',         dot: 'bg-sky-500' },
    devolucion:   { label: 'Devolución',   chip: 'bg-red-50 text-red-600',         dot: 'bg-red-500' },
    // Un descuento por mora y una devolución son cosas OPUESTAS: en el primero el
    // socio pierde plata por pagar tarde, en el segundo el fondo se la entrega.
    // Antes ambos caían en "Devolución" porque se clasificaba por el signo del
    // importe, así que el extracto le decía a un socio que le habían devuelto un
    // dinero que en realidad se le había descontado. Naranja, no rojo: es una
    // salida, pero de distinta naturaleza que la devolución.
    descuento:    { label: 'Descuento',    chip: 'bg-orange-50 text-orange-700',   dot: 'bg-orange-500' },
    // Un negativo cuyo estado no reconocemos. No se afirma que sea devolución ni
    // descuento — decir cualquiera de las dos sería inventar.
    salida:       { label: 'Salida',       chip: 'bg-gray-100 text-gray-600',      dot: 'bg-gray-400' },
};

// Los estados de un ahorro vienen del histórico en Excel y no tienen una
// redacción única: conviven "Devolucion Total Intereses Ahorros Mensuales",
// "Distribucion Intereses Ahorros Mensuales", variantes con tilde y filas sin
// estado. Comparar contra frases exactas dejaba fuera cualquier redacción no
// prevista, así que primero se normaliza y luego se decide por concepto.
const normaliza = (s) => String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Clasifica un movimiento POR SU ESTADO, con independencia del signo.
//
// El estado es el dato autoritativo: es el mismo campo con el que la
// administración arma sus propias pantallas (p. ej. "Devoluciones de Ahorros"
// filtra exactamente por 'Devolucion Total Intereses Ahorros Mensuales'). Si
// aquí se clasificara por el signo del importe, la pantalla del socio y la del
// administrador podrían discrepar sobre el mismo registro.
//
// Mirar el estado y no el signo importa además porque la distribución de
// intereses puede venir en positivo (abonada al ahorro) o en negativo (girada
// al socio), y en ambos casos es el mismo concepto.
//
// Devuelve `null` cuando la fila es un ahorro corriente.
const clasificarMovimiento = (status, esNegativo) => {
    const t = normaliza(status);
    // El descuento se comprueba primero porque es lo único que se afirma con
    // certeza: que el socio PERDIÓ ese dinero por pagar tarde.
    if (t.includes('descuento') || t.includes('penaliz')) {
        return { tipo: 'descuento', concepto: 'Descuento anual por penalización' };
    }
    // Devolución de ahorros: solo la recibe quien la solicita. Mismo criterio
    // que la página "Devoluciones de Ahorros" del administrador.
    if (t.includes('devolucion')) {
        return { tipo: 'devolucion', concepto: 'Devolución de ahorros' };
    }
    // Distribución de intereses: la reciben todos los socios.
    if (t.includes('distribucion')) {
        return { tipo: 'distribucion', concepto: 'Distribución de intereses' };
    }
    // Un negativo con un estado que no reconocemos sigue siendo una salida del
    // saldo, pero no se le pone nombre: se conserva el estado tal cual.
    if (esNegativo) {
        return { tipo: 'salida', concepto: String(status || '').trim() || 'Movimiento de salida' };
    }
    return null;
};

// Agrupa por año los movimientos de un tipo y devuelve el total de cada año.
//
// El importe se acumula CON SIGNO, y la orientación se decide UNA sola vez a
// partir del agregado, no año por año. Tomar el valor absoluto de cada año por
// separado parecía lo natural para leer las cifras en positivo, pero convertía
// una reversa en una entrega más: 120.000 entregados un año y anulados al
// siguiente se leían como 240.000 entregados, cuando el socio no recibió nada.
// Con una orientación única la reversa aparece en negativo y el total se anula,
// que es lo que de verdad pasó.
//
// Orientar por el agregado —en vez de fijar un signo— es lo que permite que la
// pantalla se lea igual tanto si el fondo guarda estos movimientos en positivo
// como en negativo, que es algo que el dato no garantiza.
//
// Las filas sin fecha utilizable no se descartan: se agrupan aparte. Si se
// omitieran, el total quedaría por debajo de las filas que la propia pestaña
// está listando.
const agruparPorAnio = (filas) => {
    const porAnio = new Map();
    filas.forEach(r => {
        const anio = r.fecha ? r.fecha.getFullYear() : null;
        const acum = porAnio.get(anio) || { anio, total: 0, veces: 0 };
        acum.total += r.neto;
        acum.veces += 1;
        porAnio.set(anio, acum);
    });
    const porAnioLista = [...porAnio.values()];
    const agregado = porAnioLista.reduce((s, x) => s + x.total, 0);
    const orientacion = agregado < 0 ? -1 : 1;
    const lista = porAnioLista
        .map(x => ({ ...x, total: x.total * orientacion }))
        .sort((x, y) => (y.anio ?? -Infinity) - (x.anio ?? -Infinity));
    return { lista, total: lista.reduce((s, x) => s + x.total, 0) };
};

// Cabecera de resumen de una pestaña del extracto: el total grande, una frase que
// explica qué es esa cifra y el desglose por año. La comparten Distribución,
// Devolución y Descuentos para que las tres no puedan divergir en presentación.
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

// Estado vacío de una pestaña. Que una pestaña esté vacía no siempre es una
// carencia: no haber solicitado devolución es lo normal, y el texto lo dice así
// en vez de sonar a que al socio le falta algo.
const VacioPestana = ({ titulo, detalle }) => (
    <div className="px-5 py-6 border-b border-gray-100">
        <p className="text-sm text-gray-500">{titulo}</p>
        <p className="text-[11px] text-gray-400 mt-1">{detalle}</p>
    </div>
);

// "Pagado (bruto)" es lo que el socio consignó de su bolsillo. Solo el ahorro
// mensual y el aporte inicial lo son; la distribución, la devolución, el
// descuento y las salidas las mueve el fondo, y mostrar ahí un importe le diría
// al socio que él pagó un dinero que nunca consignó.
const CONSIGNADO_POR_EL_SOCIO = new Set(['ahorro', 'aporte']);
const tieneBruto = (tipo) => CONSIGNADO_POR_EL_SOCIO.has(tipo);

// La pestaña de Descuentos reúne dos cosas que el socio vive como una sola —
// "¿qué me ha costado pagar tarde?": el descuento anual y las penalizaciones que
// se le restaron a cada abono. Esas últimas viven en filas de tipo Ahorro, así
// que una igualdad de tipo no las alcanzaría.
const coincideTipo = (r, filtro) => {
    if (filtro === 'Todos') return true;
    if (filtro === 'descuento') return r.tipo === 'descuento' || r.recargo > 0;
    return r.tipo === filtro;
};

// Pestañas que abren con su propio encabezado y explican por sí solas cuando no
// hay nada que mostrar, así que no necesitan además el aviso genérico de tabla.
const PESTANAS_CON_RESUMEN = new Set(['distribucion', 'devolucion', 'descuento']);

// Opciones del filtro «Movimiento» (antes, pastillas encima del extracto).
const TIPOS_MOVIMIENTO = [
    { value: 'ahorro', label: 'Ahorros' },
    { value: 'aporte', label: 'Aportes' },
    { value: 'distribucion', label: 'Distribución de intereses' },
    { value: 'devolucion', label: 'Devolución anual' },
    { value: 'descuento', label: 'Descuentos' },
];

const PosicionCard = ({ icon: Icon, label, value, sub, to, accent = 'text-brand-primary' }) => {
    const body = (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 h-full flex flex-col justify-between transition-all hover:shadow-md">
            <div className="flex items-center gap-2 mb-2">
                <div className="bg-brand-primary/10 rounded-lg p-1.5">
                    <Icon className="h-4 w-4 text-brand-primary" />
                </div>
                <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">{label}</span>
                {to && <ChevronRight className="h-4 w-4 text-gray-300 ml-auto" />}
            </div>
            <p className={`text-xl font-black leading-none ${accent}`}>{value}</p>
            {sub && <p className="text-[11px] text-gray-500 mt-1.5 leading-tight">{sub}</p>}
        </div>
    );
    return to ? <Link to={to} className="block h-full">{body}</Link> : body;
};

// Celda «Soporte» del extracto: botón de descarga si el movimiento tiene comprobante,
// y «Sin soporte» (sin enlace) si no lo tiene.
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

const DetalleCuentaPage = () => {
    const { toast } = useUi();
    const [loading, setLoading] = useState(true);
    const [profile, setProfile] = useState(null);
    const [savings, setSavings] = useState([]);
    const [aportes, setAportes] = useState([]);
    const [payments, setPayments] = useState([]);
    const [loans, setLoans] = useState([]);
    const [capacity, setCapacity] = useState(null);
    const [utilidades, setUtilidades] = useState(null);
    // Años marcados (selección múltiple); [] = todos. `yearFilter` queda como la lectura «un año o
    // Todos» que entienden el gráfico de tendencia y su análisis: con varios años marcados se les pasa
    // 'Todos' y solo los años marcados (`aniosGrafico`), igual que en Resumen Total Socio.
    const [selectedYears, setSelectedYears] = useState([]);
    const yearFilter = selectedYears.length === 1 ? selectedYears[0] : 'Todos';
    const textoAnios = selectedYears.length === 0 ? null : [...selectedYears].sort().join(', ');
    const [tipoFilter, setTipoFilter] = useState('Todos');
    const hayFiltros = contarFiltros(selectedYears, tipoFilter) > 0;
    const etiquetaTipo = TIPOS_MOVIMIENTO.find(t => t.value === tipoFilter)?.label;
    const [verTodo, setVerTodo] = useState(false);
    const [expandCompo, setExpandCompo] = useState(false);
    const [expandTrend, setExpandTrend] = useState(false);

    useEffect(() => {
        const fetchAll = async () => {
            const results = await Promise.allSettled([
                api.get('/admin/my/profile'),
                api.get('/admin/my/savings'),
                api.get('/admin/my/initial-contributions'),
                api.get('/admin/my/payments'),
                api.get('/admin/my/loans'),
                api.get('/admin/my/loan-capacity'),
                api.get('/admin/my/utilidades-estimadas'),
            ]);
            const [pfRes, sRes, aRes, pRes, lRes, cRes, uRes] = results;
            if (pfRes.status === 'fulfilled') setProfile(pfRes.value.data?.data ?? pfRes.value.data ?? null);
            if (sRes.status === 'fulfilled') setSavings(sRes.value.data?.data || []);
            if (aRes.status === 'fulfilled') setAportes(aRes.value.data?.data || []);
            if (pRes.status === 'fulfilled') setPayments(pRes.value.data?.data || []);
            if (lRes.status === 'fulfilled') setLoans(lRes.value.data?.data || []);
            if (cRes.status === 'fulfilled') setCapacity(cRes.value.data);
            if (uRes.status === 'fulfilled') setUtilidades(uRes.value.data?.data || null);
            if (results.every(r => r.status === 'rejected')) {
                toast.error('No se pudo cargar tu información. Intenta de nuevo.');
            }
            setLoading(false);
        };
        fetchAll();
    }, [toast]);

    const hoy = useMemo(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }, []);
    const currentYear = hoy.getFullYear();

    const socio = profile || (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
    const nombreCompleto = `${socio?.name || 'Socio'} ${socio?.surname1 || ''} ${socio?.surname2 || ''}`.replace(/\s+/g, ' ').trim();

    // ── Extracto unificado: ahorros + aportes + devoluciones con saldo corrido ──
    // El saldo corrido se calcula SIEMPRE sobre el historial completo (neto acreditado);
    // el filtro por año solo decide qué filas se muestran, nunca altera el saldo.
    const movimientos = useMemo(() => {
        const rows = [];
        savings.forEach(s => {
            const bruto = Number(s.amount || 0);
            const acreditado = Number(s.valorAhorrado ?? s.amount ?? 0);
            // Se miran los DOS importes: hay filas históricas que dejaron
            // `amount` en cero y guardaron el valor solo en `valorAhorrado`.
            const esNegativo = bruto < 0 || acreditado < 0;
            const clasif = clasificarMovimiento(s.status, esNegativo);
            // Una fila con concepto propio (devolución, distribución, descuento)
            // vale su importe tal cual; solo el ahorro corriente lleva descontado
            // el recargo, y por eso ese usa `valorAhorrado`.
            const neto = clasif ? (bruto !== 0 ? bruto : acreditado) : acreditado;
            const mesNum = parseMes(s.mesAbonado);
            rows.push({
                id: `s-${s.id}`,
                fecha: parseFecha(s.date),
                tipo: clasif ? clasif.tipo : 'ahorro',
                concepto: clasif
                    ? clasif.concepto
                    : `Ahorro mensual${mesNum ? ` · abona ${MESES_ABR[mesNum - 1]} ${s.anioAbonado || ''}`.trimEnd() : ''}`,
                bruto,
                // Solo el ahorro corriente puede traer recargo. Mantenerlo en cero
                // para el resto es lo que evita contarlo dos veces en el resumen
                // de descuentos, que suma el descuento anual MÁS los recargos.
                recargo: clasif ? 0 : Math.max(0, bruto - neto),
                dias: Number(s.diasPenalizacion || 0),
                neto,
                // Campos crudos para la exportación a Excel (no se muestran en pantalla)
                externalId: s.externalId || '', estado: s.status || '',
                banco: s.banco || '', observaciones: s.observaciones || '',
                periodo: mesNum ? `${MESES_ABR[mesNum - 1]} ${s.anioAbonado || ''}`.trim() : '',
                // Comprobante que la administración adjuntó al registro (solo nombre; el
                // archivo se baja aparte, con la sesión del socio).
                savingId: s.id, soporte: s.soporte || null,
            });
        });
        aportes.forEach(a => {
            const v = Number(a.amount || 0);
            // Un aporte inicial casi siempre es positivo, pero si algún día existe
            // una corrección o reversa debe tratarse como salida y no como si
            // fuera un aporte más — la misma prueba que en el bucle de ahorros.
            const clasif = clasificarMovimiento(a.status, v < 0);
            rows.push({
                id: `a-${a.id}`, fecha: parseFecha(a.date), tipo: clasif ? clasif.tipo : 'aporte',
                concepto: clasif ? clasif.concepto : 'Aporte inicial', bruto: v, recargo: 0, dias: 0, neto: v,
                externalId: a.externalId || '', estado: a.status || '',
                banco: a.banco || '', observaciones: a.observaciones || '', periodo: '',
                savingId: a.id, soporte: a.soporte || null,
            });
        });
        rows.sort((x, y) => (x.fecha?.getTime() || 0) - (y.fecha?.getTime() || 0));
        let saldo = 0;
        rows.forEach(r => { saldo += r.neto; r.saldo = saldo; });
        return rows.reverse(); // más reciente primero
    }, [savings, aportes]);

    // ── Tendencia mensual por mes ABONADO (comportamiento real de ahorro) ──
    //
    // SOLO los abonos del socio. Los movimientos que mueve el fondo —devolución,
    // distribución, descuento anual y salidas sin nombre— se excluyen a
    // propósito: mezclarlos aquí hacía que la gráfica y el chip de constancia
    // afirmaran algo falso sobre la disciplina del socio. Un mes en el que sí
    // consignó podía quedar en negativo por una devolución, y `constancia`, que
    // cuenta los meses con saldo positivo, lo leía como un mes sin ahorrar: a un
    // socio que abonó los ocho meses el chip le decía "ahorró 7 de 8". Con una
    // distribución abonada pasaba lo contrario, inflando un mes sin depósito.
    //
    // Esos movimientos no se pierden de vista: cada uno tiene su propia pestaña
    // en el Extracto, y el saldo corrido sí los suma todos.
    const trendInfo = useMemo(() => {
        const src = [];
        savings.forEach(s => {
            if (s.type && s.type !== 'Mensual') return;
            const bruto = Number(s.amount || 0);
            const acreditado = Number(s.valorAhorrado ?? s.amount ?? 0);
            // Se usa el MISMO clasificador que el extracto, para que las dos
            // pantallas no puedan discrepar sobre qué es un abono del socio.
            if (clasificarMovimiento(s.status, bruto < 0 || acreditado < 0)) return;
            const neto = acreditado;
            const fecha = parseFecha(s.date);
            const mi = parseMes(s.mesAbonado) || Number(s.monthInt) || (fecha ? fecha.getMonth() + 1 : null);
            const yr = String(s.anioAbonado || s.year || (fecha ? fecha.getFullYear() : '') || '');
            if (!mi || mi < 1 || mi > 12 || !yr) return;
            src.push({ mi, yr, neto });
        });
        const years = [...new Set(src.map(r => r.yr))].sort((a, b) => Number(b) - Number(a));
        const rows = MESES_ABR.map((name) => {
            const base = { name, monto: 0 };
            years.forEach(y => { base[y] = 0; });
            return base;
        });
        src.forEach(r => {
            if (selectedYears.length && !selectedYears.includes(r.yr)) return;
            rows[r.mi - 1].monto += r.neto;
            if (rows[r.mi - 1][r.yr] !== undefined) rows[r.mi - 1][r.yr] += r.neto;
        });
        return { rows, years };
    }, [savings, selectedYears]);

    // Años que dibuja la tendencia cuando se mira «Todos»: todos, o solo los marcados si son varios.
    const aniosGrafico = useMemo(
        () => (selectedYears.length > 1 ? trendInfo.years.filter(y => selectedYears.includes(String(y))) : trendInfo.years),
        [trendInfo.years, selectedYears]);

    // Años disponibles para el filtro: unión de años de transacción y años abonados
    const availableYears = useMemo(() => {
        const ys = new Set(trendInfo.years);
        movimientos.forEach(r => { if (r.fecha) ys.add(String(r.fecha.getFullYear())); });
        return [...ys].sort((a, b) => Number(b) - Number(a));
    }, [trendInfo.years, movimientos]);

    // Las filas que pasan TODOS los filtros (años y movimiento). De aquí salen la tabla, las tarjetas,
    // los resúmenes de cada tipo y las gráficas (pedido del gerente, 12 dic 2026: los filtros mandan
    // sobre las tarjetas). El saldo corrido de cada fila sigue calculado sobre el historial completo.
    const visibles = useMemo(() => (
        movimientos
            .filter(r => selectedYears.length === 0 || (r.fecha && selectedYears.includes(String(r.fecha.getFullYear()))))
            .filter(r => coincideTipo(r, tipoFilter))
    ), [movimientos, selectedYears, tipoFilter]);

    const limpiarFiltros = () => { setSelectedYears([]); setTipoFilter('Todos'); setVerTodo(false); };

    // ── Resúmenes por año de las dos entregas del fondo ────────────────
    // En el extracto estos movimientos pueden ir en negativo porque salen del
    // saldo de ahorros, y eso lee como una pérdida. Aquí se presentan en
    // positivo, que es lo que de verdad ocurrió: el fondo entregó ese dinero.
    //
    // Desde el 12 dic 2026 salen de `visibles`: con años marcados responden
    // "¿cuánto me entregaron en esos años?" (sin filtros, todo el historial).
    const devolucionesPorAnio = useMemo(
        () => agruparPorAnio(visibles.filter(r => r.tipo === 'devolucion')),
        [visibles]
    );

    const distribucionesPorAnio = useMemo(
        () => agruparPorAnio(visibles.filter(r => r.tipo === 'distribucion')),
        [visibles]
    );

    // ── Lo que le ha costado pagar tarde ───────────────────────────────
    // Los dos conjuntos son disjuntos por construcción: una fila de tipo
    // 'descuento' lleva `recargo` en cero, así que nada se cuenta dos veces.
    const descuentosResumen = useMemo(() => {
        const anuales = visibles.filter(r => r.tipo === 'descuento');
        const conRecargo = visibles.filter(r => r.recargo > 0);
        const totalAnual = Math.abs(anuales.reduce((s, r) => s + r.neto, 0));
        const totalRecargos = conRecargo.reduce((s, r) => s + r.recargo, 0);
        return {
            totalAnual,
            totalRecargos,
            total: totalAnual + totalRecargos,
            vecesAnual: anuales.length,
            vecesRecargo: conRecargo.length,
            dias: conRecargo.reduce((s, r) => s + r.dias, 0),
        };
    }, [visibles]);

    const FILAS_INICIALES = 30;
    const visiblesLimitados = verTodo ? visibles : visibles.slice(0, FILAS_INICIALES);

    // ── Mi posición ─────────────────────────────────────────────────
    // El patrimonio es un saldo, no una suma de filas: sin años marcados es el saldo de hoy; con años
    // marcados es el saldo corrido al último movimiento de esos años (la misma cifra de la columna
    // «Saldo» del extracto). El tipo de movimiento no lo cambia: un saldo incluye todos los tipos.
    const ultimoDelPeriodo = useMemo(
        () => movimientos.find(r => selectedYears.length === 0 || (r.fecha && selectedYears.includes(String(r.fecha.getFullYear())))) || null,
        [movimientos, selectedYears]);
    const patrimonioNeto = ultimoDelPeriodo ? ultimoDelPeriodo.saldo : 0;
    // Las casillas del hero son sumas de movimientos y siguen todos los filtros.
    const heroTotals = useMemo(() => ({
        ahorros: visibles.filter(r => r.tipo === 'ahorro').reduce((s, r) => s + r.neto, 0),
        aportes: visibles.filter(r => r.tipo === 'aporte').reduce((s, r) => s + r.neto, 0),
        // Cada concepto va por separado porque significan cosas distintas para el
        // socio: la distribución y la devolución son dinero que RECIBIÓ, el
        // descuento es dinero que PERDIÓ por pagar tarde.
        //
        // Se reutiliza el total que ya calcularon los resúmenes de cada pestaña
        // en vez de volver a sumar aquí. Sumar por separado parecía inofensivo,
        // pero las dos cuentas no son la misma: el resumen toma el valor absoluto
        // POR AÑO y el hero lo tomaría sobre el total, de modo que a un socio con
        // un año en positivo y otro en negativo el hero y su propia pestaña le
        // habrían mostrado cifras distintas.
        distribuciones: distribucionesPorAnio.total,
        devoluciones: devolucionesPorAnio.total,
        // El total completo, no solo el descuento anual: es la misma cifra que
        // encabeza la pestaña de Descuentos. Mostrar aquí una parte y allá el
        // total dejaría al socio con dos números distintos para lo mismo en la
        // misma pantalla.
        descuentos: descuentosResumen.total,
    }), [visibles, distribucionesPorAnio, devolucionesPorAnio, descuentosResumen]);

    // Composición para el gráfico: sigue todos los filtros (capital neto incluye devoluciones)
    const chartStats = useMemo(() => {
        const totalSavings = visibles.filter(r => r.tipo !== 'aporte').reduce((s, r) => s + r.neto, 0);
        const totalInitialContributions = visibles.filter(r => r.tipo === 'aporte').reduce((s, r) => s + r.neto, 0);
        return { totalSavings, totalInitialContributions, totalAhorradoGeneral: totalSavings + totalInitialContributions };
    }, [visibles]);

    const cupo = useMemo(() => {
        if (!capacity) return null;
        return calcVerdict(capacity, { audience: 'user' });
    }, [capacity]);

    const proximaCuota = useMemo(() => {
        const pendientes = payments
            .filter(p => (p.estado || '').toLowerCase() === 'pendiente')
            .map(p => ({ ...p, fecha: parseFecha(p.fechaPagoMax || p.fechaPago) }))
            .filter(p => p.fecha)
            .sort((a, b) => a.fecha - b.fecha);
        if (pendientes.length === 0) return null;
        const c = pendientes[0];
        return {
            valor: Number(c.valorCuotaVariable || c.valorCuotaPago || 0),
            fecha: c.fecha,
            dias: Math.round((c.fecha - hoy) / 86400000),
        };
    }, [payments, hoy]);

    // ── Recargos, constancia y relación con el fondo ─────────────────
    const recargos = useMemo(() => {
        const conRecargo = visibles.filter(r => r.recargo > 0);
        return {
            total: conRecargo.reduce((s, r) => s + r.recargo, 0),
            dias: conRecargo.reduce((s, r) => s + r.dias, 0),
            registros: conRecargo.length,
        };
    }, [visibles]);

    // Diagnóstico de constancia sobre el año marcado más reciente (o el actual si no hay años marcados)
    const constancia = useMemo(() => {
        const yr = selectedYears.length === 0
            ? String(currentYear)
            : String(Math.max(...selectedYears.map(Number)));
        const montos = trendInfo.rows.map(r => Number(r[yr] || 0));
        const transcurridos = Number(yr) === currentYear ? hoy.getMonth() + 1 : 12;
        const conAhorro = montos.slice(0, transcurridos).filter(v => v > 0).length;
        // Promedio de los meses CON ahorro: coincide con la línea "Prom" del gráfico
        const positivos = montos.filter(v => v > 0);
        const promedio = positivos.length ? positivos.reduce((a, b) => a + b, 0) / positivos.length : 0;
        // Racha: meses seguidos con ahorro contando hacia atrás; el mes en curso
        // no rompe la racha si aún no registra (puede estar por pagar).
        let inicio = transcurridos - 1;
        if (montos[inicio] <= 0 && Number(yr) === currentYear) inicio -= 1;
        let racha = 0;
        for (let i = inicio; i >= 0 && montos[i] > 0; i--) racha++;
        return { anio: yr, conAhorro, transcurridos, promedio, racha };
    }, [trendInfo.rows, selectedYears, currentYear, hoy]);

    // Cumplimiento: % de aportes de ahorro pagados sin recargo (de los movimientos filtrados;
    // sin filtros, toda la historia)
    const cumplimiento = useMemo(() => {
        const ahorros = visibles.filter(r => r.tipo === 'ahorro');
        const aTiempo = ahorros.filter(r => r.recargo === 0).length;
        const ultimo = ahorros.reduce((max, r) => (!max || (r.fecha && r.fecha > max)) ? r.fecha : max, null);
        return {
            pct: ahorros.length > 0 ? Math.round((aTiempo / ahorros.length) * 100) : 100,
            aTiempo,
            total: ahorros.length,
            ultimoAporte: ultimo,
            diasDesdeUltimo: ultimo ? Math.floor((hoy - ultimo) / 86400000) : null,
        };
    }, [visibles, hoy]);

    // Exportación a Excel: los movimientos que pasan los filtros (sin filtros, el libro completo),
    // con columnas crudas. El saldo acumulado es el del historial completo, como en pantalla.
    // Descarga el soporte de un movimiento propio. Pasa por la API con el token del socio
    // (no es un enlace público): el servidor solo entrega soportes de movimientos suyos.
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

    const exportarExcel = () => {
        if (visibles.length === 0) { toast.error('No hay movimientos para exportar.'); return; }
        const cronologico = [...visibles].reverse(); // más antiguo primero, como un libro contable
        const data = cronologico.map(r => ({
            'Fecha': r.fecha ? r.fecha.toISOString().split('T')[0] : '',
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
        XLSX.writeFile(wb, `Mis_Ahorros_${hoy.toISOString().split('T')[0]}.xlsx`);
        toast.success('Excel exportado exitosamente');
    };

    // ── Resumen compacto de préstamos (el detalle vive en sus propias páginas) ──
    const prestamos = useMemo(() => {
        const porPrestamo = loans.map(l => {
            const cuotas = payments.filter(p => String(p.idVm) === String(l.idVm));
            const pagadas = cuotas.filter(p => (p.estado || '').toLowerCase() === 'pago').length;
            const pendientes = cuotas.filter(p => (p.estado || '').toLowerCase() === 'pendiente');
            const saldo = pendientes.reduce((s, p) => s + Number(p.valorCuotaVariable || 0), 0);
            const mora = pendientes.some(p => {
                const f = parseFecha(p.fechaPagoMax);
                return f && f < hoy;
            });
            const activo = ['activo', 'vigente'].includes((l.estado || '').toLowerCase());
            return { ...l, totalCuotas: cuotas.length || Number(l.cuotas) || 0, pagadas, saldo, mora, activo };
        }).sort((a, b) => Number(b.activo) - Number(a.activo));
        return {
            lista: porPrestamo,
            saldoPendiente: porPrestamo.reduce((s, l) => s + l.saldo, 0),
            totalPrestado: porPrestamo.reduce((s, l) => s + Number(l.valorPrestado || 0), 0),
            enMora: porPrestamo.some(l => l.mora),
        };
    }, [loans, payments, hoy]);

    const trendHeight = aniosGrafico.length > 1 && yearFilter === 'Todos' ? 420 : 350;

    // ── Tendencia mensual (últimos 12 meses con movimientos filtrados, por fecha de consignación) ──
    const trend12 = useMemo(() => {
        const buckets = {};
        visibles.filter(r => r.tipo !== 'aporte' && r.fecha).forEach(r => {
            const key = `${r.fecha.getFullYear()}-${String(r.fecha.getMonth() + 1).padStart(2, '0')}`;
            buckets[key] = (buckets[key] || 0) + r.neto;
        });
        const rows = Object.entries(buckets)
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(-12)
            .map(([k, v]) => ({ mes: k.slice(2).replace('-', '/'), valor: v }));
        const positivos = rows.filter(r => r.valor > 0);
        const avg = positivos.length ? positivos.reduce((s, r) => s + r.valor, 0) / positivos.length : 0;
        const latest = rows[rows.length - 1]?.valor || 0;
        return { rows, avg, deltaPct: avg > 0 ? ((latest - avg) / avg) * 100 : 0 };
    }, [visibles]);

    // ── Evolución de ahorros por año (neto acreditado por año de consignación, filtrado) ──
    const porAnio = useMemo(() => {
        const buckets = {};
        visibles.filter(r => r.tipo !== 'aporte' && r.fecha).forEach(r => {
            const y = r.fecha.getFullYear();
            buckets[y] = (buckets[y] || 0) + r.neto;
        });
        return Object.keys(buckets).sort((a, b) => a - b).map(y => ({ name: String(y), ahorros: buckets[y] }));
    }, [visibles]);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[300px] gap-4">
                <Loader2 className="h-10 w-10 animate-spin text-brand-primary/40" />
                <p className="text-sm text-gray-400 font-semibold animate-pulse uppercase tracking-widest">Preparando tu estado de cuenta...</p>
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-10">
            {/* CSS de impresión: el layout usa contenedores con overflow que recortan
                el contenido al imprimir (gotcha conocido) — se neutralizan acá. */}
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

            {/* Fecha de corte: sin título propio, lo da el encabezado del layout. Queda
                solo la fecha, que es lo único que el encabezado no puede saber. */}
            <p className="text-gray-500 text-sm print:hidden">Datos al {fmtFecha(hoy)}</p>

            {/* Filtros arriba, antes del hero y las tarjetas: años y tipo de movimiento mandan sobre
                las cifras, las gráficas y el extracto. Excel e Informe PDF salen de lo filtrado. */}
            <BarraFiltros
                activos={contarFiltros(selectedYears, tipoFilter)}
                onLimpiar={limpiarFiltros}
                nota={hayFiltros ? `${visibles.length} de ${movimientos.length} movimiento${movimientos.length === 1 ? '' : 's'}` : undefined}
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
                        onClick={() => { setVerTodo(true); setTimeout(() => window.print(), 150); }}
                        className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand-primary px-3 text-xs font-bold uppercase tracking-widest text-white shadow-lg shadow-brand-primary/20 transition-all hover:bg-brand-dark active:scale-95"
                    >
                        <Download className="h-4 w-4" /> Informe PDF
                    </button>
                </>}
            >
                {/* Selección múltiple: se pueden marcar varios años; vacío = todos. */}
                <MultiSelect label="Año" selected={selectedYears}
                    onChange={(v) => { setSelectedYears([...v].map(String)); setVerTodo(false); }}
                    options={availableYears.map(y => ({ value: String(y), label: String(y) }))} />
                <FiltroSelect
                    label="Movimiento"
                    value={tipoFilter === 'Todos' ? '' : tipoFilter}
                    onChange={(v) => { setTipoFilter(v || 'Todos'); setVerTodo(false); }}
                    options={TIPOS_MOVIMIENTO}
                    icon={Activity}
                />
            </BarraFiltros>

            {/* Hero del socio: identidad + patrimonio + sumas por concepto (siguen los filtros) */}
            <div className="rounded-2xl overflow-hidden shadow-card"
                 style={{ background: 'linear-gradient(135deg, #052e16 0%, #166534 70%, #14532d 100%)' }}>
                <div className="p-5 lg:p-6 text-white">
                    <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-white/15 ring-2 ring-white/20 flex items-center justify-center font-black text-lg flex-shrink-0">
                            {(socio?.name || '?')[0].toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-lg font-extrabold leading-tight truncate">{nombreCompleto}</p>
                            {/* La cédula y el número de socio viven en la ficha de
                                Mi Panel; repetirlos aquí es el mismo dato dos veces.
                                (En la cabecera del PDF sí se quedan: allí
                                identifican el documento, que sale del sistema.) */}
                        </div>
                        <div className="text-right shrink-0">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                                {selectedYears.length === 0 || !ultimoDelPeriodo ? 'Patrimonio neto' : `Saldo al ${fmtFecha(ultimoDelPeriodo.fecha)}`}
                            </p>
                            <p className="text-xl lg:text-2xl font-black text-brand-gold tabular-nums">{fmt(patrimonioNeto)}</p>
                        </div>
                    </div>
                    {/* Una casilla por concepto: antes la tercera rotulaba
                        "Penalizaciones" pero pintaba el total DEVUELTO, dos cifras
                        de signo opuesto para el socio. Cada una muestra ahora lo
                        que su rótulo dice, y la distribución de intereses va
                        aparte porque no es un ahorro que el socio haya hecho. */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-4 pt-4 border-t border-white/10">
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Ahorros mensuales</p>
                            <p className="text-sm lg:text-lg font-extrabold tabular-nums">{fmt(heroTotals.ahorros)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Aportes iniciales</p>
                            <p className="text-sm lg:text-lg font-extrabold tabular-nums">{fmt(heroTotals.aportes)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Intereses distribuidos</p>
                            <p className="text-sm lg:text-lg font-extrabold tabular-nums text-sky-300">{fmt(heroTotals.distribuciones)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Devuelto por el fondo</p>
                            <p className="text-sm lg:text-lg font-extrabold tabular-nums text-brand-gold">{fmt(heroTotals.devoluciones)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">Penalizaciones</p>
                            <p className="text-sm lg:text-lg font-extrabold tabular-nums">{fmt(heroTotals.descuentos)}</p>
                        </div>
                    </div>
                    <p className="text-[10px] text-white/40 mt-2">
                        {hayFiltros
                            ? `Solo ${[textoAnios, etiquetaTipo].filter(Boolean).join(' · ')}, neto de recargos · el saldo es tu saldo corrido a esa fecha y no depende del tipo de movimiento`
                            : 'Histórico completo, neto de recargos · el patrimonio es la suma de todos tus movimientos'}
                        {cumplimiento.ultimoAporte && ` · último aporte: ${fmtFecha(cumplimiento.ultimoAporte)} (hace ${cumplimiento.diasDesdeUltimo} día${cumplimiento.diasDesdeUltimo === 1 ? '' : 's'})`}
                    </p>
                </div>
            </div>

            {/* Tarjetas de decisión */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <PosicionCard
                    icon={Scale}
                    label="Cupo disponible"
                    value={cupo ? fmt(Math.max(0, cupo.capacidadDisponible)) : '—'}
                    sub={cupo
                        ? `Crédito sin votación (regla 3×) · toca para simular${hayFiltros ? ' · no cambia con los filtros' : ''}`
                        : 'Análisis no disponible'}
                    to="/dashboard/solicitud-prestamo"
                />
                <PosicionCard
                    icon={CalendarClock}
                    label="Próxima cuota"
                    value={proximaCuota ? fmt(proximaCuota.valor) : 'Sin cuotas'}
                    sub={proximaCuota
                        ? `${proximaCuota.dias < 0
                            ? `⚠ Venció hace ${Math.abs(proximaCuota.dias)} día(s) — ${fmtFecha(proximaCuota.fecha)}`
                            : `Vence en ${proximaCuota.dias} día(s) · ${fmtFecha(proximaCuota.fecha)}`}${hayFiltros ? ' · no cambia con los filtros' : ''}`
                        : 'No tienes préstamos con cuotas pendientes'}
                    accent={proximaCuota && proximaCuota.dias < 0 ? 'text-red-600' : 'text-brand-primary'}
                />
                <PosicionCard
                    icon={AlertTriangle}
                    label="Recargos por mora"
                    value={fmt(recargos.total)}
                    sub={recargos.total > 0
                        ? `${recargos.registros} aporte(s) tarde · ${recargos.dias} día(s) acumulados. Pagar a tiempo evita este costo.`
                        : hayFiltros
                            ? 'Sin recargos en los movimientos filtrados.'
                            : 'Nunca has pagado recargos. Disciplina perfecta — sigue así.'}
                    accent={recargos.total > 0 ? 'text-red-600' : 'text-emerald-600'}
                />
            </div>

            {/* Gráficos analíticos */}
            {chartStats.totalAhorradoGeneral > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 w-full">
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col" style={{ height: 320 }}>
                        <h2 className="text-base font-bold text-brand-primary mb-3 flex items-center gap-2">
                            <BarChart3 className="h-5 w-5" /> Composición del Patrimonio
                            <span className="text-[10px] font-bold text-gray-400 uppercase">{[textoAnios || 'Histórico', etiquetaTipo].filter(Boolean).join(' · ')}</span>
                            <button onClick={() => setExpandCompo(true)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-brand-primary to-blue-600 text-white text-xs font-bold shadow-md shadow-brand-primary/30 hover:shadow-lg hover:scale-105 active:scale-95 transition-all duration-200 print:hidden" title="Ampliar y analizar">
                                <Maximize2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Ampliar y analizar</span>
                            </button>
                        </h2>
                        <div className="flex-1 min-h-[200px]"><AccountSummaryChart stats={chartStats} /></div>
                    </div>
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col" style={{ height: trendHeight }}>
                        <h2 className="text-base font-bold text-brand-primary mb-1 flex items-center gap-2">
                            <TrendingUp className="h-5 w-5" /> Mi Ahorro Mes a Mes
                            <button onClick={() => setExpandTrend(true)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-brand-primary to-blue-600 text-white text-xs font-bold shadow-md shadow-brand-primary/30 hover:shadow-lg hover:scale-105 active:scale-95 transition-all duration-200 print:hidden" title="Ampliar y analizar">
                                <Maximize2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Ampliar y analizar</span>
                            </button>
                        </h2>
                        {/* Diagnóstico de constancia del año en foco + disciplina histórica */}
                        <div className="flex items-center gap-2 flex-wrap mb-2 print:hidden">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                <Activity className="h-3 w-3" /> {constancia.anio}: ahorró {constancia.conAhorro} de {constancia.transcurridos} meses
                            </span>
                            {constancia.racha > 1 && (
                                <span className="px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[10px] font-bold">
                                    Racha: {constancia.racha} meses seguidos
                                </span>
                            )}
                            {constancia.promedio > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">
                                    Promedio mensual: {fmt(constancia.promedio)}
                                </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                cumplimiento.pct >= 90 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                            }`}>
                                {hayFiltros ? 'Cumplimiento (filtrado)' : 'Cumplimiento histórico'}: {cumplimiento.pct}% ({cumplimiento.aTiempo} de {cumplimiento.total} a tiempo)
                            </span>
                        </div>
                        <div className="flex-1 min-h-[220px]">
                            <MonthlySavingsTrendChart data={trendInfo.rows} availableYears={aniosGrafico} selectedYear={yearFilter} />
                        </div>
                    </div>
                </div>
            )}
            <ChartExpandModal
                isOpen={expandCompo}
                onClose={() => setExpandCompo(false)}
                title="Composición del Patrimonio — Capital Ahorrado vs Aportes"
                analysisResult={analyzeSavingsComposition(chartStats)}
            >
                <AccountSummaryChart stats={chartStats} />
            </ChartExpandModal>
            <ChartExpandModal
                isOpen={expandTrend}
                onClose={() => setExpandTrend(false)}
                title="Ahorro Mensual — Tendencia por Mes Abonado"
                analysisResult={analyzeMonthlyTrend(
                    trendInfo.rows,
                    yearFilter,
                    aniosGrafico,
                    savings,
                    { name: nombreCompleto, customerId: socio?.customerId }
                )}
            >
                <MonthlySavingsTrendChart data={trendInfo.rows} availableYears={aniosGrafico} selectedYear={yearFilter} />
            </ChartExpandModal>

            {/* Tendencia 12 meses + Evolución por año (siguen los filtros) */}
            {(trend12.rows.length > 1 || porAnio.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 w-full">
                    {trend12.rows.length > 1 && (
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col" style={{ height: 300 }}>
                            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                                <h2 className="text-base font-bold text-brand-primary flex items-center gap-2">
                                    <Activity className="h-5 w-5" /> Tendencia Mensual · últimos {trend12.rows.length} meses
                                </h2>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${trend12.deltaPct >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                                    Último mes: {trend12.deltaPct >= 0 ? '+' : ''}{trend12.deltaPct.toFixed(0)}% vs promedio
                                </span>
                            </div>
                            <div className="flex-1 min-h-[180px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={trend12.rows} margin={{ top: 26, right: 24, left: 8, bottom: 4 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                                        <XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fill: '#6b7280', fontSize: 11 }} />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 10 }} tickFormatter={pesos} width={80} />
                                        <RTooltip formatter={(v) => fmt(v)} labelFormatter={(l) => `Mes ${l}`} contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }} />
                                        {trend12.avg > 0 && <ReferenceLine y={trend12.avg} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: `Prom: ${fmt(trend12.avg)}`, position: 'insideTopRight', fill: '#94a3b8', fontSize: 10 }} />}
                                        <Line type="monotone" dataKey="valor" name="Neto acreditado" stroke="#166534" strokeWidth={2.5} dot={{ fill: '#166534', r: 4 }} activeDot={{ r: 6 }} />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                            <p className="text-[10px] text-gray-400 mt-1">Capital neto acreditado mes a mes (fecha de consignación). La línea punteada es tu promedio del período.</p>
                        </div>
                    )}
                    {porAnio.length > 0 && (
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col" style={{ height: 300 }}>
                            <h2 className="text-base font-bold text-brand-primary flex items-center gap-2 mb-2">
                                <BarChart3 className="h-5 w-5" /> Evolución de Ahorros por Año
                            </h2>
                            <div className="flex-1 min-h-[180px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={porAnio} margin={{ top: 36, right: 20, left: 8, bottom: 4 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#6b7280', fontSize: 12 }} />
                                        <YAxis axisLine={false} tickLine={false} tickFormatter={pesos} tick={{ fill: '#9ca3af', fontSize: 10 }} width={80} />
                                        <RTooltip formatter={(v) => [fmt(v), 'Ahorros']} cursor={{ fill: 'rgba(22,101,52,0.06)' }} contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }} />
                                        <Bar dataKey="ahorros" fill="#166534" radius={[4, 4, 0, 0]}>
                                            <LabelList dataKey="ahorros" content={<EtiquetaBarraPesos tamano={10} peso={700} color="#052e16" cuantos={porAnio.length} />} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            <p className="text-[10px] text-gray-400 mt-1">Movimiento neto por año: tus abonos más lo que el fondo distribuye, menos devoluciones y descuentos. Unidad: $ COP.</p>
                        </div>
                    )}
                </div>
            )}

            {/* Extracto de movimientos con saldo corrido */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center gap-3">
                    <div>
                        <h2 className="text-base font-bold text-gray-800">Extracto de movimientos</h2>
                        {/* No promete "todos": con una pestaña activa la tabla muestra
                            un subconjunto, y el recuento de al lado ya dice cuántos. */}
                        <p className="text-[11px] text-gray-400">
                            Tus movimientos con el fondo en una sola línea de tiempo, con saldo corrido
                            {hayFiltros ? ` · mostrando ${[etiquetaTipo, textoAnios].filter(Boolean).join(' · ')}` : ''} · {visibles.length} registro{visibles.length === 1 ? '' : 's'}
                        </p>
                    </div>
                    {/* El tipo de movimiento (antes pastillas aquí) está en la barra de filtros de arriba. */}
                </div>

                {/* Resúmenes por tipo de movimiento. Solo aparecen con su tipo elegido: en
                    la vista general serían cifras sueltas sin contexto. Siguen el filtro de
                    años igual que la tabla, y cuando hay años marcados se dice. */}
                {(() => {
                    const notaAnio = textoAnios ? `Resumen de ${textoAnios}, igual que el detalle de abajo.` : null;
                    const enLosAnios = textoAnios ? ` en ${textoAnios}` : '';
                    const tarjetasDe = (resumen) => resumen.lista.map(d => ({
                        clave: d.anio ?? 'sin-fecha',
                        titulo: d.anio ?? 'Sin fecha',
                        valor: d.total,
                        detalle: `${d.veces} movimiento${d.veces === 1 ? '' : 's'}`,
                    }));

                    if (tipoFilter === 'distribucion') {
                        return distribucionesPorAnio.lista.length === 0 ? (
                            <VacioPestana
                                titulo={textoAnios ? `Sin intereses distribuidos${enLosAnios}.` : 'Todavía no tienes intereses distribuidos.'}
                                detalle="Cada año el fondo reparte entre los socios los intereses que generó el ahorro."
                            />
                        ) : (
                            <ResumenPestana
                                tono="sky"
                                rotulo="Total de intereses distribuidos"
                                total={distribucionesPorAnio.total}
                                explicacion="Es tu parte de los intereses que generó el fondo. Se reparte entre todos los socios según lo que cada uno tenga ahorrado."
                                tarjetas={tarjetasDe(distribucionesPorAnio)}
                                nota={notaAnio}
                            />
                        );
                    }

                    if (tipoFilter === 'devolucion') {
                        return devolucionesPorAnio.lista.length === 0 ? (
                            <VacioPestana
                                titulo={textoAnios ? `Sin devoluciones de ahorros${enLosAnios}.` : 'No has solicitado devolución de ahorros.'}
                                detalle="Aquí aparecerá el valor que el fondo te entregue el año en que la solicites."
                            />
                        ) : (
                            <ResumenPestana
                                tono="emerald"
                                rotulo="Total devuelto por el fondo"
                                total={devolucionesPorAnio.total}
                                explicacion="Es el ahorro que pediste que te devolvieran. En el detalle de abajo va en negativo porque sale de tu saldo acumulado."
                                tarjetas={tarjetasDe(devolucionesPorAnio)}
                                nota={notaAnio}
                            />
                        );
                    }

                    if (tipoFilter === 'descuento') {
                        return descuentosResumen.total === 0 ? (
                            <VacioPestana
                                titulo={textoAnios ? `Sin recargos ni descuentos${enLosAnios}.` : 'Nunca has pagado recargos.'}
                                detalle="Ni descuentos anuales ni penalizaciones por pagar tarde. Disciplina perfecta."
                            />
                        ) : (
                            <ResumenPestana
                                tono="orange"
                                rotulo="Lo que te ha costado pagar tarde"
                                total={descuentosResumen.total}
                                explicacion="Suma el descuento anual y las penalizaciones que se le restaron a cada abono. Es dinero que perdiste, no algo que el fondo te haya entregado."
                                tarjetas={[
                                    {
                                        clave: 'anual',
                                        titulo: 'Descuento anual',
                                        valor: descuentosResumen.totalAnual,
                                        detalle: `${descuentosResumen.vecesAnual} movimiento${descuentosResumen.vecesAnual === 1 ? '' : 's'}`,
                                    },
                                    {
                                        clave: 'recargos',
                                        titulo: 'Penalizaciones',
                                        valor: descuentosResumen.totalRecargos,
                                        detalle: descuentosResumen.vecesRecargo > 0
                                            ? `${descuentosResumen.vecesRecargo} abono(s) tarde · ${descuentosResumen.dias} día(s)`
                                            : 'Ninguna',
                                    },
                                ]}
                                nota={notaAnio}
                            />
                        );
                    }

                    return null;
                })()}

                {/* El aviso genérico solo aparece cuando la pestaña no explicó ya su
                    propio vacío. Si no, el socio leía dos mensajes seguidos, y el
                    segundo hablaba de "este período" aunque no hubiera año elegido. */}
                {visibles.length === 0 ? (
                    PESTANAS_CON_RESUMEN.has(tipoFilter) ? null : (
                        <div className="p-10 text-center text-sm text-gray-400">
                            {!hayFiltros ? 'Sin movimientos todavía.' : `Sin movimientos${etiquetaTipo ? ` de ${etiquetaTipo.toLowerCase()}` : ''}${textoAnios ? ` en ${textoAnios}` : ''}.`}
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

                        {/* Paginación progresiva: primeros 30, botón para el resto */}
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
                    <b className="text-gray-600">Definiciones:</b> <b>Pagado (bruto)</b> = valor que consignaste. <b>Acreditado (neto)</b> = lo que suma a tu patrimonio (bruto menos penalizaciones por mora).
                    La <b>distribución de intereses</b> es tu parte de lo que rindió el fondo y la reciben todos los socios; la <b>devolución de ahorros</b> es distinta: solo la recibe quien la solicita, y es el ahorro que se le entrega.
                    Ambas se totalizan en positivo en su pestaña —que es lo que recibiste— aunque en el extracto puedan ir en negativo, porque salen de tu saldo acumulado.
                    Un <b>descuento</b> es lo contrario: dinero que se te resta por pagar tarde. Su pestaña reúne el descuento anual y las penalizaciones de cada abono, que es todo lo que te ha costado pagar fuera de plazo.
                    El saldo corrido se calcula sobre tu historial completo; los filtros de año y de movimiento cambian qué movimientos, cifras y gráficos ves (no el saldo de cada fila).
                    La tendencia mensual usa el <b>mes abonado</b> (el período que cubre cada pago), no la fecha de consignación.
                    El <b>soporte</b> es el comprobante que la administración adjuntó al registro; si un movimiento no lo tiene, la columna dice «Sin soporte».
                </p>
            </div>
        </div>
    );
};

export default DetalleCuentaPage;
