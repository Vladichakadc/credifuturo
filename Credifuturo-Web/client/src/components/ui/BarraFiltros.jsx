import { createContext, useContext, useState } from 'react';
import { Filter, Search, X, ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * La barra de filtros de todos los módulos — una sola, para que un filtro se vea y se comporte igual en
 * cualquier pantalla (pedido del gerente, 12 dic 2026).
 *
 *   · Va ARRIBA del módulo, antes de las tarjetas: los filtros mandan sobre todo lo que hay debajo
 *     (tarjetas, gráficas y tabla), y por eso se leen primero.
 *   · Todos los controles miden lo mismo: una rejilla de columnas iguales (`auto-fill`, mínimo 13rem) en
 *     lugar de anchos sueltos por control. Con poco espacio pasan a una sola columna.
 *   · Siempre tiene «Limpiar», que devuelve el módulo a su estado inicial. Está deshabilitado (no oculto)
 *     cuando no hay nada que limpiar, para que el botón no aparezca y desaparezca bajo el dedo.
 *
 *   · En el teléfono arranca plegada: con siete filtros apilados, el contenido del tema elegido en el submenú
 *     quedaba fuera de la pantalla y tocar un tema parecía no hacer nada. Se abre con un toque.
 *
 * Los controles que viven dentro (MultiSelect, YearMultiSelect, StatusMultiSelect,
 * CampoBusqueda, FiltroSelect) leen `useEnBarraFiltros()` y ocupan el ancho completo de su celda con la
 * misma altura (h-11), en vez del ancho fijo que traen fuera de la barra.
 */
const EnBarra = createContext(false);
export const useEnBarraFiltros = () => useContext(EnBarra);

/** Cuántos filtros están puestos: un arreglo con algo, un texto no vacío o un `true` cuentan como uno. */
export function contarFiltros(...valores) {
    return valores.reduce((n, v) => {
        if (Array.isArray(v)) return n + (v.length > 0 ? 1 : 0);
        if (typeof v === 'string') return n + (v.trim() !== '' && v !== 'Todos' && v !== 'todos' ? 1 : 0);
        return n + (v ? 1 : 0);
    }, 0);
}

export default function BarraFiltros({
    children,
    activos = 0,          // cuántos filtros hay puestos (contarFiltros)
    onLimpiar,            // vuelve el módulo a su estado inicial
    acciones,             // botones del módulo que no son filtros (Exportar, Recargar…), a la derecha del título
    titulo = 'Filtros',
    nota,                 // una línea bajo la rejilla (p. ej. «12 de 80 registros»)
    className,
}) {
    const [abiertaMovil, setAbiertaMovil] = useState(false);
    return (
        <section
            aria-label={titulo}
            data-html2canvas-ignore="true"
            className={cn('rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4 print:hidden', className)}
        >
            <div className={cn('flex flex-wrap items-center justify-between gap-2 sm:mb-3', abiertaMovil && 'mb-3')}>
                <div className="flex items-center gap-2 text-sm font-bold text-gray-700">
                    <Filter className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                    {titulo}
                    {activos > 0 && (
                        <span className="rounded-full bg-brand-primary px-2 py-0.5 text-[10px] font-black text-white">
                            {activos} {activos === 1 ? 'activo' : 'activos'}
                        </span>
                    )}
                    <button
                        type="button"
                        aria-expanded={abiertaMovil}
                        onClick={() => setAbiertaMovil((v) => !v)}
                        className="inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-primary hover:bg-brand-primary/10 sm:hidden"
                    >
                        {abiertaMovil ? 'Ocultar' : 'Mostrar'}
                        <ChevronDown className={cn('h-4 w-4 transition-transform', abiertaMovil && 'rotate-180')} aria-hidden="true" />
                    </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {acciones}
                    <button
                        type="button"
                        onClick={onLimpiar}
                        disabled={!onLimpiar || activos === 0}
                        className={cn(
                            'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-colors',
                            activos > 0
                                ? 'border-brand-primary/40 bg-brand-primary/10 text-brand-primary hover:bg-brand-primary/20'
                                : 'cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400',
                        )}
                        title={activos > 0 ? 'Quitar todos los filtros' : 'No hay filtros puestos'}
                    >
                        <X className="h-4 w-4" aria-hidden="true" /> Limpiar
                    </button>
                </div>
            </div>
            <EnBarra.Provider value={true}>
                <div className={cn('grid-cols-1 gap-3 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]', abiertaMovil ? 'grid' : 'hidden')}>
                    {children}
                </div>
            </EnBarra.Provider>
            {nota && <p className={cn('mt-2 text-xs text-gray-500 sm:block', !abiertaMovil && 'hidden')}>{nota}</p>}
        </section>
    );
}

/** Campo de búsqueda de texto con la altura y el ancho de los demás filtros. */
export function CampoBusqueda({ value, onChange, placeholder = 'Buscar…', label = 'Buscar', className }) {
    return (
        <div className={cn('relative w-full', className)}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-600" aria-hidden="true" />
            <input
                type="text"
                aria-label={label}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className={cn(
                    'h-11 w-full rounded-xl border pl-9 pr-9 text-sm font-semibold text-gray-700 outline-none transition-colors placeholder:font-medium placeholder:text-gray-400 focus:ring-2 focus:ring-brand-primary/20',
                    value ? 'border-brand-primary/40 bg-brand-primary/10' : 'border-emerald-200 bg-emerald-50',
                )}
            />
            {value && (
                <button
                    type="button"
                    aria-label="Borrar búsqueda"
                    onClick={() => onChange('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                    <X className="h-4 w-4" />
                </button>
            )}
        </div>
    );
}

/**
 * Lista desplegable de un solo valor con el aspecto de los demás filtros. `value === ''` es «Todos».
 * `options` es `[{ value, label }]` o una lista de textos.
 */
export function FiltroSelect({ label, value, onChange, options = [], todos = 'Todos', icon: Icon, className }) {
    const activo = value !== '' && value !== undefined && value !== null && value !== 'Todos' && value !== 'todos';
    const opciones = options.map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
    return (
        <div className={cn(
            'relative flex h-11 w-full items-center gap-2 rounded-xl border pl-3 pr-8 transition-colors',
            activo ? 'border-brand-primary/40 bg-brand-primary/10' : 'border-emerald-200 bg-emerald-50',
            className,
        )}>
            {Icon && <Icon className={cn('h-4 w-4 flex-shrink-0', activo ? 'text-brand-primary' : 'text-emerald-600')} aria-hidden="true" />}
            <span className="flex-shrink-0 text-sm font-medium text-gray-500">{label}:</span>
            <select
                aria-label={`Filtrar por ${String(label).toLowerCase()}`}
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value)}
                className="min-w-0 flex-1 cursor-pointer appearance-none truncate border-none bg-transparent p-0 text-sm font-semibold text-gray-700 outline-none focus:ring-0"
            >
                {todos !== null && <option value="">{todos}</option>}
                {opciones.map((o) => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-gray-400" aria-hidden="true" />
        </div>
    );
}
