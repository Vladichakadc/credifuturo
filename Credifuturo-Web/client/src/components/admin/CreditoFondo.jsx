import { useMemo, useState } from 'react';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList, PieChart, Pie, Cell,
} from 'recharts';
import { HandCoins, CalendarClock, ShieldCheck, Users, AlertTriangle, CheckCircle2, DollarSign, TrendingUp, CheckCircle } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { indicadoresFondo, motivoEstado, semaforoAlto, textoPct } from '../../utils/nuestroFondo';
import { actividadCredito } from '../../utils/inteligenciaFiltros';
import { COLOR_CONCEPTO, COLOR_MARCA } from '../../utils/graficos';
import {
    EtiquetaBarraPesos, TooltipGrafico, TablaDeDatos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA,
} from '../charts/ChartKit';
import { TerminoAyuda } from './GlosarioFondo';
import TarjetaInteligente from './TarjetaInteligente';

/**
 * «Crédito y cartera» de la página unificada de Inteligencia financiera (pedido de Vladi, 13 dic 2026: unir el
 * Panel ejecutivo de los socios con esta página).
 *
 * Trae del Panel ejecutivo lo que los socios leían allá y no existía aquí: lo prestado, los vencimientos de los
 * próximos meses, cuántos socios usan el crédito y qué tan repartida está la cartera. Lo prestado y los intereses
 * siguen el filtro de años (salen de las series por año de /admin/executive-stats); los vencimientos, la
 * penetración y la diversificación son una foto de hoy y lo dicen en su tarjeta.
 *
 * La diversificación es solo el agregado anónimo (los 3 mayores saldos frente al total), para cualquier rol: el
 * detalle con nombre y cédula de cada deudor sigue solo en el Panel ejecutivo del administrador.
 *
 * «Nuestro Fondo» (13 dic 2026): las cifras de arriba son ahora las tarjetas inteligentes del Panel Principal
 * (préstamos, cartera activa con su parte al día, cuotas recaudadas y mora), y la gráfica va con los colores de
 * Credifuturo. Los intereses cobrados y por cobrar pasaron a «Rentabilidad», para no mostrarlos dos veces.
 */

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const mesLabel = (ym) => {
    const [y, m] = String(ym).split('-').map(Number);
    return m >= 1 && m <= 12 ? `${MESES[m - 1]} ${String(y).slice(2)}` : String(ym);
};

const SelloFijo = ({ children }) => (
    <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
        {children}
    </span>
);

// Umbrales de la concentración de los 3 mayores saldos, los mismos del Panel ejecutivo.
const nivelConcentracion = (pct) => {
    if (pct > 60) return { texto: 'Alto', color: '#dc2626', clase: 'text-red-700', Icono: AlertTriangle };
    if (pct > 40) return { texto: 'Vigilar', color: COLOR_MARCA.oro, clase: 'text-amber-700', Icono: AlertTriangle };
    return { texto: 'Saludable', color: COLOR_MARCA.primario, clase: 'text-emerald-700', Icono: CheckCircle2 };
};

