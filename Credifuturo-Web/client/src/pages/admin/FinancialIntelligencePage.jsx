import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../../config/api';
import { scrollSuave } from '../../utils/movimiento';
import {
    Printer, RefreshCw, LayoutGrid, BarChart3, CalendarDays, ArrowUpDown,
    TrendingUp, TrendingDown, Scale, Trophy, X, Compass, Filter,
    PiggyBank, HandCoins, Percent, LineChart as LineChartIcon, Stethoscope,
} from 'lucide-react';
import SectionHeader from '../../components/ui/SectionHeader';
import Modal from '../../components/ui/Modal';
import { textoPct } from '../../utils/nuestroFondo';
import FinancialChart from '../../components/admin/FinancialChart';
import RiskReturnIndicators from '../../components/admin/RiskReturnIndicators';
import VeredictoFondo from '../../components/admin/VeredictoFondo';
import FondoHoy from '../../components/admin/FondoHoy';
import CreditoFondo from '../../components/admin/CreditoFondo';
import AccionesPendientes from '../../components/admin/AccionesPendientes';
import CentroDeAlertas from '../../components/admin/CentroDeAlertas';
import GlosarioFondo from '../../components/admin/GlosarioFondo';
import { TarjetasAhorro, TarjetasRentabilidad } from '../../components/admin/TarjetasFondo';
import TarjetasRetenido from '../../components/admin/TarjetasRetenido';
import { computeFondoIndicadores } from '../../utils/fondoIndicadores';
import { JUNTA_CEDULAS_NO_ADMIN } from '../../utils/juntaAccess';
import { useVisibilidad } from '../../context/VisibilidadContext';
import YearMultiSelect from '../../components/admin/YearMultiSelect';
import { useAniosSeleccionados } from '../../utils/useAniosFondo';
import MovimientoMensualChart from '../../components/admin/MovimientoMensualChart';
import BarraFiltros from '../../components/ui/BarraFiltros';
import MultiSelect from '../../components/ui/MultiSelect';
import { buildSerieMensual, fmt } from '../../utils/savingsSeries';
import {
    TEMAS, SECCIONES_POR_TEMA, INDICADORES, OPCIONES_MESES, TIPOS_MOVIMIENTO, MESES_LARGOS,
    seVe, filtrarMovimiento, resumenMovimiento, contarFiltrosPanel, detalleResumen,
} from '../../utils/inteligenciaFiltros';

/**
 * «Nuestro Fondo» (antes «Inteligencia financiera»): la única página de análisis del fondo para los socios.
 *
 * Desde el 13 dic 2026 (pedido de Vladi) reúne lo que antes estaba repartido entre el Panel ejecutivo de los
 * socios y esta página, que mostraban varias cifras dos veces (veredicto, comparador interanual, resultados del
 * año, ganancia, mora). Ahora hay un solo veredicto, una sola barra de filtros y la página se ordena por temas:
 * Ahorro y movimiento · Crédito y cartera · Rentabilidad · Cómo va el año · Diagnóstico y alertas. El filtro
 * «Temas» deja ver uno o varios. Vive en /dashboard/fondo; /dashboard/inteligencia-financiera y
 * /dashboard/panel-ejecutivo redirigen aquí; /admin/executive sigue igual para el
 * administrador.
 *
 * Reutiliza `FinancialChart` (el mismo del Panel Principal) en modo `unificado`, para que esta página nunca muestre
 * una cifra distinta de la que ve el administrador en su Panel Principal.
 *
 * Dos lecturas de /admin/dashboard-stats: `stats` sigue el filtro de años (cartera, préstamos, recaudo) y
 * `statsFondo` es sin años, la misma del Panel ejecutivo, para el veredicto y «El fondo hoy», que son una foto
 * de hoy y no deben moverse con el filtro.
 */

// Qué mueve cada filtro (GET /admin/dashboard-stats aplica `years` a las cuotas, los desembolsos y el recaudo;
// el resto lo calcula sobre todo el fondo). Se dice en la barra para que nadie lea una cifra fija como si
// hubiera seguido el filtro.
const NOTA_FILTROS = 'Años: cambia la cartera y los préstamos (Capital Total, Préstamos entregados, intereses '
    + 'cobrados y por cobrar, Riesgo y rendimiento), el Resumen del período y el Movimiento mensual. Meses y Movimiento: '
    + 'cambian el Resumen del período y el Movimiento mensual. Temas e Indicadores solo eligen qué se ve. No cambian con '
    + 'ningún filtro: el veredicto y «El fondo hoy» (saldos de hoy), los vencimientos, la ganancia del año y su '
    + 'composición, «Resultados del año» y el diagnóstico. Cada tarjeta que no cambia lo dice.';

