import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LineChart as IconoLinea } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico } from '../charts/ChartKit';

// «Evolución de tu saldo» en Mi cuenta: el saldo al cierre de cada mes, sobre TODO el historial (un filtro de año
// muestra esos meses con el saldo real que tenían, no un saldo recalculado desde cero). Una sola serie, un solo eje,
// línea de 2 px en el verde de marca con un área muy suave; el cursor muestra el saldo y lo que entró y salió ese mes.
const VERDE = COLOR_MARCA.primario;
const ROJO = '#dc2626';
const AHORRO = '#059669';

const TooltipMes = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    const filas = [{ color: VERDE, etiqueta: 'Saldo al cierre', valor: pesos(d.saldo) }];
    if (d.entradas > 0) filas.push({ color: AHORRO, etiqueta: 'Entró', valor: pesos(d.entradas) });
    if (d.salidas > 0) filas.push({ color: ROJO, etiqueta: 'Salió', valor: `−${pesos(d.salidas)}` });
    return <TooltipGrafico titulo={d.etiqueta} filas={filas} pie={d.entradas || d.salidas ? undefined : { etiqueta: 'Sin movimientos', valor: '' }} />;
};

export default function EvolucionSaldo({ puntos, titulo = 'Evolución de tu saldo', nota }) {
    const datos = useMemo(() => puntos.map((p) => ({ ...p, saldoEje: Math.max(0, p.saldo) })), [puntos]);
    if (datos.length < 2) return null;
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.map((p) => p.saldo)));
    const primero = datos[0];
    const ultimo = datos[datos.length - 1];
    const cambio = ultimo.saldo - (primero.saldo - primero.neto);
    const cadaCuanto = Math.max(0, Math.ceil(datos.length / 12) - 1);

    return (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3 min-w-0" aria-label={titulo}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h2 className="text-base font-bold text-brand-primary flex items-center gap-2"><IconoLinea className="h-5 w-5" /> {titulo}</h2>
                    <p className="text-[11px] text-gray-500">Saldo al cierre de cada mes, de {primero.etiqueta} a {ultimo.etiqueta}. Pesos COP.</p>
                </div>
                <div className="text-right">
                    <div className="text-[11px] text-gray-500">{cambio < 0 ? 'Bajó en el período' : 'Creció en el período'}</div>
                    <div className={`text-lg font-black tabular-nums ${cambio < 0 ? 'text-red-700' : 'text-gray-900'}`}>{cambio < 0 ? '−' : '+'}{pesos(Math.abs(cambio))}</div>
                </div>
            </div>
            <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={datos} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <defs>
                            <linearGradient id="relleno-saldo" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={VERDE} stopOpacity={0.18} />
                                <stop offset="100%" stopColor={VERDE} stopOpacity={0.02} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="etiqueta" interval={cadaCuanto} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipMes />} cursor={{ stroke: TEMA_GRAFICO.cursor, strokeWidth: 1 }} />
                        <Area type="monotone" dataKey="saldoEje" stroke={VERDE} strokeWidth={2} fill="url(#relleno-saldo)" isAnimationActive={false}
                            dot={false} activeDot={{ r: 4, fill: VERDE, stroke: TEMA_GRAFICO.superficie, strokeWidth: 2 }} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            {nota && <p className="text-[11px] text-gray-500">{nota}</p>}
            <TablaDeDatos
                columnas={[{ clave: 'mes', etiqueta: 'Mes' }, { clave: 'entradas', etiqueta: 'Entró', alinear: 'der' }, { clave: 'salidas', etiqueta: 'Salió', alinear: 'der' }, { clave: 'saldo', etiqueta: 'Saldo al cierre', alinear: 'der' }]}
                filas={[...datos].reverse().map((p) => ({
                    mes: p.etiqueta,
                    entradas: p.entradas ? pesos(p.entradas) : '—',
                    salidas: p.salidas ? `−${pesos(p.salidas)}` : '—',
                    saldo: pesos(p.saldo),
                }))} />
        </section>
    );
}
