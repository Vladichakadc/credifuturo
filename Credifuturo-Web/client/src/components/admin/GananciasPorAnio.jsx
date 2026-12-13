import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';
import { COLOR_FUENTE_GANANCIA, TEMA_GRAFICO, acomodarEtiqueta, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { computeFundProjection } from '../../utils/fundProjection';
import { FUENTES_GANANCIA, gananciasPorAnio } from '../../utils/gananciasAnuales';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// ─── Ganancias del fondo año a año ────────────────────────────────────────────
// Pedido de Vladi (13 dic 2026): «una gráfica comparativa de intereses devueltos en el 2025 y el total de utilidad del
// 2026 y de los siguientes años para que cada socio pueda ver la evolución de las ganancias del fondo año a año»,
// con etiquetas, colores corporativos, interactiva y sincronizada con los filtros. Las cifras y sus reglas están en
// utils/gananciasAnuales.js; aquí solo se dibujan.
//
// Interacción: pasar el cursor (o tocar) muestra el desglose; un clic en una barra la fija y abre su detalle abajo;
// los botones de la leyenda encienden y apagan cada fuente, y totales, etiquetas y variaciones se recalculan con lo
// que queda encendido. Las barras siguen el filtro de años de la página.

const ORDEN = FUENTES_GANANCIA.map((f) => f.clave);
const NOMBRE = Object.fromEntries(FUENTES_GANANCIA.map((f) => [f.clave, f.etiqueta]));
const RESALTE = 'rgba(22,101,52,0.06)';

const rotuloAnio = (f) => (f.tipo === 'enCurso' ? `${f.anio} · hasta hoy` : f.tipo === 'agendado' ? `${f.anio} · agendado` : `${f.anio}`);
const textoVariacion = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;

const TooltipAnio = ({ active, payload, activas }) => {
    if (!active || !payload?.length) return null;
    const f = payload[0].payload;
    return (
        <TooltipGrafico titulo={rotuloAnio(f)}
            filas={activas.filter((k) => f[k] > 0).map((k) => ({ color: COLOR_FUENTE_GANANCIA[k], etiqueta: NOMBRE[k], valor: pesos(f[k]) }))}
            pie={{ etiqueta: f.variacion != null ? `Total · ${textoVariacion(f.variacion)} vs ${f.previo}` : 'Total', valor: pesos(f.total) }} />
    );
};

// Etiqueta sobre la barra: el total y, encima, la variación frente a la barra anterior. Se pinta una sola vez por
// barra, en el tramo que queda arriba del todo.
const EtiquetaTotal = ({ x, y, width, index, parentViewBox, datos, serie, activas }) => {
    const f = datos[index];
    if (!f || !(f.total > 0)) return null;
    const tope = [...activas].reverse().find((k) => f[k] > 0);
    if (tope !== serie) return null;
    const texto = pesos(f.total);
    const barra = Number(width) || 0;
    const { tamano, subir } = acomodarEtiqueta({ texto, fontSize: 11, index, cuantos: datos.length, lienzo: Number(parentViewBox?.width) || 0, barra });
    const cx = Number(x) + barra / 2;
    const base = Number(y) - 6 - subir;
    return (
        <g>
            <text x={cx} y={base} textAnchor="middle" fontSize={tamano} fontWeight={700} fill={TEMA_GRAFICO.tinta}>{texto}</text>
            {f.variacion != null && (
                <text x={cx} y={base - tamano - 3} textAnchor="middle" fontSize={10} fontWeight={700} fill={f.variacion >= 0 ? '#047857' : '#b91c1c'}>
                    {f.variacion >= 0 ? '▲' : '▼'} {textoVariacion(f.variacion)}
                </text>
            )}
            {f.tipo === 'agendado' && (
                <text x={cx} y={base - tamano - 3} textAnchor="middle" fontSize={10} fill={TEMA_GRAFICO.ejeTexto}>ya registrado</text>
            )}
        </g>
    );
};

const GananciasPorAnio = ({ stats, execStats, yearCmp, selectedYears = [], anioActual = new Date().getFullYear() }) => {
    const [activas, setActivas] = useState(ORDEN);
    const [fijado, setFijado] = useState(null);

    const base = useMemo(() => ({
        anio: Number(stats?.baselines?.anio) || 2025,
        intereses: Number(stats?.baselines?.intereses) || 1206913,
        nu: Number(stats?.baselines?.nu) || 1029139,
        mora: Number(stats?.baselines?.mora) || 0,
    }), [stats]);

    // El año en curso, con la misma fuente que «Ganancia del año» (utils/fundProjection.js). Sin executive-stats no
    // hay cifra del año: se dibuja solo lo cerrado y lo agendado, y la tarjeta lo dice.
    const actual = useMemo(() => {
        const proy = computeFundProjection({ exec: execStats, stats, anioActual });
        if (!proy) return null;
        return { anio: anioActual, intereses: proy.intCobradosAnio, nu: Number(stats?.rentabilidadCajaNU) || 0, mora: proy.moraYtdReal };
    }, [execStats, stats, anioActual]);

    const { filas, baseFueraDelFiltro } = useMemo(() => gananciasPorAnio({
        base, actual, siguientes: yearCmp?.siguientesAnios || [], aniosSeleccionados: selectedYears, fuentes: activas,
    }), [base, actual, yearCmp, selectedYears, activas]);

    if (!stats) return <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" aria-hidden="true" />;

    const datos = filas.map((f) => ({ ...f, rotulo: rotuloAnio(f) }));
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.map((f) => f.total)));
    const porDefecto = datos.find((f) => f.tipo === 'enCurso') || datos[datos.length - 1] || null;
    const elegido = datos.find((f) => f.anio === fijado) || porDefecto;
    const primero = datos[0];
    const crecimientoTotal = elegido && primero && elegido !== primero && elegido.tipo !== 'agendado' && primero.total > 0
        ? ((elegido.total - primero.total) / primero.total) * 100 : null;

    const alternar = (k) => setActivas((prev) => {
        if (prev.includes(k)) return prev.length > 1 ? prev.filter((x) => x !== k) : prev; // siempre queda una encendida
        return ORDEN.filter((x) => x === k || prev.includes(x));
    });
    const alClic = (d) => { if (d?.anio) setFijado((prev) => (prev === d.anio ? null : d.anio)); };

    return (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col gap-4" aria-label="Ganancias del fondo año a año">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                        <TrendingUp className="h-4 w-4 text-brand-primary" aria-hidden="true" />Ganancias del fondo año a año
                    </h3>
                    <p className="text-[11px] text-gray-500">
                        Lo que ganó el fondo cada año, por fuente, desde los intereses devueltos en {base.anio}. Pesos COP. Toca una barra para ver su detalle.
                    </p>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fuentes que suman al total">
                    {FUENTES_GANANCIA.map((f) => {
                        const on = activas.includes(f.clave);
                        return (
                            <button key={f.clave} type="button" onClick={() => alternar(f.clave)} aria-pressed={on}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${on ? 'border-gray-300 bg-white text-gray-800' : 'border-gray-200 bg-gray-50 text-gray-400 line-through'}`}>
                                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: on ? COLOR_FUENTE_GANANCIA[f.clave] : '#d1d5db' }} aria-hidden="true" />
                                {f.etiqueta}
                            </button>
                        );
                    })}
                </div>
            </div>

            {datos.length < 2 && !actual && (
                <p className="text-[11px] text-gray-500">La ganancia de {anioActual} todavía se está calculando.</p>
            )}

            <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={datos} margin={{ top: 40, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%"
                        onClick={(e) => alClic(datos.find((f) => f.rotulo === e?.activeLabel) || datos[Number(e?.activeTooltipIndex ?? e?.activeIndex)])}>
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="rotulo" interval={0} {...PROPS_EJE_X} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipAnio activas={activas} />} cursor={{ fill: RESALTE }} />
                        {activas.map((k) => (
                            <Bar key={k} dataKey={k} stackId="g" maxBarSize={72} isAnimationActive={false} cursor="pointer"
                                shape={crearSegmento({ serie: k, orden: activas, relleno: () => COLOR_FUENTE_GANANCIA[k], pendiente: (p) => p?.tipo === 'agendado' })}>
                                <LabelList dataKey={k} content={<EtiquetaTotal datos={datos} serie={k} activas={activas} />} />
                            </Bar>
                        ))}
                    </BarChart>
                </ResponsiveContainer>
            </div>

            {elegido && (
                <div className="rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-700 flex flex-col gap-2" aria-live="polite">
                    <div className="flex items-baseline justify-between gap-3 flex-wrap">
                        <span className="font-semibold text-gray-900">{rotuloAnio(elegido)}</span>
                        <span className="text-lg font-semibold text-gray-900 tabular-nums">{pesos(elegido.total)}</span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                        {activas.map((k) => (
                            <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-gray-100">
                                <span className="flex items-center gap-1.5 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_FUENTE_GANANCIA[k] }} aria-hidden="true" />{NOMBRE[k]}</span>
                                <b className="text-gray-900 tabular-nums">{pesos(elegido[k])}</b>
                            </div>
                        ))}
                    </div>
                    {elegido.variacion != null && (
                        <p className="flex items-center gap-1">
                            {elegido.variacion >= 0
                                ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                                : <ArrowDownRight className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />}
                            <span><b className={elegido.variacion >= 0 ? 'text-emerald-700' : 'text-red-700'}>{textoVariacion(elegido.variacion)}</b> frente a {elegido.previo}
                                {' '}({elegido.variacion >= 0 ? '+' : '−'}{pesos(Math.abs(elegido.total - (datos.find((f) => f.anio === elegido.previo)?.total || 0)))}).</span>
                        </p>
                    )}
                    {crecimientoTotal != null && elegido.previo !== primero.anio && (
                        <p>Desde {primero.anio}, las ganancias van {crecimientoTotal >= 0 ? 'arriba' : 'abajo'} un <b className="text-gray-900">{textoVariacion(crecimientoTotal).replace(/^[+−]/, '')}</b>.</p>
                    )}
                    {elegido.tipo === 'enCurso' && <p className="text-gray-500">El año aún no cierra: es lo ganado hasta hoy.</p>}
                    {elegido.tipo === 'agendado' && <p className="text-gray-500">No es un resultado: son los intereses ya agendados o cobrados por adelantado{elegido.nu > 0 ? ' y el cierre NU guardado' : ''}. Crece a medida que se prestan más créditos.</p>}
                </div>
            )}

            <p className="text-[11px] text-gray-500 leading-snug -mt-1">
                Sigue el filtro de años de arriba.{baseFueraDelFiltro && ` ${base.anio} se muestra siempre porque es el punto de partida.`}
                {' '}Los años agendados se dibujan claros: solo cuentan lo ya registrado.
            </p>

            <TablaDeDatos
                columnas={[
                    { clave: 'anio', etiqueta: 'Año' },
                    ...activas.map((k) => ({ clave: k, etiqueta: NOMBRE[k], alinear: 'der' })),
                    { clave: 'total', etiqueta: 'Total', alinear: 'der' },
                    { clave: 'variacion', etiqueta: 'Frente al anterior', alinear: 'der' },
                ]}
                filas={datos.map((f) => ({
                    anio: f.rotulo,
                    ...Object.fromEntries(activas.map((k) => [k, pesos(f[k])])),
                    total: pesos(f.total),
                    variacion: f.variacion == null ? '—' : textoVariacion(f.variacion),
                }))} />
        </section>
    );
};

export default GananciasPorAnio;