const CreditoFondo = ({ exec, stats = null, selectedYears = [], loading = false }) => {
    const act = useMemo(() => actividadCredito(exec, selectedYears), [exec, selectedYears]);
    const ind = useMemo(() => indicadoresFondo(stats), [stats]);
    // Barra señalada en la gráfica de vencimientos: el resto se atenúa para leer un mes a la vez.
    const [mesActivo, setMesActivo] = useState(null);
    // Cuotas vencidas ÷ cartera activa: el dato que el glosario llama PAR.
    const mora = Number(stats?.moraCarteraEPFiltro) || 0;
    const parPct = ind.carteraActiva > 0 ? (mora / ind.carteraActiva) * 100 : null;
    // El semáforo usa la misma medida que el veredicto (cartera en riesgo, ver fondoIndicadores.js): en verde hasta
    // el 3%, en amarillo entre el 3% y el 5% (aviso antes de que la señal del veredicto se apague) y en rojo sobre el 5%.
    const estadoPar = !stats || parPct == null ? undefined : parPct > 5 ? 'alerta' : parPct >= 3 ? 'atencion' : 'ok';
    if (!exec) {
        return <p className="py-6 text-center text-sm text-gray-400">No se pudo cargar la información de crédito.</p>;
    }
    const cartera = exec.cartera || { total: 0 };
    const vencimientos = exec.vencimientos || [];
    const flujo = exec.flujo30dias || { cuotas: 0, valor: 0 };
    const pen = exec.penetracion || { conCredito: 0, activos: 0 };
    const penPct = pen.activos > 0 ? (pen.conCredito / pen.activos) * 100 : null;
    const top3 = Number(exec.top3) || 0;
    const top3Pct = exec.top3Pct != null ? Number(exec.top3Pct) || 0 : (cartera.total > 0 ? (top3 / cartera.total) * 100 : 0);
    const nivel = nivelConcentracion(top3Pct);
    const antig = cartera.antiguedad || null;
    const provision = Number(cartera.provisionSugerida) || 0;
    const tramos = antig ? [
        { clave: 'hasta30', etiqueta: 'Hasta 30 días', reserva: '0%' },
        { clave: 'de31a90', etiqueta: '31 a 90 días', reserva: '10%' },
        { clave: 'de91a180', etiqueta: '91 a 180 días', reserva: '50%' },
        { clave: 'mas180', etiqueta: 'Más de 180 días', reserva: '100%' },
    ].map((t) => ({ ...t, cuotas: Number(antig[t.clave]?.cuotas) || 0, valor: Number(antig[t.clave]?.valor) || 0 })) : [];
    const vencidoTotal = tramos.reduce((s, t) => s + t.valor, 0);
    const periodo = selectedYears.length ? selectedYears.join(', ') : 'todos los años';
    const varios = act.porAnio.length > 1;

    return (
        <div className="space-y-4">
            {/* Lo que sí sigue el filtro de años */}
            <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-gray-500">
                    <HandCoins className="h-3.5 w-3.5" aria-hidden="true" /> Préstamos de {periodo} · sigue el filtro de años
                </p>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
                    <TarjetaInteligente
                        title="Préstamos entregados"
                        value={pesos(act.prestado)}
                        description={`${act.creditos} ${act.creditos === 1 ? 'crédito' : 'créditos'} · ${periodo}`}
                        icon={DollarSign}
                        color={COLOR_CONCEPTO.prestamo.texto}
                    />
                    <TarjetaInteligente
                        title="Cartera activa"
                        value={loading && !stats ? '...' : pesos(ind.carteraActiva)}
                        description={ind.carteraDiaPct == null
                            ? 'Por cobrar (capital + intereses)'
                            : `Por cobrar (capital + intereses) · ${pesos(ind.carteraDia)} al día (${textoPct(ind.carteraDiaPct, 0)})`}
                        icon={TrendingUp}
                        color="text-brand-primary"
                        progreso={ind.carteraDiaPct == null ? null : ind.carteraDiaPct / 100}
                        estado={ind.carteraDiaPct == null ? undefined : semaforoAlto(ind.carteraDiaPct, 95, 90)}
                        motivo={ind.carteraDiaPct == null ? null : motivoEstado('carteraDia', semaforoAlto(ind.carteraDiaPct, 95, 90))}
                    />
                    <TarjetaInteligente
                        title="Cuotas recaudadas"
                        value={loading && !stats ? '...' : pesos(stats?.totalCuotasPagadas || 0)}
                        description={`${stats?.recaudoCuotasCount || 0} pagos completados · ${periodo}`}
                        icon={CheckCircle}
                        color="text-brand-primary"
                    />
                    <TarjetaInteligente
                        title="Mora de cartera"
                        value={loading && !stats ? '...' : pesos(mora)}
                        description={parPct == null
                            ? 'Cuotas vencidas en los años marcados'
                            : `Cuotas vencidas · ${textoPct(parPct, 1)} de la cartera activa`}
                        icon={AlertTriangle}
                        color={COLOR_CONCEPTO.mora.texto}
                        textColor={mora > 0 ? COLOR_CONCEPTO.mora.texto : 'text-gray-900'}
                        estado={estadoPar}
                        motivo={motivoEstado('moraCartera', estadoPar)}
                        ayuda={<TerminoAyuda termino="par" />}
                    />
                </div>
                {varios && (
                    <div className="mt-2">
                        <TablaDeDatos
                            titulo="Ver año por año"
                            columnas={[
                                { clave: 'anio', etiqueta: 'Año' },
                                { clave: 'creditos', etiqueta: 'Créditos', alinear: 'der' },
                                { clave: 'prestado', etiqueta: 'Prestado', alinear: 'der' },
                                { clave: 'cobrados', etiqueta: 'Intereses cobrados', alinear: 'der' },
                                { clave: 'agendados', etiqueta: 'Intereses por cobrar', alinear: 'der' },
                            ]}
                            filas={act.porAnio.map((f) => ({
                                anio: f.anio,
                                creditos: f.creditos,
                                prestado: pesos(f.prestado),
                                cobrados: pesos(f.cobrados),
                                agendados: pesos(f.agendados),
                            }))}
                        />
                    </div>
                )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                {/* Calendario de vencimientos (antes en el Panel ejecutivo) */}
                <div className="rounded-2xl border border-gray-100 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                            <CalendarClock className="h-4 w-4 text-brand-primary" aria-hidden="true" /> Vencimientos de los próximos 6 meses
                        </h4>
                        <SelloFijo>Hoy · no cambia con los filtros</SelloFijo>
                    </div>
                    {vencimientos.length === 0 ? (
                        <div className="h-[200px] flex items-center justify-center text-sm text-gray-400">
                            Sin cuotas pendientes en los próximos 6 meses
                        </div>
                    ) : (
                        <div className="h-[200px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={vencimientos} margin={{ top: 30, right: 8, left: 0, bottom: 0 }}>
                                    <CartesianGrid {...PROPS_GRILLA} />
                                    <XAxis dataKey="mes" tickFormatter={mesLabel} {...PROPS_EJE_X} />
                                    <YAxis tickFormatter={pesos} {...PROPS_EJE_Y} domain={[0, 'auto']} />
                                    <Tooltip
                                        cursor={{ fill: 'rgba(22,101,52,0.06)' }}
                                        content={({ active, payload, label }) => (active && payload?.length ? (
                                            <TooltipGrafico
                                                titulo={mesLabel(label)}
                                                filas={[{ color: COLOR_MARCA.primario, etiqueta: 'Por recaudar', valor: pesos(payload[0].value) }]}
                                                pie={{ etiqueta: 'Cuotas', valor: payload[0].payload.cuotas }}
                                            />
                                        ) : null)}
                                    />
                                    <Bar
                                        dataKey="valor"
                                        radius={[4, 4, 0, 0]}
                                        maxBarSize={40}
                                        isAnimationActive={false}
                                        onMouseEnter={(_, i) => setMesActivo(i)}
                                        onMouseLeave={() => setMesActivo(null)}
                                        onClick={(_, i) => setMesActivo((a) => (a === i ? null : i))}
                                        cursor="pointer"
                                    >
                                        {vencimientos.map((v, i) => (
                                            <Cell
                                                key={v.mes}
                                                fill={COLOR_MARCA.primario}
                                                fillOpacity={mesActivo == null || mesActivo === i ? 1 : 0.35}
                                            />
                                        ))}
                                        <LabelList dataKey="valor" content={<EtiquetaBarraPesos cuantos={vencimientos.length} />} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                    <p className="mt-2 text-[11px] text-gray-500">
                        Próximos 30 días: <b className="text-gray-700">{pesos(flujo.valor)}</b> en {flujo.cuotas} {flujo.cuotas === 1 ? 'cuota' : 'cuotas'}
                    </p>
                    {vencimientos.length > 0 && (
                        <div className="mt-2">
                            <TablaDeDatos
                                columnas={[
                                    { clave: 'mes', etiqueta: 'Mes' },
                                    { clave: 'cuotas', etiqueta: 'Cuotas', alinear: 'der' },
                                    { clave: 'valor', etiqueta: 'Por recaudar', alinear: 'der' },
                                ]}
                                filas={vencimientos.map((v) => ({ mes: mesLabel(v.mes), cuotas: v.cuotas, valor: pesos(v.valor) }))}
                            />
                        </div>
                    )}
                </div>

                <div className="space-y-4">
                    {/* Penetración de crédito */}
                    <div className="rounded-2xl border border-gray-100 p-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <h4 className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                                <Users className="h-4 w-4 text-brand-primary" aria-hidden="true" /> Socios con crédito <TerminoAyuda termino="penetracion" />
                            </h4>
                            <SelloFijo>Hoy · no cambia con los filtros</SelloFijo>
                        </div>
                        <p className="text-2xl font-black text-gray-900 tabular-nums">{penPct === null ? '—' : textoPct(penPct)}</p>
                        <p className="text-xs font-semibold text-gray-500">
                            {pen.conCredito} de {pen.activos} socios activos tienen un préstamo vigente
                        </p>
                    </div>

                    {/* Antigüedad de lo vencido y provisión sugerida */}
                    {antig && (
                        <div className="rounded-2xl border border-gray-100 p-4">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <h4 className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                                    <ShieldCheck className="h-4 w-4 text-brand-primary" aria-hidden="true" /> Provisión sugerida <TerminoAyuda termino="provision" />
                                </h4>
                                <SelloFijo>Hoy · no cambia con los filtros</SelloFijo>
                            </div>
                            {vencidoTotal <= 0 ? (
                                <p className="py-2 text-sm font-semibold text-emerald-700">No hay cuotas vencidas: no hace falta reservar nada.</p>
                            ) : (
                                <>
                                    <p className="text-2xl font-black text-gray-900 tabular-nums">{pesos(provision)}</p>
                                    <p className="text-xs font-semibold text-gray-500">
                                        Lo que conviene apartar de la ganancia por si no se recuperan las cuotas más viejas
                                    </p>
                                    <ul className="mt-3 space-y-1.5">
                                        {tramos.map((t) => (
                                            <li key={t.clave} className="flex items-center justify-between gap-2 text-xs">
                                                <span className="text-gray-600">
                                                    {t.etiqueta} <span className="text-gray-400">· se reserva {t.reserva}</span>
                                                </span>
                                                <span className={`font-bold tabular-nums ${t.valor > 0 && (t.clave === 'de91a180' || t.clave === 'mas180') ? 'text-red-700' : 'text-gray-800'}`}>
                                                    {pesos(t.valor)} <span className="font-semibold text-gray-400">({t.cuotas})</span>
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            )}
                        </div>
                    )}

                    {/* Diversificación de la cartera (anónima) */}
                    <div className="rounded-2xl border border-gray-100 p-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <h4 className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                                <ShieldCheck className="h-4 w-4 text-brand-primary" aria-hidden="true" /> Qué tan repartida está la cartera
                            </h4>
                            <SelloFijo>Hoy · no cambia con los filtros</SelloFijo>
                        </div>
                        {cartera.total <= 0 ? (
                            <p className="py-4 text-center text-sm text-gray-400">Sin cartera pendiente</p>
                        ) : (
                            <div className="flex items-center gap-4">
                                <div className="relative h-[110px] w-[110px] flex-shrink-0" aria-hidden="true">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={[{ value: top3Pct }, { value: Math.max(0, 100 - top3Pct) }]}
                                                cx="50%" cy="50%" innerRadius="68%" outerRadius="92%"
                                                dataKey="value" isAnimationActive={false} stroke="none" startAngle={90} endAngle={-270}
                                            >
                                                <Cell fill={nivel.color} />
                                                <Cell fill="#e5e7eb" />
                                            </Pie>
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                                        <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400">Top 3</span>
                                        <span className="text-base font-black tabular-nums text-gray-900">{textoPct(top3Pct)}</span>
                                    </div>
                                </div>
                                <div className="min-w-0 flex-1 space-y-1.5">
                                    <p className={`flex items-center gap-1 text-xs font-black ${nivel.clase}`}>
                                        <nivel.Icono className="h-3.5 w-3.5" aria-hidden="true" /> {nivel.texto}
                                    </p>
                                    <p className="text-xs text-gray-600 leading-relaxed">
                                        Los 3 socios con mayor préstamo pendiente tienen el <b className="text-gray-900">{textoPct(top3Pct)}</b> de
                                        la cartera ({pesos(top3)} de {pesos(cartera.total)}). Por privacidad no se muestran nombres ni montos de otros socios.
                                    </p>
                                    <p className="text-[10px] text-gray-400">Saludable: menos de 40% · vigilar: 40% a 60% · alto: más de 60%</p>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CreditoFondo;
