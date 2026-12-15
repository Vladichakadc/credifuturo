import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Loader2, RefreshCw, Coins, Users, TrendingUp,
    Info, AlertTriangle, ArrowRight, CalendarDays,
} from 'lucide-react';
import MenuVistas from '../../components/reparto/MenuVistas';
import { vistasDelReparto, vistaValida, cambiosSinGuardar, idPanel, idPestana } from '../../utils/repartoVistas';
import api from '../../config/api';
import BarraFiltros, { contarFiltros, CampoBusqueda, FiltroSelect } from '../../components/ui/BarraFiltros';
import { computeFundProjection } from '../../utils/fundProjection';
import { construirReparto } from '../../utils/reparto';
import PesoPorMes from '../../components/reparto/PesoPorMes';
import GraficoReparto from '../../components/reparto/GraficoReparto';
import PanelJunta from '../../components/reparto/PanelJunta';
import Retencion from '../../components/reparto/Retencion';
import RetenidoCard from '../../components/reparto/RetenidoCard';
import DescuentoSocio from '../../components/reparto/DescuentoSocio';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { indicadoresCabecera, pctCo } from '../../utils/repartoIndicadores';
import { computeFondoIndicadores } from '../../utils/fondoIndicadores';
import { tarjetasDelFondo } from '../../utils/repartoFondo';
import TarjetasFondo from '../../components/reparto/TarjetasFondo';
import TablaPesos, { PesoEfectivo } from '../../components/reparto/TablaPesos';
import ComoSeCalcula from '../../components/reparto/ComoSeCalcula';
import LecturaReparto from '../../components/reparto/LecturaReparto';
import MiReparto from '../../components/reparto/MiReparto';
import { useMiReparto } from '../../utils/useMiReparto';

const MESES_LARGO = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const enLetras = (iso) => {
    if (!iso) return '';
    const [a, m, d] = String(iso).split('-');
    return `${Number(d)} de ${MESES_LARGO[Number(m)] || ''} de ${a}`;
};

const Tarjeta = ({ children, className = '' }) =>
    <div className={`bg-white rounded-2xl border border-gray-200 shadow-sm ${className}`}>{children}</div>;

/**
 * Reparto de Utilidades — lo que antes era el "Ranking de Ahorro".
 *
 * El cambio de nombre no es cosmético. Un ranking ordena personas y declara un
 * primero; lo que esta pantalla hace es dividir la ganancia del fondo en
 * proporción al capital que cada socio puso a trabajar y a los meses que estuvo.
 * El podio que había antes contaba la historia equivocada y, de paso, publicaba
 * en un pedestal cuánto dinero tiene cada persona en un fondo donde todos se
 * conocen.
 *
 * ── DOS VISTAS, NO UNA QUE SE ADAPTA ────────────────────────────────────────
 *
 * El gerente de este fondo es TAMBIÉN socio y miembro de la Junta. Una sola
 * pantalla que mostrara a la vez "lo que me toca a mí" y "los parámetros con los
 * que reparto a todos" obliga a cambiar de sombrero en mitad de la lectura, y
 * eso se presta a confundir una cifra personal con una decisión de gobierno.
 * Así que son dos:
 *
 *   · vista="socio"  — lo mío: mi parte, el peso de cada mes de mi ahorro, el
 *                      simulador. Más la tabla del reparto, para poder verificar
 *                      que el mío encaja en el de todos.
 *   · vista="admin"  — el gobierno del reparto: la tabla completa, los
 *                      parámetros, la calidad de los datos y las anomalías. Sin
 *                      "Tu parte" ni simulador, aunque quien mire sea socio.
 *
 * La Junta que NO es admin (subgerente y tesorera) no tiene ruta de admin, así
 * que su panel de parámetros aparece en la vista de socio. Cada persona tiene un
 * único sitio para cada tarea, que es justo lo contrario de tenerlo todo dos veces.
 */
