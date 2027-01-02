import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import MenuVistas from '../reparto/MenuVistas';
import { SUBMENUS, temaInicial, vistasDe } from '../../utils/submenus';

/**
 * Submenú por temas de una página (utils/submenus.js). Uso:
 *
 *   const sub = useSubmenu('pagos');
 *   <SubmenuPagina sub={sub} insignias={{ abonos: 3 }} />
 *   <Tema sub={sub} id="cuotas">…</Tema>
 *
 * Un tema se monta la primera vez que se abre y después solo se oculta: así no se pierde lo escrito ni la página de la
 * tabla al ir y volver. `conTodo(fn)` los muestra todos mientras corre `fn` (imprimir o generar el PDF): el informe
 * siempre sale completo, no solo el tema abierto.
 */
export function useSubmenu(pagina, { ocultas, inicial = null } = {}) {
    const param = SUBMENUS[pagina].param || 'tema';
    const claveOcultas = (ocultas || []).join('|');
    const vistas = useMemo(() => vistasDe(pagina, claveOcultas ? claveOcultas.split('|') : []), [pagina, claveOcultas]);
    const [params, setParams] = useSearchParams();
    const { hash } = useLocation();
    const activa = temaInicial(vistas, { pedida: params.get(param) ?? inicial, ancla: decodeURIComponent(hash) });
    const [abiertas, setAbiertas] = useState(() => new Set([activa]));
    const [todas, setTodas] = useState(false);

    useEffect(() => {
        setAbiertas((p) => (p.has(activa) ? p : new Set(p).add(activa)));
    }, [activa]);

    const cambiar = useCallback((id) => {
        setParams((p) => {
            const n = new URLSearchParams(p);
            n.set(param, id);
            return n;
        }, { replace: true });
    }, [param, setParams]);

    const conTodo = useCallback(async (fn) => {
        setTodas(true);
        // Los gráficos que no se habían abierto necesitan medirse y dibujarse antes de la foto.
        await new Promise((r) => { setTimeout(r, 1200); });
        try { await fn(); } finally { setTodas(false); }
    }, []);

    return { pagina, vistas, activa, abiertas, todas, cambiar, conTodo };
}

const idPestana = (pagina) => (id) => `${pagina}-pestana-${id}`;
const idPanel = (pagina) => (id) => `${pagina}-panel-${id}`;

export default function SubmenuPagina({ sub, insignias, secundario = false }) {
    if (sub.vistas.length < 2) return null;
    return (
        <div data-html2canvas-ignore="true" className="print:hidden">
            <MenuVistas
                vistas={sub.vistas}
                activa={sub.activa}
                onCambio={sub.cambiar}
                insignias={insignias}
                secundario={secundario}
                etiquetaNav={SUBMENUS[sub.pagina].nav}
                idDePestana={idPestana(sub.pagina)}
                idDePanel={idPanel(sub.pagina)}
            />
        </div>
    );
}

/** El contenido de un tema. */
export function Tema({ sub, id, className = 'space-y-6', children }) {
    const visible = sub.todas || sub.activa === id;
    if (!visible && !sub.abiertas.has(id)) return null;
    return (
        <div role="tabpanel" id={idPanel(sub.pagina)(id)} aria-labelledby={idPestana(sub.pagina)(id)} hidden={!visible} className={visible ? className : undefined}>
            {children}
        </div>
    );
}
