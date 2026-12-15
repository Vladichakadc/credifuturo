import React from 'react';
import { ResponsiveContainer, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import { BarChart3, ListChecks, Users, MousePointerClick, Check } from 'lucide-react';
import SectionHeader from '../ui/SectionHeader';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, EtiquetaBarraPesos, TooltipGrafico, TablaDeDatos } from '../charts/ChartKit';
import { COLOR_MARCA, COLOR_CONCEPTO, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { MESES_NOMBRE } from '../../utils/gestionAhorros';

// Gráficos de «Gestión de Ahorros» (pedido de Vladi, 15 dic 2026: «filtros inteligentes y dinámicos que estén
// sincronizados con los gráficos… profesionales… colores corporativos»). Los tres salen de las mismas filas que las
// tarjetas y la tabla, y los tres SON filtros: tocar una barra o una fila marca o desmarca ese valor arriba.
//
//   · Ahorro por período — una barra por año de cuota; con años marcados, una por mes. El verde es el primario de la
//     marca. Los meses fuera del filtro se atenúan (no se borran) para poder tocar otro.
//   · Por estado y Socios que más ahorran — barras horizontales en HTML: el nombre largo cabe entero y cada fila es
//     un botón de verdad (teclado, aria-pressed). Una devolución (neto negativo) va en el rojo de mora.

const PRIMARIO = COLOR_MARCA.primario;

const TooltipPeriodo = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const b = payload[0].payload;
    const titulo = b.mes ? `${MESES_NOMBRE[b.mes - 1]} ${b.anio}` : `Año ${b.anio}`;
    const filas = [{ color: PRIMARIO, etiqueta: 'Ahorro neto', valor: pesos(b.ahorro) }];
    if (b.penalidad > 0) filas.push({ color: COLOR_CONCEPTO.mora.hex, etiqueta: 'Penalidades descontadas', valor: pesos(b.penalidad) });
    if (b.devoluciones > 0) filas.push({ color: COLOR_CONCEPTO.mora.hex, etiqueta: 'Devoluciones', valor: pesos(b.devoluciones) });
    return <TooltipGrafico titulo={titulo} filas={filas} pie={{ etiqueta: 'Registros', valor: b.registros }} />;
};

/** `serie` = salida de `serieAhorro`; `onBarra(barra)` marca/desmarca el año o el mes de la barra. */
export function AhorroPorPeriodo({ serie, onBarra, subtitulo }) {
    const barras = serie?.barras || [];
    const porMes = serie?.nivel === 'mes';
    const { ticks, tope } = ticksBonitos(Math.max(0, ...barras.map((b) => b.ahorro)));
    const hayAtenuadas = barras.some((b) => !b.enFiltro);
    return (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5">
            <SectionHeader icono={BarChart3} titulo="Ahorro por período"
                subtitulo={subtitulo || (porMes ? 'Ahorro neto por mes de la cuota' : 'Ahorro neto por año de la cuota')} className="mb-2" />
            {onBarra && barras.length > 0 && (
                <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold text-gray-400">
                    <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" />
                    {porMes ? (hayAtenuadas ? 'Toca un mes para sumarlo o quitarlo del filtro' : 'Toca un mes para ver solo ese mes')
                        : 'Toca un año para ver sus meses'}
                </p>
            )}
            {barras.length === 0 ? (
                <div className="flex h-[240px] items-center justify-center text-sm text-gray-400">No hay ahorros con estos filtros.</div>
            ) : (
                <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barras} margin={{ top: 30, right: 8, left: 0, bottom: 0 }} barCategoryGap={porMes ? '22%' : '30%'}>
                            <CartesianGrid {...PROPS_GRILLA} />
                            <XAxis dataKey="etiqueta" {...PROPS_EJE_X} interval={0} minTickGap={2}
                                tick={{ ...PROPS_EJE_X.tick, fontSize: barras.length > 14 ? 9.5 : 11 }} />
                            <YAxis {...PROPS_EJE_Y} ticks={ticks} domain={[0, tope]} tickFormatter={(v) => pesos(v)} />
                            <Tooltip content={<TooltipPeriodo />} cursor={{ fill: TEMA_GRAFICO.grilla }} />
                            <Bar dataKey="ahorro" fill={PRIMARIO} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}
                                onClick={onBarra ? (d) => onBarra(d?.payload ?? d) : undefined} style={onBarra ? { cursor: 'pointer' } : undefined}>
                                {barras.map((b) => <Cell key={b.clave} fillOpacity={b.enFiltro ? 1 : 0.25} />)}
                                {barras.length <= 14 && <LabelList dataKey="ahorro" content={<EtiquetaBarraPesos cuantos={barras.length} color={TEMA_GRAFICO.tinta} />} />}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}
            {barras.length > 0 && (
                <div className="mt-3">
                    <TablaDeDatos
                        columnas={[
                            { clave: 'periodo', etiqueta: porMes ? 'Mes' : 'Año' },
                            { clave: 'ahorro', etiqueta: 'Ahorro neto', alinear: 'der' },
                            { clave: 'penalidad', etiqueta: 'Penalidades', alinear: 'der' },
                            { clave: 'devoluciones', etiqueta: 'Devoluciones', alinear: 'der' },
                            { clave: 'registros', etiqueta: 'Registros', alinear: 'der' },
                        ]}
                        filas={barras.map((b) => ({
                            periodo: b.mes ? `${MESES_NOMBRE[b.mes - 1]} ${b.anio}` : String(b.anio),
                            ahorro: pesos(b.ahorro), penalidad: pesos(b.penalidad), devoluciones: pesos(b.devoluciones), registros: b.registros,
                        }))}
                    />
                </div>
            )}
        </div>
    );
}

