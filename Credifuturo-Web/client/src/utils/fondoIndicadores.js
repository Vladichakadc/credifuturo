// Fuente ÚNICA de los indicadores comparativos del fondo (año en curso frente al
// año anterior). Extraído de DashboardHome.jsx para que el Panel Ejecutivo —que
// es el que ven los socios y la Junta— muestre exactamente las mismas cifras que
// el Panel Principal, y no dos lecturas distintas del mismo año.
//
// Es el mismo principio que ya rige utils/fundProjection.js: dos paneles que
// contradicen sus números destruyen la confianza más rápido de lo que la
// construye cualquier gráfico.
//
// Regla de medición que este módulo encapsula (y que existe por un error real
// que se corrigió en producción): NUNCA se compara el acumulado PARCIAL del año
// en curso contra el resultado COMPLETO de 12 meses del año anterior. Ese
// cociente mide el calendario, no el desempeño — con el fondo rindiendo igual
// que el año pasado marca "-40%" en agosto y solo llegaría a 0% el 31 de
// diciembre. Aquí se compara siempre contra el RITMO del año anterior: su
// resultado completo prorrateado a la fracción de calendario ya transcurrida.

import { FRACCION_MINIMA } from './veredictoIndicador.js';
import { computeFundProjection } from './fundProjection.js';
import { disponibleTotal } from './disponible.js';
import { patrimonioBase } from './patrimonio.js';

// FRACCION_MINIMA (veredictoIndicador.js, ≈ un mes): antes de eso la fracción transcurrida es tan pequeña que cualquier
// cociente se dispara. No se muestra porcentaje: se declara que aún es pronto.

/**
 * Un crecimiento muy grande se lee mejor como múltiplo que como porcentaje:
 * "11,8× lo del año pasado" comunica; "+1.083,8%" parece un error del sistema.
 * Ocurre de verdad cuando el año anterior arrancó lento y su base comparable es
 * diminuta — el cociente es correcto, pero el formato porcentual deja de servir.
 */
