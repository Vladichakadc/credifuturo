import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Scale } from 'lucide-react';
import { COLOR_MARCA, TEMA_GRAFICO } from '../../utils/graficos';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico } from '../charts/ChartKit';

// ─── Tu rendimiento frente al promedio del fondo, año a año ────────────────────
// Pedido de Vladi (13 dic 2026): «incluye gráfico comparativo» para que cada socio sepa su rendimiento año a año.
//
// Las dos barras se miden igual: lo que llegó a los socios sobre lo que AHORRARON. La del socio es su ganancia del año
// sobre su capital ahorrado; la del fondo es lo que el fondo repartió (o distribuyó, en los años cerrados) sobre lo que
// ahorraron todos. Sobre el capital ponderado todos rinden exactamente lo mismo, porque así se reparte, y la comparación
// no diría nada; sobre lo ahorrado, la diferencia es la que el socio puede mover: cuándo entra su dinero y si lo deja
// todo el año. Las cuentas están en utils/miReparto.js (rendimientoPorAnio).
//
// Un solo eje, en porcentaje. Las barras van en verde de la marca (tú) y dorado (el fondo), con su valor encima.

const COLOR_TU = COLOR_MARCA.primario;
const COLOR_FONDO = COLOR_MARCA.oro;
const RESALTE = 'rgba(22,101,52,0.06)';

const pct = (v, dec = 1) => (v == null ? '—' : `${(v * 100).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`);
// Puntos porcentuales, no pesos: se arma el número aparte para que no parezca una cifra de dinero.
const puntos = (v) => {
    const n = Math.abs(v * 100);
    const cifra = n.toLocaleString('es-CO', { maximumFractionDigits: 1 });
    return `${cifra} ${n === 1 ? 'punto' : 'puntos'}`;
};
const rotulo = (f) => (f.tipo === 'estimado' ? `${f.anio} · estimado` : `${f.anio}`);

const TooltipComparativo = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const f = payload[0].payload;
    return (
        <TooltipGrafico titulo={rotulo(f)}
            filas={[
                { color: COLOR_TU, etiqueta: 'Tu rendimiento', valor: pct(f.tu) },
                { color: COLOR_FONDO, etiqueta: 'Promedio del fondo', valor: pct(f.fondo) },
            ]}
            pie={f.diferencia != null ? { etiqueta: f.diferencia >= 0 ? 'Por encima del promedio' : 'Por debajo del promedio', valor: puntos(f.diferencia) } : null} />
    );
};

