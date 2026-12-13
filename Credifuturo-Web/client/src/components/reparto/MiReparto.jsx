import { useMemo } from 'react';
import { Award, Coins, Gauge, Loader2, Percent, Sigma, AlertTriangle } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { agruparPorAnio, construirMovimientos } from '../../utils/miCuenta';
import { misGananciasPorAnio } from '../../utils/misGananciasAnuales';
import { rendimientoPorAnio } from '../../utils/miReparto';
import PesoPorMes from './PesoPorMes';
import TablaPesos from './TablaPesos';
import SimuladorAbono from './SimuladorAbono';
import MisGananciasPorAnio from './MisGananciasPorAnio';
import ComparativoRendimiento from './ComparativoRendimiento';

// ─── «Tu reparto»: lo del socio en el Reparto de Utilidades ────────────────────
// Pedido de Vladi (13 dic 2026): el Reparto de Utilidades sale de beta y cada socio ve solo su rentabilidad; el
// reparto de todos queda para la Junta. Esta tarjeta es lo mismo para los dos: el socio corriente la ve en su pantalla
// (MiRepartoPage) y la Junta, en la vista de socio del reparto completo, en lugar de la antigua «Tu parte».
//
// Se lee de arriba abajo como el extracto de un fondo de inversión:
//   1. Cuatro cifras: lo que te corresponde, cuánto te rindió frente al promedio, lo ganado en todos los años y el
//      capital que de verdad trabajó.
//   2. Tus ganancias año a año (con su total y su acumulado) y tu rendimiento frente al promedio del fondo.
//   3. Por qué te tocó eso: el peso de cada mes de tu ahorro.
//   4. Qué puedes hacer: el simulador de abono.
//
// Datos: utils/useMiReparto.js (GET /admin/my/reparto, solo la fila propia y agregados del fondo).

