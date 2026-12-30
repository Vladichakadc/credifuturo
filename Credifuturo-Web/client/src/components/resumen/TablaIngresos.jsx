import { Fragment } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Sigma } from 'lucide-react';
import { pesos } from '../../utils/pesos';

// ─── «Ingresos y salidas por concepto» — la tabla de ingresos del socio ────────
// Una fila por concepto (ahorro mensual, aporte inicial, APORTE ANUAL, distribución de utilidades, devoluciones,
// penalización…) y una columna por año de la cuota, con subtotales de lo que entra y de lo que sale, y el neto.
// Cada celda, cada concepto y cada año son botones: marcan los filtros de la pantalla y el detalle de abajo muestra
// exactamente los movimientos que suman esa cifra. Desde `sm` es tabla (para comparar años); en el teléfono, una tarjeta
// por concepto con sus años en fichas, porque doce cifras de pesos completos no caben en 390 px.

const rotuloColumna = (c) => (c === 'sin' ? 'Sin fecha' : c);
const cifra = (v) => (v ? pesos(v) : '—');
const tono = (v) => (v < 0 ? 'text-red-600' : 'text-gray-800');

function Celda({ valor, marcada, onClick, etiqueta }) {
    if (!valor) return <span className="text-gray-300">—</span>;
    return (
        <button type="button" onClick={onClick} aria-label={etiqueta} aria-pressed={!!marcada}
            className={`min-h-[32px] rounded-lg px-2 py-1 text-right tabular-nums transition-colors
                ${marcada ? 'bg-brand-primary/15 font-bold text-brand-dark ring-1 ring-brand-primary/40' : 'hover:bg-brand-primary/10'} ${tono(valor)}`}>
            {pesos(valor)}
        </button>
    );
}

/**
 * @param {object} p
 * @param {object} p.tabla                       salida de tablaIngresos
 * @param {string[]} p.conceptosMarcados         ids marcados en el filtro de concepto
 * @param {string[]} p.aniosMarcados             años marcados en el filtro de año
 * @param {(sel:{concepto?:string, anio?:string})=>void} p.onSeleccion
 */
