import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, PieChart, Pie, LabelList } from 'recharts';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { Card } from '../ui/Card';
import SectionHeader from '../ui/SectionHeader';
import { cn } from '../../utils/cn';
import { SITUACIONES, MESES_CORTOS, serieMensual, totalesPorSituacion } from '../../utils/pagosAnalitica';
import { pesos } from '../../utils/pesos';
import { acomodarEtiqueta } from '../../utils/graficos';

/**
 * Recaudo y cartera por mes — el panel gráfico de Pagos.
 *
 * Es interactivo en un sentido concreto: no es un dibujo al lado de la tabla, es
 * otra forma de manejar los MISMOS filtros. Tocar una barra filtra por ese mes;
 * tocar una porción (o su etiqueta) filtra por situación. Lo que se toque aquí
 * aparece en la barra de filtros y en las tarjetas, y viceversa.
 *
 * ── CADA GRÁFICO IGNORA EL FILTRO QUE ÉL MISMO MANEJA ───────────────────────
 *
 * Si al elegir marzo las barras se redujeran a la de marzo, el gráfico dejaría
 * de servir para elegir otro mes. Por eso las barras reciben las filas sin el
 * filtro de mes (y sin el de situación: ese solo las atenúa), y el anillo recibe
 * las filas sin el de situación pero con el de mes. Mismo criterio que el mes en
 * foco de las matrices de ahorros y cuotas.
 *
 * ── LA REGLA ES LA DE LAS TARJETAS ──────────────────────────────────────────
 *
 * Todo sale de utils/pagosAnalitica.js, la misma función que alimenta las
 * tarjetas. Un gráfico con su propia idea de "mora" acabaría contradiciendo a la
 * tarjeta de al lado.
 */

const COLOR = { pagada: '#15803d', alDia: '#60a5fa', mora: '#dc2626', otra: '#9ca3af' };
const ETIQUETA = { pagada: 'Pagadas', alDia: 'Pendientes al día', mora: 'En mora', otra: 'Otras' };
// Etiquetas del gráfico con el formato completo de la app («$1.234.568»).
const corto = (n) => pesos(Math.abs(Number(n) || 0));

/** Tooltip de las barras. Definido FUERA del componente: dentro se remonta en cada render. */
const TooltipBarras = ({ active, payload, metrica }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="min-w-[190px] rounded-lg border border-gray-100 bg-white p-3 shadow-xl">
            <p className="mb-1.5 text-xs font-bold text-gray-800">{d.mes} {d.anio}</p>
            {SITUACIONES.filter((s) => d.det[s].n > 0).map((s) => (
                <p key={s} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 text-gray-600">
                        <span className="inline-block h-2 w-2 rounded-full" style={{ background: COLOR[s] }} />
                        {ETIQUETA[s]}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-gray-900">
                        {d.det[s].n} · {pesos(d.det[s].valor)}
                    </span>
                </p>
            ))}
            <p className="mt-1.5 border-t border-gray-100 pt-1.5 text-[10px] text-gray-400">
                {metrica === 'valor' ? 'Barras en pesos' : 'Barras en número de cuotas'} · toca para filtrar
            </p>
        </div>
    );
};

// Etiquetas de los gráficos. Módulo-nivel por la misma razón que los tooltips.
// Total del mes sobre cada barra: en pesos abreviados o en número de cuotas, según la
// medida elegida. Lo lleva una línea invisible (ver más abajo).
// En un teléfono doce barras caben en ~300 px y las etiquetas de barras contiguas se
// pisaban: allí van más pequeñas y, si aún no caben, escalonadas (ver acomodarEtiqueta).
const EtiquetaTotal = ({ x, y, value, index, metrica, estrecho, cuantos, lienzo }) => {
    if (!(Number(value) > 0)) return null;
    const texto = metrica === 'valor' ? corto(value) : String(value);
    // En pesos completos la cifra es larga: se achica o se escalona para no montarse sobre la vecina.
    const { tamano, subir } = acomodarEtiqueta({ texto, fontSize: estrecho ? 8 : 9, index, cuantos, lienzo: Number(lienzo) || 0 });
    return (
        <text x={Number(x)} y={Number(y) - 6 - subir} textAnchor="middle" fontSize={tamano} fontWeight={700} fill="#374151">
            {texto}
        </text>
    );
};

