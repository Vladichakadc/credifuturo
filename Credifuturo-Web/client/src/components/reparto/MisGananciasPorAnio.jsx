import { useEffect, useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Sigma, TrendingUp } from 'lucide-react';
import { COLOR_FUENTE_GANANCIA, TEMA_GRAFICO, acomodarEtiqueta, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { agruparPorAnio, construirMovimientos } from '../../utils/miCuenta';
import { FUENTES_GANANCIA, SIN_DESGLOSE, misGananciasPorAnio } from '../../utils/misGananciasAnuales';
import { filtrarYAcumular } from '../../utils/miReparto';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// ─── Tus ganancias del fondo año a año (Reparto de Utilidades) ─────────────────
// Pedido de Vladi (13 dic 2026): la gráfica vuelve de Mi Panel al Reparto de Utilidades, junto al rendimiento del
// socio, y se vuelve interactiva con filtros y con «la sumatoria total de las ganancias de todos los años».
//
// Cada barra es lo de ESTE socio: lo que el fondo le devolvió en intereses cada año y, en el año en curso, su parte
// estimada del reparto. Las reglas están en utils/misGananciasAnuales.js; el filtro y el acumulado, en utils/miReparto.js.
//
// Interacción:
//   · «Desde»: primer año que se muestra. Total, acumulado y variaciones se recalculan con lo visible.
//   · «Estimado del año»: incluye o deja fuera la parte del año en curso, que aún no es un pago.
//   · «Acumulado»: una línea con la suma corrida, año tras año, sobre el mismo eje en pesos (no hay segundo eje).
//   · Las fuentes (intereses, NU, mora) se encienden y apagan; un clic en una barra la fija y abre su detalle.
//   · `anioResaltado` (el filtro Año de la página) fija ese año al cambiarlo.

const ORDEN = FUENTES_GANANCIA.map((f) => f.clave);
const NOMBRE = { ...Object.fromEntries(FUENTES_GANANCIA.map((f) => [f.clave, f.etiqueta])), [SIN_DESGLOSE]: 'Sin desglose por fuente' };
const COLOR = { ...COLOR_FUENTE_GANANCIA, [SIN_DESGLOSE]: TEMA_GRAFICO.ejeTexto };
// La línea del acumulado: un azul profundo que no se confunde con el verde, el morado ni el dorado de las fuentes
// (validado con el validador de paleta de dataviz junto a ellas, modo claro).
const COLOR_ACUMULADO = '#1d4ed8';
const RESALTE = 'rgba(22,101,52,0.06)';

const rotuloAnio = (f) => (f.tipo === 'estimado' ? `${f.anio} · estimado` : `${f.anio}`);
const textoVariacion = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;

const TooltipAnio = ({ active, payload, series, conAcumulado }) => {
    if (!active || !payload?.length) return null;
    const f = payload[0].payload;
    const filas = series.filter((k) => f[k] > 0).map((k) => ({ color: COLOR[k], etiqueta: NOMBRE[k], valor: pesos(f[k]) }));
    if (conAcumulado) filas.push({ color: COLOR_ACUMULADO, etiqueta: 'Acumulado hasta aquí', valor: pesos(f.acumulado) });
    return (
        <TooltipGrafico titulo={rotuloAnio(f)} filas={filas}
            pie={{ etiqueta: f.variacionVisible != null ? `Total del año · ${textoVariacion(f.variacionVisible)} vs ${f.previo}` : 'Total del año', valor: pesos(f.total) }} />
    );
};

// Etiqueta sobre la barra: el total y, encima, la variación frente al año anterior visible. Una sola vez por barra,
// en el tramo que queda arriba.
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
            {f.variacionVisible != null && (
                <text x={cx} y={base - tamano - 3} textAnchor="middle" fontSize={10} fontWeight={700} fill={f.variacionVisible >= 0 ? '#047857' : '#b91c1c'}>
                    {f.variacionVisible >= 0 ? '▲' : '▼'} {textoVariacion(f.variacionVisible)}
                </text>
            )}
        </g>
    );
};

// El acumulado se rotula solo en su último punto: es la sumatoria de todos los años visibles.
const EtiquetaAcumulado = ({ x, y, index, datos }) => {
    if (index !== datos.length - 1 || datos.length < 2) return null;
    return (
        <text x={Number(x) - 8} y={Number(y) - 10} textAnchor="end" fontSize={11} fontWeight={700} fill={TEMA_GRAFICO.tinta}>
            {pesos(datos[index].acumulado)}
        </text>
    );
};

