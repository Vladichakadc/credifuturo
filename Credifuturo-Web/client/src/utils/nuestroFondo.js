import { disponibleTotal, retenidoReparto } from './disponible.js';
import { patrimonioBase } from './patrimonio.js';

// Cifras de «Nuestro Fondo» (pages/admin/DashboardHome.jsx) sin React, para poder probarlas sin navegador
// (server/tests/nuestroFondo.test.js).
//
// Reordenación del 13 dic 2026 (pedido del gerente): la pantalla se lee como el informe de un fondo de inversión, por
// temas y en este orden: resumen → socios y ahorro → liquidez → cartera de créditos → calidad de la cartera →
// rentabilidad. Antes las tarjetas vivían al final, en «Indicadores por área», y repetían lo que la banda de arriba
// ya decía: «Patrimonio de Socios» y «Caja Disponible» salían dos veces, «Cartera Total» era la suma de dos tarjetas
// vecinas (capital desembolsado + intereses proyectados) y el «Índice de Mora» repetía la cartera vencida de la banda
// con otra fórmula.
//
// Los indicadores nuevos: socios al día con el ahorro del mes, cuotas que entran en los próximos 30 días, disponible
// total (caja + NU), avance del cobro de intereses y rentabilidad del patrimonio en el año.
//
// Cada indicador nuevo sale de cifras que GET /admin/dashboard-stats ya manda: aquí no se inventa ningún dato, sólo
// se relacionan. Un cociente sin denominador devuelve null (la pantalla muestra «—»): un 0 % sería afirmar algo.

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/** a ÷ b × 100, o null si b no es positivo. */
export const pct = (a, b) => {
    const d = num(b);
    return d > 0 ? (num(a) / d) * 100 : null;
};

/** «12,3 %» (coma decimal, como el resto del sistema) o «—» si no hay dato. */
export const textoPct = (p, decimales = 1) =>
    p == null || !Number.isFinite(p) ? '—' : `${p.toFixed(decimales).replace('.', ',')} %`;

/** Semáforo de un indicador donde MÁS es mejor: ok desde `bien`, atención desde `regular`, alerta por debajo. */
export const semaforoAlto = (valor, bien, regular) => {
    if (valor == null || !Number.isFinite(valor)) return 'sin-dato';
    if (valor >= bien) return 'ok';
    if (valor >= regular) return 'atencion';
    return 'alerta';
};

/**
 * Estado de «socios al día con el ahorro del mes». El ahorro se paga hasta el día 10 (DIA_LIMITE_AHORRO de
 * miCuenta.js): antes de esa fecha un porcentaje bajo es normal, así que no se pinta semáforo ('plazo-abierto').
 * Después: 90 % o más, sano; desde 75 %, atención; menos, alerta.
 */
export const estadoAhorroMes = (pctAlDia, diaHoy, diaLimite = 10) => {
    if (pctAlDia == null || !Number.isFinite(pctAlDia)) return 'sin-dato';
    if (Number(diaHoy) <= diaLimite) return 'plazo-abierto';
    return semaforoAlto(pctAlDia, 90, 75);
};

/**
 * Indicadores de «Nuestro Fondo» que no estaban en la pantalla. Todo con las cifras de dashboard-stats; la
 * ganancia del año llega aparte porque sale de `computeFundProjection` (null mientras carga executive-stats).
 */
export function indicadoresFondo(stats, { gananciaAnio = null } = {}) {
    const s = stats || {};
    const carteraActiva = num(s.carteraActiva);
    const carteraDia = num(s.carteraDia);
    const interesesProyectados = num(s.totalIntereses);
    const interesesCobrados = num(s.totalInteresesPagados);
    const proximos = s.proximosVencimientos30d || {};
    const alDia = s.sociosAlDiaMes || {};

    return {
        // Liquidez. El porcentaje líquido del patrimonio ya lo da la banda (caja ÷ patrimonio); aquí no se repite.
        disponibleTotal: disponibleTotal(s),
        retenidoReparto: retenidoReparto(s),
        entradas30d: { monto: num(proximos.monto), cuotas: num(proximos.count), socios: num(proximos.socios) },

        // Cartera
        carteraActiva,
        carteraDia,
        // Lo que no está al día dentro de la cartera activa = cuotas vencidas de los años marcados (el servidor
        // suma las dos con la misma fecha de corte, así que la resta no deja huecos).
        carteraDiaPct: pct(carteraDia, carteraActiva),

        // Socios
        sociosAlDia: { count: num(alDia.count), total: num(alDia.total), pct: pct(alDia.count, alDia.total) },

        // Rentabilidad
        interesesPendientes: Math.max(0, interesesProyectados - interesesCobrados),
        // Avance, no calidad: los años marcados llegan hasta el último con cuotas agendadas, así que los intereses de
        // años futuros todavía no se pueden haber cobrado. Por eso va como dato de la tarjeta, sin semáforo.
        avanceInteresesPct: pct(interesesCobrados, interesesProyectados),
        // Rentabilidad del patrimonio en el año (la ROE de un banco): ganancia del año ÷ patrimonio de los socios.
        // Es del año corrido: no se anualiza ni se compara con un año completo (regla de fondoIndicadores).
        rentabilidadPatrimonioPct: gananciaAnio == null ? null : pct(gananciaAnio, patrimonioBase(s)),
    };
}

/** Los temas de la pantalla, en orden. El `id` es el ancla del índice («Ir a») y del PDF. */
export const TEMAS_FONDO = [
    { id: 'tema-socios', titulo: 'Socios y ahorro', pregunta: '¿De dónde viene la plata del fondo?' },
    { id: 'tema-liquidez', titulo: 'Liquidez', pregunta: '¿Cuánto hay disponible y cuánto está prestado?' },
    { id: 'tema-cartera', titulo: 'Cartera de créditos', pregunta: '¿Cuánto se ha prestado y cómo se está pagando?' },
    { id: 'tema-riesgo', titulo: 'Calidad de la cartera', pregunta: '¿Cuánto está atrasado y qué tan cubierto está?' },
    { id: 'tema-rentabilidad', titulo: 'Rentabilidad', pregunta: '¿Cuánto está ganando el fondo?' },
];
