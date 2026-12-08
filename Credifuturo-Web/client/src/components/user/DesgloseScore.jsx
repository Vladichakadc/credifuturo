import { COLOR_CONCEPTO, COLOR_MARCA, desgloseScore } from '../../utils/graficos';
import { Medidor } from '../charts/ChartKit';

// De dónde salen los puntos de tu calificación: una fila de medidor por componente (nombre · barra · puntos) y, debajo,
// QUÉ mover primero. Un 72/100 sin desglose no le dice al socio qué hacer; el componente con más puntos por ganar sí.
// El relleno lleva la severidad (verde = completo o casi, ámbar = a medias, rojo = bajo) y la pista es un paso más claro
// del mismo color. Las penalizaciones restan y van aparte.
const COLOR_ESTADO = { pleno: COLOR_MARCA.primario, alto: COLOR_MARCA.primario, parcial: COLOR_MARCA.oro, bajo: COLOR_CONCEPTO.mora.hex };
const num = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

export default function DesgloseScore({ componentes }) {
    const d = desgloseScore(componentes);
    if (!d.filas.length) return null;
    return (
        <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-xs font-semibold text-gray-500 mb-2">De dónde salen tus puntos</p>
            <ul className="flex flex-col gap-2">
                {d.filas.map((f) => (
                    <li key={f.key}><Medidor etiqueta={f.label} titulo={f.hint} ratio={f.ratio} color={COLOR_ESTADO[f.estado]} cifra={<>{num(f.pts)}<span className="text-gray-400 font-normal"> / {f.max}</span></>} /></li>
                ))}
            </ul>
            {d.penalizacion < 0 && <p className="text-[11px] text-red-700 font-semibold mt-2">Penalizaciones por ahorros pagados con atraso: {num(d.penalizacion)} pts.</p>}
            {d.oportunidad
                ? <p className="text-[11px] text-gray-600 mt-2 leading-snug">Lo que más puntos te puede dar: <b className="text-gray-900">{d.oportunidad.label}</b> (hasta +{num(d.oportunidad.falta)}).</p>
                : <p className="text-[11px] text-emerald-700 font-semibold mt-2">Tienes todos los puntos posibles en cada componente.</p>}
        </div>
    );
}
