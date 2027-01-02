import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Una tabla en el teléfono: una tarjeta por fila (pedido de Vladi, 2 ene 2027: «tablas en el celular, sin arrastrar
 * de lado»). Se pinta con `md:hidden` y la tabla de la página con `hidden md:block`; las dos reciben LAS MISMAS filas,
 * ya filtradas, ordenadas y paginadas, así que no pueden decir cosas distintas.
 *
 *   · `aTarjeta(fila)` devuelve { titulo, subtitulo, valor, nota, insignia, franja, datos, mas, acciones }.
 *     `datos` se ven siempre; `mas` son los demás campos, tras «Ver todo». Ambos: [{ etiqueta, valor }].
 *     `alAbrir` (opcional) hace del título un botón que abre la ficha de la fila.
 *   · `orden` da en el teléfono lo que en la tabla hacen los encabezados: { opciones: [{key,label}], config, alOrdenar }.
 */
export default function ListaMovil({ filas, aTarjeta, orden, etiqueta = 'Registros', desde = 'md' }) {
    return (
        <div className={cn('print:hidden', desde === 'lg' ? 'lg:hidden' : 'md:hidden')}>
            {orden && <OrdenMovil {...orden} />}
            <ul aria-label={etiqueta} className="space-y-2">
                {filas.map((f, i) => <Tarjeta key={f.id ?? i} {...aTarjeta(f)} />)}
            </ul>
        </div>
    );
}

function OrdenMovil({ opciones, config, alOrdenar }) {
    const asc = config.dir === 'asc';
    return (
        <div className="mb-2 flex items-center gap-2">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-500">
                <span className="flex-shrink-0">Ordenar por</span>
                <select
                    value={config.key || ''}
                    onChange={(e) => e.target.value && alOrdenar(e.target.value)}
                    className="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-base font-semibold text-gray-800 outline-none"
                >
                    {!config.key && <option value="">Lo más reciente</option>}
                    {opciones.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
            </label>
            <button
                type="button"
                disabled={!config.key}
                onClick={() => alOrdenar(config.key)}
                aria-label={asc ? 'De menor a mayor; tocar para invertir' : 'De mayor a menor; tocar para invertir'}
                className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-brand-primary disabled:text-gray-300"
            >
                {asc ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
            </button>
        </div>
    );
}

const Datos = ({ datos }) => (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
        {datos.map((d) => (
            <div key={d.etiqueta} className={cn('min-w-0', d.ancho && 'col-span-2')}>
                <dt className="text-[11px] text-gray-500">{d.etiqueta}</dt>
                <dd className="break-words text-sm text-gray-800">{d.valor}</dd>
            </div>
        ))}
    </dl>
);

function Tarjeta({ titulo, subtitulo, valor, nota, insignia, franja, datos = [], mas = [], acciones, alAbrir }) {
    const [abierta, setAbierta] = useState(false);
    return (
        <li
            className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
            style={franja && franja !== 'transparent' ? { boxShadow: `inset 4px 0 0 0 ${franja}` } : undefined}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    {alAbrir ? (
                        <button type="button" onClick={alAbrir} className="-my-2 inline-flex min-h-10 items-center gap-0.5 text-left text-sm font-bold text-brand-primary">
                            <span className="break-words">{titulo}</span><ChevronRight className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                        </button>
                    ) : <p className="break-words text-sm font-bold text-gray-900">{titulo}</p>}
                    {subtitulo && <p className="text-xs text-gray-500">{subtitulo}</p>}
                </div>
                <div className="flex-shrink-0 text-right">
                    <p className="text-base font-bold tabular-nums text-gray-900">{valor}</p>
                    {nota && <p className="text-[11px] text-gray-500">{nota}</p>}
                </div>
            </div>
            {insignia && <div className="mt-2 flex flex-wrap gap-1.5">{insignia}</div>}
            {datos.length > 0 && <div className="mt-2.5"><Datos datos={datos} /></div>}
            {abierta && <div className="mt-2.5 border-t border-gray-100 pt-2.5"><Datos datos={mas} /></div>}
            {(mas.length > 0 || acciones) && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-100 pt-1">
                    {mas.length > 0 ? (
                        <button
                            type="button"
                            aria-expanded={abierta}
                            onClick={() => setAbierta((v) => !v)}
                            className="inline-flex h-10 items-center gap-1 rounded-lg text-xs font-semibold text-brand-primary"
                        >
                            {abierta ? 'Ver menos' : 'Ver todo'}
                            <ChevronDown className={cn('h-4 w-4 transition-transform', abierta && 'rotate-180')} aria-hidden="true" />
                        </button>
                    ) : <span />}
                    <div className="flex items-center gap-1">{acciones}</div>
                </div>
            )}
        </li>
    );
}

/** ¿La columna trae algo en esta fila? En el teléfono un campo vacío solo alarga la tarjeta. */
export const conDato = (v) => v !== null && v !== undefined && String(v).trim() !== '';

/** Botón de ícono de una tarjeta: 40 px, para el dedo. */
export function AccionMovil({ icon: Icon, label, onClick, disabled, className = 'text-brand-primary' }) {
    return (
        <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
            className={cn('inline-flex h-10 w-10 items-center justify-center rounded-lg active:bg-gray-100 disabled:opacity-40', className)}>
            <Icon className="h-5 w-5" />
        </button>
    );
}
