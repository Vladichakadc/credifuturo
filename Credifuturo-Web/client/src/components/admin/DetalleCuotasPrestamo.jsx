import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2, X } from 'lucide-react';
import api from '../../config/api';
import { pesos } from '../../utils/pesos';
import { hoyISO } from '../../utils/fechas';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { filasDeCuotas, resumenDeCuotas } from '../../utils/cuotasPrestamo';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

/**
 * Detalle de las cuotas del préstamo de una solicitud del Historial (Aprobación de préstamos y Junta). Pedido de Vladi
 * (15 dic 2026): «cuando se seleccione el nombre del socio debes mostrar el detalle de las cuotas del préstamo».
 *
 * Lee GET /admin/loan-requests/:id/cuotas: las cuotas REALES si el préstamo ya se desembolsó; si no, las PROYECTADAS
 * (y lo dice). Tarjetas arriba (avance, pagado, capital e intereses por pagar, próxima cuota), un gráfico de barras
 * apiladas capital/intereses por cuota con las reglas de `dataviz` (el mismo par azul «préstamo» + oro de marca que
 * «Cómo se paga tu crédito», validado; pagada = relleno sólido, por pagar = claro con contorno, así el estado no
 * depende solo del color) y la tabla de cuotas, que es también el gemelo en tabla del gráfico.
 */
const AZUL = COLOR_CONCEPTO.prestamo.hex;
const ORO = COLOR_MARCA.oro;
const ORDEN = ['capitalPagado', 'capitalPendiente', 'interesPagado', 'interesPendiente'];
const seg = (serie, color, claro) => crearSegmento({ serie, orden: ORDEN, relleno: () => color, pendiente: () => claro });
const SEG = {
    capitalPagado: seg('capitalPagado', AZUL, false),
    capitalPendiente: seg('capitalPendiente', AZUL, true),
    interesPagado: seg('interesPagado', ORO, false),
    interesPendiente: seg('interesPendiente', ORO, true),
};