/**
 * Lista de barras horizontales que filtra. `filas`: `[{clave, etiqueta, valor, detalle?}]`; `marcadas`: claves del
 * filtro activo (vacío = ninguna marcada, todo visible); `onFila(clave)` alterna.
 */
function BarrasQueFiltran({ icono, titulo, subtitulo, filas, marcadas = [], onFila, vacio, pieTabla }) {
    const max = Math.max(1, ...filas.map((f) => Math.abs(f.valor)));
    const hayMarca = marcadas.length > 0;
    return (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col">
            <SectionHeader icono={icono} titulo={titulo} subtitulo={subtitulo} className="mb-3" />
            {filas.length === 0 ? (
                <div className="flex flex-1 min-h-[160px] items-center justify-center text-sm text-gray-400">{vacio}</div>
            ) : (
                <ul className="space-y-1.5">
                    {filas.map((f) => {
                        const marcada = marcadas.map(String).includes(String(f.clave));
                        const color = f.valor < 0 ? COLOR_CONCEPTO.mora.hex : PRIMARIO;
                        return (
                            <li key={f.clave}>
                                <button type="button" onClick={onFila && !f.noFiltra ? () => onFila(f.clave) : undefined}
                                    disabled={!onFila || f.noFiltra} aria-pressed={marcada}
                                    className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors ${
                                        marcada ? 'bg-brand-primary/5 ring-1 ring-brand-primary' : 'hover:bg-gray-50'
                                    } ${hayMarca && !marcada ? 'opacity-50' : ''} disabled:cursor-default`}
                                    title={f.titulo}>
                                    <div className="flex items-center justify-between gap-3 text-xs">
                                        <span className="flex items-center gap-1 font-semibold text-gray-700 truncate">
                                            {marcada && <Check className="h-3 w-3 text-brand-primary flex-shrink-0" aria-hidden="true" />}
                                            <span className="truncate">{f.etiqueta}</span>
                                        </span>
                                        <b className="text-gray-900 tabular-nums flex-shrink-0">{pesos(f.valor)}</b>
                                    </div>
                                    <div className="mt-1 h-2 w-full rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
                                        <div className="h-full rounded-full" style={{ width: `${(Math.abs(f.valor) / max) * 100}%`, background: color }} />
                                    </div>
                                    {f.detalle && <p className="mt-0.5 text-[10px] text-gray-400">{f.detalle}</p>}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {filas.length > 0 && (
                <div className="mt-3">
                    <TablaDeDatos columnas={[{ clave: 'etiqueta', etiqueta: pieTabla }, { clave: 'valor', etiqueta: 'Ahorro neto', alinear: 'der' }, { clave: 'detalle', etiqueta: 'Detalle' }]}
                        filas={filas.map((f) => ({ etiqueta: f.etiqueta, valor: pesos(f.valor), detalle: f.detalle || '' }))} />
                </div>
            )}
        </div>
    );
}

/** `estados` = salida de `ahorroPorEstado`. «Otros» no filtra (junta varios estados). */
export function AhorroPorEstadoChart({ estados, marcados, onEstado }) {
    return (
        <BarrasQueFiltran icono={ListChecks} titulo="Por estado" subtitulo="Ahorro neto de cada estado · toca uno para filtrar"
            pieTabla="Estado" vacio="Sin registros." marcadas={marcados} onFila={onEstado}
            filas={(estados || []).map((e) => ({
                clave: e.estado, etiqueta: e.estado, valor: e.neto, noFiltra: e.estado === 'Otros' && !!e.incluye,
                detalle: `${e.registros} registro${e.registros === 1 ? '' : 's'}${e.incluye ? ` · ${e.incluye.join(', ')}` : ''}`,
                titulo: e.incluye ? e.incluye.join(', ') : e.estado,
            }))} />
    );
}

/** `socios` = salida de `topSocios`. */
export function TopSociosChart({ socios, marcados, onSocio, n = 10 }) {
    return (
        <BarrasQueFiltran icono={Users} titulo={`Los ${n} socios que más ahorran`} subtitulo="Con los filtros puestos · toca uno para filtrar"
            pieTabla="Socio" vacio="Sin socios con ahorro." marcadas={marcados} onFila={onSocio}
            filas={(socios || []).map((s) => ({
                clave: s.clientId, etiqueta: s.nombre, valor: s.neto,
                detalle: `${s.registros} registro${s.registros === 1 ? '' : 's'}`, titulo: s.nombre,
            }))} />
    );
}
