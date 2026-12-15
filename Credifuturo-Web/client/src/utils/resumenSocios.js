// Cifras de «Resumen de Socios», el módulo con el que los administradores supervisan el estado de TODOS los socios
// (pedido de Vladi, 15 dic 2026: «sácalo de ahorro… este módulo es solo para los administradores… supervisar el
// estado de los demás socios… con años futuros»). Sin React, para probarlo sin navegador
// (server/tests/resumenSocios.test.js).
//
// No inventa ninguna regla nueva: junta las que ya usan las otras pantallas, para que el administrador lea aquí lo
// mismo que el socio lee en la suya.
//   · Ahorro: el neto de cada fila (`netoDeAhorro`) y el período de la CUOTA (`periodoDeAhorro`), igual que Gestión
//     de Ahorros. Un socio puede pagar en 2026 la cuota de 2027: esa cuota cuenta en 2027.
//   · Estado del ahorro: `estadoAhorro` / `mapaPuntualidad` de «Mi cuenta» (al día, mes por pagar hasta el día 10,
//     meses vencidos sin abono, meses pagados por adelantado).
//   · Préstamos: `resumenCreditos` de «Mis Créditos», que usa la misma deuda que `services/deuda.js`.
//   · Años: los del fondo (`GET /admin/anios-fondo`), que llegan hasta el último año con cuotas programadas (2028
//     hoy). Un año futuro muestra lo que ya está adelantado en ahorro y lo que falta por cobrar en cuotas.

import { netoDeAhorro, periodoDeAhorro, tipoDeAhorro, TIPO_APORTE, filtrarAhorros } from './gestionAhorros.js';
import { construirMovimientos, estadoAhorro, mapaPuntualidad, isoDia } from './miCuenta.js';
import { resumenCreditos, esPagada, esPrestamoVivo, idDe } from './misCreditos.js';

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const sinTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const ESTADOS_AHORRO = [
    { value: 'pendiente', label: 'Con meses vencidos' },
    { value: 'por_pagar', label: 'Mes por pagar (antes del día 10)' },
    { value: 'al_dia', label: 'Al día' },
    { value: 'adelantado', label: 'Con meses adelantados' },
    { value: 'retirado', label: 'Retirado' },
];

export const ESTADOS_CREDITO = [
    { value: 'con_vencidas', label: 'Con cuotas vencidas' },
    { value: 'con_deuda', label: 'Con préstamo vigente' },
    { value: 'sin_prestamo', label: 'Sin préstamo vigente' },
];

export const nombreSocio = (c) => [c?.name, c?.surname1, c?.surname2].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ') || 'Sin nombre';

/** Lo que falta por pagar de una cuota (su valor menos lo ya abonado a ella). */
const faltaDeCuota = (c) => Math.max(0, num(c?.valorCuotaVariable) - Math.max(0, num(c?.valorCuotaPago)));

/** Año de vencimiento de una cuota ('YYYY'), o null. El año va primero aunque la fecha venga con día y mes cruzados. */
const anioCuota = (c) => {
    const y = parseInt(String(c?.fechaPagoMax || c?.fechaPago || '').slice(0, 4), 10);
    return Number.isFinite(y) && y > 1990 && y < 2100 ? y : null;
};

/**
 * La fila de UN socio. `ahorros` son TODAS sus filas de ahorro (mensual, aportes y movimientos del fondo),
 * `prestamos` sus préstamos desembolsados y `cuotas` las cuotas de esos préstamos. `anios` son los años marcados
 * (números); vacío = todos.
 */