const Interruptor = ({ activo, onClick, color, children }) => (
    <button type="button" onClick={onClick} aria-pressed={activo}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${activo ? 'border-gray-300 bg-white text-gray-800' : 'border-gray-200 bg-gray-50 text-gray-400 line-through'}`}>
        {color && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: activo ? color : '#d1d5db' }} aria-hidden="true" />}
        {children}
    </button>
);

/**
 * @param {object} p
 * @param {Array} p.savings        ahorros del socio (GET /admin/my/savings)
 * @param {Array} p.aportes        aportes iniciales (GET /admin/my/initial-contributions)
 * @param {object|null} p.baselines  cierre guardado del año base del fondo ({anio, intereses, nu, mora})
 * @param {{anio:number, valor:number}|null} p.estimado  su parte estimada del año en curso
 * @param {{intereses, nu, mora}|null} p.mezclaEstimado  de dónde ganó el fondo en el año en curso
 * @param {number|null} p.anioResaltado  el año del filtro de la página
 * @param {boolean} p.cargando
 */
const MisGananciasPorAnio = ({ savings = [], aportes = [], baselines = null, estimado = null, mezclaEstimado = null, anioResaltado = null, cargando = false }) => {
    const [activas, setActivas] = useState(ORDEN);
    const [fijado, setFijado] = useState(null);
    const [desde, setDesde] = useState(null);
    const [conEstimado, setConEstimado] = useState(true);
    const [conAcumulado, setConAcumulado] = useState(true);

    // Lo que el fondo le devolvió cada año: la misma cifra de «Intereses recibidos» en Mi cuenta.
    const recibidos = useMemo(() => {
        const movs = construirMovimientos(savings, aportes).filter((r) => r.tipo === 'distribucion');
        return agruparPorAnio(movs).lista;
    }, [savings, aportes]);

    const est = useMemo(() => {
        const v = Number(estimado?.valor);
        return estimado && Number.isFinite(v) && v > 0 ? { anio: Number(estimado.anio), valor: v } : null;
    }, [estimado]);

    // De dónde salió la ganancia del fondo cada año: el cierre guardado del año base y lo ganado en el año en curso.
    const mezclas = useMemo(() => {
        const m = {};
        // Sin el cierre del servidor, solo se conoce el de 2025 (las mismas cifras de respaldo del resto del panel).
        if (baselines && Number(baselines.anio)) m[Number(baselines.anio)] = { intereses: Number(baselines.intereses) || 0, nu: Number(baselines.nu) || 0, mora: Number(baselines.mora) || 0 };
        else m[2025] = { intereses: 1206913, nu: 1029139, mora: 0 };
        if (mezclaEstimado && est) m[est.anio] = mezclaEstimado;
        return m;
    }, [baselines, mezclaEstimado, est]);

    const todas = useMemo(() => misGananciasPorAnio({ recibidos, estimado: est, mezclas, activas }), [recibidos, est, mezclas, activas]);
    const vista = useMemo(() => filtrarYAcumular(todas, { desde, incluirEstimado: conEstimado }), [todas, desde, conEstimado]);

    // El filtro Año de la página fija esa barra (si está visible).
    useEffect(() => {
        if (anioResaltado != null) setFijado(Number(anioResaltado));
    }, [anioResaltado]);

    if (cargando && recibidos.length === 0) return <div className="h-80 rounded-2xl bg-gray-100 animate-pulse" aria-hidden="true" />;

    const visiblesAnios = new Set(vista.filas.map((f) => f.anio));
    const datos = vista.filas.map((f) => ({
        ...f,
        rotulo: rotuloAnio(f),
        // La variación solo se muestra frente a un año que también se ve: si el filtro lo oculta, comparar confunde.
        variacionVisible: f.previo != null && visiblesAnios.has(f.previo) ? f.variacion : null,
    }));
    const hayDesglose = datos.some((f) => ORDEN.some((k) => f[k] > 0));
    const haySinDesglose = datos.some((f) => f[SIN_DESGLOSE] > 0);
    const series = [...(haySinDesglose ? [SIN_DESGLOSE] : []), ...activas];
    const lineaAcumulado = conAcumulado && datos.length >= 2;
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.map((f) => (lineaAcumulado ? f.acumulado : f.total))));
    const elegido = datos.find((f) => f.anio === fijado) || datos[datos.length - 1] || null;
    const primero = datos[0];
    const crecimientoTotal = elegido && elegido.tipo !== 'estimado' && primero && elegido !== primero && primero.total > 0
        ? ((elegido.total - primero.total) / primero.total) * 100 : null;
    const aniosTodos = todas.map((f) => f.anio);

    const alternar = (k) => setActivas((prev) => {
        if (prev.includes(k)) return prev.length > 1 ? prev.filter((x) => x !== k) : prev; // siempre queda una encendida
        return ORDEN.filter((x) => x === k || prev.includes(x));
    });
    const alClic = (d) => { if (d?.anio) setFijado((prev) => (prev === d.anio ? null : d.anio)); };
    const rango = datos.length > 1 ? `${datos[0].anio} a ${datos[datos.length - 1].anio}` : datos[0] ? `${datos[0].anio}` : '';

    return (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col gap-4" aria-label="Tus ganancias del fondo año a año">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                        <TrendingUp className="h-4 w-4 text-brand-primary" aria-hidden="true" />Tus ganancias del fondo año a año
                    </h3>
                    <p className="text-[11px] text-gray-500">
                        Lo que el fondo te devolvió en intereses cada año{est ? ` y tu parte estimada de ${est.anio}` : ''}. Pesos COP. Toca una barra para ver su detalle.
                    </p>
                </div>
                {datos.length > 0 && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2 text-right" aria-live="polite">
                        <p className="text-[11px] font-semibold text-emerald-800 flex items-center justify-end gap-1"><Sigma className="h-3.5 w-3.5" aria-hidden="true" />Total de {rango}</p>
                        <p className="text-xl font-bold text-gray-900 tabular-nums">{pesos(vista.total)}</p>
                        {vista.estimado > 0 && (
                            <p className="text-[11px] text-gray-600 tabular-nums">{pesos(vista.recibido)} recibido + {pesos(vista.estimado)} estimado</p>
                        )}
                    </div>
                )}
            </div>

            {todas.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px]" role="group" aria-label="Filtros de la gráfica">
                    {aniosTodos.length > 1 && (
                        <label className="inline-flex items-center gap-1.5 font-semibold text-gray-600">
                            Desde
                            <select value={desde ?? ''} onChange={(e) => setDesde(e.target.value === '' ? null : Number(e.target.value))}
                                className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-[11px] font-semibold text-gray-800">
                                <option value="">Todos los años</option>
                                {aniosTodos.map((a) => <option key={a} value={a}>{a}</option>)}
                            </select>
                        </label>
                    )}
                    {est && <Interruptor activo={conEstimado} onClick={() => setConEstimado((v) => !v)}>Estimado de {est.anio}</Interruptor>}
                    {todas.length > 1 && <Interruptor activo={conAcumulado} onClick={() => setConAcumulado((v) => !v)} color={COLOR_ACUMULADO}>Acumulado</Interruptor>}
                    {hayDesglose && (
                        <span className="inline-flex flex-wrap gap-1.5" role="group" aria-label="Fuentes que suman al total">
                            {FUENTES_GANANCIA.map((f) => (
                                <Interruptor key={f.clave} activo={activas.includes(f.clave)} onClick={() => alternar(f.clave)} color={COLOR[f.clave]}>{f.etiqueta}</Interruptor>
                            ))}
                        </span>
                    )}
                </div>
            )}

            {hayDesglose && (
                <p className="text-[11px] text-gray-500 leading-snug">
                    <b className="text-gray-600">Recargos por mora de otros socios:</b> es lo que pagan los socios que se atrasan en su ahorro. El fondo lo cuenta
                    como ganancia y lo reparte entre todos; no es un descuento a ti. Si te atrasas, tu propia penalización se resta de tu utilidad y aparece en tu extracto, no aquí.
                </p>
            )}

            {datos.length === 0 ? (
                <p className="text-sm text-gray-600">
                    {todas.length > 0
                        ? 'Con estos filtros no queda ningún año. Cambia «Desde» o vuelve a incluir el estimado.'
                        : 'Cuando el fondo te acredite tu primera distribución de intereses, aquí verás cómo crecen tus ganancias año a año.'}
                </p>
            ) : (
                <>
                    <div className="h-80">
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={datos} margin={{ top: 40, right: 12, bottom: 0, left: 0 }} barCategoryGap="28%"
                                onClick={(e) => alClic(datos.find((f) => f.rotulo === e?.activeLabel) || datos[Number(e?.activeTooltipIndex ?? e?.activeIndex)])}>
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="rotulo" interval={0} {...PROPS_EJE_X} />
                                <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={pesos} {...PROPS_EJE_Y} />
                                <Tooltip content={<TooltipAnio series={series} conAcumulado={lineaAcumulado} />} cursor={{ fill: RESALTE }} />
                                {series.map((k) => (
                                    <Bar key={k} dataKey={k} stackId="g" maxBarSize={72} isAnimationActive={false} cursor="pointer"
                                        shape={crearSegmento({ serie: k, orden: series, relleno: () => COLOR[k], pendiente: (p) => p?.tipo === 'estimado' })}>
                                        <LabelList dataKey={k} content={<EtiquetaTotal datos={datos} serie={k} series={series} />} />
                                    </Bar>
                                ))}
                                {lineaAcumulado && (
                                    <Line type="linear" dataKey="acumulado" name="Acumulado" stroke={COLOR_ACUMULADO} strokeWidth={2}
                                        dot={{ r: 4, fill: COLOR_ACUMULADO, stroke: TEMA_GRAFICO.superficie, strokeWidth: 2 }}
                                        activeDot={{ r: 5, fill: COLOR_ACUMULADO, stroke: TEMA_GRAFICO.superficie, strokeWidth: 2 }} isAnimationActive={false}>
                                        <LabelList dataKey="acumulado" content={<EtiquetaAcumulado datos={datos} />} />
                                    </Line>
                                )}
                            </ComposedChart>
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
                            {elegido.variacionVisible != null && (
                                <p className="flex items-center gap-1">
                                    {elegido.variacionVisible >= 0
                                        ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                                        : <ArrowDownRight className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />}
                                    <span><b className={elegido.variacionVisible >= 0 ? 'text-emerald-700' : 'text-red-700'}>{textoVariacion(elegido.variacionVisible)}</b> frente a {elegido.previo}
                                        {' '}({elegido.variacionVisible >= 0 ? '+' : '−'}{pesos(Math.abs(elegido.total - (datos.find((f) => f.anio === elegido.previo)?.total || 0)))}).</span>
                                </p>
                            )}
                            {datos.length > 1 && <p>De {datos[0].anio} a {elegido.anio} llevas <b className="text-gray-900 tabular-nums">{pesos(elegido.acumulado)}</b> en ganancias del fondo.</p>}
                            {crecimientoTotal != null && elegido.previo !== primero.anio && (
                                <p>Desde {primero.anio}, tus ganancias van {crecimientoTotal >= 0 ? 'arriba' : 'abajo'} un <b className="text-gray-900">{textoVariacion(crecimientoTotal).replace(/^[+−]/, '')}</b>.</p>
                            )}
                            {elegido.tipo === 'estimado' && <p className="text-gray-500">El año aún no cierra: es lo que te correspondería hoy del reparto, no un pago. La cifra final la decide la asamblea. Se comparará con los años anteriores cuando termine el año.</p>}
                            {elegido.tipo === 'recibido' && <p className="text-gray-500">Es lo que el fondo te acreditó en intereses ese año.</p>}
                        </div>
                    )}

                    <p className="text-[11px] text-gray-500 leading-snug -mt-1">
                        {hayDesglose && 'Cada barra se parte según de dónde ganó el fondo ese año: el reparto te llega en un solo valor. '}
                        {est && conEstimado && 'El año en curso se dibuja claro porque es una estimación. '}
                        {lineaAcumulado && 'La línea azul suma año tras año: su último punto es el total de todos los años que ves. '}
                        {haySinDesglose && 'Los años sin el cierre del fondo guardado van en gris, sin desglose.'}
                    </p>

                    <TablaDeDatos
                        columnas={[
                            { clave: 'anio', etiqueta: 'Año' },
                            ...series.map((k) => ({ clave: k, etiqueta: NOMBRE[k], alinear: 'der' })),
                            { clave: 'total', etiqueta: 'Total', alinear: 'der' },
                            { clave: 'acumulado', etiqueta: 'Acumulado', alinear: 'der' },
                            { clave: 'variacion', etiqueta: 'Frente al anterior', alinear: 'der' },
                        ]}
                        filas={[
                            ...datos.map((f) => ({
                                anio: f.rotulo,
                                ...Object.fromEntries(series.map((k) => [k, pesos(f[k])])),
                                total: pesos(f.total),
                                acumulado: pesos(f.acumulado),
                                variacion: f.variacionVisible == null ? '—' : textoVariacion(f.variacionVisible),
                            })),
                            {
                                anio: 'Total',
                                ...Object.fromEntries(series.map((k) => [k, pesos(datos.reduce((t, f) => t + (Number(f[k]) || 0), 0))])),
                                total: pesos(vista.total),
                                acumulado: '',
                                variacion: '',
                            },
                        ]} />
                </>
            )}
        </section>
    );
};

export default MisGananciasPorAnio;