const pct = (v, dec = 2) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`);

const Kpi = ({ icono: Icono, etiqueta, valor, pie, nota, acento = 'text-gray-900', tono = 'bg-white' }) => (
    <div className={`rounded-2xl border border-gray-200 shadow-card p-4 flex flex-col gap-1 ${tono}`}>
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500">
            <Icono className="h-3.5 w-3.5" aria-hidden="true" />{etiqueta}
        </p>
        <p className={`text-2xl font-bold tabular-nums leading-tight ${acento}`}>{valor}</p>
        {pie && <p className="text-[11px] text-gray-600 leading-snug tabular-nums">{pie}</p>}
        {nota && <div className="mt-0.5">{nota}</div>}
    </div>
);

const Dato = ({ etiqueta, valor, pie }) => (
    <div className="rounded-xl bg-gray-50 px-3 py-2.5">
        <p className="text-[11px] font-semibold text-gray-500">{etiqueta}</p>
        <p className="text-base font-bold text-gray-900 tabular-nums leading-tight">{valor}</p>
        {pie && <p className="text-[11px] text-gray-500 leading-snug">{pie}</p>}
    </div>
);

/**
 * @param {object} p
 * @param {object} p.m       resultado de useMiReparto
 * @param {number|null} p.anio  el año del filtro de la página
 */
export default function MiReparto({ m, anio = null }) {
    const d = m?.d;
    const yo = d?.yo || null;
    const fondo = d?.fondo || null;
    const periodo = d?.periodo || null;

    // Lo que el fondo le ha devuelto cada año al socio, más su parte estimada del año en curso.
    const ganancias = useMemo(() => {
        const movs = construirMovimientos(m?.savings || [], m?.aportes || []).filter((r) => r.tipo === 'distribucion');
        const recibidos = agruparPorAnio(movs).lista;
        return misGananciasPorAnio({ recibidos, estimado: m?.estimado ? { anio: m.estimado.anio, valor: m.estimado.valor } : null, mezclas: {} });
    }, [m?.savings, m?.aportes, m?.estimado]);

    const totalHistorico = ganancias.reduce((t, f) => t + (Number(f.valor) || 0), 0);
    const totalRecibido = ganancias.filter((f) => f.tipo === 'recibido').reduce((t, f) => t + (Number(f.valor) || 0), 0);

    const comparativo = useMemo(() => {
        const gananciaFondo = { ...(d?.distribuidoPorAnio || {}) };
        if (m?.estimado?.fondo) gananciaFondo[m.estimado.anio] = Number(m.estimado.fondo.totalRepartido) || 0;
        return rendimientoPorAnio({ ganancias, historial: d?.historial || [], gananciaFondo });
    }, [ganancias, d, m?.estimado]);

    if (!m || m.estado === 'cargando' || m.estado === 'nada') {
        return <div className="min-h-[30vh] flex items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-brand-primary" aria-label="Cargando tu reparto" /></div>;
    }
    if (m.estado === 'error') {
        return (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 flex flex-col items-start gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="h-4 w-4" aria-hidden="true" />{m.error || 'No se pudo cargar tu reparto.'}</p>
                <button type="button" onClick={() => m.recargar()} className="text-sm font-semibold text-brand-primary hover:underline">Reintentar</button>
            </div>
        );
    }
    if (!yo) {
        return (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 text-sm text-gray-700">
                Este año no participas del reparto: el reparto se hace entre los socios activos con ahorro en el fondo. Si crees que es un error, escríbele a la Junta por el Buzón.
            </div>
        );
    }

    const rinde = yo.capitalBase > 0 ? yo.utilidad / yo.capitalBase : null;
    const rindeFondo = fondo?.rendimientoSobreAhorro ?? null;
    const diferencia = rinde != null && rindeFondo != null ? rinde - rindeFondo : null;
    const enCurso = periodo && !periodo.cerrado;
    const vsPromedio = fondo?.promedio > 0 ? yo.utilidad / fondo.promedio - 1 : null;
    const primerAnio = ganancias[0]?.anio;

    return (
        <div className="flex flex-col gap-5">
            {/* ── 1. Las cuatro cifras ───────────────────────────────────── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Kpi icono={Award} etiqueta={enCurso ? `Te correspondería en ${periodo.anio}` : `Te correspondió en ${periodo.anio}`}
                    valor={pesos(yo.utilidad)} acento="text-brand-primary" tono="bg-emerald-50/60"
                    pie={`${pct(yo.participacion)} del reparto`}
                    nota={vsPromedio != null && (
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${vsPromedio >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                            {vsPromedio >= 0 ? `${pct(vsPromedio, 0)} más que el promedio por socio` : `${pct(-vsPromedio, 0)} menos que el promedio por socio`}
                        </span>
                    )} />
                <Kpi icono={Percent} etiqueta="Te rindió lo que ahorraste" valor={pct(rinde)}
                    pie={rindeFondo != null ? `Promedio del fondo: ${pct(rindeFondo)}` : 'por cada $100 ahorrados'}
                    nota={diferencia != null && (
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${diferencia >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
                            {diferencia >= 0 ? '▲' : '▼'} {Math.abs(diferencia * 100).toLocaleString('es-CO', { maximumFractionDigits: 2 })} puntos {diferencia >= 0 ? 'sobre' : 'bajo'} el promedio
                        </span>
                    )} />
                <Kpi icono={Sigma} etiqueta="Ganado en todos los años" valor={pesos(totalHistorico)}
                    pie={totalHistorico > 0
                        ? `${primerAnio ? `Desde ${primerAnio}. ` : ''}${pesos(totalRecibido)} recibido${m.estimado ? ` + ${pesos(totalHistorico - totalRecibido)} estimado de ${m.estimado.anio}` : ''}`
                        : 'Todavía no hay ganancias acreditadas'} />
                <Kpi icono={Gauge} etiqueta="Tu capital que trabajó" valor={pesos(yo.capitalPonderado)}
                    pie={`de ${pesos(yo.capitalBase)} ahorrado · trabajó el ${pct(yo.pesoEfectivo, 0)} del año`} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Dato etiqueta="Traías del año anterior" valor={pesos(yo.capitalApertura)}
                    pie={yo.aperturaPermanente > 0 ? `${pesos(yo.aperturaPermanente)} sigue en el fondo` : 'retirado durante el año'} />
                <Dato etiqueta={`Ahorraste en ${periodo.anio}`} valor={pesos(yo.ahorroPeriodo)}
                    pie={yo.fondoPeriodo !== 0 ? `${yo.fondoPeriodo < 0 ? 'menos' : 'más'} ${pesos(Math.abs(yo.fondoPeriodo))} movidos por el fondo` : 'sin movimientos del fondo'} />
                <Dato etiqueta="Así se reparte este año"
                    valor={`${fondo?.receptores ?? '—'} socios`}
                    pie={fondo ? `promedio de ${pesos(fondo.promedio)} por socio${fondo.totalRetenido > 0 ? ` · ${pesos(fondo.totalRetenido)} se quedan en el fondo` : ''}` : ''} />
            </div>

            {yo.descuento > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 leading-snug">
                    De tu parte se apartan <strong>{pesos(yo.descuento)}</strong>{yo.descuentoMotivo ? ` (${yo.descuentoMotivo})` : ''}. La cifra de arriba ya los descuenta.
                </div>
            )}
            {yo.distribucionNoContada > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 leading-snug">
                    Las utilidades que el fondo te abonó, <strong>{pesos(yo.distribucionNoContada)}</strong>, <strong>no cuentan</strong> como
                    capital tuyo en este reparto, porque durante el año retiraste ahorros. La Junta decidió que lo repartido el año
                    pasado sigue trabajando a favor de quien lo deja en el fondo. El abono está registrado y sigue siendo tuyo; solo no pesa aquí.
                </div>
            )}
            {yo.premioPermanencia > 0 && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-900 leading-snug">
                    Por <strong>no haber retirado</strong> los {pesos(yo.aperturaPermanente)} que traías del año anterior,
                    la Junta te reconoce <strong>{pesos(yo.premioPermanencia)}</strong> adicionales de peso en el reparto.
                </div>
            )}

            {/* ── 2. Año a año ───────────────────────────────────────────── */}
            <MisGananciasPorAnio savings={m.savings} aportes={m.aportes} baselines={m.stats?.baselines || null}
                estimado={m.estimado ? { anio: m.estimado.anio, valor: m.estimado.valor } : null}
                mezclaEstimado={m.mezcla} anioResaltado={anio} cargando={m.estado === 'cargando'} />
            <ComparativoRendimiento filas={comparativo} anioResaltado={anio} />

            {/* ── 3. Por qué te tocó eso ─────────────────────────────────── */}
            <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5" aria-label="El peso de cada mes de tu ahorro">
                <div className="flex items-baseline justify-between gap-2 mb-1 flex-wrap">
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Coins className="h-4 w-4 text-brand-primary" aria-hidden="true" />El peso de cada mes de tu ahorro</h3>
                    <p className="text-[11px] text-gray-500">un peso de enero rinde todo el año; uno de diciembre, unos días</p>
                </div>
                <PesoPorMes porMes={yo.porMes} periodo={periodo} />
                <TablaPesos porMes={yo.porMes} total={yo.capitalPonderado} movimientos={yo.movimientos} />
            </section>

            {/* ── 4. Qué puedes hacer ────────────────────────────────────── */}
            <SimuladorAbono yo={yo} fondo={fondo} periodo={periodo} monto={d.monto ?? m.monto} />
        </div>
    );
}
