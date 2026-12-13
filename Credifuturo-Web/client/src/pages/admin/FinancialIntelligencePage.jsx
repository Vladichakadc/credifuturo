import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../../config/api';
import {
    Activity, Printer, RefreshCw, LayoutGrid, BarChart3, CalendarDays, ArrowUpDown,
    TrendingUp, TrendingDown, Scale, Trophy, X, Compass,
} from 'lucide-react';
import SectionHeader from '../../components/ui/SectionHeader';
import FinancialChart from '../../components/admin/FinancialChart';
import RiskReturnIndicators from '../../components/admin/RiskReturnIndicators';
import { useVisibilidad } from '../../context/VisibilidadContext';
import YearMultiSelect from '../../components/admin/YearMultiSelect';
import { useAniosSeleccionados } from '../../utils/useAniosFondo';
import MovimientoMensualChart from '../../components/admin/MovimientoMensualChart';
import BarraFiltros from '../../components/ui/BarraFiltros';
import MultiSelect from '../../components/ui/MultiSelect';
import { buildSerieMensual, fmt } from '../../utils/savingsSeries';
import {
    SECCIONES, INDICADORES, OPCIONES_MESES, TIPOS_MOVIMIENTO, MESES_LARGOS,
    seVe, filtrarMovimiento, resumenMovimiento, contarFiltrosPanel,
} from '../../utils/inteligenciaFiltros';

/**
 * Página dedicada del "Panel de Inteligencia Financiera & Actividad" — el
 * comparador interanual, el diagnóstico financiero y los indicadores de riesgo
 * y rendimiento que antes solo vivían dentro del Panel Principal.
 *
 * Existe porque el Panel Principal ("Nuestro Fondo") mezcla esta lectura de
 * fondo con otras dos cosas: las StatCard operativas por área y las acciones
 * de administración (guardar cambios, informe en PDF, modales de mora). El
 * Panel Ejecutivo, por su parte, es donde la Junta y los socios ya deciden —
 * añadirle este análisis lo habría saturado sin necesidad, cuando ya tiene su
 * propio comparador y su propio veredicto. Este menú es el tercer lugar: solo
 * el análisis, sin nada alrededor.
 *
 * Reutiliza el mismo componente `FinancialChart` que pinta el Panel Principal
 * (extraído de DashboardHome.jsx a components/admin/FinancialChart.jsx) para
 * que esta página nunca pueda mostrar una cifra distinta de la que ya conoce
 * un socio que entra por "Nuestro Fondo".
 */

// Qué mueve cada filtro (GET /admin/dashboard-stats aplica `years` a las cuotas, los desembolsos y el recaudo;
// el resto lo calcula sobre todo el fondo). Se dice en la barra para que nadie lea una cifra fija como si
// hubiera seguido el filtro.
const NOTA_FILTROS = 'Años: cambia la cartera, los préstamos y el recaudo (Capital Total, Liquidez, cartera al día), el Resumen '
    + 'del período y el Movimiento mensual. Meses y Movimiento: cambian el Resumen del período y el Movimiento mensual. '
    + 'Secciones e Indicadores solo eligen qué se ve. No cambian con ningún filtro (se calculan sobre todo el fondo o el año '
    + 'en curso): la Ganancia del año, el patrimonio, la mora vencida, los socios en mora y «Resultados del año».';

// Una tarjeta del «Resumen del período». Clicable cuando `onClick` existe: así la tarjeta también es un filtro.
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
            aria-pressed={onClick ? activa : undefined}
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
                    {activa ? 'Toca para quitar el filtro' : 'Toca para filtrar'}
                </p>
            )}
        </Comp>
    );
};

const alternar = (lista, valor) => (lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor]);

