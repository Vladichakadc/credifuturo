import { useEffect, useState } from 'react';
import api from '../config/api';
import { computeFundProjection } from './fundProjection';
import { hoyISO } from './fechas';

// La parte de ESTE socio en las utilidades del año en curso, pedida una sola vez para Mi Panel: la usan la tarjeta
// «Tu parte de las utilidades» y la gráfica «Tus ganancias año a año». La ruta `GET /admin/my/utilidades` tiene un
// límite de consultas, así que no se pide dos veces.
//
// La ganancia a repartir es la «Ganancia total del fondo» del Panel de Administración (utils/fundProjection.js), la
// misma de la pantalla del gerente y la Junta. Se devuelve también de qué fuentes salió (intereses, NU, mora), para
// que la gráfica parta la parte del socio en la misma proporción.
//
// `activo` es la decisión del comité («Cambios» → miPanel.tuParteUtilidades). Apagado, no se pide nada y el estado
// es 'nada'; aun si se pidiera, el servidor no entrega la cifra.
export function useMiParteUtilidades(activo) {
    const [res, setRes] = useState({ estado: activo ? 'cargando' : 'nada', d: null, mezcla: null });

    useEffect(() => {
        if (!activo) { setRes({ estado: 'nada', d: null, mezcla: null }); return undefined; }
        let vivo = true;
        setRes((r) => ({ ...r, estado: 'cargando' }));
        (async () => {
            try {
                const anio = Number(hoyISO().slice(0, 4));
                const [stats, exec] = await Promise.allSettled([api.get('/admin/dashboard-stats'), api.get('/admin/executive-stats')]);
                let monto;
                let mezcla = null;
                if (stats.status === 'fulfilled') {
                    const s = stats.value.data;
                    const proy = computeFundProjection({ exec: exec.status === 'fulfilled' ? exec.value.data : null, stats: s, anioActual: anio });
                    monto = Math.round(proy?.gananciaRealYtd ?? ((s.totalInteresesPagados || 0) + (s.rentabilidadCajaNU || 0) + (s.totalPenaltyValue || 0)));
                    mezcla = proy
                        ? { intereses: proy.intCobradosAnio, nu: Number(s.rentabilidadCajaNU) || 0, mora: proy.moraYtdReal }
                        : { intereses: s.totalInteresesPagados || 0, nu: s.rentabilidadCajaNU || 0, mora: s.totalPenaltyValue || 0 };
                }
                const r = await api.get('/admin/my/utilidades', { params: monto != null ? { monto } : {} });
                if (!vivo) return;
                if (r.data?.oculto || !r.data?.miParte) { setRes({ estado: 'nada', d: null, mezcla: null }); return; }
                setRes({ estado: 'ok', d: r.data, mezcla });
            } catch {
                if (vivo) setRes({ estado: 'error', d: null, mezcla: null });
            }
        })();
        return () => { vivo = false; };
    }, [activo]);

    return res;
}
