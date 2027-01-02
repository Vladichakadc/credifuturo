import { useEffect, useMemo, useState } from 'react';
import api from '../config/api';
import { hoyISO } from './fechas';

// ── Los años del fondo, para todos los filtros de año ─────────────────────────
//
// Antes cada pantalla decidía sus años a mano: el filtro ofrecía siempre «el año pasado, este y los dos
// siguientes» y arrancaba marcando «este y el siguiente». Con cuotas agendadas hasta 2028, las de 2028 no
// entraban en las tarjetas del panel (Cartera Activa, Cartera al Día, intereses) salvo que alguien las marcara.
//
// Ahora los años salen de los datos (`GET /admin/anios-fondo`): desde el primer año con movimientos hasta el
// último con cuotas pendientes, y la selección por defecto va del año en curso hasta ese último año. Cuando
// entre una cuota de 2029 la lista crece sola.
//
// La respuesta se guarda en el módulo: es la misma para todas las pantallas y no cambia en una sesión.

const anioHoy = () => parseInt(hoyISO().slice(0, 4), 10);

// Mientras llega la respuesta (o si falla) se usa lo de siempre, para que ninguna pantalla se quede sin filtro.
const provisional = () => {
    const a = anioHoy();
    return { anios: [a - 1, a, a + 1, a + 2], anioActual: a, ultimoAnioPendiente: null, porDefecto: [a, a + 1], cargado: false };
};

let cache = null;
let pendiente = null;

const cargar = () => {
    if (cache) return Promise.resolve(cache);
    if (!pendiente) {
        pendiente = api.get('/admin/anios-fondo')
            .then((res) => {
                const d = res.data || {};
                const base = provisional();
                const anios = Array.isArray(d.anios) && d.anios.length ? d.anios : base.anios;
                const porDefecto = Array.isArray(d.porDefecto) && d.porDefecto.length ? d.porDefecto : base.porDefecto;
                cache = {
                    anios,
                    anioActual: d.anioActual || base.anioActual,
                    ultimoAnioPendiente: d.ultimoAnioPendiente || null,
                    porDefecto,
                    cargado: true,
                };
                return cache;
            })
            .catch(() => {
                // Sin respuesta, lo de siempre; se vuelve a intentar la próxima vez que una pantalla lo pida.
                pendiente = null;
                return { ...provisional(), cargado: true };
            });
    }
    return pendiente;
};

/** Los años del fondo: `{ anios, anioActual, ultimoAnioPendiente, porDefecto, cargado }`. */
export function useAniosFondo() {
    const [info, setInfo] = useState(() => cache || provisional());
    useEffect(() => {
        if (cache) return undefined;
        let vivo = true;
        cargar().then((r) => { if (vivo) setInfo(r); });
        return () => { vivo = false; };
    }, []);
    return info;
}

const mismaLista = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * El filtro de años de una pantalla. Devuelve `[anios, setAnios, info]`:
 * - `anios` es lo marcado; mientras nadie lo toque, la selección por defecto del fondo.
 * - `info` trae además `restablecer()` y `esPorDefecto`, para el botón «Limpiar filtros».
 * - `ajustar(porDefecto)` (opcional) cambia con qué años abre esa pantalla; pásala estable (useCallback).
 */
export function useAniosSeleccionados(ajustar) {
    const base = useAniosFondo();
    const fondo = useMemo(() => (ajustar ? { ...base, porDefecto: ajustar(base.porDefecto) } : base), [base, ajustar]);
    const [elegidos, setElegidos] = useState(null);
    const anios = elegidos ?? fondo.porDefecto;
    const setAnios = (valor) => setElegidos((prev) => {
        const actual = prev ?? fondo.porDefecto;
        const nuevo = typeof valor === 'function' ? valor(actual) : valor;
        return [...new Set((nuevo || []).map(Number))].sort((a, b) => a - b);
    });
    return [anios, setAnios, {
        ...fondo,
        esPorDefecto: elegidos === null || mismaLista(elegidos, fondo.porDefecto),
        restablecer: () => setElegidos(null),
    }];
}

export default useAniosFondo;
