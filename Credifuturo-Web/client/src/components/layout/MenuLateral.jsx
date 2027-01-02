import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Menu, Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { esActivo, grupoActivo, paginasDelMenu, plano, seccionesDelMenu } from '../../utils/menuLateral';
import { infoDePagina } from '../../utils/paginasInfo';
import NotificationBell from '../NotificationBell';
import Buscador from './Buscador';
import logo from '../../assets/logo.jpg';

// El menú lateral y la barra del celular, UNA sola vez para el administrador y para el socio (antes cada layout tenía su
// copia). La forma viene de ChikidsTV, con los colores de Credifuturo: píldora verde en la página abierta, submenús con
// riel y punto, buscador ⌘K, y en computador se puede contraer a solo íconos. Las reglas puras están en utils/menuLateral.js.

const CLAVE = 'credifuturo:menu-contraido';
const leer = () => { try { return localStorage.getItem(CLAVE) === '1'; } catch { return false; } };
const guardar = (v) => { try { localStorage.setItem(CLAVE, v ? '1' : '0'); } catch { /* sin almacenamiento: solo no se recuerda */ } };
const TECLA = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘K' : 'Ctrl K';
const FOCO = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-light';
const BOTON = cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white', FOCO);

const useEscritorio = () => {
    const [si, setSi] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
    useEffect(() => {
        const m = window.matchMedia('(min-width: 1024px)'), oir = () => setSi(m.matches);
        m.addEventListener('change', oir);
        return () => m.removeEventListener('change', oir);
    }, []);
    return si;
};

const Insignia = ({ n, titulo }) => (n > 0 ? (
    <span title={titulo} className="ml-auto shrink-0 rounded-full bg-brand-gold px-1.5 text-[11px] font-bold leading-[18px] text-brand-dark">
        {n > 99 ? '99+' : n}<span className="sr-only"> {titulo}</span>
    </span>
) : null);

const claseEntrada = (activa, contraido) => cn(
    'flex w-full min-h-[44px] lg:min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors duration-200', FOCO,
    contraido && 'justify-center px-0',
    activa ? 'bg-gradient-to-r from-brand-primary to-green-700 text-white shadow-lg shadow-black/25 ring-1 ring-inset ring-white/10'
        : 'text-white/75 hover:bg-white/[.07] hover:text-white',
);

const Enlace = ({ item, activo, contraido }) => (
    <Link to={item.path} aria-current={activo ? 'page' : undefined} title={contraido ? item.label : undefined} aria-label={contraido ? item.label : undefined} className={claseEntrada(activo, contraido)}>
        <item.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        {!contraido && <span className="leading-tight">{item.label}</span>}
        {!contraido && <Insignia n={item.insignia} titulo={item.insigniaTitulo} />}
    </Link>
);