// Marca del eje X: el mes y, bajo él, el año solo donde cambia (la primera barra y cada
// enero). El año en la misma línea ("Ene 27") alargaba el texto y las marcas vecinas se
// tocaban en un teléfono.
const TickMes = ({ x, y, payload, datos }) => {
    const d = datos[payload?.index];
    if (!d) return null;
    return (
        <g transform={`translate(${x},${y})`}>
            <text textAnchor="middle" dy={12} fontSize={10} fontWeight={600} fill="#6b7280">{MESES_CORTOS[d.mesIndice]}</text>
            {(payload.index === 0 || d.mesIndice === 0) && (
                <text textAnchor="middle" dy={23} fontSize={9} fontWeight={700} fill="#9ca3af">{d.anio}</text>
            )}
        </g>
    );
};

// Porcentaje dentro de la porción del anillo. Las porciones de menos del 6 % no llevan
// etiqueta: no caben, y ya están en las etiquetas de abajo y en el tooltip.
const RAD = Math.PI / 180;
const EtiquetaAnillo = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, clave }) => {
    if (!(percent >= 0.06)) return null;
    const r = innerRadius + (outerRadius - innerRadius) / 2;
    const claro = clave === 'alDia' || clave === 'otra'; // azul claro y gris: texto oscuro
    return (
        <text
            x={cx + r * Math.cos(-midAngle * RAD)} y={cy + r * Math.sin(-midAngle * RAD)}
            textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={800}
            fill={claro ? '#111827' : '#ffffff'} style={{ pointerEvents: 'none' }}
        >
            {Math.round(percent * 100)}%
        </text>
    );
};

const TooltipAnillo = ({ active, payload, total, metrica }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    // El porcentaje sigue la medida con que se dibuja el anillo: si el anillo está en pesos y
    // el tooltip hablara de cuotas, la etiqueta de la porción y el tooltip se contradirían.
    const pct = total > 0 ? ((d.v / total) * 100).toFixed(1).replace('.', ',') : '0';
    return (
        <div className="rounded-lg border border-gray-100 bg-white p-3 shadow-xl">
            <p className="text-xs font-bold text-gray-800">{ETIQUETA[d.clave]}</p>
            <p className="font-mono text-xs font-semibold text-gray-900">{d.n} cuotas · {pesos(d.valor)}</p>
            <p className="mt-0.5 text-[10px] text-gray-400">{pct}% {metrica === 'valor' ? 'del valor' : 'de las cuotas'}</p>
        </div>
    );
};

const sonIguales = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