// Una tarjeta del «Resumen del período». Clicable cuando `onClick` existe: abre la ventana con su detalle
// (pedido de Vladi, 13 dic 2026). El filtro que antes ponía el clic quedó como botón dentro de esa ventana;
// `activa` marca la tarjeta mientras su filtro está puesto.
const TarjetaResumen = ({ icono: Icono, titulo, valor, detalle, tono = 'emerald', activa = false, onClick, ayuda }) => {
    const tonos = {
        emerald: 'from-emerald-50 text-emerald-700 border-emerald-100',
        red: 'from-red-50 text-red-700 border-red-100',
        blue: 'from-blue-50 text-blue-700 border-blue-100',
        amber: 'from-amber-50 text-amber-700 border-amber-100',
    };
    const Comp = onClick ? 'button' : 'div';
    return (
        <Comp
            type={onClick ? 'button' : undefined}
            onClick={onClick}
            aria-haspopup={onClick ? 'dialog' : undefined}
            title={ayuda}
            className={`group w-full text-left rounded-2xl border bg-gradient-to-br to-white p-4 transition-all ${tonos[tono]} ${
                onClick ? 'hover:-translate-y-0.5 hover:shadow-md cursor-pointer' : ''
            } ${activa ? 'ring-2 ring-brand-primary/50 shadow-md' : 'shadow-sm'}`}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-gray-500">{titulo}</span>
                <Icono className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            </div>
            <p className="mt-2 text-xl font-black text-gray-900 tabular-nums">{valor}</p>
            {detalle && <p className="mt-1 text-xs font-semibold text-gray-500 leading-snug">{detalle}</p>}
            {onClick && (
                <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-gray-400 group-hover:text-brand-primary">
                    {activa ? 'Filtrando el panel · toca para ver el detalle' : 'Toca para ver el detalle'}
                </p>
            )}
        </Comp>
    );
};

const TITULOS_DETALLE = {
    abonos: { titulo: 'Abonos de los socios', icono: TrendingUp },
    retiros: { titulo: 'Retiros y devoluciones', icono: TrendingDown },
    neto: { titulo: 'Movimiento neto', icono: Scale },
    mejorMes: { titulo: 'Meses con más abonos', icono: Trophy },
};

// Una cifra pequeña arriba de la tabla de la ventana.
const DatoDetalle = ({ titulo, valor, nota }) => (
    <div className="rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2.5">
        <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">{titulo}</p>
        <p className="mt-0.5 text-base font-black text-gray-900 tabular-nums">{valor}</p>
        {nota && <p className="text-[11px] font-semibold text-gray-500">{nota}</p>}
    </div>
);

const signo = (n) => (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '');
const colorDif = (n) => (n > 0 ? 'text-emerald-700' : n < 0 ? 'text-red-700' : 'text-gray-500');

/**
 * La ventana que abre cada tarjeta del «Resumen del período». Sale de `detalleResumen`, la misma cuenta que la
 * tarjeta: el total de la ventana es siempre la cifra que se tocó.
 */
