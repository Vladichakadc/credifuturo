import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import api from '../../config/api';
import { buildSerieMensual, fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, semaforoMora, variacionPct } from '../../utils/graficos';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';

// Las cuatro cifras con las que se abre el panel: cuánto hay, cuánto está disponible, cuánto se atrasa
// y cuánto se ha ganado. Cada una usa la MISMA fuente que el resto de la pantalla (no recalcula nada),
// y solo lleva mini-gráfico donde existe historial real: inventar una línea para una cifra puntual
// sería dibujar una tendencia que no se midió.
const Tile = ({ titulo, valor, pie, color, delta, children }) => (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-1 min-w-0">
        <span className="text-[11px] font-black uppercase tracking-wider text-gray-400">{titulo}</span>
        <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-black font-mono tabular-nums" style={{ color }}>{valor}</span>
            {delta != null && (
                <span className={`inline-flex items-center text-xs font-bold ${delta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {delta >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                    {Math.abs(delta).toFixed(1).replace('.', ',')} %
                </span>
            )}
        </div>
        {children}
        <span className="text-[11px] text-gray-500 leading-snug">{pie}</span>
    </div>
);

const SEMAFORO = { ok: '#16a34a', atencion: '#d97706', alerta: COLOR_CONCEPTO.mora.hex, 'sin-dato': '#9ca3af' };

export default function BandaFondo({ stats, execStats }) {
    const [evol, setEvol] = useState(null);
    useEffect(() => {
        api.get('/admin/savings-evolution').then(r => setEvol(r.data)).catch(() => { /* sin historial: el tile se queda sin mini-gráfico */ });
    }, []);

    const hoy = hoyISO();
    const anio = Number(hoy.slice(0, 4));
    const mes = Number(hoy.slice(5, 7));
    const serie = useMemo(() => buildSerieMensual(evol, anio * 12 + (mes - 1)), [evol, anio, mes]);

    // Últimos 13 puntos causados: el actual y el de hace 12 meses.
    const puntos = useMemo(() => (serie?.serie || []).filter(s => !s.esFuturo).slice(-13), [serie]);
    const vsHaceUnAnio = puntos.length === 13 ? variacionPct(puntos[12].acumCausado, puntos[0].acumCausado) : null;

    const patrimonio = Number(stats?.totalAhorradoGeneral) || 0;
    const caja = Number(stats?.saldoEnBanco) || 0;
    const cartera = Number(stats?.carteraActiva) || 0;
    // Cartera vencida = cuotas de préstamos con vencimiento superado (`moraCarteraEP`, la misma de la tarjeta «Mora de Cartera»).
    // NO es `carteraMora`: esa es la penalización acumulada por ahorros no pagados, otro concepto con nombre parecido.
    const mora = Number(stats?.moraCarteraEP) || 0;
    const moraPct = cartera > 0 ? (mora / cartera) * 100 : (mora > 0 ? 100 : 0);
    const sem = semaforoMora(moraPct);
    const proy = computeFundProjection({ exec: execStats, stats, anioActual: anio });
    // Sin executive-stats la proyección es null: la ganancia real no se puede declarar todavía (se muestra «—», no 0).
    const ganancia = proy ? proy.gananciaRealYtd : null;
    const meta = Number(stats?.baselines?.metaGanancia) || 0;
    const avance = meta > 0 && ganancia != null ? Math.min(100, (ganancia / meta) * 100) : null;

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <Tile titulo="Patrimonio de socios" valor={fmtCorto(patrimonio)} color={COLOR_CONCEPTO.ahorro.hex}
                delta={vsHaceUnAnio}
                pie={vsHaceUnAnio != null ? `${fmt(patrimonio)} · frente a hace 12 meses` : fmt(patrimonio)}>
                {puntos.length > 1 && (
                    <div className="h-10 -mx-1">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={puntos} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                                <Area type="monotone" dataKey="acumCausado" stroke={COLOR_CONCEPTO.ahorro.hex} fill={COLOR_CONCEPTO.ahorro.hex} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
                {puntos.length > 1 && (
                    <div className="flex justify-between text-[10px] text-gray-400 font-semibold -mt-0.5">
                        <span>{puntos[0].label}</span><span>{puntos[puntos.length - 1].label}</span>
                    </div>
                )}
            </Tile>
            <Tile titulo="Caja disponible" valor={fmtCorto(caja)} color={COLOR_CONCEPTO.nu.hex}
                pie={patrimonio > 0 ? `${((caja / patrimonio) * 100).toFixed(0)} % del patrimonio está líquido · ${fmt(caja)}` : fmt(caja)} />
            <Tile titulo="Cartera vencida" valor={fmtCorto(mora)} color={SEMAFORO[sem]}
                pie={`${moraPct.toFixed(1).replace('.', ',')} % de la cartera activa (${fmt(cartera)})${sem === 'alerta' ? ' · requiere gestión' : sem === 'atencion' ? ' · en observación' : ''}`} />
            <Tile titulo={`Ganancia ${anio}`} valor={ganancia == null ? '—' : fmtCorto(ganancia)} color={COLOR_CONCEPTO.ganancia.hex}
                pie={ganancia == null ? 'Calculando…' : avance != null ? `${avance.toFixed(0)} % de la meta de ${fmtCorto(meta)}` : 'Sin meta definida'}>
                {avance != null && (
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-valuenow={Math.round(avance)} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full" style={{ width: `${avance}%`, background: COLOR_CONCEPTO.ganancia.hex }} />
                    </div>
                )}
            </Tile>
        </div>
    );
}