export function filaSocio(socio, { ahorros = [], prestamos = [], cuotas = [] } = {}, { anios = [], hoy } = {}) {
    const marcados = (anios || []).map(Number);
    const enAnios = (y) => !marcados.length || marcados.includes(Number(y));

    // Ahorro: el saldo es de toda la historia; lo «del período» sigue a los años marcados.
    const saldo = ahorros.reduce((t, s) => t + netoDeAhorro(s), 0);
    const aportes = ahorros.filter((s) => tipoDeAhorro(s) === TIPO_APORTE).reduce((t, s) => t + netoDeAhorro(s), 0);
    const delPeriodo = filtrarAhorros(ahorros, { anios: marcados });
    let ahorroPeriodo = 0; let penalidad = 0;
    for (const s of delPeriodo) {
        const n = netoDeAhorro(s);
        if (n > 0) { ahorroPeriodo += n; penalidad += Math.max(0, num(s?.valorAPenalizar)); }
    }

    // Estado del ahorro, con las mismas reglas que ve el socio en «Mi cuenta».
    const movs = construirMovimientos(
        ahorros.filter((s) => tipoDeAhorro(s) !== TIPO_APORTE),
        ahorros.filter((s) => tipoDeAhorro(s) === TIPO_APORTE),
    );
    const inicio = isoDia(socio?.fechaIngreso);
    const retirado = Boolean(socio?.estatus) && String(socio.estatus).toLowerCase() !== 'activo';
    const estado = estadoAhorro(movs, { hoyISO: hoy, inicio, retirado });
    const aniosMapa = marcados.length ? marcados : [...new Set(delPeriodo.map((s) => periodoDeAhorro(s).anio).filter(Boolean))];
    const mapa = mapaPuntualidad(movs, { anios: aniosMapa.map(String), hoyISO: hoy, inicio, retirado });
    // Cuotas de ahorro por año: cuántos meses tienen abono y cuántos estaban vencidos sin él.
    const mesesPorAnio = {};
    for (const x of mapa) {
        mesesPorAnio[x.anio] = {
            pagados: x.meses.filter((m) => m.abonos > 0).length,
            vencidos: x.meses.filter((m) => m.estado === 'pendiente').length,
            aplican: x.meses.filter((m) => m.estado !== 'no_aplica').length,
        };
    }

    // Préstamos y cuotas.
    const creditos = resumenCreditos(prestamos, cuotas, hoy);
    const vivos = new Set(prestamos.filter(esPrestamoVivo).map(idDe));
    const porCobrarPorAnio = {};
    for (const c of cuotas) {
        if (esPagada(c) || !vivos.has(idDe(c))) continue;
        const y = anioCuota(c);
        const f = faltaDeCuota(c);
        if (!y || !(f > 0)) continue;
        porCobrarPorAnio[y] = (porCobrarPorAnio[y] || 0) + f;
    }
    const porCobrarPeriodo = Object.entries(porCobrarPorAnio).filter(([y]) => enAnios(y)).reduce((t, [, v]) => t + v, 0);

    return {
        id: socio?.id,
        customerId: socio?.customerId ?? '',
        cedula: String(socio?.cedula ?? '').trim(),
        nombre: nombreSocio(socio),
        estatus: String(socio?.estatus ?? '').trim() || 'Activo',
        activo: !retirado,
        fechaIngreso: inicio,
        saldo, aportes, ahorroPeriodo, penalidad,
        estadoAhorro: estado.estado,
        mesesVencidos: estado.pendientes.length,
        mesesVencidosLista: estado.pendientes,
        mesPorVencer: estado.porVencer,
        mesesAdelantados: estado.adelantados,
        mesesPorAnio,
        prestamosVivos: creditos.vivos,
        deuda: creditos.deuda.total,
        deudaCapital: creditos.deuda.capital,
        deudaEstimada: creditos.estimado,
        cuotasVencidas: creditos.vencido.n,
        montoVencido: creditos.vencido.monto,
        proximaCuota: creditos.proxima,
        porCobrarPorAnio,
        porCobrarPeriodo,
    };
}

/** Agrupa filas por `clientId` (como texto, para que 7 y '7' sean el mismo socio). */
const porSocio = (filas) => {
    const m = new Map();
    for (const f of filas || []) {
        const k = String(f?.clientId ?? '');
        if (!k) continue;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(f);
    }
    return m;
};

/** Todas las filas, una por socio, a partir de lo que devuelve `GET /admin/socios/supervision`. */
export function filasSocios({ socios = [], ahorros = [], prestamos = [], cuotas = [] } = {}, opciones = {}) {
    const a = porSocio(ahorros); const p = porSocio(prestamos); const c = porSocio(cuotas);
    return socios.map((s) => {
        const k = String(s.id);
        return filaSocio(s, { ahorros: a.get(k) || [], prestamos: p.get(k) || [], cuotas: c.get(k) || [] }, opciones);
    });
}

