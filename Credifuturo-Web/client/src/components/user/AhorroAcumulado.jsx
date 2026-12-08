import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico } from '../charts/ChartKit';

// «¿Cómo ha crecido mi ahorro?» — el total acumulado mes a mes. El último punto es el «Total ahorrado» de la tarjeta
// (todas las filas del socio, aportes y devoluciones incluidos) y se escribe en grande Y sobre el propio punto: una
// línea sin su cifra final obliga a adivinarla. Línea de 2 px, relleno al 10 %, punto final de 8 px con anillo del
// color de la superficie, sin puntos intermedios (etiquetar solo el final). Verde de la marca, porque es ahorro.
const TooltipAcum = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.label} filas={[{ color: COLOR_MARCA.primario, etiqueta: 'Acumulado', valor: fmt(d.acum) }, { color: TEMA_GRAFICO.cursor, etiqueta: 'Ese mes', valor: `${d.flujo < 0 ? '−' : ''}${fmt(Math.abs(d.flujo))}` }]} />;
};

export default function AhorroAcumulado({ acumulado }) {
    const serie = acumulado?.serie || [];
    if (serie.length < 2) return null;
    const { ticks, tope } = ticksBonitos(Math.max(0, ...serie.map(s => s.acum)));
    const primero = serie[0], ultimo = serie[serie.length - 1];
    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3 mt-8" aria-label="Cómo ha crecido tu ahorro">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900">Cómo ha crecido tu ahorro</h3>
                    <p className="text-[11px] text-gray-500">Total acumulado mes a mes, de {primero.label} a {ultimo.label}. Pesos COP.</p>
                </div>
                <div className="text-right">
                    <div className="text-xs text-gray-500">Total ahorrado</div>
                    <div className="text-2xl font-semibold tracking-tight text-gray-900">{fmt(acumulado.total)}</div>
                </div>
            </div>
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={serie} margin={{ top: 28, right: 26, bottom: 0, left: 0 }}>
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="label" interval={serie.length > 14 ? Math.ceil(serie.length / 8) - 1 : 0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipAcum />} cursor={{ stroke: TEMA_GRAFICO.cursor, strokeWidth: 1 }} />
                        <Area type="monotone" dataKey="acum" stroke={COLOR_MARCA.primario} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill={COLOR_MARCA.primario} fillOpacity={0.1} dot={false} isAnimationActive={false} />
                        <ReferenceDot x={ultimo.label} y={ultimo.acum} r={4} fill={COLOR_MARCA.primario} stroke={TEMA_GRAFICO.superficie} strokeWidth={2} ifOverflow="visible"
                            label={{ value: fmtCorto(ultimo.acum), position: 'top', fontSize: 11, fontWeight: 600, fill: TEMA_GRAFICO.tinta }} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            <TablaDeDatos
                columnas={[{ clave: 'mes', etiqueta: 'Mes' }, { clave: 'flujo', etiqueta: 'Ese mes', alinear: 'der' }, { clave: 'acum', etiqueta: 'Acumulado', alinear: 'der' }]}
                filas={[...serie].reverse().map(s => ({ mes: s.label, flujo: `${s.flujo < 0 ? '−' : ''}${fmt(Math.abs(s.flujo))}`, acum: fmt(s.acum) }))} />
        </section>
    );
}