const BADGE = {
    Pago: { texto: 'Pagada', clase: 'bg-emerald-100 text-emerald-800' },
    Pendiente: { texto: 'Pendiente', clase: 'bg-gray-100 text-gray-700' },
    Mora: { texto: 'En mora', clase: 'bg-red-100 text-red-800' },
    Abono: { texto: 'Abono', clase: 'bg-amber-100 text-amber-800' },
    Proyectada: { texto: 'Proyectada', clase: 'bg-sky-50 text-sky-800' },
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaCorta = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}` : '—';
};

const TooltipCuota = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <TooltipGrafico titulo={`Cuota ${d.n} · ${(BADGE[d.estado] || BADGE.Pendiente).texto.toLowerCase()}${d.vencida && d.estado !== 'Mora' ? ' · vencida' : ''}`}
            filas={[{ color: AZUL, etiqueta: 'Capital', valor: pesos(d.capital) }, { color: ORO, etiqueta: 'Intereses', valor: pesos(d.interes) }]}
            pie={{ etiqueta: 'Cuota', valor: pesos(d.valor) }} />
    );
};

const Dato = ({ etiqueta, valor, detalle, marca, tono }) => (
    <div className={`rounded-xl border p-3 ${tono === 'mala' ? 'border-red-100 bg-red-50/60' : 'border-gray-100 bg-gray-50/70'}`}>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-600">
            {marca && <span className="h-2 w-2 rounded-sm" style={{ background: marca }} aria-hidden="true" />}{etiqueta}
        </div>
        <div className={`text-base font-bold tabular-nums tracking-tight ${tono === 'mala' ? 'text-red-700' : 'text-gray-900'}`}>{valor}</div>
        {detalle && <div className="text-[11px] text-gray-500 truncate">{detalle}</div>}
    </div>
);

export default function DetalleCuotasPrestamo({ solicitud, nombre, onCerrar }) {
    const [estado, setEstado] = useState({ cargando: true, error: null, datos: null });

    useEffect(() => {
        let vivo = true;
        setEstado({ cargando: true, error: null, datos: null });
        api.get(`/admin/loan-requests/${solicitud.id}/cuotas`)
            .then((res) => { if (vivo) setEstado({ cargando: false, error: null, datos: res.data }); })
            .catch((err) => { if (vivo) setEstado({ cargando: false, error: err.response?.data?.error || 'No se pudieron cargar las cuotas.', datos: null }); });
        return () => { vivo = false; };
    }, [solicitud.id]);

    const hoy = hoyISO();
    const filas = useMemo(() => filasDeCuotas(estado.datos, hoy), [estado.datos, hoy]);
    const r = useMemo(() => resumenDeCuotas(filas), [filas]);
    const proyectado = estado.datos?.fuente === 'proyectado';
    const barras = filas.map((f) => ({
        ...f,
        capitalPagado: f.pagada ? f.capital : 0, capitalPendiente: f.pagada ? 0 : f.capital,
        interesPagado: f.pagada ? f.interes : 0, interesPendiente: f.pagada ? 0 : f.interes,
    }));
    const { ticks, tope } = ticksBonitos(Math.max(0, ...filas.map((f) => f.valor)));

    return (
        <section className="rounded-2xl border border-brand-primary/20 bg-white shadow-sm overflow-hidden" aria-label={`Cuotas del préstamo de ${nombre}`}>
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 bg-brand-primary/[0.04]">
                <div className="min-w-0">
                    <h3 className="text-sm font-bold text-brand-dark">
                        Cuotas del préstamo de {nombre}
                        {estado.datos?.idVm && <span className="ml-2 text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full align-middle">{estado.datos.idVm}</span>}
                    </h3>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                        {pesos(solicitud.amount)} a {solicitud.installments} cuota(s) · tasa {Number(solicitud.monthlyRate || 0).toFixed(1)} % mensual
                        {estado.datos?.estadoPrestamo ? ` · préstamo ${String(estado.datos.estadoPrestamo).toLowerCase()}` : ''}
                    </p>
                </div>
                {onCerrar && (
                    <button type="button" onClick={onCerrar} className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-white" aria-label="Cerrar el detalle de cuotas">
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {estado.cargando ? (
                <div className="flex items-center justify-center gap-2 py-10 text-brand-primary text-sm">
                    <Loader2 className="h-5 w-5 animate-spin" /> Cargando cuotas…
                </div>
            ) : estado.error ? (
                <p className="px-5 py-6 text-sm text-red-700 flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> {estado.error}</p>
            ) : filas.length === 0 ? (
                <p className="px-5 py-6 text-sm text-gray-500">Este préstamo no tiene cuotas para mostrar.</p>
            ) : (
                <div className="p-5 space-y-4">
                    {proyectado && (
                        <p className="flex items-start gap-2 rounded-xl bg-sky-50 border border-sky-100 px-3 py-2 text-xs text-sky-900">
                            <CalendarClock className="h-4 w-4 mt-0.5 shrink-0" />
                            <span>{estado.datos.motivo} Estas son las cuotas proyectadas con la misma regla que usará el desembolso.</span>
                        </p>
                    )}

                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
                        {proyectado ? (
                            <>
                                <Dato etiqueta="Cuotas" valor={`${r.total}`} detalle="Proyectadas" />
                                <Dato etiqueta="Total a pagar" valor={pesos(r.valorTotal)} />
                                <Dato etiqueta="Capital" valor={pesos(r.capitalPendiente)} marca={AZUL} />
                                <Dato etiqueta="Intereses" valor={pesos(r.interesTotal)} marca={ORO} />
                                <Dato etiqueta="Primera cuota" valor={pesos(filas[0]?.valor)} detalle={`Última: ${pesos(filas[filas.length - 1]?.valor)}`} />
                            </>
                        ) : (
                            <>
                                <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3">
                                    <div className="text-[11px] font-semibold text-gray-600">Cuotas pagadas</div>
                                    <div className="text-base font-bold tabular-nums text-gray-900">{r.pagadas} de {r.total}</div>
                                    <div className="mt-1.5 h-1.5 rounded-full bg-gray-200 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.pagadas} aria-label="Avance del préstamo">
                                        <div className="h-full rounded-full" style={{ width: `${Math.round(r.avance * 100)}%`, background: COLOR_MARCA.primario }} />
                                    </div>
                                </div>
                                <Dato etiqueta="Pagado" valor={pesos(r.pagado)} />
                                <Dato etiqueta="Capital por pagar" valor={pesos(r.capitalPendiente)} marca={AZUL} />
                                <Dato etiqueta="Intereses por pagar" valor={pesos(r.interesPendiente)} marca={ORO} />
                                {r.vencidas > 0 ? (
                                    <Dato tono="mala" etiqueta="Cuotas vencidas" valor={`${r.vencidas}`}
                                        detalle={r.enMora ? `${r.enMora} marcada(s) en mora` : 'Sin pagar y con fecha pasada'} />
                                ) : (
                                    <Dato etiqueta="Próxima cuota" valor={r.proxima ? pesos(r.proxima.valor) : 'Pagado'}
                                        detalle={r.proxima ? `Cuota ${r.proxima.n} · vence ${fechaCorta(r.proxima.fechaLimite)}` : 'Todas las cuotas pagadas'} />
                                )}
                            </>
                        )}
                    </div>

                    <div>
                        <div className="h-52">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={barras} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                                    <CartesianGrid {...PROPS_GRILLA} />
                                    <XAxis dataKey="etiqueta" {...PROPS_EJE_X} interval={barras.length > 12 ? 1 : 0} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                                    <YAxis {...PROPS_EJE_Y} ticks={ticks} domain={[0, tope]} tickFormatter={(v) => pesos(v)} />
                                    <Tooltip content={<TooltipCuota />} cursor={{ fill: TEMA_GRAFICO.grilla }} />
                                    {ORDEN.map((k) => (
                                        <Bar key={k} dataKey={k} stackId="c" maxBarSize={24} isAnimationActive={false} shape={SEG[k]} />
                                    ))}
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600 mt-1">
                            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL }} />Capital</span>
                            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: ORO }} />Intereses</span>
                            {!proyectado && <>
                                <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-[3px] bg-gray-500" />Pagada</span>
                                <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-[3px] border border-gray-500 bg-gray-500/20" />Por pagar</span>
                            </>}
                        </div>
                    </div>

                    <div className="overflow-auto max-h-80 rounded-xl border border-gray-100">
                        <table className="w-full text-xs">
                            <thead className="bg-gray-50 text-gray-600 sticky top-0 text-[10px] uppercase tracking-wide">
                                <tr>
                                    <th scope="col" className="px-3 py-2 text-left">Cuota</th>
                                    {!proyectado && <th scope="col" className="px-3 py-2 text-left">Vence</th>}
                                    <th scope="col" className="px-3 py-2 text-right">Valor cuota</th>
                                    <th scope="col" className="px-3 py-2 text-right">Capital</th>
                                    <th scope="col" className="px-3 py-2 text-right">Intereses</th>
                                    {!proyectado && <th scope="col" className="px-3 py-2 text-right">Pagado</th>}
                                    <th scope="col" className="px-3 py-2 text-right">Saldo final</th>
                                    <th scope="col" className="px-3 py-2 text-center">Estado</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filas.map((f) => {
                                    const b = BADGE[f.estado] || BADGE.Pendiente;
                                    return (
                                        <tr key={`${f.n}-${f.fechaLimite}`} className={f.vencida ? 'bg-red-50/50' : f.pagada ? '' : 'bg-white'}>
                                            <td className="px-3 py-2 font-semibold text-gray-800 tabular-nums">{f.n}</td>
                                            {!proyectado && <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{fechaCorta(f.fechaLimite)}</td>}
                                            <td className="px-3 py-2 text-right tabular-nums font-semibold text-gray-900">{pesos(f.valor)}</td>
                                            <td className="px-3 py-2 text-right tabular-nums text-gray-700">{pesos(f.capital)}</td>
                                            <td className="px-3 py-2 text-right tabular-nums text-gray-700">{pesos(f.interes)}</td>
                                            {!proyectado && <td className="px-3 py-2 text-right tabular-nums text-gray-700">{f.pagado ? pesos(f.pagado) : '—'}</td>}
                                            <td className="px-3 py-2 text-right tabular-nums text-gray-700">{pesos(f.saldoFinal)}</td>
                                            <td className="px-3 py-2 text-center whitespace-nowrap">
                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${b.clase}`}>
                                                    {f.pagada && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                                                    {(f.estado === 'Mora' || f.vencida) && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                                                    {f.vencida && f.estado === 'Pendiente' ? 'Vencida' : b.texto}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot className="bg-gray-50 font-bold text-gray-800">
                                <tr>
                                    <td className="px-3 py-2" colSpan={proyectado ? 1 : 2}>Total</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{pesos(r.valorTotal)}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{pesos(filas.reduce((t, f) => t + f.capital, 0))}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{pesos(r.interesTotal)}</td>
                                    {!proyectado && <td className="px-3 py-2 text-right tabular-nums">{pesos(r.pagado)}</td>}
                                    <td className="px-3 py-2" colSpan={2} />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
            )}
        </section>
    );
}