/** ¿Pasa la fila el filtro? Vacío = todos. Varios valores marcados = la unión. */
export function filtrarSocios(filas, { estatus = [], ahorro = [], credito = [], busqueda = '' } = {}) {
    const texto = sinTildes(busqueda).trim();
    return (filas || []).filter((f) => {
        if (estatus.length && !estatus.includes(f.estatus)) return false;
        if (ahorro.length && !ahorro.some((v) => (v === 'adelantado' ? f.mesesAdelantados > 0 : f.estadoAhorro === v))) return false;
        if (credito.length && !credito.some((v) => (
            v === 'con_vencidas' ? f.cuotasVencidas > 0
                : v === 'con_deuda' ? f.prestamosVivos > 0
                    : f.prestamosVivos === 0))) return false;
        if (texto && !`${sinTildes(f.nombre)} ${f.cedula} ${f.customerId}`.includes(texto)) return false;
        return true;
    });
}

/**
 * Orden para supervisar: primero quien tiene algo que atender (meses de ahorro vencidos, luego cuotas de préstamo
 * vencidas), y entre iguales por nombre.
 */
export function ordenarParaSupervisar(filas) {
    return [...(filas || [])].sort((a, b) =>
        (b.mesesVencidos - a.mesesVencidos)
        || (b.cuotasVencidas - a.cuotasVencidas)
        || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Las tarjetas: salen de las MISMAS filas que la tabla (ya filtradas). */
export function totalesSupervision(filas, anios = []) {
    const t = {
        socios: 0, alDia: 0, porPagar: 0, conVencidos: 0, mesesVencidos: 0, conAdelantos: 0, mesesAdelantados: 0,
        saldo: 0, aportes: 0, ahorroPeriodo: 0, penalidad: 0,
        conPrestamo: 0, deuda: 0, conCuotasVencidas: 0, cuotasVencidas: 0, montoVencido: 0,
        porCobrarPeriodo: 0, porCobrarPorAnio: {}, estimado: false,
    };
    const marcados = (anios || []).map(Number);
    for (const f of filas || []) {
        t.socios++;
        if (f.estadoAhorro === 'al_dia') t.alDia++;
        if (f.estadoAhorro === 'por_pagar') t.porPagar++;
        if (f.mesesVencidos > 0) { t.conVencidos++; t.mesesVencidos += f.mesesVencidos; }
        if (f.mesesAdelantados > 0) { t.conAdelantos++; t.mesesAdelantados += f.mesesAdelantados; }
        t.saldo += f.saldo; t.aportes += f.aportes; t.ahorroPeriodo += f.ahorroPeriodo; t.penalidad += f.penalidad;
        if (f.prestamosVivos > 0) t.conPrestamo++;
        t.deuda += f.deuda;
        if (f.cuotasVencidas > 0) { t.conCuotasVencidas++; t.cuotasVencidas += f.cuotasVencidas; t.montoVencido += f.montoVencido; }
        t.porCobrarPeriodo += f.porCobrarPeriodo;
        for (const [y, v] of Object.entries(f.porCobrarPorAnio)) {
            if (marcados.length && !marcados.includes(Number(y))) continue;
            t.porCobrarPorAnio[y] = (t.porCobrarPorAnio[y] || 0) + v;
        }
        if (f.deudaEstimada) t.estimado = true;
    }
    return t;
}

/**
 * Gráfico «Ahorro y cuotas por año»: una barra por año del fondo con el ahorro registrado para las cuotas de ese
 * año (en un año futuro, lo adelantado) y lo que falta por cobrar de las cuotas de préstamo que vencen ese año.
 * Solo los socios que pasan los filtros (`ids`, Set de ids como texto; null = todos).
 */
export function seriePorAnio({ ahorros = [], prestamos = [], cuotas = [] } = {}, aniosFondo = [], ids = null) {
    const de = (f) => !ids || ids.has(String(f?.clientId ?? ''));
    const filas = (aniosFondo || []).map(Number).sort((a, b) => a - b).map((anio) => ({ anio, ahorro: 0, porCobrar: 0 }));
    const idx = new Map(filas.map((f, i) => [f.anio, i]));
    for (const s of ahorros) {
        if (!de(s)) continue;
        const n = netoDeAhorro(s);
        if (!(n > 0)) continue;
        const i = idx.get(periodoDeAhorro(s).anio);
        if (i !== undefined) filas[i].ahorro += n;
    }
    const vivos = new Set(prestamos.filter((p) => de(p) && esPrestamoVivo(p)).map((p) => `${p.clientId}|${idDe(p)}`));
    for (const c of cuotas) {
        if (!de(c) || esPagada(c) || !vivos.has(`${c.clientId}|${idDe(c)}`)) continue;
        const i = idx.get(anioCuota(c));
        if (i !== undefined) filas[i].porCobrar += faltaDeCuota(c);
    }
    return filas;
}
