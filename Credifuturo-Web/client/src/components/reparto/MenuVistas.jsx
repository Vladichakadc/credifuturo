import { useRef } from 'react';
import { BarChart3, BookOpen, FileSpreadsheet, LayoutDashboard, ReceiptText, Sliders, Table2, TrendingUp, Wallet } from 'lucide-react';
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
    // «Mi Panel» del socio (utils/miPanelVistas.js)
    resumen: LayoutDashboard,
    ficha: FileSpreadsheet,
    extracto: ReceiptText,
};

// Cada botón con un color corporativo (pedido de Vladi, 15 dic 2026: «colores a los botones para resaltarlos, ten en
// cuenta los colores corporativos»; tailwind.config.js → brand). Encendido: el color lleno. Apagado: un tinte del mismo
// color, para que se distingan sin abrirlos. «Lo tuyo» y «Cómo va el año» comparten el lima porque nunca están en la
// misma pantalla. Las clases van escritas completas: Tailwind solo genera las que encuentra tal cual en el código.
const COLORES = {
    reparto: {
        on: 'bg-brand-primary text-white border-brand-primary', icono: 'text-brand-gold',
        off: 'bg-brand-primary/10 text-brand-primary border-brand-primary/25 hover:bg-brand-primary/20',
    },
    mio: {
        on: 'bg-brand-light text-brand-dark border-brand-light', icono: 'text-brand-dark',
        off: 'bg-brand-light/15 text-lime-800 border-brand-light/40 hover:bg-brand-light/30',
    },
    fondo: {
        on: 'bg-brand-light text-brand-dark border-brand-light', icono: 'text-brand-dark',
        off: 'bg-brand-light/15 text-lime-800 border-brand-light/40 hover:bg-brand-light/30',
    },
    lectura: {
        on: 'bg-brand-blue text-white border-brand-blue', icono: 'text-brand-gold',
        off: 'bg-brand-blue/10 text-brand-blue border-brand-blue/25 hover:bg-brand-blue/20',
    },
    decisiones: {
        on: 'bg-brand-gold text-brand-dark border-brand-gold', icono: 'text-brand-dark',
        off: 'bg-brand-gold/15 text-amber-800 border-brand-gold/40 hover:bg-brand-gold/30',
    },
    calculo: {
        on: 'bg-brand-dark text-white border-brand-dark', icono: 'text-brand-gold',
        off: 'bg-brand-dark/5 text-brand-dark border-brand-dark/20 hover:bg-brand-dark/10',
    },
};
// «Mi Panel»: verde corporativo, azul y dorado (mismos tintes que los demás botones).
COLORES.registrados = COLORES.fondo;
COLORES.resumen = COLORES.reparto;
COLORES.ficha = COLORES.lectura;
COLORES.extracto = COLORES.decisiones;

export default function MenuVistas({ vistas = [], activa, onCambio, pendientes = {}, etiquetaNav = 'Vistas del reparto', idDePestana = idPestana, idDePanel = idPanel }) {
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
        <nav className="bg-white rounded-2xl border border-gray-200 shadow-sm p-1.5" aria-label={etiquetaNav}>
            <div role="tablist" aria-label={etiquetaNav} className="flex gap-1.5 overflow-x-auto p-0.5">
                {vistas.map((v, i) => {
                    const Icono = ICONOS[v.id] || Table2;
                    const sel = v.id === activa;
                    const pendiente = pendientes[v.id];
                    const color = COLORES[v.id] || COLORES.reparto;
                    return (
                        <button
                            key={v.id}
                            ref={(el) => { botones.current[v.id] = el; }}
                            type="button"
                            role="tab"
                            id={idDePestana(v.id)}
                            aria-controls={idDePanel(v.id)}
                            aria-selected={sel}
                            tabIndex={sel ? 0 : -1}
                            title={v.descripcion}
                            onClick={() => onCambio(v.id)}
                            onKeyDown={(e) => mover(e, i)}
                            className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-sm font-bold transition-[transform,box-shadow,border-color,background-color,color] duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-1 ${sel
                                ? `${color.on} shadow-md`
                                : `${color.off} hover:-translate-y-0.5`}`}
                        >
                            <Icono className={`h-4 w-4 ${sel ? color.icono : ''}`} aria-hidden="true" />
                            {v.etiqueta}
                            {pendiente && (
                                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${sel ? 'bg-white text-amber-800' : 'bg-amber-100 text-amber-800'}`}>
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
