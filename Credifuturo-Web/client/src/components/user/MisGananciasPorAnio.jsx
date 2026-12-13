import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';
import { COLOR_FUENTE_GANANCIA, TEMA_GRAFICO, acomodarEtiqueta, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { agruparPorAnio, construirMovimientos } from '../../utils/miCuenta';
import { FUENTES_GANANCIA, SIN_DESGLOSE, misGananciasPorAnio } from '../../utils/misGananciasAnuales';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// ─── Tus ganancias del fondo año a año (Mi Panel) ──────────────────────────────
// Pedido de Vladi (13 dic 2026): la gráfica de ganancias año a año se mueve de Nuestro Fondo a Mi Panel «ya que solo
// debe mostrar lo que le corresponde a cada socio». Cada barra es lo de ESTE socio: lo que el fondo le devolvió en
// intereses cada año y, en el año en curso, su parte estimada del reparto. Las reglas están en
// utils/misGananciasAnuales.js; aquí solo se dibujan.
//
// Interacción: pasar el cursor (o tocar) muestra el desglose; un clic en una barra la fija y abre su detalle abajo; los
// botones de la leyenda encienden y apagan cada fuente, y totales, etiquetas y variaciones se recalculan.
// Mi Panel no tiene filtro de años: con un año por barra, todos caben.

const ORDEN = FUENTES_GANANCIA.map((f) => f.clave);
const NOMBRE = { ...Object.fromEntries(FUENTES_GANANCIA.map((f) => [f.clave, f.etiqueta])), [SIN_DESGLOSE]: 'Sin desglose por fuente' };
const COLOR = { ...COLOR_FUENTE_GANANCIA, [SIN_DESGLOSE]: TEMA_GRAFICO.ejeTexto };
const RESALTE = 'rgba(22,101,52,0.06)';

const rotuloAnio = (f) => (f.tipo === 'estimado' ? `${f.anio} · estimado` : `${f.anio}`);
const textoVariacion = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;

const TooltipAnio = ({ active, payload, series }) => {
    if (!active || !payload?.length) return null;
    const f = payload[0].payload;
    return (
        <TooltipGrafico titulo={rotuloAnio(f)}
            filas={series.filter((k) => f[k] > 0).map((k) => ({ color: COLOR[k], etiqueta: NOMBRE[k], valor: pesos(f[k]) }))}
            pie={{ etiqueta: f.variacion != null ? `Total · ${textoVariacion(f.variacion)} vs ${f.previo}` : 'Total', valor: pesos(f.total) }} />
    );
};

// Etiqueta sobre la barra: el total y, encima, la variación frente al año anterior. Se pinta una sola vez por barra,
// en el tramo que queda arriba del todo.
const EtiquetaTotal = ({ x, y, width, index, parentViewBox, datos, serie, series }) => {
    const f = datos[index];
    if (!f || !(f.total > 0)) return null;
    const tope = [...series].reverse().find((k) => f[k] > 0);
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
        </g>
    );
};

