import ListaMovil from '../../components/ui/ListaMovil';
import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Users, PiggyBank, AlertTriangle, CreditCard, Wallet, RefreshCw, Loader2, ArrowLeft, CheckCircle, Calendar,
    Clock, UserX, CalendarClock, ChevronRight, ShieldAlert,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import api from '../../config/api';
import BarraFiltros, { CampoBusqueda } from '../../components/ui/BarraFiltros';
import MultiSelect from '../../components/ui/MultiSelect';
import KpiCard from '../../components/ui/KpiCard';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TooltipGrafico, TablaDeDatos } from '../../components/charts/ChartKit';
import { COLOR_CONCEPTO, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { hoyISO, fechaCorta } from '../../utils/fechas';
import { useAniosSeleccionados } from '../../utils/useAniosFondo';
import { MESES_NOMBRE } from '../../utils/gestionAhorros';
import {
    ESTADOS_AHORRO, ESTADOS_CREDITO, filasSocios, filtrarSocios, ordenarParaSupervisar, totalesSupervision, seriePorAnio,
} from '../../utils/resumenSocios';
import SavingsSummaryPage from './SavingsSummaryPage';

// «Resumen de Socios»: el módulo con el que los administradores supervisan a todos los socios (pedido de Vladi,
// 15 dic 2026). Antes vivía dentro de Ahorros y Aportes como «Resumen Total Socio» y solo mostraba un socio a la vez;
// ahora tiene su propia entrada en el menú, abre con la foto de todos (quién está al día, quién debe meses de ahorro,
// quién tiene cuotas de préstamo vencidas) y al tocar un socio abre su ficha completa (?socio=<id>).
//
// Las cifras salen de utils/resumenSocios.js con las mismas reglas que el socio ve en su panel. Los años son los del
// fondo, futuros incluidos (hoy hasta 2028): en un año futuro se ve lo que ya está adelantado en ahorro y lo que
// falta por cobrar en cuotas. Solo administradores: la ruta del cliente está bajo /admin y la del servidor pide el rol.

const ESTATUS_INICIAL = ['Activo'];
const mesCorto = (m) => (MESES_NOMBRE[Number(m) - 1] || '').slice(0, 3);
const listaMeses = (meses) => meses.slice(0, 4).map(mesCorto).join(', ') + (meses.length > 4 ? '…' : '');

/** El estado del ahorro con icono y palabra (nunca el color solo). */
function EstadoAhorro({ fila }) {
    const base = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap';
    let chip;
    if (fila.estadoAhorro === 'retirado') chip = <span className={`${base} bg-gray-100 text-gray-600`}><UserX className="h-3 w-3" aria-hidden="true" />Retirado</span>;
    else if (fila.estadoAhorro === 'pendiente') {
        chip = (
            <span className={`${base} bg-rose-50 text-rose-700`} title={`Meses sin abono: ${fila.mesesVencidosLista.map(mesCorto).join(', ')}`}>
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {fila.mesesVencidos} {fila.mesesVencidos === 1 ? 'mes vencido' : 'meses vencidos'} ({listaMeses(fila.mesesVencidosLista)})
            </span>
        );
    } else if (fila.estadoAhorro === 'por_pagar') {
        chip = <span className={`${base} bg-amber-50 text-amber-700`}><Clock className="h-3 w-3" aria-hidden="true" />{mesCorto(fila.mesPorVencer)} por pagar</span>;
    } else chip = <span className={`${base} bg-emerald-50 text-emerald-700`}><CheckCircle className="h-3 w-3" aria-hidden="true" />Al día</span>;
    return (
        <div className="flex flex-col items-start gap-1">
            {chip}
            {fila.mesesAdelantados > 0 && (
                <span className="text-[10px] font-semibold text-emerald-700">+{fila.mesesAdelantados} {fila.mesesAdelantados === 1 ? 'mes adelantado' : 'meses adelantados'}</span>
            )}
        </div>
    );
}

/** Préstamos: deuda vigente y, si las hay, las cuotas vencidas. */
function EstadoCredito({ fila }) {
    if (!fila.prestamosVivos) return <span className="text-gray-400 text-xs">Sin préstamo</span>;
    return (
        <div className="flex flex-col items-start gap-1">
            <span className="text-xs font-bold text-gray-800 tabular-nums">{pesos(fila.deuda)}{fila.deudaEstimada ? ' *' : ''}</span>
            {fila.cuotasVencidas > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 whitespace-nowrap">
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />{fila.cuotasVencidas} {fila.cuotasVencidas === 1 ? 'cuota vencida' : 'cuotas vencidas'} · {pesos(fila.montoVencido)}
                </span>
            ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><CheckCircle className="h-3 w-3" aria-hidden="true" />Cuotas al día</span>
            )}
        </div>
    );
}