export default function RepartoUtilidadesPage({ vista = 'socio' }) {
    const esVistaAdmin = vista === 'admin';
    const [datos, setDatos] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [refrescando, setRefrescando] = useState(false);
    const [anio, setAnio] = useState(null);
    // El año con que abre la pantalla (el que elige el servidor): «Limpiar» vuelve a él.
    const [anioPorDefecto, setAnioPorDefecto] = useState(null);
    const [ganancia, setGanancia] = useState({ monto: 0, origen: '' });
    const [guardado, setGuardado] = useState({ factorPermanencia: 1 });
    // Sube cada vez que el panel registra una retención, para que la tarjeta
    // «Total retenido» vuelva a leer la tabla sin recargar la página.
    const [retencionesVersion, setRetencionesVersion] = useState(0);
    // La retención y los descuentos se editan en vivo y se guardan aparte: la
    // Junta simula cuanto quiera, y el gerente es quien los deja escritos.
    const [retencion, setRetencion] = useState({ tipo: 'porcentaje', valor: 0, destino: '' });
    const [descuentos, setDescuentos] = useState({});
    const [busqueda, setBusqueda] = useState('');
    const [expandido, setExpandido] = useState(null);
    const [error, setError] = useState(null);
    // Lo que el Panel de Administración ya lee (dashboard-stats, executive-stats
    // y year-comparison), guardado para las tarjetas «Cómo va el año del fondo»
    // de la vista de administración. Solo esa vista pide year-comparison.
    const [fondo, setFondo] = useState(null);
    // Lo del propio socio (vista de socio de la Junta). Sigue el filtro Año de esta pantalla.
    const mio = useMiReparto({ anio, activo: !esVistaAdmin && anio != null });
    // ── La vista del menú (pedido de Vladi, 15 dic 2026) ──
    // Va en la dirección (?vista=…) para que recargar o compartir el enlace abra la misma vista. Las vistas ya
    // abiertas siguen montadas, solo ocultas: así no se pierde nada de lo que se esté simulando en ellas (el premio
    // por permanencia del panel, una fila abierta de la tabla) al pasar de un botón a otro.
    const [searchParams, setSearchParams] = useSearchParams();
    const vistaPedida = searchParams.get('vista');
    const [abiertas, setAbiertas] = useState(() => new Set(vistaPedida ? [vistaPedida] : []));

    const cargar = useCallback(async (anioPedido, manual = false) => {
        manual ? setRefrescando(true) : setCargando(true);
        setError(null);
        try {
            const [rep, stats, exec, yearCmp] = await Promise.allSettled([
                api.get('/admin/savings/ranking', { params: anioPedido ? { anio: anioPedido } : {} }),
                api.get('/admin/dashboard-stats'),
                api.get('/admin/executive-stats'),
                esVistaAdmin ? api.get('/admin/year-comparison') : Promise.resolve(null),
            ]);

            if (rep.status !== 'fulfilled' || !rep.value.data?.ok) {
                throw new Error(rep.reason?.response?.data?.error || 'No se pudo cargar el reparto.');
            }
            const d = rep.value.data;
            setDatos(d);
            setAnio(d.periodo.anio);
            if (!anioPedido) setAnioPorDefecto(d.periodo.anio);
            setGuardado(d.parametros);
            setRetencion(d.parametros.retencion || { tipo: 'porcentaje', valor: 0, destino: '' });
            setDescuentos(d.parametros.descuentos || {});

            // ── La ganancia que se reparte ──────────────────────────────────
            // Siempre la "Ganancia total del fondo" del Panel de Administración,
            // tomada en vivo de la MISMA fuente única que ese panel
            // (utils/fundProjection.js, gananciaRealYtd). No se lee ningún valor
            // guardado: el fondo sigue generando ganancia día a día, y una cifra
            // congelada en AppSettings queda desactualizada y reparte de menos.
            // Dos pantallas mostrando ganancias distintas del mismo fondo es el
            // problema que ese módulo existe para evitar.
            let monto = 0, origen = '', gananciaCompleta = false;
            if (stats.status === 'fulfilled') {
                const s = stats.value.data;
                const proy = computeFundProjection({
                    exec: exec.status === 'fulfilled' ? exec.value.data : null,
                    stats: s,
                    anioActual: d.periodo.anio,
                });
                if (proy?.gananciaRealYtd != null) {
                    monto = Math.round(proy.gananciaRealYtd);
                    gananciaCompleta = exec.status === 'fulfilled';
                    origen = `Intereses cobrados + rendimiento de la cuenta NU + recargos por mora, tomados del Panel de Administración.`;
                } else {
                    monto = Math.round((s.totalInteresesPagados || 0) + (s.rentabilidadCajaNU || 0) + (s.totalPenaltyValue || 0));
                    origen = 'Suma de las tres fuentes de ingreso. El Panel Ejecutivo no cargó, así que esta es una aproximación.';
                }
            }
            // La ganancia que expone el panel es SIEMPRE la del año en curso: sus
            // tres fuentes se acotan al calendario vigente. Presentarla como la de
            // un año cerrado sería repartir la ganancia de un año sobre el capital
            // de otro, así que se dice en vez de disimularse.
            if (!d.periodo.esAnioActual) {
                origen = `⚠ Esta cifra es la ganancia del año en curso, no la de ${d.periodo.anio}. El Panel de Administración solo calcula la del año vigente; verifíquela antes de repartir un año cerrado.`;
            }
            setGanancia({ monto, origen });

            // ── Registro de lo retenido al día, sin oprimir nada (pedido de Vladi, 13 dic 2026) ──
            // Las tarjetas por destino (Nuestro Fondo, panel principal) y «Disponible total» leen lo
            // retenido del registro (RetencionesReparto). Antes solo se ponía al día al oprimir
            // «Guardar reparto»; si la ganancia cambiaba después (p. ej. al editar el rendimiento NU),
            // se quedaban con la cifra vieja. Ahora, cada vez que el gerente abre o refresca esta
            // pantalla en el año en curso, se registra con la ganancia de hoy.
            // Solo toca el REGISTRO de lo retenido: el servidor calcula el monto con la regla ya
            // guardada (lo que se esté editando sin guardar no cuenta) y no crea fila si nada cambió.
            // Nunca abona a los ahorros: eso sigue siendo solo del botón «Repartir».
            const esGerente = (JSON.parse(localStorage.getItem('user') || '{}')).role === 'admin';
            if (esGerente && d.puedeVerTodo && d.periodo.esAnioActual && gananciaCompleta && monto > 0) {
                api.post('/admin/reparto/retenciones', { anio: d.periodo.anio, monto })
                    .then((r) => { if (r.data?.creada) setRetencionesVersion((v) => v + 1); })
                    .catch(() => { /* Si falla, la tarjeta muestra igual las cifras de hoy y el registro anterior. */ });
            }
            setFondo(stats.status === 'fulfilled' ? {
                stats: stats.value.data,
                exec: exec.status === 'fulfilled' ? exec.value.data : null,
                yearCmp: yearCmp.status === 'fulfilled' ? yearCmp.value?.data ?? null : null,
            } : null);
        } catch (err) {
            setError(err.message || 'No se pudo cargar el reparto.');
        } finally {
            setCargando(false);
            setRefrescando(false);
        }
    }, [esVistaAdmin]);

    useEffect(() => { cargar(null, false); }, [cargar]);

    const reparto = useMemo(() => {
        if (!datos) return null;
        return construirReparto(datos.socios, {
            factorPermanencia: guardado.factorPermanencia,
            monto: ganancia.monto,
            retencion,
            descuentos,
        });
    }, [datos, guardado, ganancia.monto, retencion, descuentos]);


    // Las tres cifras de la cabecera (utils/repartoIndicadores.js). La
    // rentabilidad es lo que rindió el capital que de verdad trabajó: la cifra
    // con la que abre el extracto de cualquier fondo, y la MISMA que el "Retorno
    // del Capital" del Panel de Administración (ganancia de fundProjection entre
    // el capital ponderado de services/reparto.js). El promedio por socio se mide
    // contra lo que de verdad se reparte, igual que la línea del gráfico.
    const cabFondo = useMemo(() => indicadoresCabecera(reparto), [reparto]);
    // Las tres tarjetas del año del fondo (solo vista de administración). Las
    // cifras son las de computeFondoIndicadores, la misma fuente del Panel
    // Principal y el Ejecutivo; repartoFondo.js solo las ordena para pintar.
    const tarjetasFondo = useMemo(() => {
        if (!esVistaAdmin || !fondo || !reparto) return null;
        const ind = computeFondoIndicadores({ stats: fondo.stats, execStats: fondo.exec, yearCmp: fondo.yearCmp });
        return tarjetasDelFondo({ ind, stats: fondo.stats });
    }, [esVistaAdmin, fondo, reparto]);

    // Ya vienen de mayor a menor desde construirReparto; la búsqueda no altera el orden.
    const listado = useMemo(() => {
        if (!reparto) return [];
        return busqueda
            ? reparto.filas.filter(f => f.fullName.toLowerCase().includes(busqueda.toLowerCase()))
            : reparto.filas;
    }, [reparto, busqueda]);

    // Con una búsqueda, las tres cifras de la cabecera pasan a ser las de los socios que deja ver la tabla
    // (pedido del gerente, 12 dic 2026: las tarjetas siguen todos los filtros). Las definiciones no cambian,
    // sólo las filas: su parte de la ganancia del fondo (participación × ganancia), lo que les llega tras
    // retención y descuentos, y su capital ponderado. Sin búsqueda son las del fondo, como siempre.
    const hayBusqueda = busqueda.trim() !== '';
    const cab = useMemo(() => {
        if (!reparto || !hayBusqueda) return cabFondo;
        const participacion = listado.reduce((acc, f) => acc + (Number(f.participacion) || 0), 0);
        const ganancia = Math.round(participacion * (Number(reparto.ganancia) || 0));
        const repartido = listado.reduce((acc, f) => acc + (Number(f.utilidad) || 0), 0);
        return indicadoresCabecera({
            filas: listado,
            ganancia,
            totalRepartido: repartido,
            totalRetenido: Math.max(0, ganancia - repartido),
            totalCapitalPonderado: listado.reduce((acc, f) => acc + (Number(f.capitalPonderado) || 0), 0),
        });
    }, [reparto, hayBusqueda, listado, cabFondo]);

    const cambiarAnio = (a) => { setAnio(a); cargar(a, true); };
    const anioActivo = anio != null && anioPorDefecto != null && anio !== anioPorDefecto;
    const filtrosActivos = contarFiltros(busqueda, anioActivo);
    const limpiar = () => {
        setBusqueda('');
        setExpandido(null);
        if (anioActivo) cambiarAnio(anioPorDefecto);
    };

    if (cargando) {
        return <div className="min-h-[60vh] flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-brand-primary" /></div>;
    }

    if (error || !datos || !reparto) {
        return (
            <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-center p-6">
                <AlertTriangle className="h-10 w-10 text-amber-400" />
                <p className="font-bold text-gray-700">{error || 'No hay datos de reparto.'}</p>
                <button onClick={() => cargar(anio, true)} className="text-sm font-bold text-brand-primary hover:underline">Reintentar</button>
            </div>
        );
    }

    const { periodo, puedeVerTodo } = datos;
    const esAdmin = (JSON.parse(localStorage.getItem('user') || '{}')).role === 'admin';
    // El gerente gobierna el reparto desde su propia ruta; la Junta que no es
    // admin no tiene otra, así que su panel vive aquí. Pintarlo en los dos sitios
    // para la misma persona es exactamente la duplicación que esta separación
    // existe para quitar.
    const mostrarPanelJunta = esVistaAdmin ? puedeVerTodo : (puedeVerTodo && !esAdmin);

    // Qué botones tiene esta pantalla y cuál está abierto (utils/repartoVistas.js). Una ?vista= que no existe aquí
    // (p. ej. «lectura» en la vista personal) abre la primera.
    const vistas = vistasDelReparto({ esVistaAdmin, mostrarPanelJunta });
    const activa = vistaValida(vistaPedida, vistas);
    const cambiarVista = (id) => {
        if (id === activa) return;
        setAbiertas((prev) => new Set(prev).add(activa).add(id));
        setSearchParams((prev) => {
            const sig = new URLSearchParams(prev);
            sig.set('vista', id);
            return sig;
        }, { replace: true });
    };
    // Una vista se dibuja si está abierta o si ya se abrió antes (queda montada y oculta).
    const montada = (id) => id === activa || abiertas.has(id);
    // La retención y los descuentos se editan en dos vistas y se guardan en «Decisiones de la Junta»: el botón lo
    // avisa, y fuera de esa vista una franja recuerda que lo simulado no está guardado.
    const sinGuardar = mostrarPanelJunta && cambiosSinGuardar({ retencion, descuentos, guardado });
    const panel = (id, contenido) => montada(id) && (
        <section key={id} role="tabpanel" id={idPanel(id)} aria-labelledby={idPestana(id)} hidden={id !== activa}
            className="space-y-5">
            {contenido}
        </section>
    );

    return (
        <div className="max-w-6xl mx-auto space-y-5 pb-10">

            {/* ── Filtros ─────────────────────────────────────────────────────
                Arriba de todo (pedido del gerente, 12 dic 2026): el año manda sobre toda la pantalla
                (se vuelve a pedir al servidor) y la búsqueda sobre la tabla y las tres cifras de la
                cabecera. «Limpiar» vuelve al año con que abrió la pantalla y borra la búsqueda. */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiar}
                nota={hayBusqueda ? `${listado.length} de ${reparto.filas.length} socios` : null}
                acciones={(
                    <button onClick={() => cargar(anio, true)} disabled={refrescando} title="Actualizar"
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-500 transition-colors hover:bg-gray-50 hover:text-brand-primary disabled:opacity-50">
                        <RefreshCw className={`h-4 w-4 ${refrescando ? 'animate-spin' : ''}`} /> Actualizar
                    </button>
                )}
            >
                <FiltroSelect
                    label="Año"
                    icon={CalendarDays}
                    value={anioActivo ? String(anio) : ''}
                    onChange={(v) => cambiarAnio(v ? Number(v) : anioPorDefecto)}
                    todos={anioPorDefecto != null ? String(anioPorDefecto) : '—'}
                    options={datos.anios.filter(a => a !== anioPorDefecto).map(a => ({ value: String(a), label: String(a) }))}
                />
                <CampoBusqueda value={busqueda} onChange={setBusqueda} placeholder="Buscar socio…" label="Buscar socio" />
            </BarraFiltros>

            {/* ── Encabezado ───────────────────────────────────────────────── */}
            <Tarjeta className="overflow-hidden">
                <div className="bg-gradient-to-br from-brand-dark via-brand-primary to-brand-dark text-white px-6 py-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        {/* Sin título: la cabecera de la ruta (paginasInfo.js) ya lo pinta
                            justo encima, y repetirlo deja el mismo texto dos veces. */}
                        <div>
                            <p className="text-sm font-bold text-white/90">
                                {esVistaAdmin ? 'Vista de administración' : 'Tu reparto'}
                            </p>
                            {/* El gerente de este fondo también es socio. El enlace deja
                                explícito con qué sombrero está mirando y le permite
                                cambiarlo sin buscar en el menú. */}
                            {esAdmin && (
                                <a href={esVistaAdmin ? '/dashboard/ranking-ahorro' : '/admin/savings/ranking'}
                                    className="inline-flex items-center gap-1 text-[11px] text-white/60 hover:text-brand-gold transition-colors mt-0.5">
                                    {esVistaAdmin ? 'Estás viendo el reparto como administrador · ver lo tuyo como socio' : 'Estás viendo lo tuyo como socio · ir a la vista de administración'}
                                    <ArrowRight className="h-3 w-3" />
                                </a>
                            )}
                        </div>
                    </div>

                    {/* Tres cifras, no cuatro, y ninguna repetida más abajo: lo que
                        el fondo ganó, lo que eso rindió sobre el capital que
                        trabajó, y entre cuántos se divide. El capital ponderado
                        salió de aquí porque ya es el denominador de la
                        rentabilidad, y la fecha de corte la dice el aviso de
                        abajo — repetirla era decir dos veces lo mismo.

                        Cada tarjeta lleva la cifra corta en grande y la exacta
                        debajo: en la pantalla con la que se gobierna el reparto,
                        «$12,3M» sirve para leer de un vistazo pero no para
                        copiar en un acta. Cuando hay retención o descuentos, el
                        pie dice también lo que de verdad llega a los socios, sin
                        cambiar la cifra grande. */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
                        {[
                            {
                                icono: Coins, etiqueta: hayBusqueda ? 'Su parte de la ganancia' : 'Ganancia del fondo', valor: fmtCorto(cab.ganancia),
                                ayuda: 'Intereses cobrados + rendimiento de la cuenta NU + recargos por mora, tal como los muestra el Panel de Administración.',
                                pies: [
                                    // La ganancia del panel es siempre la del año en curso;
                                    // decir «en 2025» sobre ella sería repartir un año con la
                                    // ganancia de otro sin avisarlo.
                                    periodo.esAnioActual === false
                                        ? { texto: `⚠ es la del año en curso, no la de ${periodo.anio}`, aviso: true }
                                        : { texto: `${fmt(cab.ganancia)} ${periodo.cerrado ? `en ${periodo.anio}` : `en ${periodo.anio} hasta hoy`}` },
                                    hayBusqueda ? { texto: `de ${fmt(cabFondo.ganancia)} de todo el fondo` } : null,
                                    cab.retenido > 0 ? { texto: `se reparten ${fmt(cab.repartido)}` } : null,
                                ],
                            },
                            {
                                icono: TrendingUp, etiqueta: hayBusqueda ? 'Les rindió' : 'Rindió el fondo', valor: pctCo(cab.rentabilidad),
                                ayuda: 'Ganancia del fondo dividida entre el capital ponderado: lo que rindió cada peso por los días que estuvo trabajando.',
                                pies: [
                                    { texto: cab.rentabilidad == null ? 'todavía no hay capital que haya trabajado' : hayBusqueda ? 'sobre su capital que trabajó' : 'sobre el capital que trabajó' },
                                    cab.retenido > 0 && cab.rentabilidadSocios != null
                                        ? { texto: `a los socios les llega ${pctCo(cab.rentabilidadSocios)}` } : null,
                                ],
                            },
                            {
                                icono: Users, etiqueta: hayBusqueda ? 'Socios buscados que reciben' : 'Se reparte entre',
                                valor: `${cab.receptores} ${cab.receptores === 1 ? 'socio' : 'socios'}`,
                                ayuda: 'Socios que reciben algo en este reparto. El promedio es lo repartido entre ellos, la misma línea de promedio del gráfico.',
                                pies: [
                                    { texto: `promedio ${fmt(cab.promedio)} por socio` },
                                    cab.sinParte > 0
                                        ? { texto: `${cab.sinParte} más ${cab.sinParte === 1 ? 'queda' : 'quedan'} en cero por descuento`, aviso: true } : null,
                                ],
                            },
                        ].map(k => (
                            <div key={k.etiqueta} title={k.ayuda} className="bg-white/10 rounded-xl px-3 py-2.5 border border-white/10">
                                <div className="flex items-center gap-1.5 text-white/70">
                                    <k.icono className="h-3.5 w-3.5" />
                                    <span className="text-[10px] font-black uppercase tracking-wider">{k.etiqueta}</span>
                                </div>
                                <p className="text-xl font-black mt-0.5 tabular-nums leading-tight">{k.valor}</p>
                                {k.pies.filter(Boolean).map(p => (
                                    <p key={p.texto} className={`text-[10px] leading-snug tabular-nums ${p.aviso ? 'text-brand-gold font-bold' : 'text-white/70'}`}>{p.texto}</p>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>

                {!periodo.cerrado && (
                    <div className="px-6 py-2.5 bg-blue-50 border-t border-blue-100 flex items-start gap-2">
                        <Info className="h-3.5 w-3.5 text-blue-500 flex-shrink-0 mt-0.5" />
                        <p className="text-[11px] text-blue-900 leading-snug">
                            {periodo.anio} va en curso — datos al <strong>{enLetras(periodo.corte)}</strong>. Los pesos se
                            cuentan sobre los 365 días del año, así que estas cifras son una <strong>proyección al
                            cierre</strong>: se moverán con cada abono que entre de aquí a diciembre.
                        </p>
                    </div>
                )}
            </Tarjeta>

            {/* ── El menú de vistas ────────────────────────────────────────────
                Debajo de los filtros y de las tres cifras, que mandan sobre todas las vistas: así lo que se simule en
                una (la retención, un descuento) se ve arriba sin cambiar de botón. */}
            <MenuVistas vistas={vistas} activa={activa} onCambio={cambiarVista}
                pendientes={sinGuardar ? { decisiones: true } : {}} />

            {sinGuardar && activa !== 'decisiones' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5" role="status">
                    <p className="text-xs text-amber-900">
                        Estás simulando una retención o descuentos que <strong>no están guardados</strong>. Las cifras de
                        arriba ya los incluyen; se guardan en «Decisiones de la Junta».
                    </p>
                    <button type="button" onClick={() => cambiarVista('decisiones')}
                        className="inline-flex items-center gap-1 text-xs font-bold text-brand-primary hover:text-brand-dark">
                        Ir a guardar <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>
            )}

            {/* ── Cómo va el año del fondo — solo en la vista de administración ──
                La ganancia de arriba es lo que hay hoy; estas tres tarjetas
                dicen cómo se compara (año anterior), de qué está hecha
                (fuentes) y qué la puede recortar (mora). Sin estimado al
                cierre: el gerente lo quitó de los paneles el 8 de diciembre de
                2026 y de aquí el 11. */}
            {esVistaAdmin && panel('fondo',
                <Tarjeta className="overflow-hidden">
                    <div className="px-5 py-3 bg-gray-50 border-b border-gray-100">
                        <h2 className="font-bold text-sm text-gray-800">Cómo va el año del fondo</h2>
                        <p className="text-[11px] text-gray-500">
                            Las mismas cifras del Panel de Administración, junto al reparto. Son de todo el fondo en el año
                            en curso: no cambian con la búsqueda ni con el año del filtro.
                        </p>
                    </div>
                    <div className="p-5">
                        <TarjetasFondo datos={tarjetasFondo} esAnioActual={periodo.esAnioActual !== false}
                            anioActual={new Date().getFullYear()} />
                    </div>
                </Tarjeta>
            )}

            {/* ── Lo tuyo — solo en la vista de socio ──────────────────────
                La misma tarjeta que ve cada socio en su pantalla (components/reparto/MiReparto.jsx), con sus
                datos de GET /admin/my/reparto: la Junta ve lo suyo igual que cualquier socio, y debajo el
                reparto de todos, que es lo que solo ella ve. */}
            {!esVistaAdmin && panel('mio', <MiReparto m={mio} anio={periodo.anio} />)}

            {/* ── El reparto completo ──────────────────────────────────────── */}
            {panel('reparto',
            <Tarjeta className="overflow-hidden">
                <div className="px-5 py-3 bg-gray-50 border-b border-gray-100">
                    <h2 className="font-bold text-sm text-gray-800">Cómo se reparte la ganancia</h2>
                    <p className="text-[11px] text-gray-500">
                        {!reparto.cuadra
                            ? '⚠ La suma de las partes no cuadra con la ganancia del fondo.'
                            : reparto.totalRetenido > 0
                                ? `La suma de todas las partes da exactamente ${fmt(reparto.aRepartir - reparto.totalDescuentos)}: la ganancia del fondo menos ${fmt(reparto.totalRetenido)} que se quedan en él.`
                                : 'La suma de todas las partes da exactamente la ganancia del fondo.'}
                    </p>
                </div>
                <div className="p-5">
                    {/* En la vista de administración no se resalta "lo tuyo": una
                        cifra personal no pinta en la pantalla con la que se
                        gobierna el reparto de todos. Ahí el tercer indicador pasa
                        a ser el reparto promedio, que sí es de gobierno. */}
                    {/* El gráfico se mide contra lo que REALMENTE se reparte, no
                        contra la ganancia bruta: con una retención encima, la
                        línea del promedio y el pie estarían midiendo las barras
                        contra un total que nadie recibió. */}
                    <GraficoReparto filas={reparto.filas} yoId={esVistaAdmin ? null : datos.yoId} monto={reparto.totalRepartido}
                        onSeleccionar={(f) => setExpandido(prev => prev === f.id ? null : f.id)} />
                </div>

                {/* La retención ya no va aquí: está en «Decisiones de la Junta», junto a «Guardar reparto», que es
                    quien la deja escrita. Su efecto se sigue viendo en esta tabla y en las tres cifras de arriba,
                    porque el valor simulado vive en esta página y no en la vista. */}

                <div className="border-t border-gray-100">
                    <div className="px-5 py-3 flex flex-wrap items-center gap-2 justify-between">
                        <span className="text-[11px] font-semibold text-gray-500">
                            {hayBusqueda ? `${listado.length} de ${reparto.filas.length} socios` : `${reparto.filas.length} socios`}
                        </span>
                        <span className="text-[11px] text-gray-400">de mayor a menor distribución</span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50">
                                <tr className="border-y border-gray-100">
                                    <th className="px-5 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-wider">#</th>
                                    <th className="px-3 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-wider">Socio</th>
                                    {/* El ahorro sin ponderar va ANTES del ponderado: leídas en ese
                                        orden, las dos columnas cuentan la historia sola —esto puso,
                                        esto le cuenta— y la tercera dice por qué. Sin la primera, el
                                        capital ponderado es un número que no se puede juzgar. */}
                                    <th className="px-3 py-2 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider">Ahorro</th>
                                    {/* El capital ponderado sale de la tabla: es la cuenta
                                        intermedia, no el resultado. Sigue estando en el
                                        desglose que se abre bajo cada socio, que es donde
                                        se comprueba de dónde sale. Aquí manda lo que el
                                        socio reconoce —lo que ahorró— y lo que recibe. */}
                                    <th className="px-3 py-2 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider hidden lg:table-cell" title="Qué fracción del ahorro acabó contando: 100% si estuvo desde el 1 de enero o desde antes">Peso</th>
                                    <th className="px-3 py-2 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider hidden sm:table-cell" title="Qué porcentaje de la ganancia total del fondo le corresponde a este socio">% de la ganancia</th>
                                    <th className="px-5 py-2 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider">Le corresponde</th>
                                </tr>
                            </thead>
                            <tbody>
                                {listado.map((f) => {
                                    const esYo = f.id === datos.yoId;
                                    const abierto = expandido === f.id;
                                    const puesto = reparto.filas.indexOf(f) + 1;
                                    return (
                                        <React.Fragment key={f.id}>
                                            <tr onClick={() => setExpandido(abierto ? null : f.id)}
                                                className={`border-b border-gray-50 transition-colors cursor-pointer hover:bg-gray-50 ${esYo ? 'bg-brand-gold/5' : ''}`}>
                                                <td className="px-5 py-2.5 text-[11px] font-black text-gray-300 tabular-nums">{puesto}</td>
                                                <td className="px-3 py-2.5">
                                                    <span className={`font-bold ${esYo ? 'text-brand-primary' : 'text-gray-800'}`}>{f.fullName}</span>
                                                    {esYo && <span className="ml-2 text-[9px] font-black uppercase tracking-wider text-brand-gold">tú</span>}
                                                    {f.distribucionNoContada > 0 && (
                                                        <span className="ml-2 text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-1.5 py-0.5"
                                                            title={`Retiró ahorros durante el año, así que ${fmt(f.distribucionNoContada)} de utilidades abonadas no cuentan como capital suyo`}>
                                                            retiró · utilidades sin contar
                                                        </span>
                                                    )}
                                                    {f.premioPermanencia > 0 && (
                                                        <span className="ml-2 text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">
                                                            conservó capital
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 text-right text-gray-600 tabular-nums">{fmt(f.capitalBase)}</td>
                                                <td className="px-3 py-2.5 text-right tabular-nums hidden lg:table-cell">
                                                    <PesoEfectivo valor={f.pesoEfectivo} />
                                                </td>
                                                <td className="px-3 py-2.5 text-right text-gray-500 tabular-nums hidden sm:table-cell">{(f.participacion * 100).toFixed(2)}%</td>
                                                <td className="px-5 py-2.5 text-right tabular-nums">
                                                    <span className="font-black text-gray-900">{fmt(f.utilidad)}</span>
                                                    {/* Un socio al que se le descontó tiene que ver la resta, no
                                                        solo el resultado: la cifra final sin su origen es
                                                        exactamente lo que genera la llamada preguntando por qué. */}
                                                    {f.descuento > 0 && (
                                                        <span className="block text-[10px] text-amber-700 font-bold"
                                                            title={[
                                                                f.aporteGeneral > 0 ? `Aporte general: ${fmt(f.aporteGeneral)}` : null,
                                                                f.descuentoIndividual > 0 ? `Descuento propio: ${fmt(f.descuentoIndividual)}${f.descuentoRegla?.motivo ? ` — ${f.descuentoRegla.motivo}` : ''}` : null,
                                                            ].filter(Boolean).join(' · ')}>
                                                            {fmt(f.utilidadBruta)} − {fmt(f.descuento)}
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                            {abierto && (
                                                <tr className="bg-gray-50/70">
                                                    <td colSpan={6} className="px-5 py-4">
                                                        {/* Una decisión sobre un socio se toma mirando sus cifras,
                                                            no desde una lista: por eso el editor vive aquí dentro. */}
                                                        {mostrarPanelJunta && (
                                                            <DescuentoSocio socio={f} regla={f.descuentoRegla}
                                                                retencion={retencion}
                                                                // Solo el botón "quitar" borra la regla (manda null).
                                                                // Descartarla también cuando el valor es 0 rompía el
                                                                // orden natural de uso: elegir "pesos" ANTES de teclear
                                                                // el monto borraba esa elección, el tipo volvía a
                                                                // porcentaje y "50000" se leía como 100% — el socio se
                                                                // quedaba sin nada. Las reglas en cero no reparten nada
                                                                // (calcularDescuento las ignora) y PUT /settings las
                                                                // descarta al guardar, así que no ensucian nada.
                                                                onCambio={(id, regla) => setDescuentos(prev => {
                                                                    const siguiente = { ...prev };
                                                                    if (!regla) delete siguiente[id];
                                                                    else siguiente[id] = regla;
                                                                    return siguiente;
                                                                })} />
                                                        )}
                                                        <PesoPorMes porMes={f.porMes} periodo={periodo} altura={170} />
                                                        <TablaPesos porMes={f.porMes} total={f.capitalPonderado} movimientos={f.movimientos} />
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="bg-gray-50 border-t-2 border-gray-200">
                                    <td className="px-5 py-2.5 text-[10px] font-black uppercase tracking-wider text-gray-500" colSpan={2}>Total</td>
                                    <td className="px-3 py-2.5 text-right font-black text-gray-700 tabular-nums">{fmt(reparto.totalCapitalBase)}</td>
                                    <td className="px-3 py-2.5 text-right font-black text-gray-500 tabular-nums hidden lg:table-cell">
                                        {reparto.totalCapitalBase > 0 ? `${Math.round((reparto.totalCapitalPonderado / reparto.totalCapitalBase) * 100)}%` : '—'}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-black text-gray-500 tabular-nums hidden sm:table-cell">100,00%</td>
                                    <td className="px-5 py-2.5 text-right font-black text-gray-900 tabular-nums">{fmt(reparto.totalRepartido)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
            </Tarjeta>
            )}

            {/* ── Lectura del reparto — solo en la vista de administración ──
                Pedido de Vladi (13 dic 2026): más tarjetas y gráficas informativas, como las que mira el comité de un
                fondo antes de aprobar una distribución (components/reparto/LecturaReparto.jsx). Sigue el año, la
                búsqueda y la retención o descuentos que se estén simulando. */}
            {esVistaAdmin && panel('lectura',
                <Tarjeta className="overflow-hidden">
                    <div className="px-5 py-3 bg-gray-50 border-b border-gray-100">
                        <h2 className="font-bold text-sm text-gray-800">Lectura del reparto</h2>
                        <p className="text-[11px] text-gray-500">
                            Lo que revisa el comité de un fondo antes de aprobar una distribución. Siguen el año, la búsqueda
                            y la retención o los descuentos que estés simulando.
                        </p>
                    </div>
                    <div className="p-5">
                        <LecturaReparto filas={listado} reparto={reparto} periodo={periodo}
                            destino={retencion?.destino || ''} hayBusqueda={hayBusqueda} />
                    </div>
                </Tarjeta>
            )}

            {/* ── Decisiones de la Junta ───────────────────────────────────────
                Todo lo que la Junta decide, junto al botón que lo deja escrito: la retención (con lo ya retenido
                del año) y el panel de parámetros (ganancia, premio por permanencia, su efecto, comprobaciones,
                Repartir y Guardar reparto). Se muestra donde se mostraba el panel: retener es una decisión de
                gobierno, y dejarla en la vista personal del gerente es el cruce de sombreros que la separación de
                vistas existe para evitar. Los descuentos de un socio se siguen editando en su fila de la tabla. */}
            {mostrarPanelJunta && panel('decisiones',
                <>
                    <Tarjeta className="p-5">
                        <Retencion retencion={retencion} onCambio={setRetencion} editable
                            ganancia={reparto.ganancia} retenido={reparto.retenido} aRepartir={reparto.aRepartir}
                            reparto={reparto} />
                        <div className="mt-3">
                            <RetenidoCard anio={periodo.anio} refrescar={retencionesVersion} esAnioActual={periodo.esAnioActual !== false}
                                gananciaEnVivo={reparto.ganancia}
                                retenidoEnVivo={(reparto.retenido || 0) + (reparto.totalAporteGeneral || 0)} />
                        </div>
                    </Tarjeta>
                    <PanelJunta
                        // Los controles arrancan en el valor guardado, así que si ese valor
                        // cambia el panel tiene que volver a montarse: si no, seguiría
                        // mostrando "sin guardar" sobre un parámetro que ya está guardado.
                        key={guardado.factorPermanencia}
                        socios={datos.socios}
                        guardado={guardado}
                        monto={ganancia.monto}
                        origenMonto={ganancia.origen}
                        puedeGuardar={esAdmin}
                        onGuardado={(nuevos) => setGuardado(nuevos)}
                        onRetencionRegistrada={() => setRetencionesVersion((v) => v + 1)}
                        periodo={periodo}
                        diagnostico={datos.diagnostico}
                        anomalias={datos.anomalias}
                        retencion={retencion}
                        descuentos={descuentos}
                        reparto={reparto}
                    />
                </>
            )}

            {panel('calculo', <ComoSeCalcula dias={periodo.dias} totalRetenido={reparto.totalRetenido} />)}
        </div>
    );
}
