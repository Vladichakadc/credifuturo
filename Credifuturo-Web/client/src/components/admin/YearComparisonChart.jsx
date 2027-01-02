import React, { useState, useMemo } from 'react';
import {
    ResponsiveContainer, LineChart, Line, BarChart, Bar,
    XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, LabelList
} from 'recharts';
import { TrendingUp, Calendar, Info, X, MousePointerClick } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { EtiquetaBarraPesos } from '../charts/ChartKit';

/**
 * Comparador interanual del fondo.
 *
 * Existe para responder la pregunta que el panel no podía responder antes:
 * "¿vamos mejor o peor que el año pasado?". La comparación anterior enfrentaba
 * lo acumulado del año en curso contra el total de 12 meses del año anterior,
 * así que el año en curso siempre parecía peor hasta el 31 de diciembre.
 *
 * Aquí la lectura es directa: cada año es una línea sobre el mismo eje de meses,
 * y una marca vertical señala el punto del calendario en el que estamos hoy.
 * Todo lo que quede a la izquierda de esa marca es comparable entre años; lo de
 * la derecha, en el año en curso, simplemente todavía no ha ocurrido.
 *
 * @param {object} data Respuesta de GET /admin/year-comparison
 */

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

// Paleta corporativa (tailwind.config.js → theme.extend.colors):
//   brand.primary #166534 · brand.blue #1e40af · brand.light #84cc16
//   brand.gold #fbbf24 · state.error #ef4444
// Cada indicador conserva su color en todo el panel para que el usuario lo
// reconozca sin leer la leyenda.
const BRAND = {
    primary: '#166534',
    dark: '#052e16',
    light: '#84cc16',
    gold: '#fbbf24',
    blue: '#1e40af',
    error: '#ef4444',
};

const METRICAS = [
    { key: 'intereses', label: 'Intereses de préstamos', corto: 'Intereses', color: BRAND.primary },
    { key: 'ahorro', label: 'Ahorro de los socios', corto: 'Ahorro', color: BRAND.blue },
    { key: 'colocacion', label: 'Préstamos entregados', corto: 'Préstamos', color: BRAND.dark },
    // La mora es riesgo, no logro: lleva el rojo de estado, no un color de marca.
    { key: 'mora', label: 'Cobros por pagos tardíos', corto: 'Mora', color: BRAND.error },
];

// Color por ROL del año, no por antigüedad ordinal: el año en curso lleva el
// color de marca del indicador; el año de referencia (el inmediatamente
// anterior — la comparación que de verdad importa) lleva el dorado
// corporativo, para que se distinga a simple vista sin leer la leyenda; los
// años más atrás quedan en un gris neutro deliberadamente recesivo (siempre
// con su año escrito en el eje y en el tooltip, así que nunca dependen solo
// del color para identificarse).
//
// El dorado de marca (`brand.gold` #fbbf24) es demasiado claro para una línea
// sobre fondo blanco — falla el piso de contraste del validador de paletas.
// `AMBAR` es un paso más oscuro de la misma familia que sí lo pasa. Contra el
// rojo de mora, `AMBAR` queda a solo ΔE 11,8 (por debajo del piso de 15 —
// casi indistinguible incluso con visión de color normal, porque ámbar y rojo
// son vecinos en el círculo cromático); `AMBAR_MORA`, un tono más oscuro y
// terroso, sí se separa del rojo. Ambos verificados con
// scripts/validate_palette.js del skill de visualización de datos.
const AMBAR = '#d97706';
const AMBAR_MORA = '#854d0e';
const GRIS_ANTIGUO = '#94a3b8';

const fmtCOP = pesos;

// Un crecimiento muy grande se lee mejor como múltiplo que como porcentaje:
// "11,8× lo del año pasado" comunica; "+1.083,8%" parece un error del sistema.
// Ocurre de verdad cuando el año anterior arrancó lento y su tramo comparable es
// diminuto — el cociente es correcto, pero el formato porcentual deja de servir.
const fmtVariacion = (pct) => {
    if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
    if (pct >= 200) return `${(1 + pct / 100).toFixed(1).replace('.', ',')}×`;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
};
// El eje y las etiquetas sobre los datos usan el formato completo de la app
// («$1.206.913»), como pidió Vladi el 11 dic 2026, en vez de «$1,2M».
const fmtEje = pesos;