export default function TablaIngresos({ tabla, conceptosMarcados = [], aniosMarcados = [], onSeleccion }) {
    const { columnas, filas, entra, sale, neto, hayIndeterminado } = tabla;
    if (!filas.length) return <p className="py-8 text-center text-sm text-gray-500">Sin movimientos con estos filtros.</p>;

    const marcado = (id, col) => conceptosMarcados.includes(id) && (col === undefined || aniosMarcados.includes(col));
    const delSentido = (s) => filas.filter((f) => f.sentido === s);
    const grupos = [
        { sentido: 'entra', titulo: 'Entra al ahorro', icono: ArrowUpRight, filas: delSentido('entra'), total: entra, rotuloTotal: 'Total que entra' },
        { sentido: 'sale', titulo: 'Sale del ahorro', icono: ArrowDownRight, filas: delSentido('sale'), total: sale, rotuloTotal: 'Total que sale' },
    ].filter((g) => g.filas.length);

    return (
        <div className="flex flex-col gap-3">
            {/* Tabla (desde sm) */}
            <div className="hidden overflow-x-auto rounded-xl border border-gray-100 sm:block">
                <table className="w-full min-w-[480px] border-collapse text-xs">
                    <thead>
                        <tr className="bg-gray-50 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            <th scope="col" className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 text-left">Concepto</th>
                            {columnas.map((c) => (
                                <th key={c} scope="col" className="px-2 py-2 text-right">
                                    {c === 'sin' ? rotuloColumna(c) : (
                                        <button type="button" onClick={() => onSeleccion?.({ anio: c })} aria-pressed={aniosMarcados.includes(c)}
                                            title={`Ver solo ${c}`}
                                            className={`rounded-md px-2 py-1 text-[11px] font-black ${aniosMarcados.includes(c) ? 'bg-brand-primary text-white' : 'hover:bg-brand-primary/10'}`}>{c}</button>
                                    )}
                                </th>
                            ))}
                            <th scope="col" className="px-3 py-2.5 text-right">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grupos.map((g) => (
                            <Fragment key={g.sentido}>
                                <tr className="bg-brand-primary/[0.04]">
                                    <th scope="rowgroup" colSpan={columnas.length + 2} className="sticky left-0 px-3 py-1.5 text-left text-[10px] font-black uppercase tracking-wider text-brand-primary">
                                        <span className="inline-flex items-center gap-1.5"><g.icono className="h-3.5 w-3.5" aria-hidden="true" />{g.titulo}</span>
                                    </th>
                                </tr>
                                {g.filas.map((f) => (
                                    <tr key={f.id} className="border-t border-gray-50 hover:bg-gray-50/60">
                                        <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-1.5 text-left font-semibold">
                                            <button type="button" onClick={() => onSeleccion?.({ concepto: f.id })} aria-pressed={marcado(f.id)} title={f.ayuda}
                                                className={`flex min-h-[32px] items-center gap-2 rounded-lg px-1.5 text-left ${marcado(f.id) ? 'bg-brand-primary/10 text-brand-dark' : 'text-gray-800 hover:bg-brand-primary/10'}`}>
                                                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: f.color }} aria-hidden="true" />
                                                <span>{f.etiqueta}<span className="ml-1 font-normal text-gray-400">· {f.registros}</span></span>
                                            </button>
                                        </th>
                                        {columnas.map((c) => (
                                            <td key={c} className="px-1 py-1 text-right">
                                                <Celda valor={f.porAnio[c]} marcada={marcado(f.id, c)} etiqueta={`${f.etiqueta}, ${rotuloColumna(c)}: ${pesos(f.porAnio[c] || 0)}`}
                                                    onClick={() => onSeleccion?.({ concepto: f.id, anio: c === 'sin' ? undefined : c })} />
                                            </td>
                                        ))}
                                        <td className={`px-3 py-1.5 text-right font-bold tabular-nums ${tono(f.total)}`}>{pesos(f.total)}</td>
                                    </tr>
                                ))}
                                <tr className="border-t border-gray-200 bg-gray-50 font-bold">
                                    <th scope="row" className="sticky left-0 bg-gray-50 px-3 py-2 text-left text-gray-700">{g.rotuloTotal}</th>
                                    {columnas.map((c) => <td key={c} className={`px-3 py-2 text-right tabular-nums ${tono(g.total.porAnio[c] || 0)}`}>{cifra(g.total.porAnio[c])}</td>)}
                                    <td className={`px-3 py-2 text-right tabular-nums ${tono(g.total.total)}`}>{pesos(g.total.total)}</td>
                                </tr>
                            </Fragment>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr className="border-t-2 border-brand-primary/30 bg-brand-primary/10 font-black text-brand-dark">
                            <th scope="row" className="sticky left-0 bg-[#e8f0ea] px-3 py-2.5 text-left uppercase tracking-wide"><span className="inline-flex items-center gap-1.5"><Sigma className="h-3.5 w-3.5" aria-hidden="true" />Neto del ahorro</span></th>
                            {columnas.map((c) => <td key={c} className={`px-3 py-2.5 text-right tabular-nums ${tono(neto.porAnio[c] || 0)}`}>{cifra(neto.porAnio[c])}</td>)}
                            <td className={`px-3 py-2.5 text-right text-sm tabular-nums ${tono(neto.total)}`}>{pesos(neto.total)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            {/* Teléfono: una tarjeta por concepto */}
            <ul className="flex flex-col gap-2 sm:hidden" aria-label="Ingresos y salidas por concepto">
                {grupos.flatMap((g) => g.filas).map((f) => (
                    <li key={f.id} className={`rounded-xl border p-3 ${marcado(f.id) ? 'border-brand-primary/50 bg-brand-primary/5' : 'border-gray-100 bg-white'}`}>
                        <button type="button" onClick={() => onSeleccion?.({ concepto: f.id })} aria-pressed={marcado(f.id)} className="flex w-full min-h-[36px] items-center justify-between gap-3 text-left">
                            <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-gray-800">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: f.color }} aria-hidden="true" />
                                <span className="truncate">{f.etiqueta}</span>
                            </span>
                            <span className={`shrink-0 text-sm font-black tabular-nums ${tono(f.total)}`}>{pesos(f.total)}</span>
                        </button>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {columnas.filter((c) => f.porAnio[c]).map((c) => (
                                <button key={c} type="button" onClick={() => onSeleccion?.({ concepto: f.id, anio: c === 'sin' ? undefined : c })}
                                    className={`min-h-[32px] rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${marcado(f.id, c) ? 'border-brand-primary bg-brand-primary text-white' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                                    {rotuloColumna(c)} · {pesos(f.porAnio[c])}
                                </button>
                            ))}
                        </div>
                    </li>
                ))}
                <li className="flex items-center justify-between rounded-xl bg-brand-primary px-4 py-3 text-white">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide"><Sigma className="h-4 w-4" aria-hidden="true" />Neto del ahorro</span>
                    <span className="text-base font-black tabular-nums">{pesos(neto.total)}</span>
                </li>
            </ul>

            {hayIndeterminado && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-800">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Hay movimientos sin mes ni año de cuota legibles: suman en «Sin fecha» y en el total, pero no caen en un año.
                </p>
            )}
        </div>
    );
}