const FinancialIntelligencePage = () => {
    const location = useLocation();
    // Ocultable desde el menú "Cambios". Al apagarse, `slotRiesgo` va en `null` y
    // FinancialChart vuelve a pintar su KPI "Mora Cartera" (seis columnas otra
    // vez): la página cae exactamente al aspecto que tenía antes de subir estas
    // tarjetas, en vez de quedarse sin ninguna señal de mora.
    const { esVisible } = useVisibilidad();
    const riesgoVisible = esVisible('inteligencia.indicadoresRiesgo');

    // Por defecto: del año en curso al último año con cuotas por cobrar (hoy 2028), leído de los datos.
    const [selectedYears, setSelectedYears, aniosFondo] = useAniosSeleccionados();
    const [stats, setStats] = useState(null);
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
    const [secciones, setSecciones] = useState([]);
    const [indicadores, setIndicadores] = useState([]);
    const [meses, setMeses] = useState([]);
    const [tipos, setTipos] = useState([]);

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
        setLoading(false);
        setRefrescando(false);
    }, [selectedYears]);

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

    // Las secciones que «Cambios» apagó no se ofrecen en el filtro: elegirlas no mostraría nada.
    const movimientoVisible = esVisible('inteligencia.movimientoMensual');
    const opcionesSecciones = useMemo(() => SECCIONES.filter((o) => (
        (o.value !== 'riesgo' || riesgoVisible) && (o.value !== 'movimiento' || movimientoVisible)
    )), [riesgoVisible, movimientoVisible]);
    const ver = (clave) => seVe(secciones, clave);

    const activos = contarFiltrosPanel({ aniosPorDefecto: aniosFondo.esPorDefecto, secciones, indicadores, meses, tipos });
    const limpiar = () => {
        aniosFondo.restablecer();
        setSecciones([]);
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

    // Los atajos «Ir a»: solo a lo que está en pantalla.
    const atajos = opcionesSecciones.filter((o) => ver(o.value));
    const irA = (clave) => document.getElementById(`fi-${clave}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

    // Los filtros puestos, como chips que se quitan de a uno.
    const etiqueta = (opciones, v) => opciones.find((o) => String(o.value) === String(v))?.label ?? String(v);
    const chips = [
        ...(!aniosFondo.esPorDefecto ? [{ k: 'anios', texto: `Años: ${selectedYears.join(', ')}`, quitar: aniosFondo.restablecer }] : []),
        ...secciones.map((v) => ({ k: `s-${v}`, texto: etiqueta(SECCIONES, v), quitar: () => setSecciones((x) => x.filter((y) => y !== v)) })),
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
            document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
                <MultiSelect label="Secciones" icon={LayoutGrid} options={opcionesSecciones} selected={secciones} onChange={setSecciones} singularTodos="Todas" />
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
                        <nav aria-label="Ir a una sección" className="flex flex-wrap items-center gap-2">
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

            {/* Resumen del período (13 dic 2026): tarjetas que siguen los años, los meses y el tipo de movimiento.
                Salen de la misma cuenta que el gráfico «Movimiento mensual» (utils/inteligenciaFiltros.js). */}
            {ver('resumen') && serieMovimiento && (
                <section id="fi-resumen" className="scroll-mt-24 bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5">
                    <SectionHeader
                        icono={Scale}
                        titulo="Resumen del período"
                        subtitulo={`Ahorro que entró y salió del fondo · ${selectedYears.join(', ')}${meses.length ? ` · ${meses.map((m) => MESES_LARGOS[m - 1]).join(', ')}` : ' · todos los meses'}`}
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
                                activa={tipos.length === 1 && tipos[0] === 'abonos'}
                                onClick={() => soloTipo('abonos')}
                                ayuda="Ver solo los abonos"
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
                                activa={tipos.length === 1 && tipos[0] === 'retiros'}
                                onClick={() => soloTipo('retiros')}
                                ayuda="Ver solo los retiros y devoluciones"
                            />
                            <TarjetaResumen
                                icono={Scale}
                                tono="blue"
                                titulo="Movimiento neto"
                                valor={fmt(resumen.neto)}
                                detalle={`${fmt(resumen.promedioNeto)} por mes en promedio · ${resumen.meses} ${resumen.meses === 1 ? 'mes' : 'meses'}${resumen.mesesAdelantados ? ` (${resumen.mesesAdelantados} abonados por adelantado)` : ''}`}
                            />
                            <TarjetaResumen
                                icono={Trophy}
                                tono="amber"
                                titulo="Mes con más abonos"
                                valor={resumen.mejorMes ? resumen.mejorMes.label : '—'}
                                detalle={resumen.mejorMes ? `${fmt(resumen.mejorMes.abonos)} abonados` : 'Sin abonos en este período.'}
                                activa={!!resumen.mejorMes && meses.length === 1 && meses[0] === resumen.mejorMes.mes}
                                onClick={resumen.mejorMes ? () => setMeses((m) => (m.length === 1 && m[0] === resumen.mejorMes.mes ? [] : [resumen.mejorMes.mes])) : undefined}
                                ayuda="Ver solo ese mes"
                            />
                        </div>
                    )}
                </section>
            )}

            {/* Mismo lenguaje que las secciones que contiene (comparador interanual,
                resultados del año): contenedor blanco con borde y el encabezado
                compartido. Antes abría con una barra gris y el título en verde,
                un tercer formato dentro de la misma pantalla. */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
                <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-gray-100">
                    <SectionHeader
                        icono={Activity}
                        titulo="Panel de Inteligencia Financiera & Actividad"
                        subtitulo="Estado del fondo, comparativo interanual y diagnóstico"
                    />
                </div>
                <div>
                    {/* Sin onEditMeta: editar la meta anual es una acción administrativa
                        que ya vive en el Panel Principal del admin — esta página es de
                        solo lectura para cualquier rol que la visite. */}
                    <FinancialChart
                        stats={stats}
                        execStats={execStats}
                        yearCmp={yearCmp}
                        yearCmpError={yearCmpError}
                        selectedYears={selectedYears}
                        secciones={secciones}
                        indicadores={indicadores}
                        /* Las tarjetas de riesgo suben aquí, pegadas al veredicto
                           ejecutivo que encabeza el panel: son el detalle que explica
                           esa franja. Antes cerraban la página, después del
                           diagnóstico, donde casi nadie llegaba a leerlas.
                           Sin onSociosMoraClick: el detalle nominal (nombre + cédula
                           de cada socio en mora) es exclusivo del admin, y esta
                           página es de solo lectura para cualquier rol. Sin el
                           callback la tarjeta no se pinta clicable — nunca promete
                           un detalle que no puede abrir. */
                        slotRiesgo={riesgoVisible && ver('riesgo') ? (
                            <div id="inteligencia.indicadoresRiesgo">
                                <span id="fi-riesgo" className="block scroll-mt-24" aria-hidden="true" />
                                <RiskReturnIndicators
                                    stats={stats}
                                    loading={loading}
                                    className="px-6 pt-5 pb-6 bg-gray-50/70 border-b border-gray-100"
                                />
                            </div>
                        ) : null}
                    />
                </div>
            </div>

            {/* Trasladado desde Evolución de Ahorros: aquí siempre a nivel de todo
                el fondo (esta página no tiene selector de socio). Ocultable desde
                el menú "Cambios" — el comité lo consideró redundante frente al
                resto del análisis de esta página. */}
            {movimientoVisible && ver('movimiento') && serieMovimiento && (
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
        </div>
    );
};

export default FinancialIntelligencePage;
