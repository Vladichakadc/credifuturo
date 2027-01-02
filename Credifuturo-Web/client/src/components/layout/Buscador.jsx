import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, FileText, Search, User, UserX, X } from 'lucide-react';
import api from '../../config/api';
import { cn } from '../../utils/cn';
import { buscar, nombreSocio } from '../../utils/menuLateral';

/**
 * Buscador rápido (⌘K / Ctrl K): ir a una página o, en el panel del administrador, a la ficha de un socio.
 * `conSocios` solo lo manda el menú del administrador; el del socio busca únicamente entre sus páginas.
 * La lista de socios vive en memoria mientras la ventana está abierta: nunca se guarda en el navegador.
 */
export default function Buscador({ paginas, conSocios = false, onCerrar }) {
    const navigate = useNavigate();
    const [texto, setTexto] = useState('');
    const [socios, setSocios] = useState(null);
    const [falla, setFalla] = useState(false);
    const [marcada, setMarcada] = useState(0);
    const campo = useRef(null);
    const volver = useRef(document.activeElement);

    useEffect(() => {
        if (!conSocios) return undefined;
        let vivo = true;
        api.get('/admin/clients/list')
            .then((r) => { if (vivo) setSocios(Array.isArray(r.data) ? r.data : r.data?.data || []); })
            .catch(() => { if (vivo) setFalla(true); });
        return () => { vivo = false; };
    }, [conSocios]);
    // Al cerrar sin elegir, el teclado vuelve a donde estaba; mientras está abierto, la página de atrás no se mueve.
    useEffect(() => {
        const antes = volver.current, previo = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previo; if (antes?.isConnected) antes.focus?.({ preventScroll: true }); };
    }, []);

    const q = texto.trim();
    const grupos = useMemo(() => {
        const deSocio = (s) => ({
            clave: `s${s.id}`, Icono: s.estatus === 'Activo' ? User : UserX, titulo: nombreSocio(s),
            detalle: [s.customerId && `ID ${s.customerId}`, s.cedula && `C.C. ${s.cedula}`, s.estatus].filter(Boolean).join(' · '),
            ruta: `/admin/resumen-socios?socio=${s.id}`,
        });
        const dePagina = (p) => ({ clave: `p${p.path}`, Icono: p.icon || FileText, titulo: p.label, detalle: p.grupo, ruta: p.path });
        if (!q) return [{ nombre: 'Ir a', filas: paginas.slice(0, 7).map(dePagina) }];
        const r = buscar(q, { paginas, socios: socios || [] });
        return [{ nombre: 'Socios', filas: r.socios.map(deSocio) }, { nombre: 'Páginas', filas: r.paginas.map(dePagina) }].filter((g) => g.filas.length);
    }, [q, paginas, socios]);
    const filas = grupos.flatMap((g) => g.filas);
    const cual = Math.max(0, Math.min(marcada, filas.length - 1));
    useEffect(() => { document.getElementById(`busca-${cual}`)?.scrollIntoView({ block: 'nearest' }); }, [cual]);

    const abrir = (f) => { if (!f) return; onCerrar(); navigate(f.ruta); };
    const tecla = (e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCerrar(); }
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filas.length) { e.preventDefault(); setMarcada((cual + (e.key === 'ArrowDown' ? 1 : -1) + filas.length) % filas.length); }
        else if (e.key === 'Enter' && e.target === campo.current) { e.preventDefault(); abrir(filas[cual]); }
    };

    return createPortal(
        <div className="fixed inset-0 z-[80] flex justify-center bg-black/50 sm:px-4 sm:pt-[12vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }} onKeyDown={tecla}>
            <div role="dialog" aria-modal="true" aria-label="Buscador"
                className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white shadow-2xl animate-scale-in motion-reduce:animate-none sm:h-auto sm:max-h-[66vh] sm:max-w-xl sm:self-start sm:rounded-2xl">
                <div className="flex shrink-0 items-center gap-2.5 border-b border-gray-200 px-4">
                    <Search className="h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
                    <input ref={campo} autoFocus type="text" enterKeyHint="go" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={80}
                        role="combobox" aria-expanded="true" aria-controls="busca-lista" aria-activedescendant={filas.length ? `busca-${cual}` : undefined}
                        aria-label={conSocios ? 'Buscar un socio o una página' : 'Buscar una página'}
                        placeholder={conSocios ? 'Socio, cédula o página…' : '¿Qué quieres ver?'}
                        value={texto} onChange={(e) => { setTexto(e.target.value); setMarcada(0); }}
                        className="h-14 min-w-0 flex-1 bg-transparent text-base text-gray-900 placeholder:text-gray-500 focus:outline-none" />
                    <button type="button" onClick={onCerrar} aria-label="Cerrar buscador" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div id="busca-lista" role="listbox" aria-label="Resultados" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                    {conSocios && falla && <p role="status" className="px-3 py-2 text-sm text-amber-800">No se pudo traer la lista de socios. Puedes ir a una página.</p>}
                    {conSocios && !socios && !falla && q && <p role="status" className="px-3 py-2 text-sm text-gray-600">Trayendo los socios…</p>}
                    {q && !filas.length && (!conSocios || socios || falla) && <p role="status" className="px-3 py-2 text-sm text-gray-600">No hay resultados con «{q}».</p>}
                    {grupos.map((g) => (
                        <div key={g.nombre} role="group" aria-label={g.nombre} className="pb-1.5">
                            <p aria-hidden="true" className="px-3 pb-1 pt-1.5 text-xs font-semibold text-gray-500">{g.nombre}</p>
                            {g.filas.map((f) => {
                                const k = filas.indexOf(f), activa = k === cual;
                                return (
                                    <div key={f.clave} id={`busca-${k}`} role="option" aria-selected={activa} onClick={() => abrir(f)} onMouseMove={() => { if (!activa) setMarcada(k); }}
                                        className={cn('flex min-h-[46px] cursor-pointer select-none items-center gap-3 rounded-xl px-3 py-2', activa && 'bg-emerald-50')}>
                                        <f.Icono aria-hidden="true" className={cn('h-[18px] w-[18px] shrink-0', activa ? 'text-brand-primary' : 'text-gray-500')} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-semibold text-gray-900">{f.titulo}</span>
                                            {f.detalle && <span className="block truncate text-xs text-gray-500">{f.detalle}</span>}
                                        </span>
                                        {activa && <CornerDownLeft aria-hidden="true" className="hidden h-4 w-4 shrink-0 text-gray-500 sm:block" />}
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
                <p aria-hidden="true" className="hidden shrink-0 border-t border-gray-200 px-4 py-2 text-xs text-gray-500 sm:block">Flechas para moverte, Enter para abrir, Esc para cerrar</p>
            </div>
        </div>, document.body);
}
