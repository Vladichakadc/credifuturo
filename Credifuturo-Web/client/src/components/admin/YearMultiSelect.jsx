import React, { useState, useEffect, useRef } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import { useAniosFondo } from '../../utils/useAniosFondo';
import { useEnBarraFiltros } from '../ui/BarraFiltros';

// Filtro de años de selección múltiple de las pantallas del administrador (Panel Principal, Inteligencia
// Financiera, Préstamos, Pagos). Las opciones ya no son fijas: salen de los datos del fondo, del primer año
// con movimientos al último con cuotas programadas (hoy 2028), y crecen solas. Varios años marcados son una
// unión de años, no un rango. Siempre queda al menos uno marcado.
const YearMultiSelect = ({ selectedYears, onChange, anios: aniosProp }) => {
    const enBarra = useEnBarraFiltros();
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    const fondo = useAniosFondo();
    const opciones = [...(aniosProp && aniosProp.length ? aniosProp : fondo.anios)].sort((a, b) => b - a);
    const { anioActual, ultimoAnioPendiente, porDefecto } = fondo;

    useEffect(() => {
        const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const toggle = (year) => {
        if (selectedYears.includes(year)) {
            const next = selectedYears.filter(y => y !== year);
            if (next.length > 0) onChange(next.sort((a, b) => a - b));
        } else {
            onChange([...selectedYears, year].sort((a, b) => a - b));
        }
    };

    const ordenados = [...selectedYears].sort((a, b) => a - b);
    const seguidos = ordenados.length > 2 && ordenados.every((y, i) => i === 0 || y === ordenados[i - 1] + 1);
    const label = ordenados.length === 0
        ? 'Año'
        : ordenados.length === 1
            ? `${ordenados[0]}`
            : ordenados.length === opciones.length
                ? 'Todos los años'
                : seguidos
                    ? `${ordenados[0]} – ${ordenados[ordenados.length - 1]}`
                    : ordenados.join(', ');

    const atajos = [
        porDefecto.length > 1 && {
            clave: 'vigente',
            texto: `${porDefecto[0]} – ${porDefecto[porDefecto.length - 1]}`,
            detalle: 'Este año y los que tienen cuotas por cobrar',
            anios: porDefecto,
        },
        { clave: 'actual', texto: `Solo ${anioActual}`, anios: [anioActual] },
        opciones.length > 1 && { clave: 'todos', texto: 'Todos los años', anios: [...opciones].sort((a, b) => a - b) },
    ].filter(Boolean);

    return (
        <div ref={ref} className={enBarra ? 'relative w-full' : 'relative'} data-html2canvas-ignore="true">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                className={enBarra
                    ? 'flex w-full items-center gap-2 rounded-xl border border-brand-primary/40 bg-brand-primary/10 px-3 h-11 text-left transition-colors'
                    : 'inline-flex items-center gap-2 bg-gradient-to-r from-emerald-50 to-green-50 px-6 py-3 rounded-xl border-2 border-emerald-200/80 shadow-sm transition-[box-shadow,border-color] hover:shadow-lg hover:border-emerald-300 h-11'}
            >
                <Calendar className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                {enBarra
                    ? <span className="flex-1 min-w-0 truncate text-sm font-semibold text-gray-700"><span className="font-medium text-gray-500">Año: </span>{label}</span>
                    : <span className="text-sm font-bold text-emerald-900 whitespace-nowrap">{label}</span>}
                <ChevronDown className={`h-3 w-3 text-emerald-600 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
                <div className="absolute top-full left-0 mt-2 bg-white border border-emerald-200 rounded-xl shadow-xl z-50 min-w-[220px] overflow-hidden">
                    <div className="px-3 py-2 bg-emerald-50 border-b border-emerald-100">
                        <span className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">Filtrar por año</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 px-3 py-2 border-b border-emerald-100">
                        {atajos.map(a => (
                            <button
                                key={a.clave}
                                type="button"
                                title={a.detalle}
                                onClick={() => onChange(a.anios)}
                                className="text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-full px-2.5 py-1 transition-colors"
                            >
                                {a.texto}
                            </button>
                        ))}
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                        {opciones.map(year => (
                            <label key={year} className="flex items-center gap-3 px-4 py-2.5 hover:bg-emerald-50 cursor-pointer transition-colors">
                                <input
                                    type="checkbox"
                                    checked={selectedYears.includes(year)}
                                    onChange={() => toggle(year)}
                                    className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                                />
                                <span className="text-sm font-bold text-emerald-900">{year}</span>
                                {year === anioActual && <span className="text-[10px] font-black text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded-full ml-auto">Actual</span>}
                                {year === anioActual + 1 && year !== ultimoAnioPendiente && <span className="text-[10px] font-black text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded-full ml-auto">Próximo</span>}
                                {year > anioActual && year === ultimoAnioPendiente && <span className="text-[10px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full ml-auto">Últimas cuotas</span>}
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export default YearMultiSelect;
