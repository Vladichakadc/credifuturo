import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PieChart, Percent, Hourglass, ShieldCheck } from 'lucide-react';
import { fmt } from '../../utils/savingsSeries';
import { pctCo } from '../../utils/repartoIndicadores';
import { COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import {
    aprovechamiento, capitalPorMes, concentracion, permanencia, puenteGanancia, rentabilidades, tramos,
} from '../../utils/repartoAnalitica';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

/**
 * «Lectura del reparto» — vista de administración del Reparto de Utilidades (pedido de Vladi, 13 dic 2026: «más
 * tarjetas gráficas informativas que recomiendes basado en tu experiencia en bancos y fondos de inversión»).
 *
 * Cuatro tarjetas y tres gráficos con las preguntas que se hace el comité de un fondo antes de aprobar una
 * distribución: si se concentra en pocos, cuánto le rindió el ahorro a un socio típico, cuánto del capital trabajó
 * de verdad, si el dinero con que abrió el año se quedó, cómo se pasa de la ganancia a lo repartido, de qué meses
 * salió el capital y cómo se agrupan los socios por lo que reciben. Las cifras salen de utils/repartoAnalitica.js.
 *
 * Todo sigue los filtros de la pantalla: el año (el reparto se vuelve a pedir al servidor), la búsqueda (llegan solo
 * las filas que muestra la tabla) y la retención o los descuentos que se estén simulando (el reparto se recalcula
 * en vivo). Sin proyecciones al cierre: el gerente las quitó de los paneles en diciembre de 2026.
 */

const Caja = ({ icono: Icono, etiqueta, ayuda, children }) => (
    <div title={ayuda} className="rounded-xl border border-gray-100 bg-gray-50/60 px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-gray-400">
            <Icono className="h-3.5 w-3.5" />
            <span className="text-[10px] font-black uppercase tracking-wider">{etiqueta}</span>
        </div>
        {children}
    </div>
);
const Valor = ({ children, color = 'text-gray-900' }) =>
    <p className={`text-xl font-black mt-0.5 tabular-nums leading-tight ${color}`}>{children}</p>;
const Pie = ({ children }) => <p className="text-[10px] leading-snug tabular-nums text-gray-500">{children}</p>;

const Grafico = ({ titulo, subtitulo, children }) => (
    <section className="rounded-xl border border-gray-100 p-4 flex flex-col gap-3 min-w-0">
        <div>
            <h3 className="text-sm font-semibold text-gray-900">{titulo}</h3>
            <p className="text-[11px] text-gray-500">{subtitulo}</p>
        </div>
        {children}
    </section>
);

const NIVEL = {
    diversificado: { texto: 'reparto diversificado', color: 'text-emerald-600' },
    moderado: { texto: 'reparto moderadamente concentrado', color: 'text-blue-600' },
    concentrado: { texto: 'reparto concentrado', color: 'text-amber-700' },
};

// Mismo lenguaje de color que PesoPorMes: gris lo que entró, verde lo que cuenta, ámbar oscuro el saldo anterior.
const COLOR_PUENTE = { ganancia: COLOR_MARCA.profundo, repartido: COLOR_MARCA.primario, resta: COLOR_MARCA.oro };
const colorPaso = (d) => COLOR_PUENTE[d.clave] || COLOR_PUENTE.resta;
const SegmentoPuente = crearSegmento({ serie: 'valor', orden: ['valor'], relleno: colorPaso });
const COLOR_ENTRO = '#d1d5db';
const COLOR_ANTERIOR = '#b45309';
const COLOR_RETIRO = '#dc2626';

/** «$1,2 M» / «$350 mil» para rótulos cortos de tramos y ejes. */
const corto = (v) => {
    const x = Number(v) || 0;
    if (Math.abs(x) >= 1e6) return `$${(x / 1e6).toFixed(x % 1e6 === 0 ? 0 : 1).replace('.', ',')} M`;
    if (Math.abs(x) >= 1e3) return `$${Math.round(x / 1e3)} mil`;
    return `$${Math.round(x)}`;
};

export default function LecturaReparto({ filas = [], reparto, periodo, destino = '', hayBusqueda = false }) {
    const mesCorte = periodo?.cerrado || !periodo?.corte ? 12 : Number(String(periodo.corte).slice(5, 7)) || 12;

    const l = useMemo(() => ({
        conc: concentracion(filas),
        rent: rentabilidades(filas),
        apro: aprovechamiento(filas),
        perm: permanencia(filas),
        puente: puenteGanancia(filas, reparto, { destino }),
        meses: capitalPorMes(filas, { mesCorte }),
        tramos: tramos(filas),
    }), [filas, reparto, destino, mesCorte]);

    if (!filas.length) {
        return <p className="text-[11px] text-gray-500">No hay socios que coincidan con la búsqueda.</p>;
    }

    const { conc, rent, apro, perm, puente, meses } = l;
    const quien = hayBusqueda ? 'los socios buscados' : 'los socios';
    const nivel = conc ? NIVEL[conc.nivel] : null;

    const ejePuente = ticksBonitos(Math.max(...puente.pasos.map(p => p.base + p.valor), 0));
    const maxMes = Math.max(0, ...meses.serie.map(m => Math.max(m.entro, m.cuenta)));
    const minMes = Math.min(0, ...meses.serie.map(m => Math.min(m.entro, m.cuenta)));
    const ejeMes = ticksBonitos(maxMes);
    const tramosDatos = l.tramos.map(t => ({ ...t, etiqueta: t.ceros ? 'En cero' : `${corto(t.desde)} a ${corto(t.hasta)}` }));
    const ejeTramos = ticksBonitos(Math.max(1, ...tramosDatos.map(t => t.socios)), 3);

    return (
        <div className="space-y-4">
            {/* ── Cuatro tarjetas ───────────────────────────────────────── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Caja icono={PieChart} etiqueta="Concentración"
                    ayuda={conc ? `Índice Herfindahl ${conc.hhi.toFixed(3).replace('.', ',')}: suma de las partes al cuadrado. Por debajo de 0,15 el reparto está diversificado; por encima de 0,25, concentrado. Con partes iguales el 20% de los socios recibiría el 20%. ${conc.top.socios.map(s => `${s.nombre}: ${pctCo(s.parte, 1)}`).join(' · ')}` : 'Todavía no hay nada repartido.'}>
                    {conc ? (
                        <>
                            <Valor>{pctCo(conc.top.parte, 0)}</Valor>
                            <Pie>se lo {conc.top.cuantos === 1 ? 'lleva quien más recibe' : `llevan los ${conc.top.cuantos} que más reciben`}, el 20% de {conc.receptores}</Pie>
                            <Pie>equivale a {Math.round(conc.efectivos)} {Math.round(conc.efectivos) === 1 ? 'socio' : 'socios'} con partes iguales</Pie>
                            <p className={`text-[10px] font-bold ${nivel.color}`}>{nivel.texto}</p>
                        </>
                    ) : <><Valor>—</Valor><Pie>Todavía no hay nada repartido.</Pie></>}
                </Caja>

                <Caja icono={Percent} etiqueta="Rentabilidad del socio típico"
                    ayuda={rent ? `Lo que recibe cada socio dividido entre lo que ahorró. La mediana deja la mitad de ${quien} por encima y la mitad por debajo. Más alta: ${rent.maxima.nombre}. Más baja: ${rent.minima.nombre}.` : ''}>
                    {rent ? (
                        <>
                            <Valor>{pctCo(rent.mediana)}</Valor>
                            <Pie>por cada peso ahorrado, mediana de {rent.socios} {rent.socios === 1 ? 'socio' : 'socios'}</Pie>
                            <Pie>va de {pctCo(rent.minima.tasa)} a {pctCo(rent.maxima.tasa)}</Pie>
                            {rent.bajoMitad > 0 && (
                                <Pie>{rent.bajoMitad} {rent.bajoMitad === 1 ? 'recibe' : 'reciben'} menos de la mitad de esa tasa; por lo general su ahorro llegó tarde en el año</Pie>
                            )}
                        </>
                    ) : <><Valor>—</Valor><Pie>Sin ahorro con reparto todavía.</Pie></>}
                </Caja>

                <Caja icono={Hourglass} etiqueta="Capital que trabajó"
                    ayuda="Capital ponderado dividido entre lo ahorrado: 100% si todo el ahorro estuvo desde el 1 de enero. Es el saldo promedio de un extracto bancario, la base sobre la que se reparte.">
                    <Valor>{apro.tasa == null ? '—' : pctCo(apro.tasa, 0)}</Valor>
                    <Pie>de {fmt(apro.capital)} ahorrados, cuentan {fmt(apro.ponderado)}</Pie>
                    {apro.parteApertura != null && (
                        <Pie>{pctCo(apro.parteApertura, 0)} de lo que cuenta es saldo de años anteriores</Pie>
                    )}
                </Caja>

                <Caja icono={ShieldCheck} etiqueta="Permanencia del saldo"
                    ayuda={`Del saldo con que ${quien} empezaron ${periodo?.anio ?? 'el año'}, la parte que sigue en el fondo. Es la tasa de retención de saldos de un banco: si baja, el fondo tiene menos capital para prestar.`}>
                    <Valor>{perm.tasa == null ? '—' : pctCo(perm.tasa, 0)}</Valor>
                    <Pie>{perm.tasa == null ? 'nadie empezó el año con saldo' : `de ${fmt(perm.apertura)} con que abrió el año sigue en el fondo`}</Pie>
                    <Pie>{perm.conRetiro} de {perm.socios} {perm.socios === 1 ? 'socio retiró' : 'socios retiraron'} durante el año</Pie>
                    {perm.premio > 0 && <Pie>premio de permanencia: {fmt(perm.premio)}</Pie>}
                </Caja>
            </div>

            {/* ── Tres gráficos ─────────────────────────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <Grafico titulo="De la ganancia a lo repartido"
                    subtitulo={puente.seQueda > 0
                        ? `Se quedan en el fondo ${fmt(puente.seQueda)}. Cambia en vivo con la retención y los descuentos.`
                        : 'Hoy no se retiene nada: todo lo ganado llega a los socios.'}>
                    <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={puente.pasos} margin={{ top: 24, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 9, fill: TEMA_GRAFICO.ejeTexto }} />
                                <YAxis ticks={ejePuente.ticks} domain={[0, ejePuente.tope]} tickFormatter={corto} {...PROPS_EJE_Y} width={56} />
                                <Tooltip cursor={{ fill: 'rgba(15,23,42,0.04)' }} content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const d = payload[payload.length - 1].payload;
                                    return <TooltipGrafico titulo={d.etiqueta}
                                        filas={[{ color: colorPaso(d), etiqueta: d.total ? 'Monto' : 'Se resta', valor: d.total ? fmt(d.valor) : `−${fmt(d.valor)}` }]}
                                        pie={d.total ? undefined : { etiqueta: 'Queda', valor: fmt(d.acum) }} />;
                                }} />
                                <Bar dataKey="base" stackId="p" fill="transparent" isAnimationActive={false} />
                                <Bar dataKey="valor" stackId="p" maxBarSize={36} isAnimationActive={false} shape={SegmentoPuente}>
                                    <LabelList dataKey="valor" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={puente.pasos.length} formato={corto} />} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'paso', etiqueta: 'Paso' }, { clave: 'monto', etiqueta: 'Monto', alinear: 'der' }, { clave: 'queda', etiqueta: 'Queda', alinear: 'der' }]}
                        filas={puente.pasos.map(p => ({ paso: p.etiqueta, monto: p.total ? fmt(p.valor) : `−${fmt(p.valor)}`, queda: fmt(p.acum) }))} />
                </Grafico>

                <Grafico titulo="De qué meses salió el capital"
                    subtitulo="Por mes, lo que entró y lo que de eso cuenta para el reparto. Lo de enero cuenta casi completo; lo de diciembre, casi nada.">
                    <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={meses.serie} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2}>
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="nombre" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 9, fill: TEMA_GRAFICO.ejeTexto }} />
                                <YAxis ticks={minMes < 0 ? undefined : ejeMes.ticks} domain={[Math.min(0, minMes), minMes < 0 ? 'auto' : ejeMes.tope]} tickFormatter={corto} {...PROPS_EJE_Y} width={56} />
                                <Tooltip cursor={{ fill: 'rgba(15,23,42,0.04)' }} content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const d = payload[0].payload;
                                    return <TooltipGrafico titulo={d.mes === 0 ? 'Saldo de años anteriores' : d.nombre}
                                        filas={[
                                            { color: COLOR_ENTRO, etiqueta: 'Entró', valor: fmt(d.entro) },
                                            { color: d.mes === 0 ? COLOR_ANTERIOR : COLOR_MARCA.primario, etiqueta: 'Cuenta', valor: fmt(d.cuenta) },
                                        ]}
                                        pie={{ etiqueta: 'Del capital que cuenta', valor: pctCo(d.parte, 1) }} />;
                                }} />
                                <Bar dataKey="entro" fill={COLOR_ENTRO} radius={[4, 4, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                                <Bar dataKey="cuenta" radius={[4, 4, 0, 0]} maxBarSize={14} isAnimationActive={false}>
                                    {meses.serie.map(m => (
                                        <Cell key={m.mes} fill={m.cuenta < 0 ? COLOR_RETIRO : m.mes === 0 ? COLOR_ANTERIOR : COLOR_MARCA.primario} />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-gray-500">
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: COLOR_ENTRO }} /> entró</span>
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: COLOR_MARCA.primario }} /> cuenta</span>
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: COLOR_ANTERIOR }} /> saldo anterior</span>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'mes', etiqueta: 'Mes' }, { clave: 'entro', etiqueta: 'Entró', alinear: 'der' }, { clave: 'cuenta', etiqueta: 'Cuenta', alinear: 'der' }, { clave: 'parte', etiqueta: '% del total', alinear: 'der' }]}
                        filas={meses.serie.map(m => ({ mes: m.mes === 0 ? 'Saldo anterior' : m.nombre, entro: fmt(m.entro), cuenta: fmt(m.cuenta), parte: pctCo(m.parte, 1) }))} />
                </Grafico>

                <Grafico titulo="Cuántos socios hay en cada tramo"
                    subtitulo={`Agrupados por lo que reciben, como un banco segmenta a sus clientes por saldo. ${hayBusqueda ? 'Solo los socios buscados.' : ''}`}>
                    <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={tramosDatos} margin={{ top: 20, right: 4, bottom: 0, left: 0 }} barCategoryGap="25%">
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 9, fill: TEMA_GRAFICO.ejeTexto }} />
                                <YAxis ticks={ejeTramos.ticks} domain={[0, ejeTramos.tope]} allowDecimals={false} {...PROPS_EJE_Y} width={28} />
                                <Tooltip cursor={{ fill: 'rgba(15,23,42,0.04)' }} content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const d = payload[0].payload;
                                    return <TooltipGrafico titulo={d.ceros ? 'Quedan en cero por descuento' : `De ${fmt(d.desde)} a ${fmt(d.hasta)}`}
                                        filas={[{ color: d.ceros ? COLOR_MARCA.oro : COLOR_MARCA.primario, etiqueta: 'Socios', valor: d.socios }]}
                                        pie={d.ceros ? undefined : { etiqueta: 'Reciben en total', valor: fmt(d.suma) }} />;
                                }} />
                                <Bar dataKey="socios" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                                    {tramosDatos.map((t, i) => <Cell key={i} fill={t.ceros ? COLOR_MARCA.oro : COLOR_MARCA.primario} />)}
                                    <LabelList dataKey="socios" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={tramosDatos.length} formato={(v) => String(v)} />} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'tramo', etiqueta: 'Tramo' }, { clave: 'socios', etiqueta: 'Socios', alinear: 'der' }, { clave: 'suma', etiqueta: 'Reciben', alinear: 'der' }]}
                        filas={tramosDatos.map(t => ({ tramo: t.ceros ? 'En cero por descuento' : `${fmt(t.desde)} a ${fmt(t.hasta)}`, socios: t.socios, suma: fmt(t.suma) }))} />
                </Grafico>
            </div>
        </div>
    );
}
