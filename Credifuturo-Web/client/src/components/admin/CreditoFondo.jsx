import React, { useMemo } from 'react';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList, PieChart, Pie, Cell,
} from 'recharts';
import { HandCoins, CalendarClock, ShieldCheck, Users, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { textoPct } from '../../utils/nuestroFondo';
import { actividadCredito } from '../../utils/inteligenciaFiltros';
import { COLOR_CONCEPTO } from '../../utils/graficos';
import {
    EtiquetaBarraPesos, TooltipGrafico, TablaDeDatos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA,
} from '../charts/ChartKit';
import { TerminoAyuda } from './GlosarioFondo';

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

const Cifra = ({ titulo, valor, detalle, ayuda }) => (
    <div className="rounded-xl border border-gray-100 bg-gray-50/70 px-4 py-3">
        <p className="flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-gray-500">{titulo}{ayuda}</p>
        <p className="mt-1 text-xl font-black text-gray-900 tabular-nums">{valor}</p>
        {detalle && <p className="mt-0.5 text-xs font-semibold text-gray-500 leading-snug">{detalle}</p>}
    </div>
);

// Umbrales de la concentración de los 3 mayores saldos, los mismos del Panel ejecutivo.
const nivelConcentracion = (pct) => {
    if (pct > 60) return { texto: 'Alto', color: '#dc2626', clase: 'text-red-700', Icono: AlertTriangle };
    if (pct > 40) return { texto: 'Vigilar', color: '#d97706', clase: 'text-amber-700', Icono: AlertTriangle };
    return { texto: 'Saludable', color: '#059669', clase: 'text-emerald-700', Icono: CheckCircle2 };
};

const CreditoFondo = ({ exec, selectedYears = [] }) => {
    const act = useMemo(() => actividadCredito(exec, selectedYears), [exec, selectedYears]);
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
    const periodo = selectedYears.length ? selectedYears.join(', ') : 'todos los años';
    const varios = act.porAnio.length > 1;

    return (
        <div className="space-y-4">
            {/* Lo que sí sigue el filtro de años */}
            <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-gray-500">
                    <HandCoins className="h-3.5 w-3.5" aria-hidden="true" /> Préstamos de {periodo} · sigue el filtro de años
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Cifra
                        titulo="Préstamos entregados"
                        valor={pesos(act.prestado)}
                        detalle={`${act.creditos} ${act.creditos === 1 ? 'crédito' : 'créditos'}`}
                    />
                    <Cifra
                        titulo="Intereses ya cobrados"
                        valor={pesos(act.interesesCobrados)}
                        detalle="Cuotas pagadas o abonadas"
                    />
                    <Cifra
                        titulo="Intereses por cobrar"
                        valor={pesos(act.interesesAgendados)}
                        detalle="Cuotas agendadas que aún no se pagan"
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
                                        cursor={{ fill: 'rgba(37,99,235,0.06)' }}
                                        content={({ active, payload, label }) => (active && payload?.length ? (
                                            <TooltipGrafico
                                                titulo={mesLabel(label)}
                                                filas={[{ color: COLOR_CONCEPTO.prestamo, etiqueta: 'Por recaudar', valor: pesos(payload[0].value) }]}
                                                pie={{ etiqueta: 'Cuotas', valor: payload[0].payload.cuotas }}
                                            />
                                        ) : null)}
                                    />
                                    <Bar dataKey="valor" fill={COLOR_CONCEPTO.prestamo} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>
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
