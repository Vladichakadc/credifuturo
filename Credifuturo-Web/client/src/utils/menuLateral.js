// Reglas del menú lateral y del buscador (⌘K / Ctrl K), sin React. Las comparten el menú del administrador y el del socio.
// `navItems` es la lista que arma cada layout: `{type:'label'|'link'|'submenu', label, path, children…}`.

const sinBarra = (ruta) => (ruta.length > 1 ? ruta.replace(/\/+$/, '') : ruta);
const RAICES = ['/', '/admin', '/dashboard'];

/** ¿Este enlace es la página abierta? Un enlace con «?» pide esos parámetros; uno sin «?» cede ante el hermano que sí los cumple. */
export function esActivo(path, { pathname, search = '' }, hermanos = []) {
    if (!path || path === '#') return false;
    const [base, query] = path.split('?');
    if (sinBarra(pathname) !== base) return false;
    const actual = new URLSearchParams(search);
    const cumple = (q) => [...new URLSearchParams(q)].every(([k, v]) => actual.get(k) === v);
    if (query) return cumple(query);
    return !hermanos.some((h) => h !== path && h.includes('?') && h.split('?')[0] === base && cumple(h.split('?')[1]));
}

/** Todas las páginas del menú, sin repetir, con el nombre del grupo al que pertenecen. */
export function paginasDelMenu(navItems) {
    const vistas = new Set();
    return (navItems || [])
        .flatMap((i) => (i.type === 'submenu' ? i.children.map((h) => ({ ...h, grupo: i.label })) : i.type === 'link' ? [i] : []))
        .filter((p) => p.path && p.path !== '#' && !vistas.has(p.path) && vistas.add(p.path));
}

/** El submenú al que pertenece la ruta: por enlace exacto o, en una ficha (/admin/clients/12), por la página de la que cuelga. */
export function grupoActivo(navItems, lugar) {
    const todas = paginasDelMenu(navItems).map((p) => p.path);
    const subs = (navItems || []).filter((i) => i.type === 'submenu');
    const exacto = subs.find((s) => s.children.some((h) => esActivo(h.path, lugar, todas)));
    if (exacto) return exacto.key;
    if (paginasDelMenu(navItems).some((p) => esActivo(p.path, lugar, todas))) return null;
    const cuelga = (p) => { const b = p.split('?')[0]; return !RAICES.includes(b) && lugar.pathname.startsWith(`${b}/`); };
    return subs.find((s) => s.children.some((h) => cuelga(h.path)))?.key ?? null;
}

/** Secciones con título → sus entradas, para pintar el menú contraído con una raya entre secciones. */
export function seccionesDelMenu(navItems) {
    const secciones = [];
    for (const i of navItems || []) {
        if (i.type === 'label') secciones.push({ titulo: i.label, items: [] });
        else { if (!secciones.length) secciones.push({ titulo: null, items: [] }); secciones.at(-1).items.push(i); }
    }
    return secciones.filter((s) => s.items.length);
}

// ── Buscador ────────────────────────────────────────────────────────────────
export const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const palabras = (s) => plano(s).split(/[^a-z0-9]+/).filter(Boolean);
// «Ramírez» y «ramires», «Vélez» y «belez»: se busca por cómo suena.
const sonido = (p) => p.replace(/h/g, '').replace(/v/g, 'b').replace(/z|c(?=[ei])/g, 's').replace(/qu(?=[ei])|c(?!h)/g, 'k').replace(/ll|y/g, 'i').replace(/(.)\1/g, '$1');

// Otras palabras con las que alguien busca cada página.
const OTROS_NOMBRES = {
    '/admin': 'inicio dashboard tablero caja disponible patrimonio',
    '/admin/executive': 'indicadores junta mora ganancia',
    '/admin/resumen-socios': 'ficha supervision detalle cuenta',
    '/admin/savings/ranking': 'ganancias utilidad intereses distribucion repartir reserva penalizacion',
    '/admin/clients/list': 'personas directorio cedula telefono',
    '/admin/loans/list': 'creditos desembolso retanqueo vigentes',
    '/admin/payments/list': 'cuotas abono capital mora pagar saldo favor',
    '/admin/payments/matriz': 'control cuotas mes',
    '/admin/loans/approvals': 'solicitudes votos junta',
    '/admin/savings': 'lista de ahorros ahorro mensual abonos penalizacion recargo mora',
    '/admin/savings/matriz': 'control quien no ha pagado mes',
    '/admin/savings/devoluciones': 'retiros devolucion',
    '/admin/reports': 'respaldo backup excel',
    '/admin/logs': 'accesos ingresos seguridad',
    '/admin/cambios': 'visibilidad ocultar mostrar secciones',
    '/dashboard': 'inicio resumen patrimonio cupo',
    '/dashboard/fondo': 'indicadores mora ganancia caja patrimonio',
    '/dashboard/ranking-ahorro': 'ganancias utilidad intereses',
    '/dashboard?vista=extracto': 'movimientos soporte saldo',
    '/dashboard?vista=ficha': 'ingresos salidas',
    '/dashboard/mis-creditos': 'prestamo cuotas deuda soporte pagar',
    '/dashboard/solicitud-prestamo': 'pedir credito simular plan pagos',
    '/dashboard/loan-capacity': 'cupo puntaje score',
    '/dashboard/statutes': 'reglas reglamento multa',
};

// Todas las palabras escritas deben estar: entera vale más que empezada, y empezada más que parecida. 0 = no es.
function puntos(pedidas, suyas) {
    let total = 0;
    for (const w of pedidas) {
        if (suyas.includes(w)) total += 3;
        else if (suyas.some((s) => s.startsWith(w))) total += 2;
        else if (w.length >= 3 && suyas.some((s) => sonido(s).startsWith(sonido(w)))) total += 1;
        else return 0;
    }
    return total;
}
const mejores = (lista, puntua, max, nombre) => lista.map((x) => ({ x, n: puntua(x) })).filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n || nombre(a.x).localeCompare(nombre(b.x), 'es')).slice(0, max).map((r) => r.x);

export const nombreSocio = (s) => [s.name, s.surname1, s.surname2].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');

/** `{paginas, socios}` que responden al texto. Un número busca por cédula (desde 3 cifras) o por el ID exacto del socio. */
export function buscar(texto, { paginas = [], socios = [] } = {}) {
    const pedidas = palabras(texto);
    if (!pedidas.length) return { paginas: [], socios: [] };
    const numero = /^[\d\s.]+$/.test(texto) ? texto.replace(/\D/g, '') : '';
    return {
        paginas: numero ? [] : mejores(paginas, (p) => {
            const propio = puntos(pedidas, palabras(p.label));
            return propio ? propio + 10 : puntos(pedidas, [...palabras(p.label), ...palabras(p.grupo), ...palabras(OTROS_NOMBRES[p.path])]);
        }, 6, (p) => p.label),
        socios: mejores(socios, (s) => {
            if (numero) return String(s.customerId ?? '') === numero ? 20 : numero.length >= 3 && String(s.cedula ?? '').includes(numero) ? 5 : 0;
            const n = puntos(pedidas, palabras(nombreSocio(s)));
            return n && s.estatus === 'Activo' ? n + 0.5 : n; // con el mismo parecido, primero los activos
        }, 6, nombreSocio),
    };
}