const EtiquetaPct = ({ x, y, width, value }) => {
    if (value == null || !(Number(width) > 0)) return null;
    return (
        <text x={Number(x) + Number(width) / 2} y={Number(y) - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={TEMA_GRAFICO.tinta}>
            {pct(value)}
        </text>
    );
};

/**
 * @param {object} p
 * @param {Array<{anio, tipo, tu, fondo, diferencia}>} p.filas  salida de rendimientoPorAnio
 * @param {number|null} p.anioResaltado  el año del filtro de la página
 */
const ComparativoRendimiento = ({ filas = [], anioResaltado = null }) => {
    const [fijado, setFijado] = useState(null);
    useEffect(() => { if (anioResaltado != null) setFijado(Number(anioResaltado)); }, [anioResaltado]);

    if (!filas.length) {
        return (
            <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5" aria-label="Tu rendimiento frente al fondo">
                <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Scale className="h-4 w-4 text-brand-primary" aria-hidden="true" />Tu rendimiento frente al promedio del fondo</h3>
                <p className="mt-2 text-sm text-gray-600">Cuando tengas un año con ganancias del fondo, aquí verás cuánto te rindió lo que ahorraste comparado con el promedio de todos.</p>
            </section>
        );
    }

    const datos = filas.map((f) => ({ ...f, rotulo: rotulo(f) }));
    const max = Math.max(0, ...datos.flatMap((f) => [f.tu || 0, f.fondo || 0]));
    const tope = Math.max(0.01, Math.ceil((max * 100) / 2) * 2 / 100 + 0.02);
    const elegido = datos.find((f) => f.anio === fijado) || datos[datos.length - 1];
    const conAmbos = datos.filter((f) => f.diferencia != null);
    const arriba = conAmbos.filter((f) => f.diferencia >= 0).length;

    return (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col gap-4" aria-label="Tu rendimiento frente al fondo">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Scale className="h-4 w-4 text-brand-primary" aria-hidden="true" />Tu rendimiento frente al promedio del fondo</h3>
                    <p className="text-[11px] text-gray-500">Cuánto te rindió cada año lo que ahorraste, y cuánto rindió en promedio lo de todos los socios. Toca un año para ver el detalle.</p>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-gray-700" aria-hidden="true">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_TU }} />Tú</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_FONDO }} />Promedio del fondo</span>
                </div>
            </div>

            <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={datos} margin={{ top: 24, right: 8, bottom: 0, left: 0 }} barCategoryGap="30%" barGap={2}
                        onClick={(e) => {
                            const f = datos.find((x) => x.rotulo === e?.activeLabel) || datos[Number(e?.activeTooltipIndex ?? e?.activeIndex)];
                            if (f) setFijado((prev) => (prev === f.anio ? null : f.anio));
                        }}>
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="rotulo" interval={0} {...PROPS_EJE_X} />
                        <YAxis domain={[0, tope]} tickFormatter={(v) => pct(v, 0)} {...PROPS_EJE_Y} width={48} />
                        <Tooltip content={<TooltipComparativo />} cursor={{ fill: RESALTE }} />
                        <Bar dataKey="tu" name="Tú" fill={COLOR_TU} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} cursor="pointer">
                            <LabelList dataKey="tu" content={<EtiquetaPct />} />
                        </Bar>
                        <Bar dataKey="fondo" name="Promedio del fondo" fill={COLOR_FONDO} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} cursor="pointer">
                            <LabelList dataKey="fondo" content={<EtiquetaPct />} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>

            {elegido && (
                <div className="rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-700 flex flex-col gap-1.5" aria-live="polite">
                    <span className="font-semibold text-gray-900">{rotulo(elegido)}</span>
                    {elegido.diferencia != null ? (
                        <p>
                            Lo que ahorraste te rindió <b className="text-gray-900">{pct(elegido.tu)}</b>, {elegido.diferencia >= 0 ? 'por encima' : 'por debajo'} del promedio del fondo ({pct(elegido.fondo)}) por{' '}
                            <b className={elegido.diferencia >= 0 ? 'text-emerald-700' : 'text-red-700'}>{puntos(elegido.diferencia)}</b>.
                        </p>
                    ) : (
                        <p>{elegido.tu != null ? `Lo que ahorraste te rindió ${pct(elegido.tu)}.` : `El fondo rindió en promedio ${pct(elegido.fondo)}.`} Para ese año no está la otra cifra, así que no se comparan.</p>
                    )}
                    {elegido.diferencia != null && (
                        <p className="text-gray-500">
                            {elegido.diferencia >= 0
                                ? 'Rindes más cuando tu dinero entra temprano y se queda todo el año: pesa más en el reparto.'
                                : 'Rindes menos cuando parte de tu dinero entra tarde en el año o sale antes del cierre: ese dinero trabaja menos meses.'}
                        </p>
                    )}
                    {elegido.tipo === 'estimado' && <p className="text-gray-500">El año aún no cierra: las dos cifras cambian hasta el reparto.</p>}
                </div>
            )}

            {conAmbos.length > 1 && (
                <p className="text-[11px] text-gray-500 -mt-1">Estuviste por encima del promedio en {arriba} de {conAmbos.length} años.</p>
            )}

            <TablaDeDatos
                columnas={[
                    { clave: 'anio', etiqueta: 'Año' },
                    { clave: 'tu', etiqueta: 'Tú', alinear: 'der' },
                    { clave: 'fondo', etiqueta: 'Promedio del fondo', alinear: 'der' },
                    { clave: 'dif', etiqueta: 'Diferencia', alinear: 'der' },
                ]}
                filas={datos.map((f) => ({
                    anio: f.rotulo,
                    tu: pct(f.tu),
                    fondo: pct(f.fondo),
                    dif: f.diferencia == null ? '—' : `${f.diferencia >= 0 ? '+' : '−'}${puntos(f.diferencia)}`,
                }))} />
        </section>
    );
};

export default ComparativoRendimiento;