/** Meses con abono en cada año elegido: «2027: 3 de 12». Un año sin datos del socio cuenta como 0. */
function MesesPorAnio({ fila, anios }) {
    if (!anios.length) return <span className="text-gray-400 text-xs">—</span>;
    return (
        <div className="flex flex-col gap-0.5">
            {anios.map((y) => {
                const m = fila.mesesPorAnio[y] || { pagados: 0, vencidos: 0, aplican: 0 };
                return (
                    <span key={y} className="text-[11px] text-gray-600 whitespace-nowrap tabular-nums">
                        <b className="text-gray-800">{y}:</b> {m.pagados} de {m.aplican || 12} con abono
                        {m.vencidos > 0 && <span className="text-rose-700 font-semibold"> · {m.vencidos} vencidos</span>}
                    </span>
                );
            })}
        </div>
    );
}

/** Gráfico: ahorro registrado y cuotas por cobrar en cada año del fondo, futuros incluidos. Con su tabla gemela. */
function GraficoPorAnio({ serie, marcados }) {
    const enfocado = (anio) => !marcados.length || marcados.includes(anio);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...serie.flatMap((d) => [d.ahorro, d.porCobrar])));
    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h2 className="text-base font-bold text-brand-primary flex items-center gap-2">
                    <CalendarClock className="h-5 w-5" aria-hidden="true" /> Ahorro y cuotas por cobrar, por año
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-gray-600" aria-label="Series">
                    <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-sm" style={{ background: COLOR_CONCEPTO.ahorro }} aria-hidden="true" />Ahorro registrado para las cuotas del año</span>
                    <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-sm" style={{ background: COLOR_CONCEPTO.prestamo }} aria-hidden="true" />Cuotas de préstamo por cobrar</span>
                </div>
            </div>
            <p className="text-[11px] text-gray-500 mb-2">Socios que pasan los filtros. Los años sin marcar se ven más claros; un año futuro muestra lo ya adelantado.</p>
            <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={4}>
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="anio" {...PROPS_EJE_X} />
                        <YAxis {...PROPS_EJE_Y} domain={[0, tope]} ticks={ticks} tickFormatter={(v) => pesos(v)} />
                        <Tooltip
                            cursor={{ fill: 'rgba(0,0,0,0.04)' }}
                            content={({ active, payload, label }) => (active && payload?.length ? (
                                <TooltipGrafico
                                    titulo={String(label)}
                                    filas={[
                                        { color: COLOR_CONCEPTO.ahorro, etiqueta: 'Ahorro', valor: pesos(payload[0]?.payload?.ahorro || 0) },
                                        { color: COLOR_CONCEPTO.prestamo, etiqueta: 'Por cobrar', valor: pesos(payload[0]?.payload?.porCobrar || 0) },
                                    ]}
                                />
                            ) : null)}
                        />
                        <Bar dataKey="ahorro" name="Ahorro" fill={COLOR_CONCEPTO.ahorro} maxBarSize={24} radius={[4, 4, 0, 0]}>
                            {serie.map((d) => <Cell key={d.anio} fillOpacity={enfocado(d.anio) ? 1 : 0.3} />)}
                        </Bar>
                        <Bar dataKey="porCobrar" name="Por cobrar" fill={COLOR_CONCEPTO.prestamo} maxBarSize={24} radius={[4, 4, 0, 0]}>
                            {serie.map((d) => <Cell key={d.anio} fillOpacity={enfocado(d.anio) ? 1 : 0.3} />)}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <div className="mt-2">
                <TablaDeDatos
                    columnas={[
                        { clave: 'anio', etiqueta: 'Año' },
                        { clave: 'ahorro', etiqueta: 'Ahorro registrado', alinear: 'der' },
                        { clave: 'porCobrar', etiqueta: 'Cuotas por cobrar', alinear: 'der' },
                    ]}
                    filas={serie.map((d) => ({ anio: d.anio, ahorro: pesos(d.ahorro), porCobrar: pesos(d.porCobrar) }))}
                />
            </div>
        </div>
    );
}