export const fmtVariacion = (pct) => {
    if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
    if (pct >= 200) return `${(1 + pct / 100).toFixed(1).replace('.', ',')}×`;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`;
};

/**
 * @param {object} stats     Respuesta de GET /admin/dashboard-stats
 * @param {object} execStats Respuesta de GET /admin/executive-stats
 * @param {object} yearCmp   Respuesta de GET /admin/year-comparison
 * @returns {object|null} Todos los derivados comparativos, o null si falta `stats`.
 */
export function computeFondoIndicadores({ stats, execStats, yearCmp }) {
    if (!stats) return null;

    // ── Capital y riesgo ──────────────────────────────────────────────────────
    const disponible = disponibleTotal(stats);
    const mora = stats.moraCarteraEP || 0;
    const prestadoVigente = stats.carteraDia || 0;
    const total = disponible + prestadoVigente;
    // Lo comparable con el cierre anterior (ahorro + aportes), no `total`, que trae intereses por cobrar.
    const patrimonioHoy = patrimonioBase(stats);
    const riskIndex = total > 0 ? (mora / total) * 100 : 0;
    const liquidity = total > 0 ? (disponible / total) * 100 : 0;
    // Cartera en riesgo (PAR): cuotas vencidas sobre TODO lo que se le debe al fondo (al día + vencido). Es como
    // se mide la mora en el sector: sobre la cartera y no sobre el capital, que incluye la caja y hacía ver la mora
    // más baja cuanto más dinero quieto había. `riskIndex` se conserva porque el reparto lo cita «sobre el capital».
    const carteraTotal = prestadoVigente + mora;
    const parPct = carteraTotal > 0 ? (mora / carteraTotal) * 100 : 0;
    // Banda de liquidez sana: con menos del 20% no alcanza para prestar y atender retiros; con más del 40%, la plata
    // quieta rinde menos que prestada.
    const LIQUIDEZ_MIN = 20;
    const LIQUIDEZ_MAX = 40;
    const liquidezEnBanda = liquidity >= LIQUIDEZ_MIN && liquidity <= LIQUIDEZ_MAX;
    const liquidezNivel = liquidity < LIQUIDEZ_MIN ? 'baja' : liquidity > LIQUIDEZ_MAX ? 'alta' : 'sana';

    // ── Baselines del año anterior (calculados por el backend desde la BD) ────
    const baselineAnio = stats?.baselines?.anio || new Date().getFullYear() - 1;
    const baselinePrestamos = Number(stats?.baselines?.prestamos) || 0;
    const baselinePatrimonio = Number(stats?.baselines?.patrimonio) || 0;
    const baselineIntereses = Number(stats?.baselines?.intereses) || 0;
    const baselineNU = Number(stats?.baselines?.nu) || 0;
    const baselineMora = Number(stats?.baselines?.mora) || 0;
    // Ganancia REAL del año anterior = suma de sus tres fuentes. Distinto, a
    // propósito, de `metaGanancia`, que es la META del comité para el año EN
    // CURSO — mezclarlas hacía que el total no coincidiera con la suma de sus filas.
    const gananciaAnioPrev = baselineIntereses + baselineNU + baselineMora;

    // ── Ganancia acumulada del año en curso ───────────────────────────────────
    // El año en curso lo dice el servidor (calendario de Colombia), no el reloj del equipo: si no coinciden, la ganancia
    // sale de un año y la referencia de otro.
    const anioActual = yearCmp?.corte?.anioActual || (stats?.baselines?.anio ? Number(stats.baselines.anio) + 1 : new Date().getFullYear());
    const proyeccion = computeFundProjection({ exec: execStats, stats, anioActual });
    const gananciaYtd = proyeccion?.gananciaRealYtd
        ?? ((stats.totalInteresesPagados || 0) + (stats.rentabilidadCajaNU || 0)
            + (stats.totalPenaltyValue || 0) + (stats.descuentoAnualVigente || 0));

    // ── Corte del calendario ──────────────────────────────────────────────────
    const corte = yearCmp?.corte || null;
    const fraccionAnio = corte?.fraccionAnio ?? null;
    const nombreMesCorte = corte
        ? new Date(corte.anioActual, corte.mes - 1, corte.dia)
            .toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })
        : null;

    const seriePrev = yearCmp?.series?.find(s => Number(s.anio) === Number(baselineAnio)) || null;
    const serieActual = yearCmp?.series?.find(s => s.esAnioEnCurso) || null;

    // ── Base de comparación: el RITMO del año anterior ────────────────────────
    // Se usa el total del año anterior prorrateado, no su tramo medido: cuando ese
    // tramo es pequeño (un año de arranque estacional) el porcentaje se dispara.
    const ritmoPrev = (totalAnterior) =>
        (fraccionAnio > 0 ? (Number(totalAnterior) || 0) * fraccionAnio : (Number(totalAnterior) || 0));
    const gananciaPrevRitmo = (gananciaAnioPrev > 0 && fraccionAnio !== null)
        ? gananciaAnioPrev * fraccionAnio
        : null;

    const comparacionPrematura = fraccionAnio !== null && fraccionAnio < FRACCION_MINIMA;
    const baseValida = gananciaPrevRitmo !== null && gananciaPrevRitmo > 0 && !comparacionPrematura;
    const crecimientoVsRitmo = baseValida
        ? ((gananciaYtd / gananciaPrevRitmo) * 100 - 100)
        : null;
    const diferenciaVsRitmo = gananciaPrevRitmo !== null ? gananciaYtd - gananciaPrevRitmo : null;

    // Avance sobre el año anterior completo: dato útil ("llevamos el 65% de lo que
    // se ganó en todo el año pasado"), pero es progreso, nunca una caída.
    const avanceSobreAnioPrev = gananciaAnioPrev > 0 ? (gananciaYtd / gananciaAnioPrev) * 100 : null;

    // ── Valores por fuente, al mismo corte en ambos lados ─────────────────────
    // Intereses cobrados en el año. La prioridad importa y ya costó una corrección
    // en producción (ver components/admin/FinancialChart.jsx): `ytdAlCorte.intereses`
    // corta las cuotas por su FECHA DE VENCIMIENTO hasta hoy, y LoanPayment no guarda
    // fecha de pago real — así que excluye las cuotas que un socio ya pagó por
    // adelantado con vencimiento posterior. Eso hacía que la fila de intereses no
    // cuadrara con el total de su propia tabla.
    //
    // Aquella corrección se aplicó solo en FinancialChart y no se propagó aquí, así
    // que el Panel Ejecutivo y el de Inteligencia Financiera mostraban cifras
    // distintas para el MISMO indicador. Ahora ambos priorizan `intCobradosAnio`
    // (lo realmente cobrado este año); ytdAlCorte queda de respaldo.
    const interesesActualYtd = proyeccion?.intCobradosAnio
        ?? serieActual?.ytdAlCorte.intereses
        ?? (stats.totalInteresesPagados || 0);
    const moraActualYtd = serieActual?.ytdAlCorte.mora
        ?? proyeccion?.moraYtdReal
        ?? (stats.totalPenaltyValue || 0);
    const colocacionActualYtd = serieActual?.ytdAlCorte.colocacion ?? (stats.totalPrestamos || 0);

    // Ahorro: ahorroPorAnio ya viene cerrado por año, sin necesidad de corte extra.
    const ahorroPorAnio = stats.ahorroPorAnio || [];
    const ahorroFilaPrev = ahorroPorAnio.find(a => Number(a.anio) === baselineAnio);
    const ahorroFilaActual = ahorroPorAnio.find(a => Number(a.anio) === baselineAnio + 1);
    const ahorroPrevTotal = ahorroFilaPrev?.total || 0;
    const ahorroActualTotal = ahorroFilaActual?.total || 0;
    const ahorroComposicionNota = (() => {
        if (!ahorroFilaActual || !ahorroFilaActual.total) return null;
        const mensualPct = Math.round((ahorroFilaActual.mensual / ahorroFilaActual.total) * 100);
        const aportesPct = 100 - mensualPct;
        return aportesPct > 0
            ? `${mensualPct}% es ahorro mensual recurrente y ${aportesPct}% son aportes.`
            : 'El 100% proviene del ahorro mensual recurrente de los socios — la señal más sana de disciplina de ahorro.';
    })();

    // ── Meta anual y proyecciones al cierre ───────────────────────────────────
    const metaGanancia = Number(stats?.baselines?.metaGanancia) || 0;
    const cumplimientoMeta = metaGanancia > 0 ? (gananciaYtd / metaGanancia) * 100 : null;
    const proyeccionIntereses = proyeccion?.intereses?.conservador ?? 0;
    const proyeccionNU = proyeccion?.nu?.conservador ?? 0;
    const proyeccionMora = proyeccion?.penalidad?.conservador ?? 0;
    const proyeccionTotal = proyeccion?.total?.conservador ?? 0;

    // ── Rentabilidad sobre lo aportado por los socios ─────────────────────────
    // Ganancia del año ÷ lo que los socios han puesto (ahorros + aportes iniciales). Se da también anualizada,
    // para leerla igual en marzo que en diciembre, y el mismo cociente del año anterior como referencia.
    const aportado = patrimonioBase(stats) || total;
    const rentabilidadAportes = aportado > 0 ? (gananciaYtd / aportado) * 100 : null;
    const rentabilidadAportesAnual = (rentabilidadAportes !== null && fraccionAnio > 0 && !comparacionPrematura)
        ? rentabilidadAportes / fraccionAnio
        : null;
    const rentabilidadAportesPrev = baselinePatrimonio > 0 && gananciaAnioPrev > 0
        ? (gananciaAnioPrev / baselinePatrimonio) * 100
        : null;

    // ── Diferencial: lo que rinde un peso prestado frente a uno en la caja NU ──
    // La tasa de los préstamos la manda el servidor (promedio de las tasas mensuales ponderado por lo que se debe
    // de cada préstamo, pasado a efectiva anual). El rendimiento de la caja es una ESTIMACIÓN: lo que NU ha pagado
    // en el año sobre el dinero disponible hoy, anualizado.
    const tasaPrestamoEA = Number(execStats?.tasaPrestamo?.efectivaAnualPct);
    const tasaPrestamoAnual = Number.isFinite(tasaPrestamoEA) && tasaPrestamoEA > 0 ? tasaPrestamoEA : null;
    const nuYtd = Number(stats.rentabilidadCajaNU) || 0;
    const rendimientoCajaAnual = (disponible > 0 && nuYtd > 0 && fraccionAnio > 0 && !comparacionPrematura)
        ? ((nuYtd / disponible) * 100) / fraccionAnio
        : null;
    const diferencialPuntos = tasaPrestamoAnual !== null && rendimientoCajaAnual !== null
        ? tasaPrestamoAnual - rendimientoCajaAnual
        : null;

    // ── Veredicto global del fondo ────────────────────────────────────────────
    // Cinco señales independientes; el semáforo es el conteo de las que están en
    // verde. Responde en una frase la pregunta que trae el socio: "¿está bien mi
    // fondo?" — sin obligarlo a interpretar cinco indicadores técnicos.
    // El ahorro y la meta son acumulados del año: se miden contra lo que tocaría llevar a HOY. Medirlos contra el año
    // completo dejaba el fondo en alerta de enero a octubre solo por el calendario. En el primer mes no se juzgan.
    const parteDelAnio = fraccionAnio > 0 ? Math.min(1, fraccionAnio) : 1;
    const ahorroEsperado = ahorroPrevTotal * parteDelAnio;
    const ahorroSano = ahorroPrevTotal > 0 && !comparacionPrematura ? (ahorroActualTotal / ahorroEsperado) >= 0.85 : true;
    const metaEsperadaPct = 80 * parteDelAnio;
    const metaAlDia = cumplimientoMeta === null || comparacionPrematura || cumplimientoMeta >= metaEsperadaPct;
    const pronto = `${anioActual} apenas empieza: se empieza a medir cuando corra un mes y mientras tanto cuenta como verde.`;
    const senales = [
        ahorroSano,
        parPct <= 5,
        liquidezEnBanda,
        baselinePatrimonio > 0 ? patrimonioHoy >= baselinePatrimonio * 0.85 : true,
        metaAlDia,
    ];
    const puntaje = senales.filter(Boolean).length;

    // Detalle de cada señal, para que el veredicto no sea una caja negra: cada
    // chip del veredicto abre su ventana con la cifra actual, la referencia y la
    // regla. Solo números aquí; la pantalla les da formato con pesos()/textoPct().
    // El orden coincide con `senales`.
    const senalesDetalle = [
        {
            clave: 'ahorro',
            titulo: 'Ahorro del año',
            ok: senales[0],
            actual: ahorroActualTotal,
            referencia: Math.round(ahorroEsperado),
            tipo: 'pesos',
            regla: ahorroPrevTotal > 0
                ? (comparacionPrematura ? pronto : `Está en verde si el ahorro de ${baselineAnio + 1} llega al menos al 85% de lo que se llevaba a esta altura de ${baselineAnio}.`)
                : 'Sin ahorro del año anterior para comparar: cuenta como verde.',
        },
        {
            clave: 'mora',
            titulo: 'Cartera en mora',
            ok: senales[1],
            actual: parPct,
            referencia: 5,
            tipo: 'pct',
            regla: 'Está en verde si las cuotas vencidas son 5% o menos de todo lo que se le debe al fondo (cartera en riesgo).',
        },
        {
            clave: 'liquidez',
            titulo: 'Liquidez',
            ok: senales[2],
            actual: liquidity,
            referencia: LIQUIDEZ_MIN,
            referenciaMax: LIQUIDEZ_MAX,
            tipo: 'pct',
            regla: liquidezNivel === 'alta'
                ? `Está en verde si el dinero disponible está entre el ${LIQUIDEZ_MIN}% y el ${LIQUIDEZ_MAX}% del capital. Hoy está por encima: esa plata rinde menos en caja que prestada.`
                : `Está en verde si el dinero disponible está entre el ${LIQUIDEZ_MIN}% y el ${LIQUIDEZ_MAX}% del capital: con menos no alcanza para prestar y atender retiros, con más rinde menos que prestada.`,
        },
        {
            clave: 'patrimonio',
            titulo: 'Capital del fondo',
            ok: senales[3],
            actual: patrimonioHoy,
            referencia: baselinePatrimonio,
            tipo: 'pesos',
            regla: baselinePatrimonio > 0
                ? `Está en verde si el capital se mantiene en al menos el 85% del cierre de ${baselineAnio}.`
                : 'Sin cierre del año anterior para comparar: cuenta como verde.',
        },
        {
            clave: 'meta',
            titulo: 'Meta de ganancia',
            ok: senales[4],
            actual: cumplimientoMeta,
            referencia: Math.round(metaEsperadaPct),
            tipo: 'pct',
            regla: cumplimientoMeta === null
                ? 'El comité no ha fijado meta de ganancia: cuenta como verde.'
                : comparacionPrematura ? pronto : 'Está en verde si la ganancia del año cubre al menos el 80% de la parte de la meta que tocaría llevar a hoy.',
        },
    ];
    const veredicto = puntaje >= 4
        ? { nivel: 'sano', titulo: 'Fondo Saludable', detalle: 'Los indicadores clave están en zona positiva. El fondo opera con normalidad.', etiqueta: 'ESTADO NORMAL' }
        : puntaje >= 3
            ? { nivel: 'revisar', titulo: 'Requiere Revisión', detalle: 'Algunos indicadores están fuera del rango óptimo. Conviene revisar cartera y liquidez.', etiqueta: 'ATENCIÓN' }
            : { nivel: 'alerta', titulo: 'Alerta Operativa', detalle: 'Varios indicadores requieren atención. Es recomendable una revisión del comité.', etiqueta: 'CRÍTICO' };

    return {
        // capital y riesgo
        disponible, mora, prestadoVigente, total, riskIndex, liquidity,
        carteraTotal, parPct, liquidezNivel, liquidezEnBanda, LIQUIDEZ_MIN, LIQUIDEZ_MAX,
        // rentabilidad sobre aportes y diferencial
        aportado, rentabilidadAportes, rentabilidadAportesAnual, rentabilidadAportesPrev,
        tasaPrestamoAnual, rendimientoCajaAnual, diferencialPuntos,
        // baselines
        patrimonioHoy, baselineAnio, baselinePrestamos, baselinePatrimonio, baselineIntereses,
        baselineNU, baselineMora, gananciaAnioPrev,
        // año en curso
        anioActual, gananciaYtd, proyeccion,
        // corte y comparación
        corte, fraccionAnio, nombreMesCorte, seriePrev, serieActual,
        ritmoPrev, gananciaPrevRitmo, crecimientoVsRitmo, diferenciaVsRitmo,
        avanceSobreAnioPrev, comparacionPrematura,
        // por fuente
        interesesActualYtd, moraActualYtd, colocacionActualYtd,
        ahorroPrevTotal, ahorroActualTotal, ahorroComposicionNota,
        // meta y proyecciones
        metaGanancia, cumplimientoMeta, metaAlDia,
        proyeccionIntereses, proyeccionNU, proyeccionMora, proyeccionTotal,
        // veredicto
        veredicto, puntaje, ahorroSano, senalesDetalle,
    };
}
