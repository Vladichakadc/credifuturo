import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../config/api';
import { computeFundProjection } from './fundProjection';

// Los datos de «Tu reparto» (Reparto de Utilidades, vista del socio). Una sola carga por año:
//
//   · la ganancia que se reparte, la «Ganancia total del fondo» del Panel de Administración (utils/fundProjection.js),
//     y de qué fuentes salió (intereses, NU, mora) para partir en esa proporción la parte del socio;
//   · GET /admin/my/reparto: la fila del socio, los agregados del fondo y el capital de cada año (solo lo suyo);
//   · sus ahorros y aportes iniciales, de donde sale lo que el fondo le ha devuelto cada año.
//
// La parte estimada del año en curso se guarda aparte: si el socio mira un año cerrado con el filtro, la gráfica año a
// año sigue mostrando la estimación de hoy.
//
// `activo` en false no pide nada (la usa también la pantalla de la Junta, que en su vista de administración no la pinta).
export function useMiReparto({ anio = null, activo = true } = {}) {
    const [estado, setEstado] = useState(activo ? 'cargando' : 'nada');
    const [refrescando, setRefrescando] = useState(false);
    const [error, setError] = useState(null);
    const [d, setD] = useState(null);
    const [base, setBase] = useState({ savings: [], aportes: [], stats: null, mezcla: null, monto: null, origen: '' });
    const [estimado, setEstimado] = useState(null);
    const cargado = useRef(false);

    const cargar = useCallback(async (anioPedido, manual = false) => {
        if (!activo) return;
        manual ? setRefrescando(true) : setEstado((e) => (e === 'ok' ? e : 'cargando'));
        setError(null);
        try {
            let comunes = base;
            if (!cargado.current || manual) {
                const anioHoy = new Date().getFullYear();
                const [stats, exec, sav, ap] = await Promise.allSettled([
                    api.get('/admin/dashboard-stats'),
                    api.get('/admin/executive-stats'),
                    api.get('/admin/my/savings'),
                    api.get('/admin/my/initial-contributions'),
                ]);
                let monto = null;
                let mezcla = null;
                let origen = '';
                const s = stats.status === 'fulfilled' ? stats.value.data : null;
                if (s) {
                    const proy = computeFundProjection({ exec: exec.status === 'fulfilled' ? exec.value.data : null, stats: s, anioActual: anioHoy });
                    if (proy?.gananciaRealYtd != null) {
                        monto = Math.round(proy.gananciaRealYtd);
                        mezcla = { intereses: proy.intCobradosAnio, nu: Number(s.rentabilidadCajaNU) || 0, mora: proy.moraYtdReal };
                        origen = 'Intereses cobrados + rendimiento de la cuenta NU + recargos por mora, tomados del Panel de Administración.';
                    } else {
                        monto = Math.round((s.totalInteresesPagados || 0) + (s.rentabilidadCajaNU || 0) + (s.totalPenaltyValue || 0));
                        mezcla = { intereses: s.totalInteresesPagados || 0, nu: s.rentabilidadCajaNU || 0, mora: s.totalPenaltyValue || 0 };
                        origen = 'Suma de las tres fuentes de ingreso. El Panel Ejecutivo no cargó, así que esta es una aproximación.';
                    }
                }
                comunes = {
                    savings: sav.status === 'fulfilled' ? (sav.value.data?.data || []) : [],
                    aportes: ap.status === 'fulfilled' ? (ap.value.data?.data || []) : [],
                    stats: s,
                    mezcla,
                    monto,
                    origen,
                };
                setBase(comunes);
                cargado.current = true;
            }

            const params = {};
            if (anioPedido) params.anio = anioPedido;
            if (comunes.monto != null) params.monto = comunes.monto;
            const r = await api.get('/admin/my/reparto', { params });
            if (!r.data?.ok) throw new Error(r.data?.error || 'No se pudo cargar tu reparto.');
            setD(r.data);
            if (r.data.periodo?.esAnioActual && r.data.yo) {
                setEstimado({ anio: r.data.periodo.anio, valor: Number(r.data.yo.utilidad) || 0, fondo: r.data.fondo });
            }
            setEstado('ok');
        } catch (err) {
            setError(err?.response?.data?.error || err?.message || 'No se pudo cargar tu reparto.');
            setEstado('error');
        } finally {
            setRefrescando(false);
        }
    // `base` se lee solo cuando ya se cargó una vez (cargado.current); no hace falta volver a crear la función.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activo]);

    useEffect(() => {
        if (!activo) { setEstado('nada'); return; }
        cargar(anio, false);
    }, [activo, anio, cargar]);

    return { estado, error, refrescando, d, ...base, estimado, recargar: (a) => cargar(a ?? anio, true) };
}