const MisGananciasPorAnio = ({ savings = [], aportes = [], fondo = null, parte = null, anioActual = new Date().getFullYear() }) => {
    const [activas, setActivas] = useState(ORDEN);
    const [fijado, setFijado] = useState(null);

    // Lo que el fondo le devolvió cada año: la misma cifra de «Intereses recibidos» en Mi cuenta.
    const recibidos = useMemo(() => {
        const movs = construirMovimientos(savings, aportes).filter((r) => r.tipo === 'distribucion');
        return agruparPorAnio(movs).lista;
    }, [savings, aportes]);

    const estimado = useMemo(() => {
        const d = parte?.estado === 'ok' ? parte.d : null;
        const v = Number(d?.miParte?.utilidad);
        return d && Number.isFinite(v) && v > 0 ? { anio: Number(d.periodo?.anio) || anioActual, valor: v } : null;
    }, [parte, anioActual]);

    // De dónde salió la ganancia del fondo cada año: el cierre guardado del año base y lo ganado en el año en curso.
    const mezclas = useMemo(() => {
        const m = {};
        const b = fondo?.baselines;
        // Sin el cierre del servidor, solo se conoce el de 2025 (las mismas cifras de respaldo del resto del panel).
        if (b && Number(b.anio)) m[Number(b.anio)] = { intereses: Number(b.intereses) || 0, nu: Number(b.nu) || 0, mora: Number(b.mora) || 0 };
        else m[2025] = { intereses: 1206913, nu: 1029139, mora: 0 };
        if (parte?.mezcla && estimado) m[estimado.anio] = parte.mezcla;
        return m;
    }, [fondo, parte, estimado]);

    const filas = useMemo(() => misGananciasPorAnio({ recibidos, estimado, mezclas, activas }), [recibidos, estimado, mezclas, activas]);

    if (parte?.estado === 'cargando' && recibidos.length === 0) return <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" aria-hidden="true" />;

    const datos = filas.map((f) => ({ ...f, rotulo: rotuloAnio(f) }));
    const hayDesglose = datos.some((f) => ORDEN.some((k) => f[k] > 0));
    const haySinDesglose = datos.some((f) => f[SIN_DESGLOSE] > 0);
    const series = [...(haySinDesglose ? [SIN_DESGLOSE] : []), ...activas];
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.map((f) => f.total)));
    const elegido = datos.find((f) => f.anio === fijado) || datos[datos.length - 1] || null;
    const primero = datos[0];
    const crecimientoTotal = elegido && primero && elegido !== primero && primero.total > 0
        ? ((elegido.total - primero.total) / primero.total) * 100 : null;

    const alternar = (k) => setActivas((prev) => {
        if (prev.includes(k)) return prev.length > 1 ? prev.filter((x) => x !== k) : prev; // siempre queda una encendida
        return ORDEN.filter((x) => x === k || prev.includes(x));
    });
    const alClic = (d) => { if (d?.anio) setFijado((prev) => (prev === d.anio ? null : d.anio)); };

    return (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col gap-4" aria-label="Tus ganancias del fondo año a año">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                        <TrendingUp className="h-4 w-4 text-brand-primary" aria-hidden="true" />Tus ganancias del fondo año a año
                    </h3>
                    <p className="text-[11px] text-gray-500">
                        Lo que el fondo te devolvió en intereses cada año{estimado ? ` y tu parte estimada de ${estimado.anio}` : ''}. Pesos COP. Toca una barra para ver su detalle.
                    </p>
                </div>
                {hayDesglose && (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fuentes que suman al total">
                        {FUENTES_GANANCIA.map((f) => {
                            const on = activas.includes(f.clave);
                            return (
                                <button key={f.clave} type="button" onClick={() => alternar(f.clave)} aria-pressed={on}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${on ? 'border-gray-300 bg-white text-gray-800' : 'border-gray-200 bg-gray-50 text-gray-400 line-through'}`}>
                                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: on ? COLOR[f.clave] : '#d1d5db' }} aria-hidden="true" />
                                    {f.etiqueta}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {datos.length === 0 ? (
                <p className="text-sm text-gray-600">Cuando el fondo te acredite tu primera distribución de intereses, aquí verás cómo crecen tus ganancias año a año.</p>
            ) : (
                <>
                    <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={datos} margin={{ top: 40, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%"
                                onClick={(e) => alClic(datos.find((f) => f.rotulo === e?.activeLabel) || datos[Number(e?.activeTooltipIndex ?? e?.activeIndex)])}>
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="rotulo" interval={0} {...PROPS_EJE_X} />
                                <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                                <Tooltip content={<TooltipAnio series={series} />} cursor={{ fill: RESALTE }} />
                                {series.map((k) => (
                                    <Bar key={k} dataKey={k} stackId="g" maxBarSize={72} isAnimationActive={false} cursor="pointer"
                                        shape={crearSegmento({ serie: k, orden: series, relleno: () => COLOR[k], pendiente: (p) => p?.tipo === 'estimado' })}>
                                        <LabelList dataKey={k} content={<EtiquetaTotal datos={datos} serie={k} series={series} />} />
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
                                {series.filter((k) => k !== SIN_DESGLOSE || elegido[k] > 0).map((k) => (
                                    <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-gray-100">
                                        <span className="flex items-center gap-1.5 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR[k] }} aria-hidden="true" />{NOMBRE[k]}</span>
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
                                <p>Desde {primero.anio}, tus ganancias van {crecimientoTotal >= 0 ? 'arriba' : 'abajo'} un <b className="text-gray-900">{textoVariacion(crecimientoTotal).replace(/^[+−]/, '')}</b>.</p>
                            )}
                            {elegido.tipo === 'estimado' && <p className="text-gray-500">El año aún no cierra: es lo que te correspondería hoy del reparto, no un pago. La cifra final la decide la asamblea.</p>}
                            {elegido.tipo === 'recibido' && <p className="text-gray-500">Es lo que el fondo te acreditó en intereses ese año.</p>}
                        </div>
                    )}

                    <p className="text-[11px] text-gray-500 leading-snug -mt-1">
                        {hayDesglose && 'Cada barra se parte según de dónde ganó el fondo ese año: el reparto te llega en un solo valor. '}
                        {estimado && 'El año en curso se dibuja claro porque es una estimación. '}
                        {haySinDesglose && 'Los años sin el cierre del fondo guardado van en gris, sin desglose.'}
                    </p>

                    <TablaDeDatos
                        columnas={[
                            { clave: 'anio', etiqueta: 'Año' },
                            ...series.map((k) => ({ clave: k, etiqueta: NOMBRE[k], alinear: 'der' })),
                            { clave: 'total', etiqueta: 'Total', alinear: 'der' },
                            { clave: 'variacion', etiqueta: 'Frente al anterior', alinear: 'der' },
                        ]}
                        filas={datos.map((f) => ({
                            anio: f.rotulo,
                            ...Object.fromEntries(series.map((k) => [k, pesos(f[k])])),
                            total: pesos(f.total),
                            variacion: f.variacion == null ? '—' : textoVariacion(f.variacion),
                        }))} />
                </>
            )}
        </section>
    );
};

export default MisGananciasPorAnio;