const Grupo = ({ item, abierto, tieneActivo, esActivoHijo, contraido, onAlternar }) => {
    const [filtro, setFiltro] = useState('');
    const hijos = item.searchable && filtro.trim() ? item.children.filter((h) => plano(h.label).includes(plano(filtro))) : item.children;
    const pendientes = item.children.reduce((t, h) => t + (h.insignia || 0), 0);
    const id = `submenu-${item.key}`;
    return (
        <div>
            <button type="button" onClick={onAlternar} aria-expanded={abierto && !contraido} aria-controls={id} title={contraido ? item.label : undefined} aria-label={contraido ? item.label : undefined}
                className={cn(claseEntrada(contraido && tieneActivo, contraido), !contraido && tieneActivo && 'bg-white/[.07] text-white')}>
                <item.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                {!contraido && <>
                    <span className="flex-1 leading-tight">{item.label}</span>
                    {!abierto && <Insignia n={pendientes} titulo="por decidir" />}
                    <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-white/50 transition-transform duration-200 motion-reduce:transition-none', abierto && 'rotate-180')} />
                </>}
            </button>
            {!contraido && (
                // La altura se anima con la fila de la rejilla; cerrado queda `invisible` para que el tabulador no entre.
                <div id={id} className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none', abierto ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
                    <div className={cn('min-h-0 overflow-hidden', !abierto && 'invisible')}>
                        <div className="relative ml-[1.3rem] mt-0.5 space-y-0.5 border-l border-white/15 pb-1 pl-3">
                            {item.searchable && item.children.length > 6 && (
                                <input type="text" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label={`Filtrar ${item.label}`} placeholder="Filtrar…"
                                    className="my-1 h-9 w-full rounded-lg bg-white/10 px-3 text-sm text-white ring-1 ring-white/10 placeholder:text-white/60 focus:outline-none focus:ring-brand-light" />
                            )}
                            {/* El punto del riel queda fuera de la caja con desplazamiento, por eso solo la usan las listas largas. */}
                            <div className={cn('space-y-0.5', item.children.length > 12 && 'max-h-72 overflow-y-auto')}>
                                {hijos.map((h) => {
                                    const activo = esActivoHijo(h.path);
                                    if (h.path === '#') return <p key={h.label} className="px-2.5 py-2 text-[13px] text-white/60">{h.label}</p>;
                                    return (
                                        <Link key={h.path} to={h.path} aria-current={activo ? 'page' : undefined} title={h.label}
                                            className={cn('relative flex min-h-[40px] lg:min-h-[36px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150', FOCO,
                                                activo ? 'bg-white/10 font-semibold text-lime-300' : 'text-white/65 hover:bg-white/[.06] hover:text-white')}>
                                            <span aria-hidden="true" className={cn('absolute -left-[calc(0.75rem+3.5px)] h-1.5 w-1.5 rounded-full transition-colors', activo ? 'bg-brand-light shadow-[0_0_8px_rgba(132,204,22,.8)]' : 'bg-green-900 ring-1 ring-white/20')} />
                                            {h.icon && <h.icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                                            <span className="leading-tight">{h.label}</span>
                                            <Insignia n={h.insignia} titulo={h.insigniaTitulo} />
                                        </Link>
                                    );
                                })}
                                {!hijos.length && <p className="px-2.5 py-2 text-[13px] text-white/60">Sin resultados</p>}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

/**
 * @param navItems  entradas del menú · @param abiertosAlInicio  claves de los submenús que arrancan abiertos
 * @param rol  lo que dice bajo el logo y el nombre · @param conSocios  el buscador también encuentra socios (solo administrador)
 */
export default function MenuLateral({ navItems, user, rol, conSocios = false, abiertosAlInicio = [], abierto, onCerrar, propsArrastre, onLogout, buscando, setBuscando }) {
    const lugar = useLocation();
    const escritorio = useEscritorio();
    const [contraidoPref, setContraidoPref] = useState(leer);
    const contraido = contraidoPref && escritorio;
    const cambiarContraido = (v) => { setContraidoPref(v); guardar(v); };
    const [abiertos, setAbiertos] = useState(() => Object.fromEntries(abiertosAlInicio.map((k) => [k, true])));

    const paginas = useMemo(() => paginasDelMenu(navItems), [navItems]);
    const rutas = useMemo(() => paginas.map((p) => p.path), [paginas]);
    const activo = (path) => esActivo(path, lugar, rutas);
    const grupo = grupoActivo(navItems, lugar);

    // El submenú de la página abierta siempre se ve, y la pestaña del navegador dice en qué página estás.
    useEffect(() => { if (grupo) setAbiertos((p) => (p[grupo] ? p : { ...p, [grupo]: true })); }, [grupo, lugar.pathname]);
    const titulo = infoDePagina(lugar.pathname)?.titulo || paginas.find((p) => esActivo(p.path, lugar, rutas))?.label;
    useEffect(() => { document.title = titulo ? `${titulo} · Credifuturo` : 'Credifuturo'; }, [titulo]);

    useEffect(() => {
        const tecla = (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
            e.preventDefault();
            if (!document.querySelector('[aria-modal="true"]')) { onCerrar(); setBuscando(true); } // nunca encima de otra ventana
        };
        window.addEventListener('keydown', tecla);
        return () => window.removeEventListener('keydown', tecla);
    }, [onCerrar, setBuscando]);

    const alternar = (key) => {
        if (contraido) { cambiarContraido(false); setAbiertos((p) => ({ ...p, [key]: true })); return; }
        setAbiertos((p) => ({ ...p, [key]: !p[key] }));
    };
    const nombre = `${user?.name || rol} ${user?.surname1 || ''}`.trim();

    return (
        <>
            {/* Velo del celular: conmutado por opacidad, no por montaje, para que no aparezca de golpe. */}
            <div onClick={onCerrar} aria-hidden="true"
                className={cn('fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] transition-opacity duration-300 ease-out lg:hidden', abierto ? 'opacity-100' : 'pointer-events-none opacity-0')} />

            {/* Cerrado en el celular queda `invisible`: fuera del tabulador y del lector de pantalla sin romper la animación. */}
            <aside {...propsArrastre} id="menu-lateral" aria-label="Menú principal"
                className={cn('fixed left-0 top-0 z-50 flex h-[100dvh] w-[18rem] max-w-[85vw] shrink-0 flex-col rounded-r-2xl bg-gradient-to-b from-brand-dark via-brand-dark to-[#03200f] shadow-sidebar print:hidden lg:visible lg:sticky lg:translate-x-0 lg:rounded-none',
                    'transition-[transform,visibility,width] duration-[380ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none',
                    contraido ? 'lg:w-[4.75rem]' : 'lg:w-[16.5rem]',
                    abierto ? 'visible translate-x-0' : 'invisible -translate-x-full')}>
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-44 overflow-hidden">
                    <div className="absolute -left-10 -top-16 h-44 w-44 rounded-full bg-brand-light/10 blur-3xl" />
                </div>

                <div className={cn('relative flex shrink-0 items-center gap-3 px-4 py-4', contraido && 'flex-col gap-2 px-0')}>
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white shadow-sm"><img src={logo} alt="Credifuturo" className="h-full w-full object-contain" /></div>
                    {!contraido && (
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-lg font-extrabold leading-tight tracking-tight text-white">Credi<span className="text-brand-light">futuro</span></p>
                            <p className="text-xs font-medium text-white/60">{rol}</p>
                        </div>
                    )}
                    <button type="button" onClick={() => cambiarContraido(!contraido)} className={cn(BOTON, 'hidden lg:grid')} aria-label={contraido ? 'Expandir menú' : 'Contraer menú'} title={contraido ? 'Expandir menú' : 'Contraer menú'}>
                        {contraido ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
                    </button>
                    <button type="button" onClick={onCerrar} className={cn(BOTON, 'lg:hidden')} aria-label="Cerrar menú"><X className="h-5 w-5" /></button>
                </div>
                <div className="mx-4 h-px shrink-0 bg-gradient-to-r from-transparent via-white/20 to-transparent" />

                <div className="shrink-0 px-3 pt-3">
                    <button type="button" onClick={() => { onCerrar(); setBuscando(true); }} aria-label={conSocios ? 'Buscar socio o página' : 'Buscar página'} title={contraido ? `Buscar (${TECLA})` : undefined}
                        className={cn('flex min-h-[42px] w-full items-center gap-3 rounded-xl bg-white/[.08] px-3 text-sm text-white/75 ring-1 ring-white/10 transition-colors hover:bg-white/[.13] hover:text-white lg:min-h-[38px]', contraido && 'justify-center px-0', FOCO)}>
                        <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                        {!contraido && <><span className="flex-1 text-left">Buscar</span><kbd className="hidden font-sans text-[11px] text-white/60 lg:inline">{TECLA}</kbd></>}
                    </button>
                </div>

                <nav className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3" aria-label="Páginas">
                    {seccionesDelMenu(navItems).map((s, i) => (
                        <div key={s.titulo ?? 'inicio'} className={cn(i > 0 && 'mt-4')}>
                            {contraido ? i > 0 && <div className="mx-2 mb-3 h-px bg-white/15" />
                                : s.titulo && <p className="select-none px-3 pb-1 text-xs font-semibold text-white/60">{s.titulo}</p>}
                            <div className="space-y-0.5">
                                {s.items.map((item) => (item.type === 'submenu'
                                    ? <Grupo key={item.key} item={item} abierto={!!abiertos[item.key]} tieneActivo={grupo === item.key} esActivoHijo={activo} contraido={contraido} onAlternar={() => alternar(item.key)} />
                                    : <Enlace key={item.path} item={item} activo={activo(item.path)} contraido={contraido} />))}
                            </div>
                        </div>
                    ))}
                </nav>

                <div className={cn('flex shrink-0 items-center gap-2 border-t border-white/10 bg-black/20 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]', contraido && 'flex-col')}>
                    <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-primary text-sm font-bold text-white ring-2 ring-white/15" title={contraido ? nombre : undefined}>
                        {user?.profilePicture ? <img src={user.profilePicture} alt="" className="h-full w-full object-cover" /> : nombre.charAt(0).toUpperCase()}
                    </div>
                    {!contraido && <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-white">{nombre}</p><p className="truncate text-xs text-white/60">{rol}</p></div>}
                    <NotificationBell variant="sidebar" />
                    <button type="button" onClick={onLogout} aria-label="Cerrar sesión" title="Cerrar sesión" className={cn(BOTON, 'hover:bg-red-500/20 hover:text-red-300')}><LogOut className="h-[18px] w-[18px]" /></button>
                </div>
            </aside>
            {buscando && <Buscador paginas={paginas} conSocios={conSocios} onCerrar={() => setBuscando(false)} />}
        </>
    );
}

/** La barra de arriba en el celular: dice en qué página estás (antes solo decía «Credifuturo») y tiene la lupa a mano. */
export function BarraMovil({ navItems, rol, onMenu, onBuscar }) {
    const lugar = useLocation();
    const paginas = paginasDelMenu(navItems), rutas = paginas.map((p) => p.path);
    const titulo = infoDePagina(lugar.pathname)?.titulo || paginas.find((p) => esActivo(p.path, lugar, rutas))?.label || 'Credifuturo';
    const boton = 'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-gray-600 transition-colors hover:bg-gray-100 active:bg-gray-200';
    return (
        <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-200 bg-white px-2 shadow-mobile-header lg:hidden">
            <button type="button" onClick={onMenu} className={boton} aria-label="Abrir menú"><Menu className="h-5 w-5" /></button>
            <div className="min-w-0 flex-1 px-1">
                <p className="truncate text-[15px] font-bold leading-tight text-brand-dark">{titulo}</p>
                <p className="text-[11px] font-medium leading-tight text-gray-500">Credifuturo · {rol}</p>
            </div>
            <button type="button" onClick={onBuscar} className={boton} aria-label="Buscar"><Search className="h-5 w-5" /></button>
            <div className="pr-3"><NotificationBell variant="mobile" /></div>
        </header>
    );
}
