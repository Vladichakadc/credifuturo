import { useMemo } from 'react';
import { CalendarCheck2 } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { MESES_ABR } from '../../utils/miCuenta';
import { TablaDeDatos } from '../charts/ChartKit';

// «Mapa de puntualidad» de Mi cuenta: un año por fila y un mes por columna, por MES ABONADO (el período que cubre el
// pago). Contesta de un vistazo lo que la tabla de 12 meses no deja ver: qué meses se pagaron a tiempo, cuáles con
// recargo y cuáles quedaron sin pagar.
// Colores de estado (reservados, nunca de serie) y SIEMPRE con su símbolo y su palabra en la leyenda, la ayuda de cada
// celda y la tabla: el estado no depende solo del color. A tiempo en el verde de ahorro, con recargo en el oro de marca
// (pagó, pero le costó), sin pagar en el rojo de mora; lo que aún no vence va en blanco con borde punteado.
export const ESTADOS_MES = {
    a_tiempo: { etiqueta: 'A tiempo', simbolo: '✓', clase: 'bg-[#059669] text-white' },
    con_recargo: { etiqueta: 'Con recargo', simbolo: '!', clase: 'bg-[#d97706] text-white' },
    pendiente: { etiqueta: 'Sin pagar', simbolo: '✕', clase: 'bg-[#dc2626] text-white' },
    por_vencer: { etiqueta: 'Por pagar (vence el 10)', simbolo: '…', clase: 'bg-white text-gray-500 border border-dashed border-gray-400' },
    futuro: { etiqueta: 'Aún no llega', simbolo: '', clase: 'bg-gray-50 border border-gray-100' },
    no_aplica: { etiqueta: 'No aplica', simbolo: '–', clase: 'bg-gray-100 text-gray-300' },
};
const EN_LEYENDA = ['a_tiempo', 'con_recargo', 'pendiente', 'por_vencer', 'no_aplica'];

const ayudaCelda = (anio, m) => {
    const e = ESTADOS_MES[m.estado];
    const partes = [`${MESES_ABR[m.mes - 1]} ${anio}: ${e.etiqueta}`];
    if (m.abonos > 0) partes.push(`abonado ${pesos(m.neto)}`);
    if (m.recargo > 0) partes.push(`recargo ${pesos(m.recargo)}${m.dias > 0 ? ` (${m.dias} día${m.dias === 1 ? '' : 's'} tarde)` : ''}`);
    return partes.join(' · ');
};

export default function MapaPuntualidad({ mapa, racha = 0 }) {
    const conteo = useMemo(() => {
        const c = { a_tiempo: 0, con_recargo: 0, pendiente: 0 };
        mapa.forEach((x) => x.meses.forEach((m) => { if (c[m.estado] !== undefined) c[m.estado] += 1; }));
        return c;
    }, [mapa]);
    if (!mapa.length) return null;

    return (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3 min-w-0" aria-label="Mapa de puntualidad">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h2 className="text-base font-bold text-brand-primary flex items-center gap-2"><CalendarCheck2 className="h-5 w-5" /> Mapa de puntualidad</h2>
                    <p className="text-[11px] text-gray-500">Cómo pagaste el ahorro de cada mes (por mes abonado). Se paga hasta el día 10 sin recargo.</p>
                </div>
                {racha > 1 && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">Racha: {racha} meses seguidos</span>
                )}
            </div>

            <div className="overflow-x-auto">
                <table className="w-full border-separate" style={{ borderSpacing: 3 }} role="grid" aria-label="Estado del ahorro de cada mes">
                    <thead>
                        <tr>
                            <th scope="col" className="w-12" />
                            {MESES_ABR.map((m) => <th key={m} scope="col" className="text-[10px] font-semibold text-gray-500 text-center">{m}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {mapa.map((x) => (
                            <tr key={x.anio}>
                                <th scope="row" className="text-[11px] font-bold text-gray-600 text-left pr-1 tabular-nums">{x.anio}</th>
                                {x.meses.map((m) => {
                                    const e = ESTADOS_MES[m.estado];
                                    const ayuda = ayudaCelda(x.anio, m);
                                    return (
                                        <td key={m.mes} className="p-0">
                                            <div title={ayuda} aria-label={ayuda}
                                                className={`h-7 min-w-[26px] rounded-[4px] flex items-center justify-center text-[12px] font-black leading-none ${e.clase}`}>
                                                {e.simbolo}
                                            </div>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-gray-600">
                {EN_LEYENDA.map((k) => (
                    <li key={k} className="flex items-center gap-1.5">
                        <span className={`h-4 w-4 rounded-[3px] flex items-center justify-center text-[10px] font-black ${ESTADOS_MES[k].clase}`}>{ESTADOS_MES[k].simbolo}</span>
                        {ESTADOS_MES[k].etiqueta}
                        {conteo[k] !== undefined && <span className="text-gray-400 tabular-nums">({conteo[k]})</span>}
                    </li>
                ))}
            </ul>

            <TablaDeDatos
                columnas={[{ clave: 'anio', etiqueta: 'Año' }, { clave: 'a_tiempo', etiqueta: 'A tiempo', alinear: 'der' }, { clave: 'con_recargo', etiqueta: 'Con recargo', alinear: 'der' }, { clave: 'pendiente', etiqueta: 'Sin pagar', alinear: 'der' }, { clave: 'meses', etiqueta: 'Meses sin pagar' }]}
                filas={mapa.map((x) => ({
                    anio: x.anio,
                    a_tiempo: x.meses.filter((m) => m.estado === 'a_tiempo').length,
                    con_recargo: x.meses.filter((m) => m.estado === 'con_recargo').length,
                    pendiente: x.meses.filter((m) => m.estado === 'pendiente').length,
                    meses: x.meses.filter((m) => m.estado === 'pendiente').map((m) => MESES_ABR[m.mes - 1]).join(', ') || '—',
                }))} />
        </section>
    );
}
