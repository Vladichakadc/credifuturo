import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useEnBarraFiltros } from './BarraFiltros';

/**
 * Filtro de selección múltiple — el reemplazo de las listas desplegables de un solo valor.
 *
 * Una lista desplegable obliga a elegir UN año, UN estado, UN socio: para ver dos hay que mirar uno, volver y
 * mirar el otro. Aquí se marcan los que se quieran y la tabla muestra la unión de todos.
 *
 * Contrato (el mismo en todas las pantallas, para que un filtro no se comporte distinto según dónde esté):
 *   · `selected` es un arreglo de VALORES; vacío significa «sin filtro» (todos). Nunca hay un estado «nada
 *     seleccionado = no mostrar nada»: un filtro que vacía la pantalla al desmarcarlo todo es una trampa.
 *   · `options` es `[{ value, label, hint? }]`. El valor es lo que se compara; la etiqueta, lo que se lee.
 *   · Con `searchable` aparece un buscador dentro del panel (socios: nombre, cédula o id).
 *   · Es un diálogo ligero de verdad: botón con `aria-expanded`, lista con `role="listbox"` y
 *     `aria-multiselectable`, Escape cierra y devuelve el foco, clic fuera cierra.
 *
 * El botón dice qué está pasando sin abrirse: «Año: Todos», «Año: 2025» o «Año: 3 seleccionados».
 */
export default function MultiSelect({
    label,                 // «Año», «Estado»… (prefijo del botón y nombre accesible)
    options,
    selected,
    onChange,
    icon: Icon,
    searchable = false,
    width = 'lg:w-44',
    singularTodos = 'Todos',
    className,
}) {
    const enBarra = useEnBarraFiltros();
    const [open, setOpen] = useState(false);
    const [busqueda, setBusqueda] = useState('');
    const raiz = useRef(null);
    const boton = useRef(null);
    const idLista = useId();

    useEffect(() => {
        if (!open) return undefined;
        const fuera = (e) => { if (raiz.current && !raiz.current.contains(e.target)) setOpen(false); };
        const tecla = (e) => { if (e.key === 'Escape') { setOpen(false); boton.current?.focus(); } };
        document.addEventListener('mousedown', fuera);
        document.addEventListener('keydown', tecla);
        return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
    }, [open]);

    const visibles = useMemo(() => {
        const t = busqueda.trim().toLowerCase();
        if (!t) return options;
        return options.filter((o) => `${o.label} ${o.hint ?? ''} ${o.value}`.toLowerCase().includes(t));
    }, [options, busqueda]);

    const activos = selected.length > 0;
    const marcado = (v) => selected.some((s) => String(s) === String(v));
    const alternar = (v) => onChange(marcado(v) ? selected.filter((s) => String(s) !== String(v)) : [...selected, v]);
    const etiquetaDe = (v) => options.find((o) => String(o.value) === String(v))?.label ?? String(v);

    // Con varios marcados se leen sus nombres («2025, 2026»): dice más que «2 seleccionados» y se recorta solo si no cabe.
    const resumen = !activos ? singularTodos : selected.map(etiquetaDe).join(', ');

    return (
        <div ref={raiz} className={cn('relative w-full', !enBarra && width, className)}>
            <button
                ref={boton}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? idLista : undefined}
                aria-label={`Filtrar por ${label.toLowerCase()}: ${resumen}`}
                onClick={() => { setOpen((o) => !o); setBusqueda(''); }}
                className={cn(
                    'w-full flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors text-left',
                    enBarra && 'h-11',
                    activos ? 'bg-brand-primary/10 border-brand-primary/40' : 'bg-emerald-50 border-emerald-200',
                )}
            >
                {Icon && <Icon className={cn('h-4 w-4 flex-shrink-0', activos ? 'text-brand-primary' : 'text-emerald-600')} />}
                <span className="flex-1 min-w-0 truncate text-sm font-semibold text-gray-700">
                    <span className="text-gray-500 font-medium">{label}: </span>{resumen}
                </span>
                {selected.length > 1 && (
                    <span className="text-[10px] font-black text-white bg-brand-primary rounded-full px-1.5 py-0.5 flex-shrink-0" aria-hidden="true">{selected.length}</span>
                )}
                <ChevronDown className={cn('h-4 w-4 text-gray-400 flex-shrink-0 transition-transform duration-200', open && 'rotate-180')} />
            </button>

            {open && (
                <div className="absolute top-full left-0 mt-2 min-w-full w-max max-w-[min(92vw,22rem)] bg-white border border-gray-100 rounded-2xl shadow-2xl z-[60] overflow-hidden">
                    {searchable && (
                        <div className="p-3 border-b border-gray-100">
                            <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                                <Search className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                                <input
                                    autoFocus
                                    type="text"
                                    aria-label={`Buscar ${label.toLowerCase()}`}
                                    placeholder="Buscar…"
                                    value={busqueda}
                                    onChange={(e) => setBusqueda(e.target.value)}
                                    className="flex-1 min-w-0 bg-transparent text-sm outline-none text-gray-700 placeholder:text-gray-400"
                                />
                                {busqueda && (
                                    <button type="button" aria-label="Borrar búsqueda" onClick={() => setBusqueda('')} className="text-gray-400 hover:text-gray-600">
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-3 px-4 py-2 bg-gray-50 border-b border-gray-100 text-xs font-bold">
                        <button
                            type="button"
                            onClick={() => onChange([...new Set([...selected, ...visibles.map((o) => o.value)])])}
                            disabled={visibles.length === 0}
                            className="text-brand-primary hover:underline disabled:text-gray-300 disabled:no-underline"
                        >
                            {busqueda ? 'Marcar los resultados' : 'Marcar todos'}
                        </button>
                        <button type="button" onClick={() => onChange([])} disabled={!activos} className="text-gray-500 hover:underline disabled:text-gray-300 disabled:no-underline">
                            Quitar filtro
                        </button>
                    </div>

                    <ul id={idLista} role="listbox" aria-multiselectable="true" aria-label={label} className="max-h-64 overflow-y-auto py-1">
                        {visibles.length === 0 ? (
                            <li className="text-center text-sm text-gray-400 py-5">Sin resultados</li>
                        ) : visibles.map((o) => {
                            const on = marcado(o.value);
                            return (
                                <li key={String(o.value)} role="option" aria-selected={on}>
                                    <button
                                        type="button"
                                        onClick={() => alternar(o.value)}
                                        className={cn('w-full text-left px-4 py-2 flex items-center gap-3 text-sm transition-colors', on ? 'bg-brand-primary/10' : 'hover:bg-gray-50')}
                                    >
                                        <span className={cn('flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border', on ? 'bg-brand-primary border-brand-primary text-white' : 'border-gray-300 bg-white')} aria-hidden="true">
                                            {on && <Check className="h-3 w-3" strokeWidth={3} />}
                                        </span>
                                        <span className="flex-1 min-w-0">
                                            <span className={cn('block truncate font-semibold', on ? 'text-brand-primary' : 'text-gray-800')}>{o.label}</span>
                                            {o.hint && <span className="block text-[10px] text-gray-400 font-mono truncate">{o.hint}</span>}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>

                    <div className="px-4 py-2 bg-gray-50 border-t border-gray-100 text-[10px] text-gray-400 font-semibold">
                        {activos ? `${selected.length} de ${options.length} marcados` : `Sin filtro · ${options.length} opciones`}
                    </div>
                </div>
            )}
        </div>
    );
}