export default function ResumenSociosPage() {
    const submenu = useSubmenu('resumenSocios');
    const [params, setParams] = useSearchParams();
    const socioId = params.get('socio');

    const [datos, setDatos] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(null);

    const [anios, setAnios, infoAnios] = useAniosSeleccionados();
    const [estatus, setEstatus] = useState(ESTATUS_INICIAL);
    const [ahorro, setAhorro] = useState([]);
    const [credito, setCredito] = useState([]);
    const [busqueda, setBusqueda] = useState('');

    const cargar = useCallback(async () => {
        setCargando(true); setError(null);
        try {
            const res = await api.get('/admin/socios/supervision');
            setDatos(res.data || {});
        } catch (err) {
            setError(err?.response?.data?.error || 'No se pudo cargar el resumen de socios.');
        } finally {
            setCargando(false);
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const hoy = datos?.hoy || hoyISO();
    const marcados = useMemo(() => [...anios].map(Number).sort((a, b) => a - b), [anios]);

    const filas = useMemo(() => (datos ? filasSocios(datos, { anios: marcados, hoy }) : []), [datos, marcados, hoy]);
    const visibles = useMemo(() => ordenarParaSupervisar(filtrarSocios(filas, { estatus, ahorro, credito, busqueda })),
        [filas, estatus, ahorro, credito, busqueda]);
    const t = useMemo(() => totalesSupervision(visibles, marcados), [visibles, marcados]);
    const serie = useMemo(() => (datos
        ? seriePorAnio(datos, infoAnios.anios, new Set(visibles.map((f) => String(f.id))))
        : []), [datos, infoAnios.anios, visibles]);

    const opcionesEstatus = useMemo(() => {
        const m = new Map();
        filas.forEach((f) => m.set(f.estatus, (m.get(f.estatus) || 0) + 1));
        return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => ({ value: e, label: e, hint: `${n}` }));
    }, [filas]);

    const mismo = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const activos = (infoAnios.esPorDefecto ? 0 : 1) + (mismo(estatus, ESTATUS_INICIAL) ? 0 : 1)
        + (ahorro.length ? 1 : 0) + (credito.length ? 1 : 0) + (busqueda.trim() ? 1 : 0);
    const limpiar = () => { infoAnios.restablecer(); setEstatus(ESTATUS_INICIAL); setAhorro([]); setCredito([]); setBusqueda(''); };
    const alternar = (lista, set, valor) => set(lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor]);

    const textoAnios = marcados.length ? marcados.join(' + ') : 'todos los años';
    const desglosePorCobrar = Object.entries(t.porCobrarPorAnio).sort(([a], [b]) => a - b)
        .map(([y, v]) => `${y}: ${pesos(v)}`).join(' · ');

    // Ficha de un socio: la misma pantalla de detalle de siempre, ya sin los bloques que repetía.
    if (socioId) {
        return (
            <div className="space-y-4">
                <button
                    type="button"
                    onClick={() => setParams({}, { replace: false })}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-primary hover:text-brand-dark"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver al resumen de todos los socios
                </button>
                <SavingsSummaryPage
                    socioId={socioId}
                    onSocioChange={(s) => { if (String(s.id) !== String(socioId)) setParams({ socio: String(s.id) }, { replace: true }); }}
                />
            </div>
        );
    }

    return (
        <div className="space-y-5">
            <SubmenuPagina sub={submenu} />

            <BarraFiltros
                activos={activos}
                onLimpiar={limpiar}
                className="relative z-40"
                nota={cargando ? 'Cargando…' : `${visibles.length} de ${filas.length} socios · años: ${textoAnios}`}
                acciones={(
                    <button type="button" onClick={cargar} title="Recargar" aria-label="Recargar"
                        className="h-9 px-3 rounded-xl bg-brand-primary text-white hover:bg-brand-dark transition-all shadow-sm active:scale-95">
                        <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
                    </button>
                )}
            >
                <MultiSelect label="Año" icon={Calendar} selected={anios.map(String)} onChange={(v) => setAnios(v.map(Number))}
                    options={infoAnios.anios.map((y) => ({ value: String(y), label: String(y) }))} />
                <MultiSelect label="Estatus" icon={Users} selected={estatus} onChange={setEstatus} options={opcionesEstatus} />
                <MultiSelect label="Ahorro" icon={PiggyBank} selected={ahorro} onChange={setAhorro} options={ESTADOS_AHORRO} width="lg:w-56" />
                <MultiSelect label="Préstamos" icon={CreditCard} selected={credito} onChange={setCredito} options={ESTADOS_CREDITO} width="lg:w-52" />
                <CampoBusqueda value={busqueda} onChange={setBusqueda} placeholder="Nombre, cédula o código" label="Socio" />
            </BarraFiltros>

            {error && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</div>
            )}

            <PanelTema sub={submenu} id="socios" className="space-y-5">
            {/* Tarjetas: salen de los mismos socios que la tabla. Las dos de saldo y deuda son de hoy y no cambian
                con el año; las de «años elegidos» sí. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <KpiCard
                    title="Socios" icon={Users} color="text-brand-primary"
                    value={`${t.socios}`} numero={t.socios} formato={(n) => `${Math.round(n)}`}
                    description={`${t.alDia} al día · ${t.porPagar} con el mes por pagar`}
                    progress={t.socios ? t.alDia / t.socios : 0}
                />
                <KpiCard
                    title="Con meses de ahorro vencidos" icon={AlertTriangle} color="text-rose-600"
                    value={`${t.conVencidos}`} numero={t.conVencidos} formato={(n) => `${Math.round(n)}`}
                    description={`${t.mesesVencidos} meses sin abono · tocar para ver solo ellos`}
                    onClick={() => alternar(ahorro, setAhorro, 'pendiente')} active={ahorro.includes('pendiente')}
                />
                <KpiCard
                    title={`Ahorro de ${textoAnios}`} icon={PiggyBank} color="text-emerald-600"
                    value={pesos(t.ahorroPeriodo)} numero={t.ahorroPeriodo} formato={pesos}
                    description={`Cuotas de esos años, adelantos incluidos · ${t.conAdelantos} socios con meses adelantados`}
                />
                <KpiCard
                    title="Saldo ahorrado total" icon={Wallet} color="text-emerald-700"
                    value={pesos(t.saldo)} numero={t.saldo} formato={pesos}
                    description={`Toda la historia, no cambia con el año · aportes ${pesos(t.aportes)}`}
                />
                <KpiCard
                    title="Deuda vigente de préstamos" icon={CreditCard} color="text-blue-700"
                    value={pesos(t.deuda)} numero={t.deuda} formato={pesos}
                    description={`${t.conPrestamo} socios con préstamo · al día de hoy${t.estimado ? ' · * estimada' : ''}`}
                />
                <KpiCard
                    title="Cuotas de préstamo vencidas" icon={ShieldAlert} color="text-rose-600"
                    value={`${t.cuotasVencidas}`} numero={t.cuotasVencidas} formato={(n) => `${Math.round(n)}`}
                    description={`${pesos(t.montoVencido)} de ${t.conCuotasVencidas} socios · tocar para ver solo ellos`}
                    onClick={() => alternar(credito, setCredito, 'con_vencidas')} active={credito.includes('con_vencidas')}
                />
                <KpiCard
                    className="sm:col-span-2"
                    title={`Cuotas por cobrar de ${textoAnios}`} icon={CalendarClock} color="text-blue-700"
                    value={pesos(t.porCobrarPeriodo)} numero={t.porCobrarPeriodo} formato={pesos}
                    description={desglosePorCobrar || 'Sin cuotas pendientes en esos años'}
                />
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 pb-3">
                    <h2 className="text-base font-bold text-brand-primary flex items-center gap-2">
                        <Users className="h-5 w-5" aria-hidden="true" /> Estado de cada socio
                    </h2>
                    <p className="text-[11px] text-gray-500">Primero quien tiene meses de ahorro o cuotas vencidas. Tocar un socio abre su ficha.</p>
                </div>
                {cargando && !datos ? (
                    <div className="flex items-center justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-brand-primary/30" /></div>
                ) : visibles.length === 0 ? (
                    <div className="text-center py-14 text-sm text-gray-500">Ningún socio cumple los filtros.</div>
                ) : (
                    <>
                    <div className="border-t border-gray-100 p-2 md:hidden print:hidden">
                        <ListaMovil
                            etiqueta="Estado de cada socio"
                            filas={visibles}
                            aTarjeta={(f) => ({
                                alAbrir: () => setParams({ socio: String(f.id) }),
                                titulo: f.nombre,
                                subtitulo: `C.C. ${f.cedula || '—'}${f.activo ? '' : ` · ${f.estatus}`}`,
                                valor: pesos(f.saldo),
                                nota: 'saldo total',
                                insignia: <><EstadoAhorro fila={f} /><EstadoCredito fila={f} /></>,
                                datos: [
                                    { etiqueta: `Ahorro ${textoAnios}`, valor: pesos(f.ahorroPeriodo) },
                                    { etiqueta: `Por cobrar ${textoAnios}`, valor: f.porCobrarPeriodo ? pesos(f.porCobrarPeriodo) : '—' },
                                ],
                                mas: [
                                    { etiqueta: 'Meses con abono', valor: <MesesPorAnio fila={f} anios={marcados} /> },
                                    { etiqueta: 'Próxima cuota', valor: f.proximaCuota ? `${fechaCorta(f.proximaCuota.fecha)} · ${pesos(f.proximaCuota.valor)}` : '—' },
                                ],
                            })}
                        />
                    </div>
                    <div className="hidden overflow-auto max-h-[640px] border-t border-gray-100 md:block print:block">
                        <table className="w-full text-xs">
                            <thead className="sticky top-0 z-10 bg-gray-50 text-left text-[10px] font-bold uppercase tracking-wide text-gray-500">
                                <tr>
                                    <th scope="col" className="px-4 py-2.5">Socio</th>
                                    <th scope="col" className="px-3 py-2.5">Ahorro hoy</th>
                                    <th scope="col" className="px-3 py-2.5">Meses con abono</th>
                                    <th scope="col" className="px-3 py-2.5 text-right">Ahorro {textoAnios}</th>
                                    <th scope="col" className="px-3 py-2.5 text-right">Saldo total</th>
                                    <th scope="col" className="px-3 py-2.5">Préstamo</th>
                                    <th scope="col" className="px-3 py-2.5 text-right">Por cobrar {textoAnios}</th>
                                    <th scope="col" className="px-3 py-2.5">Próxima cuota</th>
                                    <th scope="col" className="px-2 py-2.5"><span className="sr-only">Abrir</span></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {visibles.map((f) => (
                                    <tr key={f.id} className="hover:bg-brand-primary/5 cursor-pointer align-top"
                                        onClick={() => setParams({ socio: String(f.id) })}>
                                        <td className="px-4 py-2.5">
                                            <button type="button" className="text-left font-bold text-gray-900 hover:text-brand-primary"
                                                onClick={(e) => { e.stopPropagation(); setParams({ socio: String(f.id) }); }}>
                                                {f.nombre}
                                            </button>
                                            <div className="text-[10px] text-gray-500 font-mono">
                                                C.C. {f.cedula || '—'}{f.customerId ? ` · ${f.customerId}` : ''}{f.activo ? '' : ` · ${f.estatus}`}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5"><EstadoAhorro fila={f} /></td>
                                        <td className="px-3 py-2.5"><MesesPorAnio fila={f} anios={marcados} /></td>
                                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-gray-800">{pesos(f.ahorroPeriodo)}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{pesos(f.saldo)}</td>
                                        <td className="px-3 py-2.5"><EstadoCredito fila={f} /></td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{f.porCobrarPeriodo ? pesos(f.porCobrarPeriodo) : '—'}</td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-gray-700">
                                            {f.proximaCuota ? (
                                                <>
                                                    <div className="tabular-nums">{fechaCorta(f.proximaCuota.fecha)}</div>
                                                    <div className="text-[10px] text-gray-500 tabular-nums">{pesos(f.proximaCuota.valor)}</div>
                                                </>
                                            ) : '—'}
                                        </td>
                                        <td className="px-2 py-2.5 text-gray-300"><ChevronRight className="h-4 w-4" aria-hidden="true" /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    </>
                )}
                {t.estimado && <p className="px-5 py-2 text-[10px] text-gray-500 border-t border-gray-100">* Deuda estimada: el préstamo no tiene cuotas cargadas y se cuenta por lo prestado.</p>}
            </div>
            </PanelTema>

            <PanelTema sub={submenu} id="anios">
            {serie.length > 0 && <GraficoPorAnio serie={serie} marcados={marcados} />}
            </PanelTema>
        </div>
    );
}
