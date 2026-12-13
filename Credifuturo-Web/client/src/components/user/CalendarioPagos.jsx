import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { calendarioPagos } from '../../utils/misCreditos';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// «Tus próximos pagos»: cuánto te toca pagar cada mes de los próximos 12, partido en capital (el azul de «préstamo»)
// e intereses (el oro de marca: el mismo par de «Cómo se paga tu crédito», que pasó el validador de paletas).
// Lo VENCIDO no va como barra: el rojo de mora y el oro quedan muy parecidos para la vista normal (ΔE 14 < 15 en el
// validador), así que lo ya vencido se dice arriba del gráfico con ícono y palabra, y el gráfico queda en dos colores.
// Todo reconcilia: vencido + barras + «más adelante» = lo que falta pagar de los préstamos vivos.
const AZUL = COLOR_CONCEPTO.prestamo.hex;
const ORO = COLOR_MARCA.oro;
const ORDEN = ['capital', 'interes'];
const SEG = {
    capital: crearSegmento({ serie: 'capital', orden: ORDEN, relleno: () => AZUL }),
    interes: crearSegmento({ serie: 'interes', orden: ORDEN, relleno: () => ORO }),
};

const TooltipMes = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={`${d.etiqueta} · ${d.cuotas} cuota${d.cuotas !== 1 ? 's' : ''}`}
        filas={[{ color: AZUL, etiqueta: 'Capital', valor: pesos(d.capital) }, { color: ORO, etiqueta: 'Intereses', valor: pesos(d.interes) }]}
        pie={{ etiqueta: 'Total del mes', valor: pesos(d.total) }} />;
};

export default function CalendarioPagos({ payments, vivos, hoy }) {
    const cal = useMemo(() => calendarioPagos(payments, hoy, { meses: 12, vivos }), [payments, vivos, hoy]);
    const barras = useMemo(() => cal.barras.map((b) => ({ ...b, total: b.capital + b.interes, techo: 1 })), [cal]);
    if (!(cal.total > 0)) return null;
    const totalVencido = cal.vencido.capital + cal.vencido.interes;
    const totalDespues = cal.despues.capital + cal.despues.interes;
    const enDoceMeses = barras.reduce((t, b) => t + b.total, 0);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...barras.map((b) => b.total)));

    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3" aria-label="Tus próximos pagos">
            <div>
                <h3 className="text-sm font-semibold text-gray-900">Tus próximos pagos</h3>
                <p className="text-[11px] text-gray-500">Lo que te toca pagar cada mes en los próximos 12 meses, por fecha máxima de pago. Pesos COP.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-gray-50 p-2.5">
                    <div className="text-[11px] text-gray-500">Próximos 12 meses</div>
                    <div className="text-base font-semibold tracking-tight text-gray-900 tabular-nums">{pesos(enDoceMeses)}</div>
                </div>
                <div className="rounded-lg bg-gray-50 p-2.5">
                    <div className="text-[11px] text-gray-500">Después de 12 meses</div>
                    <div className="text-base font-semibold tracking-tight text-gray-900 tabular-nums">{pesos(totalDespues)}</div>
                </div>
            </div>
            {totalVencido > 0 && (
                <p className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                    <span><strong>Vencido:</strong> {pesos(totalVencido)} en {cal.vencido.cuotas} cuota{cal.vencido.cuotas !== 1 ? 's' : ''} que ya debieron pagarse. No está en las barras.</span>
                </p>
            )}
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={barras} margin={{ top: 30, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipMes />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                        <Bar dataKey="capital" stackId="m" maxBarSize={24} isAnimationActive={false} shape={SEG.capital} />
                        <Bar dataKey="interes" stackId="m" maxBarSize={24} isAnimationActive={false} shape={SEG.interes} />
                        <Bar dataKey="techo" stackId="m" maxBarSize={24} isAnimationActive={false} fill="transparent">
                            <LabelList dataKey="total" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={barras.length} />} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL }} />Capital</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: ORO }} />Intereses</span>
            </div>
            <TablaDeDatos
                columnas={[{ clave: 'mes', etiqueta: 'Mes' }, { clave: 'cuotas', etiqueta: 'Cuotas', alinear: 'der' }, { clave: 'capital', etiqueta: 'Capital', alinear: 'der' }, { clave: 'interes', etiqueta: 'Intereses', alinear: 'der' }, { clave: 'total', etiqueta: 'Total', alinear: 'der' }]}
                filas={[
                    ...(totalVencido > 0 ? [{ mes: 'Vencido', cuotas: cal.vencido.cuotas, capital: pesos(cal.vencido.capital), interes: pesos(cal.vencido.interes), total: pesos(totalVencido) }] : []),
                    ...barras.map((b) => ({ mes: b.etiqueta, cuotas: b.cuotas, capital: pesos(b.capital), interes: pesos(b.interes), total: pesos(b.total) })),
                    ...(totalDespues > 0 ? [{ mes: 'Más adelante', cuotas: cal.despues.cuotas, capital: pesos(cal.despues.capital), interes: pesos(cal.despues.interes), total: pesos(totalDespues) }] : []),
                    ...(cal.sinFecha > 0 ? [{ mes: 'Sin fecha', cuotas: '', capital: '', interes: '', total: pesos(cal.sinFecha) }] : []),
                ]} />
        </section>
    );
}
