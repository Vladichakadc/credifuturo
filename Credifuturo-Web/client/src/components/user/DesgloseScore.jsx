import { COLOR_CONCEPTO, COLOR_MARCA, desgloseScore } from '../../utils/graficos';

// De dónde salen los puntos de tu calificación: una barra por componente (puntos ganados / puntos posibles) y,
// debajo, QUÉ mover primero. Un 72/100 sin desglose no le dice al socio qué hacer; el componente con más puntos
// por ganar sí. Verde = completo o casi (≥ 80 %), ámbar = a medias, rojo = bajo; las penalizaciones restan y van aparte.
const COLOR_ESTADO = { pleno: COLOR_MARCA.primario, alto: COLOR_MARCA.primario, parcial: '#f59e0b', bajo: COLOR_CONCEPTO.mora.hex };
const num = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

export default function DesgloseScore({ componentes }) {
    const d = desgloseScore(componentes);
    if (!d.filas.length) return null;
    return (
        <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">De dónde salen tus puntos</p>
            <ul className="flex flex-col gap-1.5">
                {d.filas.map((f) => (
                    <li key={f.key} title={f.hint}>
                        <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="text-gray-600 truncate">{f.label}</span>
                            <span className="font-mono tabular-nums font-bold text-gray-800 shrink-0">{num(f.pts)}<span className="text-gray-400 font-semibold"> / {f.max}</span></span>
                        </div>
                        <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-label={f.label} aria-valuenow={Math.round(f.pts)} aria-valuemin={0} aria-valuemax={f.max}>
                            <div className="h-full rounded-full" style={{ width: `${f.ratio * 100}%`, background: COLOR_ESTADO[f.estado] }} />
                        </div>
                    </li>
                ))}
            </ul>
            {d.penalizacion < 0 && <p className="text-[11px] text-red-600 font-semibold mt-2">Penalizaciones por ahorros pagados con atraso: {num(d.penalizacion)} pts.</p>}
            {d.oportunidad
                ? <p className="text-[11px] text-gray-600 mt-2 leading-snug">Lo que más puntos te puede dar: <b className="text-gray-800">{d.oportunidad.label}</b> (hasta +{num(d.oportunidad.falta)}).</p>
                : <p className="text-[11px] text-emerald-700 font-semibold mt-2">Tienes todos los puntos posibles en cada componente.</p>}
        </div>
    );
}
