import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Layers } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { COLOR_MARCA, TEMA_GRAFICO, cascada, ticksBonitos } from '../../utils/graficos';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// «Cómo se formó tu saldo» en Mi cuenta: una cascada que reemplaza a «Composición del Patrimonio» (que repetía las
// sumas de la banda verde). Lo que entró sube y lo que salió baja, y la última barra es el saldo: así se ve en un solo
// gráfico cuánto puso el socio, cuánto le dio el fondo y cuánto le costó pagar tarde.
// Colores validados con el validador de paletas (verde ahorro, oro aporte, azul intereses, morado devoluciones y rojo
// para lo que se pierde por mora: todas las parejas ≥ 15 de diferencia y ≥ 3:1 sobre blanco). Como dos parejas quedan
// en la franja de 6–8 bajo daltonismo rojo-verde, cada barra lleva además su nombre en el eje y su cifra encima: el
// color nunca es la única pista. El total va en el verde profundo de marca.
const COLOR_PASO = {
    ahorro: '#059669',
    recargo: '#dc2626',
    aporte: '#d97706',
    distribucion: '#0284c7',
    devolucion: '#7c3aed',
    descuento: '#dc2626',
    salida: '#64748b',
    total: COLOR_MARCA.profundo,
};
const SegmentoPaso = crearSegmento({ serie: 'valor', orden: ['valor'], relleno: (d) => COLOR_PASO[d.clave] || COLOR_MARCA.primario });
const conSigno = (v) => `${v < 0 ? '−' : ''}${pesos(Math.abs(v))}`;

const TooltipPaso = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.etiqueta}
        filas={[{ color: COLOR_PASO[d.clave], etiqueta: d.total ? 'Resultado' : d.delta < 0 ? 'Resta' : 'Suma', valor: conSigno(d.delta) }]}
        pie={d.total ? undefined : { etiqueta: 'Acumulado', valor: conSigno(d.acum) }} />;
};

/**
 * `pasos`: salida de `pasosCascada` (utils/miCuenta.js). `etiquetaTotal`: «Saldo de hoy» sin filtros, «Movimiento del
 * período» con filtros (entonces el total es lo que cambió el saldo en esos movimientos, no el saldo).
 */
export default function CascadaSaldo({ pasos, etiquetaTotal = 'Saldo de hoy', subtitulo }) {
    const datos = useMemo(() => {
        const c = cascada(pasos);
        const tot = c.barras[c.barras.length - 1];
        tot.etiqueta = etiquetaTotal;
        return c;
    }, [pasos, etiquetaTotal]);
    const hayAlgo = pasos.some((p) => Math.round(p.valor) !== 0);
    if (!hayAlgo) return null;
    const tope = Math.max(0, ...datos.barras.map((b) => b.base + b.valor));
    const { ticks, tope: topeEje } = ticksBonitos(tope);

    return (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3 min-w-0" aria-label="Cómo se formó tu saldo">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h2 className="text-base font-bold text-brand-primary flex items-center gap-2"><Layers className="h-5 w-5" /> Cómo se formó tu saldo</h2>
                    <p className="text-[11px] text-gray-500">{subtitulo || 'Lo que pusiste, lo que te dio el fondo y lo que salió. Pesos COP.'}</p>
                </div>
                <div className="text-right">
                    <div className="text-[11px] text-gray-500">{etiquetaTotal}</div>
                    <div className={`text-lg font-black tabular-nums ${datos.total < 0 ? 'text-red-700' : 'text-gray-900'}`}>{conSigno(datos.total)}</div>
                </div>
            </div>
            <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={datos.barras} margin={{ top: 28, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} height={42}
                            tickFormatter={(t) => (t.length > 14 ? `${t.slice(0, 13)}…` : t)} />
                        <YAxis ticks={ticks} domain={[0, topeEje]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipPaso />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                        <Bar dataKey="base" stackId="c" fill="transparent" isAnimationActive={false} />
                        <Bar dataKey="valor" stackId="c" maxBarSize={32} isAnimationActive={false} shape={SegmentoPaso}>
                            <LabelList dataKey="delta" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={datos.barras.length} formato={conSigno} />} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                {datos.barras.map((b) => (
                    <li key={b.clave} className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm" style={{ background: COLOR_PASO[b.clave] }} />{b.etiqueta}
                    </li>
                ))}
            </ul>
            <TablaDeDatos
                columnas={[{ clave: 'paso', etiqueta: 'Concepto' }, { clave: 'monto', etiqueta: 'Suma o resta', alinear: 'der' }, { clave: 'acum', etiqueta: 'Acumulado', alinear: 'der' }]}
                filas={datos.barras.map((b) => ({ paso: b.etiqueta, monto: conSigno(b.delta), acum: conSigno(b.acum) }))} />
        </section>
    );
}