const PagosPanel = ({
    filasBarras,      // filas sin filtro de mes ni de situación
    filasAnillo,      // filas sin filtro de situación (con el de mes)
    ctx,              // { hoy, conPago, parseFecha }
    mesesFoco,        // nombres de mes seleccionados, p. ej. ['Marzo']
    situacionFoco,    // situaciones seleccionadas, p. ej. ['mora']
    onAlternarMes,    // (nombreDelMes) => void
    onSituacion,      // (arregloDeSituaciones) => void   ([] = quitar)
    abierto, onAbrir, // el panel se puede plegar; la página recuerda la decisión
}) => {
    const [metrica, setMetrica] = useState('valor'); // 'valor' | 'n'
    const [estrecho, setEstrecho] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 639px)').matches);
    // Ancho real del gráfico: la línea no le pasa a sus etiquetas el tamaño del lienzo.
    const [anchoGrafico, setAnchoGrafico] = useState(0);
    useEffect(() => {
        const mq = window.matchMedia?.('(max-width: 639px)');
        if (!mq) return undefined;
        const alCambiar = (e) => setEstrecho(e.matches);
        mq.addEventListener('change', alCambiar);
        return () => mq.removeEventListener('change', alCambiar);
    }, []);

    const { meses, sinUbicar } = useMemo(() => serieMensual(filasBarras, ctx), [filasBarras, ctx]);
    const totales = useMemo(() => totalesPorSituacion(filasAnillo, ctx), [filasAnillo, ctx]);

    const datos = useMemo(() => meses.map((m) => ({
        etiqueta: m.etiqueta, mes: m.mes, anio: m.anio, mesIndice: m.mesIndice,
        det: { pagada: m.pagada, alDia: m.alDia, mora: m.mora, otra: m.otra },
        pagada: m.pagada[metrica], alDia: m.alDia[metrica], mora: m.mora[metrica], otra: m.otra[metrica],
        total: m.pagada[metrica] + m.alDia[metrica] + m.mora[metrica] + m.otra[metrica],
    })), [meses, metrica]);

    const hayOtras = datos.some((d) => d.det.otra.n > 0);
    const series = SITUACIONES.filter((s) => s !== 'otra' || hayOtras);
    const anillo = SITUACIONES.filter((s) => totales[s].n > 0).map((s) => ({ clave: s, n: totales[s].n, valor: totales[s].valor, v: totales[s][metrica] }));

    const hayFocoMes = mesesFoco.length > 0;
    const hayFocoSit = situacionFoco.length > 0;
    // El centro dice lo mismo que la etiqueta de la porción verde: sigue la medida elegida.
    // Antes decía siempre el porcentaje por cuotas (27 %) mientras la porción, dibujada en
    // pesos, decía 30 %: dos cifras distintas para "pagadas" en el mismo gráfico.
    const sumaAnillo = anillo.reduce((acc, a) => acc + a.v, 0);
    const pagadaAnillo = anillo.find((a) => a.clave === 'pagada')?.v ?? 0;
    const pctPagadas = sumaAnillo > 0 ? Math.round((pagadaAnillo / sumaAnillo) * 100) : 0;

    // El clic se resuelve por la barra tocada, NO por el estado de hover del gráfico.
    // Recharts calcula el "índice activo" al pasar el cursor; en un teléfono (o con un
    // clic sin movimiento previo) ese estado va por detrás del dedo y elige otro mes.
    // Probado con toques reales: el manejador del gráfico entero disparaba a la vez que
    // el de la barra, con el mes del hover anterior, y alternaba dos meses a la vez.
    // Por eso solo responde la barra (cada segmento sabe de qué mes es).
    const alClickSegmento = (entrada) => {
        const mes = entrada?.payload?.mes ?? entrada?.mes;
        if (mes) onAlternarMes(mes);
    };
    const alternarSituacion = (s) => onSituacion(sonIguales(situacionFoco, [s]) ? [] : [s]);

    const resumen = hayFocoMes ? `Mostrando ${mesesFoco.join(', ')}` : 'Todos los meses';

    return (
        <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:px-5">
                <SectionHeader
                    icono={BarChart3}
                    titulo="Recaudo y cartera por mes"
                    subtitulo={abierto ? `${resumen} · toca una barra para filtrar la tabla por ese mes` : 'Gráficos ocultos'}
                />
                <div className="flex items-center gap-2">
                    {abierto && (
                        <div role="group" aria-label="Medir en" className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-semibold">
                            {[['valor', 'Pesos'], ['n', 'Cuotas']].map(([k, t]) => (
                                <button
                                    key={k}
                                    type="button"
                                    aria-pressed={metrica === k}
                                    onClick={() => setMetrica(k)}
                                    className={cn('rounded-md px-3 py-1.5 transition-colors',
                                        metrica === k ? 'bg-white text-brand-primary shadow-sm' : 'text-gray-500 hover:text-gray-800')}
                                >
                                    {t}
                                </button>
                            ))}
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={() => onAbrir(!abierto)}
                        aria-expanded={abierto}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                    >
                        {abierto ? <>Ocultar <ChevronUp className="h-3.5 w-3.5" /></> : <>Mostrar <ChevronDown className="h-3.5 w-3.5" /></>}
                    </button>
                </div>
            </div>

            {abierto && (datos.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-gray-500">
                    No hay cuotas con fecha utilizable para graficar con los filtros actuales.
                    {sinUbicar > 0 && <span className="mt-1 block text-xs text-amber-700">{sinUbicar} cuota(s) sin fecha o mes legible.</span>}
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 lg:divide-x divide-gray-100">
                    {/* Barras apiladas por mes */}
                    <div className="p-4 sm:p-5 lg:col-span-2">
                        <div role="img" aria-label={`Cuotas por mes y situación, en ${metrica === 'valor' ? 'pesos' : 'número de cuotas'}`} style={{ height: 260 }}>
                            <ResponsiveContainer width="100%" height="100%" onResize={(w) => setAnchoGrafico(w)}>
                                <ComposedChart data={datos} margin={{ top: 28, right: 8, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                                    <XAxis
                                        dataKey="etiqueta" axisLine={false} tickLine={false} interval={0} height={34}
                                        tick={<TickMes datos={datos} />}
                                    />
                                    <YAxis
                                        axisLine={false} tickLine={false} width={metrica === 'valor' ? 80 : 32}
                                        tick={{ fill: '#9ca3af', fontSize: 10 }}
                                        tickFormatter={(v) => (metrica === 'valor' ? corto(v) : v)}
                                        allowDecimals={false}
                                        domain={[0, 'auto']}
                                    />
                                    <Tooltip content={<TooltipBarras metrica={metrica} />} cursor={{ fill: 'rgba(22,101,52,0.06)' }} />
                                    {series.map((s) => (
                                        <Bar key={s} dataKey={s} stackId="a" fill={COLOR[s]} isAnimationActive animationDuration={450} onClick={alClickSegmento} cursor="pointer">
                                            {datos.map((d) => {
                                                const mesAtenuado = hayFocoMes && !mesesFoco.includes(d.mes);
                                                const sitAtenuada = hayFocoSit && !situacionFoco.includes(s);
                                                return <Cell key={d.etiqueta} fillOpacity={mesAtenuado || sitAtenuada ? 0.25 : 1} />;
                                            })}
                                        </Bar>
                                    ))}
                                    {/* El total de cada mes va en una línea invisible, no colgado del último segmento
                                        de la pila: Recharts no dibuja la etiqueta de un segmento de altura cero, y
                                        en los meses sin mora ese segmento mide cero. Una línea pasa siempre por el
                                        total. Sin trazo, sin puntos y fuera del tooltip. */}
                                    <Line
                                        dataKey="total" stroke="none" dot={false} activeDot={false}
                                        isAnimationActive={false} legendType="none" tooltipType="none"
                                    >
                                        <LabelList dataKey="total" content={<EtiquetaTotal metrica={metrica} estrecho={estrecho} cuantos={datos.length} lienzo={anchoGrafico} />} />
                                    </Line>
                                </ComposedChart>
                            </ResponsiveContainer>
                        </div>
                        {sinUbicar > 0 && (
                            <p className="mt-1 text-[11px] text-amber-700">
                                {sinUbicar} cuota(s) sin fecha o mes legible no aparecen en las barras (sí en la tabla).
                            </p>
                        )}
                    </div>

                    {/* Anillo de situación + etiquetas que filtran */}
                    <div className="flex flex-col items-center p-4 sm:p-5">
                        <div className="relative w-full" style={{ height: 190 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={anillo} dataKey="v" nameKey="clave"
                                        innerRadius={52} outerRadius={82} paddingAngle={2} stroke="none"
                                        labelLine={false}
                                        label={(p) => <EtiquetaAnillo {...p} clave={p.clave ?? p.payload?.clave} />}
                                        onClick={(d) => alternarSituacion(d.clave)}
                                        style={{ cursor: 'pointer' }}
                                        animationDuration={450}
                                    >
                                        {anillo.map((a) => (
                                            <Cell
                                                key={a.clave}
                                                fill={COLOR[a.clave]}
                                                fillOpacity={hayFocoSit && !situacionFoco.includes(a.clave) ? 0.25 : 1}
                                            />
                                        ))}
                                    </Pie>
                                    <Tooltip content={<TooltipAnillo total={anillo.reduce((acc, a) => acc + a.v, 0)} metrica={metrica} />} />
                                </PieChart>
                            </ResponsiveContainer>
                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                <span className="text-2xl font-black tabular-nums text-gray-900">{pctPagadas}%</span>
                                <span className="text-[10px] font-semibold text-gray-400">pagadas por {metrica === 'valor' ? 'valor' : 'cuotas'}</span>
                            </div>
                        </div>

                        {/* Las etiquetas son el camino por teclado: botones reales. */}
                        <ul className="mt-2 w-full space-y-1.5">
                            {SITUACIONES.filter((s) => s !== 'otra' || totales.otra.n > 0).map((s) => {
                                const activa = sonIguales(situacionFoco, [s]);
                                return (
                                    <li key={s}>
                                        <button
                                            type="button"
                                            onClick={() => alternarSituacion(s)}
                                            aria-pressed={activa}
                                            className={cn(
                                                'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors',
                                                activa ? 'border-brand-primary bg-brand-primary/5' : 'border-gray-200 hover:bg-gray-50'
                                            )}
                                        >
                                            <span className="flex items-center gap-2 font-semibold text-gray-700">
                                                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLOR[s] }} />
                                                {ETIQUETA[s]}
                                            </span>
                                            <span className="font-mono tabular-nums text-gray-900">
                                                <strong>{totales[s].n}</strong>
                                                <span className="ml-1.5 text-gray-400">{corto(totales[s].valor)}</span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                        <p className="mt-2 text-center text-[10px] leading-snug text-gray-400">
                            «Pagadas» suma lo cobrado; el resto, lo que se debe. Una pendiente vencida con un pago ya registrado ese mes cuenta al día, no en mora.
                        </p>
                    </div>
                </div>
            ))}
        </Card>
    );
};

export default PagosPanel;
