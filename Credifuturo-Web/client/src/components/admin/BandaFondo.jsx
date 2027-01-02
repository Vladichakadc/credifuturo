import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, ReferenceDot, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import api from '../../config/api';
import { patrimonioMensual, fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, TEMA_GRAFICO, semaforoMora, variacionPct } from '../../utils/graficos';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';
import { Medidor } from '../charts/ChartKit';
import { patrimonioBase, notaRepartoEnPatrimonio } from '../../utils/patrimonio';

// Las cuatro cifras con las que se abre el panel: cuánto hay, cuánto está disponible, cuánto se atrasa y cuánto se ha
// ganado. Cada una lee la MISMA fuente que el resto de la pantalla (no recalcula nada) y solo lleva mini-gráfico donde
// hay historial real. Forma de «ficha de cifra» bancaria: etiqueta en minúscula de frase, valor grande en cifras
// PROPORCIONALES (tabular solo en columnas), variación con signo y contra un período con nombre, y el color de la serie
// en una marca junto al texto, nunca en el texto: el estado va con ícono + palabra, no solo con color.
const ESTADO_MORA = {
    ok: { texto: 'Normal', Icono: CheckCircle2, clase: 'text-emerald-700 bg-emerald-50' },
    alerta: { texto: 'Alerta', Icono: AlertOctagon, clase: 'text-red-700 bg-red-50' },
    'sin-dato': { texto: 'Sin dato', Icono: AlertTriangle, clase: 'text-gray-600 bg-gray-100' },
};

const Ficha = ({ etiqueta, marca, valor, pie, children, insignia }) => (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-h-[24px]">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-500">
                <span className="h-2 w-2 rounded-sm shrink-0" style={{ background: marca }} />{etiqueta}
            </span>
            {insignia}
        </div>
        <div className="text-[28px] leading-tight font-semibold tracking-tight text-gray-900">{valor}</div>
        {children}
        <div className="text-[11px] text-gray-500 leading-snug">{pie}</div>
    </div>
);

export default function BandaFondo({ stats, execStats }) {
    const [evol, setEvol] = useState(null);
    useEffect(() => {
        api.get('/admin/savings-evolution').then(r => setEvol(r.data)).catch(() => { /* sin historial: la ficha se queda sin mini-gráfico */ });
    }, []);

    const hoy = hoyISO();
    const anio = Number(hoy.slice(0, 4));
    const mes = Number(hoy.slice(5, 7));

    // Últimos 13 meses: el actual y los 12 anteriores.
    const puntos = useMemo(() => patrimonioMensual(evol?.patrimonio?.porMes, anio, mes).slice(-13), [evol, anio, mes]);
    // El patrimonio completo (ahorros + aportes) por el día en que entró la plata, para comparar lo mismo con lo mismo.
    const patrimonioAntes = Number(evol?.patrimonio?.haceUnAnio) || 0;
    const ultimo = puntos[puntos.length - 1];

    const patrimonio = patrimonioBase(stats);
    const vsHaceUnAnio = patrimonioAntes > 0 && patrimonio > 0 ? variacionPct(patrimonio, patrimonioAntes) : null;
    const caja = Number(stats?.saldoEnBanco) || 0;
    const cartera = Number(stats?.carteraActiva) || 0;
    // Cartera vencida = cuotas de préstamos con vencimiento superado (`moraCarteraEP`, la misma de la tarjeta «Mora de Cartera»).
    // NO es `carteraMora`: esa es la penalización acumulada por ahorros no pagados, otro concepto con nombre parecido.
    const mora = Number(stats?.moraCarteraEP) || 0;
    const moraPct = cartera > 0 ? (mora / cartera) * 100 : (mora > 0 ? 100 : 0);
    // El amarillo ('atencion') no lleva insignia: «Por vigilar» se ocultó el 13 dic 2026 porque no se entendía.
    const estado = ESTADO_MORA[semaforoMora(moraPct)] || null;
    // Sin executive-stats la proyección es null: la ganancia real no se puede declarar todavía (se muestra «—», no 0).
    const proy = computeFundProjection({ exec: execStats, stats, anioActual: anio });
    const ganancia = proy ? proy.gananciaRealYtd : null;
    const meta = Number(stats?.baselines?.metaGanancia) || 0;
    const avance = meta > 0 && ganancia != null ? Math.min(1, ganancia / meta) : null;
    const signo = vsHaceUnAnio != null && vsHaceUnAnio >= 0;

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <Ficha etiqueta="Patrimonio de socios" marca={COLOR_CONCEPTO.ahorro.hex} valor={fmtCorto(patrimonio)}
                insignia={vsHaceUnAnio != null && (
                    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${signo ? 'text-emerald-700' : 'text-red-700'}`}>
                        {signo ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                        {signo ? '+' : '−'}{Math.abs(vsHaceUnAnio).toFixed(1).replace('.', ',')} %
                    </span>
                )}
                pie={<>{fmt(patrimonio)}{vsHaceUnAnio != null && ` · frente a ${fmt(patrimonioAntes)} de hace 12 meses`}{notaRepartoEnPatrimonio(stats) && <> · {notaRepartoEnPatrimonio(stats)}</>}</>}>
                {puntos.length > 1 && (
                    <div className="h-12 -mx-1" aria-hidden="true">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={puntos} margin={{ top: 6, right: 6, bottom: 2, left: 6 }}>
                                <XAxis dataKey="label" hide /><YAxis hide domain={['dataMin', 'dataMax']} />
                                <Area type="monotone" dataKey="acumCausado" stroke={COLOR_CONCEPTO.ahorro.hex} strokeWidth={2} strokeLinecap="round" fill={COLOR_CONCEPTO.ahorro.hex} fillOpacity={0.1} isAnimationActive={false} />
                                <ReferenceDot x={ultimo.label} y={ultimo.acumCausado} r={4} fill={COLOR_CONCEPTO.ahorro.hex} stroke={TEMA_GRAFICO.superficie} strokeWidth={2} ifOverflow="visible" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
                {puntos.length > 1 && <div className="flex justify-between text-[10px] text-gray-400 font-medium -mt-1"><span>{puntos[0].label}</span><span>{ultimo.label}</span></div>}
            </Ficha>

            <Ficha etiqueta="Caja disponible" marca={COLOR_CONCEPTO.nu.hex} valor={fmtCorto(caja)}
                pie={patrimonio > 0 ? `${((caja / patrimonio) * 100).toFixed(0)} % del patrimonio está líquido · ${fmt(caja)}` : fmt(caja)} />

            <Ficha etiqueta="Cartera vencida" marca={COLOR_CONCEPTO.mora.hex} valor={fmtCorto(mora)}
                insignia={estado && <span className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-0.5 ${estado.clase}`}><estado.Icono className="h-3 w-3" aria-hidden="true" />{estado.texto}</span>}
                pie={`${moraPct.toFixed(1).replace('.', ',')} % de la cartera activa (${fmt(cartera)})`} />

            <Ficha etiqueta={`Ganancia ${anio}`} marca={COLOR_CONCEPTO.ganancia.hex} valor={ganancia == null ? '—' : fmtCorto(ganancia)}
                pie={ganancia == null ? 'Calculando…' : avance != null ? `${Math.round(avance * 100)} % de la meta anual de ${fmtCorto(meta)}` : 'Sin meta definida'}>
                {avance != null && <Medidor sinTexto etiqueta="Avance hacia la meta" ratio={avance} color={COLOR_CONCEPTO.ganancia.hex} />}
            </Ficha>
        </div>
    );
}
