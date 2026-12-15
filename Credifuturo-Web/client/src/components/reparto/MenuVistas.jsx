import { useRef } from 'react';
import { BarChart3, BookOpen, Sliders, Table2, TrendingUp, Wallet } from 'lucide-react';
import { idPanel, idPestana } from '../../utils/repartoVistas';

// El menú de botones del Reparto de Utilidades (pedido de Vladi, 15 dic 2026). Qué vistas hay y en qué orden lo decide
// utils/repartoVistas.js; aquí solo se dibuja. Es un tablist accesible: flechas izquierda/derecha, Inicio y Fin
// mueven entre botones, y en el celular se desliza de lado en vez de partirse en dos líneas.

const ICONOS = {
    mio: Wallet,
    reparto: Table2,
    lectura: BarChart3,
    fondo: TrendingUp,
    decisiones: Sliders,
    calculo: BookOpen,
};


export default function MenuVistas({ vistas = [], activa, onCambio, pendientes = {} }) {
    const botones = useRef({});

    const mover = (e, i) => {
        let destino = null;
        if (e.key === 'ArrowRight') destino = (i + 1) % vistas.length;
        else if (e.key === 'ArrowLeft') destino = (i - 1 + vistas.length) % vistas.length;
        else if (e.key === 'Home') destino = 0;
        else if (e.key === 'End') destino = vistas.length - 1;
        if (destino == null) return;
        e.preventDefault();
        const id = vistas[destino].id;
        onCambio(id);
        botones.current[id]?.focus();
    };

    return (
        <nav className="bg-white rounded-2xl border border-gray-200 shadow-sm p-1.5" aria-label="Vistas del reparto">
            <div role="tablist" aria-label="Vistas del reparto" className="flex gap-1 overflow-x-auto">
                {vistas.map((v, i) => {
                    const Icono = ICONOS[v.id] || Table2;
                    const sel = v.id === activa;
                    const pendiente = pendientes[v.id];
                    return (
                        <button
                            key={v.id}
                            ref={(el) => { botones.current[v.id] = el; }}
                            type="button"
                            role="tab"
                            id={idPestana(v.id)}
                            aria-controls={idPanel(v.id)}
                            aria-selected={sel}
                            tabIndex={sel ? 0 : -1}
                            title={v.descripcion}
                            onClick={() => onCambio(v.id)}
                            onKeyDown={(e) => mover(e, i)}
                            className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-1 ${sel
                                ? 'bg-brand-primary text-white shadow-sm'
                                : 'text-gray-600 hover:bg-brand-primary/5 hover:text-brand-primary'}`}
                        >
                            <Icono className={`h-4 w-4 ${sel ? 'text-brand-gold' : ''}`} aria-hidden="true" />
                            {v.etiqueta}
                            {pendiente && (
                                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider ${sel ? 'bg-brand-gold text-brand-dark' : 'bg-amber-100 text-amber-800'}`}>
                                    sin guardar
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </nav>
    );
}