// Etiqueta de valor al final de cada línea. En diciembre —el borde derecho del
// lienzo— se coloca encima del punto en vez de a su derecha, donde quedaría
// recortada. El halo blanco (trazo pintado por debajo del relleno) mantiene el
// número legible si dos años terminan casi a la misma altura.
const etiquetaFinDeLinea = ({ x, y, value, index }, indiceFinal) => {
    if (index !== indiceFinal) return null;
    const n = Number(value) || 0;
    if (!n) return null;
    const enElBorde = index >= MESES.length - 1;
    return (
        <text
            x={enElBorde ? x : x + 8}
            y={enElBorde ? y - 11 : y + 4}
            textAnchor={enElBorde ? 'middle' : 'start'}
            fontSize={11} fontWeight={800} fill="#374151"
            stroke="#ffffff" strokeWidth={3} paintOrder="stroke"
        >
            {fmtEje(n)}
        </text>
    );
};

const TooltipComparador = ({ active, payload, label, acumulado, metrica }) => {
    if (!active || !payload?.length) return null;
    const filas = payload.filter(p => p.value !== null && p.value !== undefined);
    if (!filas.length) return null;
    // Se ordena de mayor a menor para que el año líder quede arriba.
    const orden = [...filas].sort((a, b) => (b.value || 0) - (a.value || 0));
    const base = orden.length > 1 ? orden[orden.length - 1].value : null;

    return (
        <div className="bg-white/95 backdrop-blur p-3 rounded-xl border border-gray-200 shadow-xl min-w-[210px]">
            <p className="text-xs font-black text-gray-800 mb-2">
                {label} · {acumulado ? 'acumulado del año' : 'del mes'}
            </p>
            <div className="space-y-1.5">
                {orden.map((p) => {
                    const dif = base && base > 0 && p.value !== base ? ((p.value / base - 1) * 100) : null;
                    return (
                        <div key={p.dataKey} className="flex items-center justify-between gap-4 text-xs">
                            <span className="flex items-center gap-1.5 font-bold text-gray-600">
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                                {p.name}
                            </span>
                            <span className="font-black font-mono text-gray-900">
                                {fmtCOP(p.value)}
                                {dif !== null && (
                                    <span className={`ml-1.5 font-bold ${dif >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                        {dif >= 0 ? '+' : ''}{dif.toFixed(0)}%
                                    </span>
                                )}
                            </span>
                        </div>
                    );
                })}
            </div>
            <p className="text-[10px] text-gray-400 font-semibold mt-2 pt-2 border-t border-gray-100">
                {METRICAS.find(m => m.key === metrica)?.label} · pesos colombianos
            </p>
        </div>
    );
};

const YearComparisonChart = ({ data, error = false }) => {
    const aniosDisponibles = useMemo(
        () => (data?.series || []).map(s => s.anio).sort((a, b) => b - a),
        [data]
    );

    const [metrica, setMetrica] = useState('intereses');
    const [acumulado, setAcumulado] = useState(true);
    // Por defecto se muestran el año en curso y el anterior: la comparación que
    // el gerente hace todos los días. Los demás años quedan a un clic.
    const [aniosActivos, setAniosActivos] = useState(null);

    const activos = aniosActivos ?? aniosDisponibles.slice(0, 2);
    // Interacción (pedido de Vladi, 13 dic 2026): al pasar por un año (chip o leyenda) su serie se resalta y las
    // demás se atenúan; al tocar un mes del gráfico queda fijado y debajo se lee el valor de cada año en ese mes.
    const [anioResaltado, setAnioResaltado] = useState(null);
    const [mesFijado, setMesFijado] = useState(null);
    const opacidadDe = (anio) => (anioResaltado === null || !activos.includes(anioResaltado) || anioResaltado === anio ? 1 : 0.2);
    const fijarMes = (e) => {
        const etiqueta = e?.activeLabel;
        if (!etiqueta) return;
        setMesFijado((m) => (m === etiqueta ? null : etiqueta));
    };

    const toggleAnio = (anio) => {
        const yaEsta = activos.includes(anio);
        // Nunca dejar el gráfico sin ninguna serie: un lienzo vacío no comunica nada.
        if (yaEsta && activos.length === 1) return;
        setAniosActivos(yaEsta ? activos.filter(a => a !== anio) : [...activos, anio].sort((a, b) => b - a));
    };

    const mesCorte = data?.corte?.mes ?? null;
    const anioEnCurso = data?.corte?.anioActual ?? null;

    const chartData = useMemo(() => {
        if (!data?.series?.length) return [];
        return MESES.map((nombre, i) => {
            const mes = i + 1;
            const fila = { mes: nombre, mesNum: mes };
            data.series.forEach(serie => {
                if (!activos.includes(serie.anio)) return;
                // En el año en curso no se dibujan los meses que aún no han llegado:
                // una línea que cae a cero en septiembre se leería como un desplome.
                const esFuturo = serie.esAnioEnCurso && mesCorte !== null && mes > mesCorte;
                if (esFuturo) { fila[String(serie.anio)] = null; return; }
                if (!acumulado) {
                    fila[String(serie.anio)] = serie.meses.find(m => m.mes === mes)?.[metrica] || 0;
                    return;
                }
                let suma = serie.meses.filter(m => m.mes <= mes).reduce((s, m) => s + (m[metrica] || 0), 0);
                // El interés de una cuota se ubica por su fecha de VENCIMIENTO,
                // que es la única que existe: LoanPayment no guarda fecha de pago
                // real. Así que una cuota pagada por adelantado, con vencimiento
                // más allá del corte, quedaba fuera del acumulado aunque el
                // dinero ya estuviera cobrado — y el gráfico terminaba mostrando
                // menos que la tabla "lo que llevamos", para el mismo concepto.
                // Ese dinero se suma en el último punto de la línea, que es donde
                // corresponde: está cobrado a día de hoy.
                //
                // Solo en el AÑO EN CURSO. En un año ya cerrado, una cuota que
                // vence en noviembre se cobró en noviembre, no por adelantado:
                // adelantarla al mes de corte inflaría su acumulado y rompería
                // justo la comparación entre períodos equivalentes que este
                // gráfico existe para hacer.
                if (metrica === 'intereses' && serie.esAnioEnCurso && mes === mesCorte) {
                    // El total del año y no «+ fueraDeCorte»: los meses ya traen completo el mes en curso, y el corte es por
                    // día, así que una cuota de este mes que vence después de hoy se sumaba dos veces.
                    suma = serie.interesesCobrados?.total ?? suma;
                }
                fila[String(serie.anio)] = suma;
            });
            return fila;
        });
    }, [data, activos, metrica, acumulado, mesCorte]);

    // Último mes con dato de cada año: donde se ancla su etiqueta de valor. El
    // año en curso termina en el mes de corte, los anteriores en diciembre, así
    // que sus etiquetas caen en x distintas y rara vez se estorban.
    const finDeSerie = useMemo(() => {
        const fin = {};
        activos.forEach((anio) => {
            const k = String(anio);
            let idx = -1;
            chartData.forEach((fila, i) => { if (fila[k] !== null && fila[k] !== undefined) idx = i; });
            fin[k] = idx;
        });
        return fin;
    }, [chartData, activos]);

    // En "mes a mes" hay hasta 12 barras por año: rotularlas todas sería ilegible.
    // Se rotula solo la serie protagonista —el año en curso, o el más reciente de
    // los activos si se deseleccionó—; los demás años conservan su valor en el eje
    // y en el tooltip.
    const anioProtagonista = useMemo(() => {
        if (!activos.length) return null;
        return activos.includes(anioEnCurso) ? anioEnCurso : Math.max(...activos);
    }, [activos, anioEnCurso]);

    // Resumen al corte: el número que responde "¿vamos mejor o peor?".
    const resumen = useMemo(() => {
        if (!data?.series?.length || mesCorte === null) return null;
        const enCurso = data.series.find(s => s.esAnioEnCurso);
        const previos = activos.filter(a => a !== anioEnCurso).sort((a, b) => b - a);
        if (!enCurso || !previos.length) return null;
        const prev = data.series.find(s => s.anio === previos[0]);
        if (!prev) return null;
        // El interés del año en curso incluye lo ya cobrado de cuotas que
        // vencen más adelante: es dinero que está en caja hoy, y sin sumarlo el
        // encabezado contradecía a la tabla "lo que llevamos" para el mismo
        // concepto. Al año de referencia no se le suma nada: allí una cuota que
        // vence en noviembre se cobró en noviembre, no por adelantado, y
        // adelantarla rompería la comparación entre períodos equivalentes.
        const extraCobrado = metrica === 'intereses'
            ? (enCurso.interesesCobrados?.fueraDeCorte || 0)
            : 0;
        const actual = (enCurso.ytdAlCorte?.[metrica] ?? 0) + extraCobrado;
        const anterior = prev.ytdAlCorte?.[metrica] ?? 0;
        if (!anterior) return null;
        return { anioPrev: prev.anio, actual, anterior, pct: (actual / anterior - 1) * 100 };
    }, [data, activos, metrica, mesCorte, anioEnCurso]);

    const metaMetrica = METRICAS.find(m => m.key === metrica);
    const ambarDeReferencia = metrica === 'mora' ? AMBAR_MORA : AMBAR;

    // Año en curso → color de marca del indicador. Año de referencia (el
    // inmediatamente anterior, p. ej. 2025 visto desde 2026) → dorado
    // corporativo, para que la comparación que de verdad importa se distinga
    // a simple vista. Cualquier año más atrás → gris neutro, recesivo.
    const colorDe = (anio) => {
        if (anio === anioEnCurso) return metaMetrica.color;
        if (anio === anioEnCurso - 1) return ambarDeReferencia;
        return GRIS_ANTIGUO;
    };

    if (error) {
        return (
            <div className="py-12 text-center">
                <Info className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                <p className="text-sm text-gray-600 font-bold">No se pudo cargar la comparación entre años.</p>
                <p className="text-xs text-gray-500 font-semibold mt-1">
                    Actualiza la página para reintentar. El resto del panel sigue funcionando.
                </p>
            </div>
        );
    }
    if (!data) {
        return (
            <div className="py-16 text-center text-gray-500 text-sm font-semibold">
                Cargando la comparación entre años…
            </div>
        );
    }
    if (!aniosDisponibles.length) {
        return (
            <div className="py-16 text-center">
                <Calendar className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                <p className="text-sm text-gray-500 font-bold">Aún no hay historial suficiente para comparar años.</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* ── Controles ─────────────────────────────────────────────────── */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-black uppercase tracking-wider text-gray-400 mr-1">Indicador</span>
                    {METRICAS.map(m => (
                        <button
                            key={m.key}
                            onClick={() => setMetrica(m.key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                                metrica === m.key
                                    ? 'text-white border-transparent shadow-sm'
                                    : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                            }`}
                            style={metrica === m.key ? { backgroundColor: m.color } : undefined}
                        >
                            {m.corto}
                        </button>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-black uppercase tracking-wider text-gray-400 mr-1">Años</span>
                    {aniosDisponibles.map((anio) => {
                        const on = activos.includes(anio);
                        return (
                            <button
                                key={anio}
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggleAnio(anio)}
                                onMouseEnter={() => on && setAnioResaltado(anio)}
                                onMouseLeave={() => setAnioResaltado(null)}
                                onFocus={() => on && setAnioResaltado(anio)}
                                onBlur={() => setAnioResaltado(null)}
                                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                    on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                                }`}
                            >
                                <span className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: on ? colorDe(anio) : '#d1d5db' }} />
                                {anio}
                                {anio === anioEnCurso && <span className="text-[10px] opacity-70">en curso</span>}
                            </button>
                        );
                    })}
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                    <button
                        onClick={() => setAcumulado(true)}
                        className={`px-3 py-1.5 rounded-l-lg text-xs font-bold border transition-all ${
                            acumulado ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white text-gray-600 border-gray-200'
                        }`}
                    >
                        Acumulado
                    </button>
                    <button
                        onClick={() => setAcumulado(false)}
                        className={`-ml-1.5 px-3 py-1.5 rounded-r-lg text-xs font-bold border transition-all ${
                            !acumulado ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white text-gray-600 border-gray-200'
                        }`}
                    >
                        Mes a mes
                    </button>
                </div>
            </div>

            {/* ── Lectura al corte ──────────────────────────────────────────── */}
            {resumen && (
                <div className={`rounded-xl border p-3 flex flex-wrap items-center gap-x-6 gap-y-2 ${
                    resumen.pct >= 0 ? 'bg-emerald-50/70 border-emerald-100' : 'bg-red-50/70 border-red-100'
                }`}>
                    <div className="flex items-center gap-2">
                        <TrendingUp className={`h-4 w-4 ${resumen.pct >= 0 ? 'text-emerald-600' : 'text-red-500 rotate-180'}`} />
                        <span className={`text-xl font-black font-mono ${resumen.pct >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                            {fmtVariacion(resumen.pct)}
                        </span>
                    </div>
                    <p className="text-xs font-bold text-gray-700 leading-snug">
                        {metaMetrica.label} de {anioEnCurso}: <span className="font-black font-mono">{fmtCOP(resumen.actual)}</span>
                        <span className="text-gray-400 font-semibold"> vs </span>
                        <span className="font-black font-mono">{fmtCOP(resumen.anterior)}</span> en {resumen.anioPrev},
                        <span className="text-gray-500 font-semibold"> hasta el mismo mes del calendario.</span>
                    </p>
                </div>
            )}

            {/* ── Gráfico ───────────────────────────────────────────────────── */}
            <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    {acumulado ? (
                        /* `right: 62` reserva el ancho de la etiqueta de valor que
                           cuelga del final de la línea del año en curso. */
                        <LineChart data={chartData} margin={{ top: 20, right: 62, left: 4, bottom: 4 }}
                            onClick={fijarMes} style={{ cursor: 'pointer' }}>
                            <CartesianGrid stroke="#f1f5f9" vertical={false} />
                            <XAxis dataKey="mes" tick={{ fontSize: 11, fontWeight: 700, fill: '#6b7280' }}
                                axisLine={{ stroke: '#e5e7eb' }} tickLine={false} />
                            <YAxis tickFormatter={fmtEje} tick={{ fontSize: 11, fontWeight: 700, fill: '#9ca3af' }}
                                axisLine={false} tickLine={false} width={88} domain={[0, 'auto']} />
                            <Tooltip content={<TooltipComparador acumulado={acumulado} metrica={metrica} />} />
                            <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700, paddingTop: 8, cursor: 'pointer' }} iconType="plainline"
                                onClick={(e) => toggleAnio(Number(e?.dataKey))}
                                onMouseEnter={(e) => setAnioResaltado(Number(e?.dataKey))}
                                onMouseLeave={() => setAnioResaltado(null)} />
                            {mesFijado && (
                                <ReferenceLine x={mesFijado} stroke="#166534" strokeWidth={2} strokeOpacity={0.35} />
                            )}
                            {mesCorte !== null && (
                                <ReferenceLine x={MESES[mesCorte - 1]} stroke="#9ca3af" strokeDasharray="4 4"
                                    label={{ value: 'hoy', position: 'top', fontSize: 10, fontWeight: 800, fill: '#6b7280' }} />
                            )}
                            {activos.map((anio) => {
                                const esActual = anio === anioEnCurso;
                                return (
                                    <Line key={anio} type="monotone" dataKey={String(anio)} name={String(anio)}
                                        stroke={colorDe(anio)} strokeWidth={(esActual ? 3 : 2) + (anioResaltado === anio ? 1 : 0)}
                                        strokeOpacity={opacidadDe(anio)}
                                        dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }}
                                        connectNulls={false}>
                                        {/* Etiqueta solo en el extremo de cada línea: un
                                            número sobre los doce meses sería ruido. */}
                                        <LabelList
                                            dataKey={String(anio)}
                                            content={(props) => etiquetaFinDeLinea(props, finDeSerie[String(anio)])}
                                        />
                                    </Line>
                                );
                            })}
                        </LineChart>
                    ) : (
                        <BarChart data={chartData} margin={{ top: 34, right: 16, left: 4, bottom: 4 }}
                            onClick={fijarMes} style={{ cursor: 'pointer' }}>
                            <CartesianGrid stroke="#f1f5f9" vertical={false} />
                            <XAxis dataKey="mes" tick={{ fontSize: 11, fontWeight: 700, fill: '#6b7280' }}
                                axisLine={{ stroke: '#e5e7eb' }} tickLine={false} />
                            <YAxis tickFormatter={fmtEje} tick={{ fontSize: 11, fontWeight: 700, fill: '#9ca3af' }}
                                axisLine={false} tickLine={false} width={88} domain={[0, 'auto']} />
                            <Tooltip content={<TooltipComparador acumulado={acumulado} metrica={metrica} />}
                                cursor={{ fill: '#f3f4f6' }} />
                            <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700, paddingTop: 8, cursor: 'pointer' }}
                                onClick={(e) => toggleAnio(Number(e?.dataKey))}
                                onMouseEnter={(e) => setAnioResaltado(Number(e?.dataKey))}
                                onMouseLeave={() => setAnioResaltado(null)} />
                            {activos.map((anio) => (
                                <Bar key={anio} dataKey={String(anio)} name={String(anio)}
                                    fill={colorDe(anio)} fillOpacity={opacidadDe(anio)} radius={[4, 4, 0, 0]} maxBarSize={26}>
                                    {anio === anioProtagonista && (
                                        <LabelList dataKey={String(anio)} content={<EtiquetaBarraPesos tamano={10} peso={800} color="#374151" separacion={8} cuantos={chartData.length} />} />
                                    )}
                                </Bar>
                            ))}
                        </BarChart>
                    )}
                </ResponsiveContainer>
            </div>

            {/* ── Detalle del mes tocado ────────────────────────────────────── */}
            {(() => {
                const fila = mesFijado ? chartData.find((f) => f.mes === mesFijado) : null;
                if (!fila) {
                    return (
                        <p className="text-[11px] text-gray-500 font-semibold flex items-center gap-1.5">
                            <MousePointerClick className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
                            Toca un mes del gráfico para fijarlo y ver cada año lado a lado. Pasa por un año para resaltarlo.
                        </p>
                    );
                }
                const ref = activos.includes(anioEnCurso - 1) ? fila[String(anioEnCurso - 1)] : null;
                return (
                    <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3" aria-live="polite">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-black text-gray-800">
                                {mesFijado} · {acumulado ? 'acumulado del año' : 'del mes'} · {metaMetrica.corto}
                            </p>
                            <button type="button" onClick={() => setMesFijado(null)} aria-label="Quitar el mes fijado"
                                className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100">
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                        <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {activos.map((anio) => {
                                const v = fila[String(anio)];
                                const pendiente = v === null || v === undefined;
                                const dif = !pendiente && ref > 0 && anio !== anioEnCurso - 1 ? (v / ref - 1) * 100 : null;
                                return (
                                    <button key={anio} type="button"
                                        onMouseEnter={() => setAnioResaltado(anio)} onMouseLeave={() => setAnioResaltado(null)}
                                        onFocus={() => setAnioResaltado(anio)} onBlur={() => setAnioResaltado(null)}
                                        className="text-left rounded-lg bg-white border border-gray-200 px-2.5 py-2 hover:border-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40">
                                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600">
                                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colorDe(anio) }} aria-hidden="true" />
                                            {anio}
                                        </span>
                                        <span className="block text-sm font-black font-mono text-gray-900 mt-0.5">
                                            {pendiente ? 'Aún no llega' : fmtCOP(v)}
                                        </span>
                                        {dif !== null && Number.isFinite(dif) && (
                                            <span className={`block text-[10px] font-bold ${(metrica === 'mora' ? dif <= 0 : dif >= 0) ? 'text-emerald-700' : 'text-red-600'}`}>
                                                {fmtVariacion(dif)} vs {anioEnCurso - 1}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );
            })()}

            <p className="text-[11px] text-gray-500 font-semibold flex items-start gap-1.5 leading-snug">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-gray-400" />
                <span>
                    Cifras en pesos colombianos. La línea punteada marca el mes en curso: solo lo que queda
                    a su izquierda es comparable entre años.
                    {metrica === 'intereses' && ' Los intereses se imputan al mes de vencimiento de la cuota.'}
                    {(metrica === 'ahorro' || metrica === 'mora') && ' El ahorro y la mora se imputan al período acreditado (mes abonado), no a la fecha de la transacción.'}
                </span>
            </p>
        </div>
    );
};

export default YearComparisonChart;