const DetalleResumenModal = ({ clave, filas, serieCompleta, tipos, periodo, accion, onClose }) => {
    const info = TITULOS_DETALLE[clave];
    const d = useMemo(() => detalleResumen(clave, filas, { serieCompleta }), [clave, filas, serieCompleta]);
    const tipoFuera = (clave === 'abonos' || clave === 'retiros') && !seVe(tipos, clave);
    const th = 'px-3 py-2 text-[10px] font-black uppercase tracking-wider text-gray-500';
    const td = 'px-3 py-2 tabular-nums';
    const marcaAdelantado = (f) => (f.adelantado ? <span className="ml-1 text-[10px] font-bold text-blue-600">· por adelantado</span> : null);

    let cifras = null;
    let tabla = null;
    if (!tipoFuera && clave === 'abonos') {
        cifras = (
            <>
                <DatoDetalle titulo="Total abonado" valor={fmt(d.total.abonos)} nota={`${d.filas.length} ${d.filas.length === 1 ? 'mes' : 'meses'}`} />
                <DatoDetalle titulo="Promedio por mes" valor={fmt(d.total.promedio)} />
                <DatoDetalle
                    titulo="Frente a un año antes"
                    valor={d.total.diferencia === null ? '—' : `${signo(d.total.diferencia)}${fmt(Math.abs(d.total.diferencia))}`}
                    nota={d.total.anterior === null ? 'Sin los mismos meses un año antes' : `Un año antes: ${fmt(d.total.anterior)}`}
                />
            </>
        );
        tabla = (
            <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left"><tr><th className={th}>Mes</th><th className={`${th} text-right`}>Abonos</th><th className={`${th} text-right`}>Mismo mes un año antes</th><th className={`${th} text-right`}>Diferencia</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                    {d.filas.map((f) => (
                        <tr key={f.key}>
                            <td className="px-3 py-2 font-semibold text-gray-700">{f.label}{marcaAdelantado(f)}</td>
                            <td className={`${td} text-right font-bold text-gray-900`}>{fmt(f.abonos)}</td>
                            <td className={`${td} text-right text-gray-500`}>{f.anterior === null ? '—' : fmt(f.anterior)}</td>
                            <td className={`${td} text-right font-semibold ${f.diferencia === null ? 'text-gray-400' : colorDif(f.diferencia)}`}>
                                {f.diferencia === null ? '—' : `${signo(f.diferencia)}${fmt(Math.abs(f.diferencia))}`}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    } else if (!tipoFuera && clave === 'retiros') {
        cifras = (
            <>
                <DatoDetalle titulo="Total retirado" valor={fmt(d.total.retiros)} />
                <DatoDetalle titulo="Meses con retiros" valor={`${d.filas.length} de ${d.filas.length + d.mesesSin}`} />
                <DatoDetalle titulo="Parte de lo abonado" valor={textoPct(d.total.pctDeAbonos)} nota="Lo retirado frente a lo abonado en el período" />
            </>
        );
        tabla = d.filas.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">Ningún mes con retiros en este período.</p>
        ) : (
            <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left"><tr><th className={th}>Mes</th><th className={`${th} text-right`}>Retiros y devoluciones</th><th className={`${th} text-right`}>Abonos del mes</th><th className={`${th} text-right`}>Parte de lo abonado</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                    {d.filas.map((f) => (
                        <tr key={f.key}>
                            <td className="px-3 py-2 font-semibold text-gray-700">{f.label}{marcaAdelantado(f)}</td>
                            <td className={`${td} text-right font-bold text-red-700`}>{fmt(f.retiros)}</td>
                            <td className={`${td} text-right text-gray-500`}>{seVe(tipos, 'abonos') ? fmt(f.abonos) : '—'}</td>
                            <td className={`${td} text-right text-gray-500`}>{seVe(tipos, 'abonos') ? textoPct(f.pctDeAbonos) : '—'}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    } else if (clave === 'neto') {
        cifras = (
            <>
                <DatoDetalle titulo="Entró" valor={fmt(d.total.abonos)} />
                <DatoDetalle titulo="Salió" valor={fmt(d.total.retiros)} />
                <DatoDetalle titulo="Neto" valor={fmt(d.total.neto)} nota={`${fmt(d.total.promedio)} por mes en promedio`} />
            </>
        );
        tabla = (
            <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left"><tr><th className={th}>Mes</th><th className={`${th} text-right`}>Abonos</th><th className={`${th} text-right`}>Retiros</th><th className={`${th} text-right`}>Neto del mes</th><th className={`${th} text-right`}>Acumulado</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                    {d.filas.map((f) => (
                        <tr key={f.key}>
                            <td className="px-3 py-2 font-semibold text-gray-700">{f.label}{marcaAdelantado(f)}</td>
                            <td className={`${td} text-right text-emerald-700`}>{fmt(f.abonos)}</td>
                            <td className={`${td} text-right text-red-700`}>{fmt(f.retiros)}</td>
                            <td className={`${td} text-right font-bold text-gray-900`}>{fmt(f.neto)}</td>
                            <td className={`${td} text-right text-gray-500`}>{fmt(f.acumulado)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    } else if (clave === 'mejorMes') {
        const primero = d.filas[0];
        cifras = (
            <>
                <DatoDetalle titulo="Mes con más abonos" valor={primero ? primero.label : '—'} nota={primero ? `${fmt(primero.abonos)} abonados` : undefined} />
                <DatoDetalle titulo="Peso en el período" valor={primero ? textoPct(primero.pctDelPeriodo) : '—'} nota="De todo lo abonado en el período" />
                <DatoDetalle titulo="Total del período" valor={fmt(d.total.abonos)} nota={`${d.total.meses} ${d.total.meses === 1 ? 'mes' : 'meses'}`} />
            </>
        );
        tabla = d.filas.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">Sin abonos en este período.</p>
        ) : (
            <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left"><tr><th className={th}>Puesto</th><th className={th}>Mes</th><th className={`${th} text-right`}>Abonos</th><th className={`${th} text-right`}>Parte del período</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                    {d.filas.map((f) => (
                        <tr key={f.key} className={f.puesto === 1 ? 'bg-amber-50/60' : undefined}>
                            <td className="px-3 py-2 font-black text-gray-500">{f.puesto}</td>
                            <td className="px-3 py-2 font-semibold text-gray-700">{f.label}{marcaAdelantado(f)}</td>
                            <td className={`${td} text-right font-bold text-gray-900`}>{fmt(f.abonos)}</td>
                            <td className={`${td} text-right text-gray-500`}>{textoPct(f.pctDelPeriodo)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    }

    return (
        <Modal
            onClose={onClose}
            title={info.titulo}
            subtitle={periodo}
            icon={info.icono}
            size="max-w-3xl"
            footer={(
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {accion && (
                        <button
                            type="button"
                            onClick={() => { accion.hacer(); onClose(); }}
                            className="inline-flex h-9 items-center gap-2 rounded-xl border border-brand-primary/30 bg-brand-primary/10 px-4 text-xs font-bold text-brand-primary hover:bg-brand-primary/20"
                        >
                            <Filter className="h-4 w-4" aria-hidden="true" /> {accion.texto}
                        </button>
                    )}
                    <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-xl bg-brand-primary px-4 text-xs font-bold text-white hover:bg-brand-dark">
                        Cerrar
                    </button>
                </div>
            )}
        >
            {tipoFuera ? (
                <p className="py-6 text-center text-sm text-gray-500">
                    {clave === 'abonos' ? 'Los abonos' : 'Los retiros'} están fuera del filtro «Movimiento», así que no hay detalle que mostrar.
                </p>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{cifras}</div>
                    <div className="overflow-x-auto rounded-xl border border-gray-100">{tabla}</div>
                    {d.filas.some((f) => f.adelantado) && (
                        <p className="text-[11px] font-semibold text-gray-400">«Por adelantado»: cuotas de meses que aún no llegan y que los socios ya abonaron.</p>
                    )}
                </div>
            )}
        </Modal>
    );
};

// Un tema de la página: encabezado con su ancla `tema-<id>` (los atajos «Ir a») y una línea que dice qué filtros
// lo mueven, para que nadie lea una cifra fija como si hubiera seguido el filtro.
const Tema = ({ id, icono, titulo, nota, children }) => (
    <section id={`tema-${id}`} aria-labelledby={`tema-${id}-titulo`} className="scroll-mt-24 space-y-3">
        <div id={`tema-${id}-titulo`}>
            <SectionHeader icono={icono} titulo={titulo} subtitulo={nota} />
        </div>
        {children}
    </section>
);

// Los temas que pinta FinancialChart, con la nota de qué sigue los filtros y qué no.
const TEMAS_DEL_GRAFICO = [
    {
        id: 'rentabilidad',
        icono: Percent,
        titulo: 'Rentabilidad',
        nota: 'Capital Total sigue el filtro de años. La ganancia del año, su composición y el retorno son del año en curso y no cambian con los filtros.',
    },
    {
        id: 'anio',
        icono: LineChartIcon,
        titulo: 'Cómo va el año',
        nota: 'El comparador elige sus propios años e indicador. «Resultados del año» es el año en curso frente al anterior y no cambia con los filtros.',
    },
    {
        id: 'diagnostico',
        icono: Stethoscope,
        titulo: 'Diagnóstico y alertas',
        nota: 'Año en curso y saldos de hoy · no cambia con los filtros.',
    },
];

const alternar = (lista, valor) => (lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor]);

const FinancialIntelligencePage = () => {
    const location = useLocation();
    // Ocultable desde el menú "Cambios". Al apagarse, `slotRiesgo` va en `null` y
    // FinancialChart vuelve a pintar su KPI "Mora Cartera" (seis columnas otra
    // vez): la página cae exactamente al aspecto que tenía antes de subir estas
    // tarjetas, en vez de quedarse sin ninguna señal de mora.
    const { esVisible } = useVisibilidad();
    const riesgoVisible = esVisible('inteligencia.indicadoresRiesgo');

    // Quién mira: la Junta (gerente + dos socios, ver utils/juntaAccess.js) ve además sus acciones pendientes, la
    // parte del antiguo Panel ejecutivo que solo le toca a ella. Un socio raso no pide esas colas (recibiría 403).
    const user = useMemo(() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    }, []);
    const isAdmin = user.role === 'admin';
    const esJunta = isAdmin || JUNTA_CEDULAS_NO_ADMIN.includes(user.cedula);

    // Por defecto: del año en curso al último año con cuotas por cobrar (hoy 2028), leído de los datos.
    const [selectedYears, setSelectedYears, aniosFondo] = useAniosSeleccionados();
    const [stats, setStats] = useState(null);
    // Sin filtro de años: la misma lectura del Panel ejecutivo, para el veredicto y «El fondo hoy».
    const [statsFondo, setStatsFondo] = useState(null);
    const [pending, setPending] = useState({ loanRequests: 0, passwordResets: 0, orphanLoans: 0 });
    const [execStats, setExecStats] = useState(null);
    const [yearCmp, setYearCmp] = useState(null);
    const [yearCmpError, setYearCmpError] = useState(false);
    // "Movimiento mensual" (antes en Evolución de Ahorros) — siempre de todo el
    // fondo agregado, sin selector de socio: esta página ya es de solo lectura
    // para cualquier rol, así que no expone el desglose de un socio en particular.
    const [savingsEvo, setSavingsEvo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Filtros de selección múltiple (13 dic 2026). Vacío = sin filtro.
    const [temas, setTemas] = useState([]);
    const [indicadores, setIndicadores] = useState([]);
    const [meses, setMeses] = useState([]);
    const [tipos, setTipos] = useState([]);
    // Qué tarjeta del «Resumen del período» tiene abierta su ventana de detalle (null = ninguna).
    const [detalle, setDetalle] = useState(null);

    // Mismo patrón de refresco real que el Panel Ejecutivo: un fallo transitorio
    // del refresco automático NO debe borrar un panel ya pintado con datos
    // buenos, solo avisar. `statsRef` es lo que le permite a fetchAll saber si
    // ya hay algo en pantalla, sin meter `stats` en las deps del useCallback
    // (eso reiniciaría el intervalo en cada carga).
    const [ultimaCarga, setUltimaCarga] = useState(null);
    const [refrescando, setRefrescando] = useState(false);
    const [falloRefresco, setFalloRefresco] = useState(false);

    const fetchAll = useCallback(async ({ esRefresco = false } = {}) => {
        if (esRefresco) setRefrescando(true);
        const yearsParam = selectedYears.length > 0 ? `&years=${selectedYears.join(',')}` : '';
        const results = await Promise.allSettled([
            api.get(`/admin/dashboard-stats?status=Activo${yearsParam}`),
            api.get('/admin/executive-stats'),
            api.get('/admin/year-comparison'),
            api.get('/admin/savings-evolution'),
            api.get('/admin/dashboard-stats'),
            esJunta ? api.get('/admin/loan-requests') : Promise.resolve({ status: 'skipped' }),
            isAdmin ? api.get('/admin/password-reset-requests') : Promise.resolve({ status: 'skipped' }),
            isAdmin ? api.get('/admin/disbursed-loans/orphans') : Promise.resolve({ status: 'skipped' }),
        ]);
        const okStats = results[0].status === 'fulfilled';
        if (okStats) {
            setStats(results[0].value.data);
            setError(null);
            setFalloRefresco(false);
            setUltimaCarga(new Date());
        } else if (!esRefresco) {
            setError('No se pudieron cargar los indicadores financieros.');
        } else {
            setFalloRefresco(true);
        }
        if (results[1].status === 'fulfilled') setExecStats(results[1].value.data);
        if (results[2].status === 'fulfilled') { setYearCmp(results[2].value.data); setYearCmpError(false); }
        else setYearCmpError(true);
        // Silencioso a propósito, igual que execStats/yearCmp: un fallo aquí no
        // debe tumbar el resto del panel, solo dejar sin datos esta tarjeta.
        if (results[3].status === 'fulfilled') setSavingsEvo(results[3].value.data);
        if (results[4].status === 'fulfilled') setStatsFondo(results[4].value.data);
        // Si una cola falla se conserva el conteo anterior: anunciar «0 pendientes» sería falso.
        setPending((prev) => ({
            loanRequests: results[5].status === 'fulfilled' ? (results[5].value.data?.total || 0) : prev.loanRequests,
            passwordResets: results[6].status === 'fulfilled' ? (results[6].value.data?.total || 0) : prev.passwordResets,
            orphanLoans: results[7].status === 'fulfilled' ? (results[7].value.data?.total || 0) : prev.orphanLoans,
        }));
        setLoading(false);
        setRefrescando(false);
    }, [selectedYears, esJunta, isAdmin]);

    // Se espera a saber los años del fondo para no pedir dos veces (primero con los provisionales).
    useEffect(() => { if (aniosFondo.cargado) fetchAll(); }, [fetchAll, aniosFondo.cargado]);

    const hoyKey = useMemo(() => {
        const d = new Date();
        return d.getFullYear() * 12 + d.getMonth();
    }, []);
    const serieMovimiento = useMemo(() => buildSerieMensual(savingsEvo, hoyKey), [savingsEvo, hoyKey]);
    // Una sola cuenta para el gráfico y las tarjetas del resumen: las barras resaltadas suman lo que dicen las tarjetas.
    const filasMovimiento = useMemo(
        () => filtrarMovimiento(serieMovimiento?.serie, { anios: selectedYears, meses, tipos }),
        [serieMovimiento, selectedYears, meses, tipos],
    );
    const resumen = useMemo(
        () => resumenMovimiento(filasMovimiento, { serieCompleta: serieMovimiento?.serie, tipos }),
        [filasMovimiento, serieMovimiento, tipos],
    );

    const movimientoVisible = esVisible('inteligencia.movimientoMensual');
    const verTema = (clave) => seVe(temas, clave);
    // El veredicto sale de la lectura sin años (igual que en el Panel ejecutivo): es una foto de hoy.
    const indFondo = useMemo(
        () => computeFondoIndicadores({ stats: statsFondo || stats, execStats, yearCmp }),
        [statsFondo, stats, execStats, yearCmp],
    );

    const activos = contarFiltrosPanel({ aniosPorDefecto: aniosFondo.esPorDefecto, temas, indicadores, meses, tipos });
    const limpiar = () => {
        aniosFondo.restablecer();
        setTemas([]);
        setIndicadores([]);
        setMeses([]);
        setTipos([]);
    };
    // Tocar una barra: si no había meses marcados, se queda solo ese; si había, lo suma o lo quita.
    const tocarMes = (fila) => { if (fila?.mes) setMeses((m) => alternar(m, fila.mes)); };
    // La leyenda del gráfico y las tarjetas de abonos/retiros: quitar un tipo, o volver a verlos todos.
    const tocarTipo = (tipo) => setTipos((t) => {
        if (t.length === 0) return TIPOS_MOVIMIENTO.map((o) => o.value).filter((v) => v !== tipo);
        const nuevo = alternar(t, tipo);
        return nuevo.length === TIPOS_MOVIMIENTO.length || nuevo.length === 0 ? [] : nuevo;
    });
    const soloTipo = (tipo) => setTipos((t) => (t.length === 1 && t[0] === tipo ? [] : [tipo]));
    const periodoResumen = `${selectedYears.join(', ')}${meses.length ? ` · ${meses.map((m) => MESES_LARGOS[m - 1]).join(', ')}` : ' · todos los meses'}`;
    const soloAbonos = tipos.length === 1 && tipos[0] === 'abonos';
    const soloRetiros = tipos.length === 1 && tipos[0] === 'retiros';
    const soloMejorMes = !!resumen.mejorMes && meses.length === 1 && meses[0] === resumen.mejorMes.mes;
    // El filtro que antes ponía el clic en la tarjeta, ahora como botón de su ventana.
    const accionDetalle = {
        abonos: !seVe(tipos, 'abonos')
            ? { texto: 'Volver a ver los abonos', hacer: () => setTipos([]) }
            : { texto: soloAbonos ? 'Quitar el filtro de abonos' : 'Ver solo los abonos en el panel', hacer: () => soloTipo('abonos') },
        retiros: !seVe(tipos, 'retiros')
            ? { texto: 'Volver a ver los retiros', hacer: () => setTipos([]) }
            : { texto: soloRetiros ? 'Quitar el filtro de retiros' : 'Ver solo los retiros en el panel', hacer: () => soloTipo('retiros') },
        neto: null,
        mejorMes: resumen.mejorMes ? {
            texto: soloMejorMes ? 'Quitar el filtro del mes' : `Ver solo ${MESES_LARGOS[resumen.mejorMes.mes - 1].toLowerCase()} en el panel`,
            hacer: () => setMeses((m) => (m.length === 1 && m[0] === resumen.mejorMes.mes ? [] : [resumen.mejorMes.mes])),
        } : null,
    };

    // Los atajos «Ir a»: solo a los temas en pantalla.
    const atajos = TEMAS.filter((o) => verTema(o.value));
    const irA = (clave) => document.getElementById(`tema-${clave}`)?.scrollIntoView({ behavior: scrollSuave(), block: 'start' });

    // Los filtros puestos, como chips que se quitan de a uno.
    const etiqueta = (opciones, v) => opciones.find((o) => String(o.value) === String(v))?.label ?? String(v);
    const chips = [
        ...(!aniosFondo.esPorDefecto ? [{ k: 'anios', texto: `Años: ${selectedYears.join(', ')}`, quitar: aniosFondo.restablecer }] : []),
        ...temas.map((v) => ({ k: `s-${v}`, texto: etiqueta(TEMAS, v), quitar: () => setTemas((x) => x.filter((y) => y !== v)) })),
        ...indicadores.map((v) => ({ k: `i-${v}`, texto: etiqueta(INDICADORES, v), quitar: () => setIndicadores((x) => x.filter((y) => y !== v)) })),
        ...meses.map((v) => ({ k: `m-${v}`, texto: MESES_LARGOS[v - 1], quitar: () => setMeses((x) => x.filter((y) => y !== v)) })),
        ...tipos.map((v) => ({ k: `t-${v}`, texto: etiqueta(TIPOS_MOVIMIENTO, v), quitar: () => setTipos((x) => x.filter((y) => y !== v)) })),
    ];

    // Refresco automático cada 2 minutos, igual que el Panel Ejecutivo — el dato
    // se refresca de verdad en vez de prometer "en vivo" sobre un fetch único.
    useEffect(() => {
        const id = setInterval(() => fetchAll({ esRefresco: true }), 120000);
        return () => clearInterval(id);
    }, [fetchAll]);

    // Llega con hash cuando "Cambios" activa la vista previa de una sección
    // oculta. React Router no hace el scroll del navegador, y el ancla no existe
    // en el DOM hasta que hay datos que pintar — de ahí la espera.
    useEffect(() => {
        if (!location.hash || loading) return;
        const id = decodeURIComponent(location.hash.slice(1));
        const timer = setTimeout(() => {
            document.getElementById(id)?.scrollIntoView({ behavior: scrollSuave(), block: 'start' });
        }, 300);
        return () => clearTimeout(timer);
    }, [location.hash, loading]);

    if (loading && !stats) {
        return <div className="flex items-center justify-center min-h-[300px] text-gray-400 text-sm">Cargando indicadores financieros…</div>;
    }

    if (error && !stats) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[300px] gap-2">
                <p className="text-sm text-gray-500">{error}</p>
                <p className="text-xs text-gray-400">Verifica que el servidor backend esté actualizado y corriendo.</p>
            </div>
        );
    }

    return (
        <div className="space-y-5 max-w-6xl mx-auto animate-fade-in">
            <style>{`
                @media print {
                    * { overflow: visible !important; max-height: none !important; }
                    .print\\:hidden { display: none !important; }
                    @page { size: A4 landscape; margin: 12mm; }
                }
            `}</style>

            {/* Barra de filtros (pedido del gerente, 12 dic 2026): el filtro de años arriba, antes de las
                tarjetas, con «Limpiar» (vuelve al período por defecto del fondo). El sello de última carga y la
                impresión van como acciones. El título y la descripción los pinta el encabezado del layout
                (utils/paginasInfo.js). */}
            <BarraFiltros
                activos={activos}
                onLimpiar={limpiar}
                nota={NOTA_FILTROS}
                acciones={(
                    <>
                        {ultimaCarga && (
                            <button
                                onClick={() => fetchAll({ esRefresco: true })}
                                disabled={refrescando}
                                title={falloRefresco
                                    ? 'El último intento de actualizar falló. Los datos que ves son los de la hora indicada.'
                                    : 'Actualizar ahora'}
                                className={`print:hidden h-9 text-[11px] font-bold uppercase tracking-wider px-3 rounded-xl flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                                    falloRefresco
                                        ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                            >
                                <RefreshCw className={`h-3 w-3 ${refrescando ? 'animate-spin' : ''}`} />
                                {refrescando
                                    ? 'Actualizando…'
                                    : `${falloRefresco ? 'Sin conexión · datos' : 'Datos'} de las ${ultimaCarga.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`}
                            </button>
                        )}
                        <button
                            onClick={() => window.print()}
                            className="print:hidden inline-flex h-9 items-center gap-2 bg-brand-primary hover:bg-brand-dark text-white text-xs font-bold px-4 rounded-xl transition-colors"
                        >
                            <Printer className="h-4 w-4" /> Descargar / imprimir
                        </button>
                    </>
                )}
            >
                <YearMultiSelect selectedYears={selectedYears} onChange={setSelectedYears} />
                <MultiSelect label="Temas" icon={LayoutGrid} options={TEMAS} selected={temas} onChange={setTemas} />
                <MultiSelect label="Indicadores" icon={BarChart3} options={INDICADORES} selected={indicadores} onChange={setIndicadores} />
                <MultiSelect label="Meses" icon={CalendarDays} options={OPCIONES_MESES} selected={meses} onChange={(v) => setMeses(v.map(Number).sort((a, b) => a - b))} />
                <MultiSelect label="Movimiento" icon={ArrowUpDown} options={TIPOS_MOVIMIENTO} selected={tipos} onChange={setTipos} />
            </BarraFiltros>

            {/* Filtros puestos, para quitarlos de a uno sin abrir cada lista, y atajos a las secciones a la vista. */}
            {(chips.length > 0 || atajos.length > 1) && (
                <div className="flex flex-col gap-2 print:hidden">
                    {chips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-black uppercase tracking-wider text-gray-400">Viendo</span>
                            {chips.map((c) => (
                                <button
                                    key={c.k}
                                    type="button"
                                    onClick={c.quitar}
                                    className="inline-flex items-center gap-1 rounded-full border border-brand-primary/30 bg-brand-primary/10 px-3 py-1 text-xs font-bold text-brand-primary hover:bg-brand-primary/20"
                                    aria-label={`Quitar ${c.texto}`}
                                >
                                    {c.texto} <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                            ))}
                        </div>
                    )}
                    {atajos.length > 1 && (
                        <nav aria-label="Ir a un tema" className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-gray-400">
                                <Compass className="h-3.5 w-3.5" aria-hidden="true" /> Ir a
                            </span>
                            {atajos.map((o) => (
                                <button
                                    key={o.value}
                                    type="button"
                                    onClick={() => irA(o.value)}
                                    className="rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-semibold text-gray-600 hover:border-brand-primary/40 hover:text-brand-primary"
                                >
                                    {o.label}
                                </button>
                            ))}
                        </nav>
                    )}
                </div>
            )}

            {/* Un solo veredicto para toda la página (antes había uno aquí y otro en el Panel ejecutivo). Cada señal
                abre su detalle. Sale de la lectura sin años: no cambia con los filtros. */}
            {indFondo && <VeredictoFondo ind={indFondo} />}

            <FondoHoy stats={statsFondo || stats} exec={execStats} ind={indFondo} />

            <div className="print:hidden"><GlosarioFondo /></div>

            {/* ── Ahorro y movimiento ─────────────────────────────────────────── */}
            {verTema('ahorro') && (
                <Tema id="ahorro" icono={PiggyBank} titulo="Ahorro y movimiento" nota="Sigue los años, los meses y el tipo de movimiento de la barra de filtros.">
                    {/* Tarjetas inteligentes del Panel Principal (13 dic 2026): ahorro del fondo y disciplina del mes. */}
                    <TarjetasAhorro stats={stats} loading={loading} />
                    {/* Resumen del período (13 dic 2026): tarjetas que siguen los años, los meses y el tipo de movimiento.
                        Salen de la misma cuenta que el gráfico «Movimiento mensual» (utils/inteligenciaFiltros.js). */}
                    {serieMovimiento && (
                        <section id="fi-resumen" className="scroll-mt-24 bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5">
                            <SectionHeader
                                icono={Scale}
                                titulo="Resumen del período"
                                subtitulo={`Ahorro que entró y salió del fondo · ${periodoResumen}`}
                                className="mb-4"
                            />
                            {resumen.meses === 0 ? (
                                <p className="py-6 text-center text-sm text-gray-400">No hay movimientos de ahorro con estos filtros.</p>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                                    <TarjetaResumen
                                        icono={TrendingUp}
                                        titulo="Abonos de los socios"
                                        valor={seVe(tipos, 'abonos') ? fmt(resumen.abonos) : '—'}
                                        detalle={!seVe(tipos, 'abonos')
                                            ? 'Los abonos están fuera del filtro «Movimiento».'
                                            : resumen.vsAnterior
                                                ? `${resumen.vsAnterior.diferencia >= 0 ? '▲' : '▼'} ${fmt(Math.abs(resumen.vsAnterior.diferencia))} frente a los mismos meses un año antes (${fmt(resumen.vsAnterior.anterior)})`
                                                : 'Sin los mismos meses un año antes para comparar.'}
                                        activa={soloAbonos}
                                        onClick={() => setDetalle('abonos')}
                                        ayuda="Ver el detalle mes a mes de los abonos"
                                    />
                                    <TarjetaResumen
                                        icono={TrendingDown}
                                        tono="red"
                                        titulo="Retiros y devoluciones"
                                        valor={seVe(tipos, 'retiros') ? fmt(resumen.retiros) : '—'}
                                        detalle={!seVe(tipos, 'retiros')
                                            ? 'Los retiros están fuera del filtro «Movimiento».'
                                            : resumen.mesesConRetiro > 0
                                                ? `En ${resumen.mesesConRetiro} de ${resumen.meses} ${resumen.meses === 1 ? 'mes' : 'meses'}`
                                                : 'Ningún mes con retiros en este período.'}
                                        activa={soloRetiros}
                                        onClick={() => setDetalle('retiros')}
                                        ayuda="Ver el detalle de los meses con retiros"
                                    />
                                    <TarjetaResumen
                                        icono={Scale}
                                        tono="blue"
                                        titulo="Movimiento neto"
                                        valor={fmt(resumen.neto)}
                                        detalle={`${fmt(resumen.promedioNeto)} por mes en promedio · ${resumen.meses} ${resumen.meses === 1 ? 'mes' : 'meses'}${resumen.mesesAdelantados ? ` (${resumen.mesesAdelantados} abonados por adelantado)` : ''}`}
                                        onClick={() => setDetalle('neto')}
                                        ayuda="Ver el movimiento neto mes a mes"
                                    />
                                    <TarjetaResumen
                                        icono={Trophy}
                                        tono="amber"
                                        titulo="Mes con más abonos"
                                        valor={resumen.mejorMes ? resumen.mejorMes.label : '—'}
                                        detalle={resumen.mejorMes ? `${fmt(resumen.mejorMes.abonos)} abonados` : 'Sin abonos en este período.'}
                                        activa={soloMejorMes}
                                        onClick={resumen.mejorMes ? () => setDetalle('mejorMes') : undefined}
                                        ayuda="Ver los meses con más abonos"
                                    />
                                </div>
                            )}
                        </section>
                    )}

                    {/* Trasladado desde Evolución de Ahorros: aquí siempre a nivel de todo
                        el fondo (esta página no tiene selector de socio). Ocultable desde
                        el menú "Cambios" — el comité lo consideró redundante frente al
                        resto del análisis de esta página. */}
                    {movimientoVisible && serieMovimiento && (
                        <div id="inteligencia.movimientoMensual">
                            <span id="fi-movimiento" className="block scroll-mt-24" aria-hidden="true" />
                            <MovimientoMensualChart
                                serie={filasMovimiento}
                                subtitulo="Todo el fondo · sigue los años, los meses y el tipo de movimiento de la barra de filtros ($ COP)"
                                onMesClick={tocarMes}
                                tipos={tipos}
                                onTipoClick={tocarTipo}
                            />
                        </div>
                    )}
                </Tema>
            )}

            {detalle && verTema('ahorro') && resumen.meses > 0 && (
                <DetalleResumenModal
                    clave={detalle}
                    filas={filasMovimiento}
                    serieCompleta={serieMovimiento?.serie}
                    tipos={tipos}
                    periodo={`Ahorro de todo el fondo · ${periodoResumen}`}
                    accion={accionDetalle[detalle]}
                    onClose={() => setDetalle(null)}
                />
            )}

            {/* ── Crédito y cartera ───────────────────────────────────────────── */}
            {verTema('credito') && (
                <Tema id="credito" icono={HandCoins} titulo="Crédito y cartera" nota="Lo prestado y sus intereses siguen el filtro de años. Lo que es foto de hoy lo dice en su tarjeta.">
                    <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5">
                        <CreditoFondo exec={execStats} stats={stats} selectedYears={selectedYears} loading={loading} />
                    </section>
                    {/* Sin onSociosMoraClick: el detalle nominal de los socios en mora es solo del admin. */}
                    {riesgoVisible && (
                        <div id="inteligencia.indicadoresRiesgo" className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
                            <span id="fi-riesgo" className="block scroll-mt-24" aria-hidden="true" />
                            <RiskReturnIndicators stats={stats} loading={loading} className="px-6 pt-5 pb-6" />
                        </div>
                    )}
                </Tema>
            )}

            {/* ── Rentabilidad · Cómo va el año · Diagnóstico ─────────────────────
                El mismo FinancialChart del Panel Principal, una vez por tema con solo sus bloques. Sin onEditMeta:
                editar la meta es una acción del admin en el Panel Principal; esta página es de solo lectura. */}
            {TEMAS_DEL_GRAFICO.filter((t) => verTema(t.id)).map((t) => (
                <Tema key={t.id} id={t.id} icono={t.icono} titulo={t.titulo} nota={t.nota}>
                    {t.id === 'rentabilidad' && (
                        // La gráfica de ganancias año a año se movió a Mi Panel (13 dic 2026): muestra solo lo de cada socio.
                        <>
                            <TarjetasRentabilidad stats={stats} exec={execStats} ind={indFondo} selectedYears={selectedYears} loading={loading} />
                            {/* Lo retenido del reparto, una tarjeta por destino (13 dic 2026). */}
                            <TarjetasRetenido />
                        </>
                    )}
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
                        <FinancialChart
                            stats={stats}
                            execStats={execStats}
                            yearCmp={yearCmp}
                            yearCmpError={yearCmpError}
                            selectedYears={selectedYears}
                            secciones={SECCIONES_POR_TEMA[t.id]}
                            ind={indFondo}
                            indicadores={indicadores}
                            unificado
                        />
                    </div>
                    {t.id === 'diagnostico' && (
                        <>
                            {esJunta && <AccionesPendientes pending={pending} isAdmin={isAdmin} />}
                            <CentroDeAlertas exec={execStats} />
                        </>
                    )}
                </Tema>
            ))}
        </div>
    );
};

export default FinancialIntelligencePage;
