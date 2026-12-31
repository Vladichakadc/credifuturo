// Patrimonio de los socios y las utilidades ya repartidas.
//
// La utilidad que se reparte ya está registrada como ganancia del fondo. Al repartirla pasa al ahorro de cada socio, y
// `totalAhorradoGeneral` (el ahorro real) la vuelve a sumar: mostrarla como patrimonio Y como ganancia la cuenta dos veces
// (Vladi, 31 dic 2026). Por eso el patrimonio que se MUESTRA y la base de los rendimientos es el patrimonio SIN las
// utilidades repartidas de todos los años; el ahorro real sigue en `totalAhorradoGeneral` para quien lo necesite.
//
// El servidor (`GET /dashboard-stats`) manda las dos cifras; aquí solo se leen, sin recalcular nada.
import { pesos } from './pesos.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Patrimonio sin las utilidades ya repartidas (todos los años): el que se muestra y la base de los rendimientos. */
export function patrimonioBase(stats) {
    const total = num(stats?.totalAhorradoGeneral);
    if (stats?.patrimonioSinUtilidades == null) return total; // servidor viejo: se comporta como antes
    return num(stats.patrimonioSinUtilidades);
}

/** Lo repartido que el ahorro de los socios trae dentro (0 si no se ha repartido). */
export function repartoEnPatrimonio(stats) {
    return num(stats?.utilidadesRepartidasEnPatrimonio);
}

/** Frase para la tarjeta de patrimonio, o null si no hay nada repartido. */
export function notaRepartoEnPatrimonio(stats) {
    const r = repartoEnPatrimonio(stats);
    if (!(Math.abs(r) >= 1)) return null;
    return `sin ${pesos(r)} de utilidades ya repartidas (cuentan en la ganancia)`;
}

/** Frase para donde sí se muestra el ahorro real (composición ahorros + aportes). */
export function notaAhorroConReparto(stats) {
    const r = repartoEnPatrimonio(stats);
    if (!(Math.abs(r) >= 1)) return null;
    return `incluye ${pesos(r)} de utilidades ya repartidas`;
}

/**
 * «Ahorros mensuales» y «Base patrimonial» SIN lo repartido (31 dic 2026). La distribución y la penalización descontada son
 * líneas de ahorro mensual y el aporte anual es de tipo «Aporte Inicial», así que `totalSavings` y `totalInitialContributions`
 * las traen dentro: al repartir, las dos tarjetas subían mientras el patrimonio no, y la utilidad se veía dos veces (como
 * ganancia y dentro de esas tarjetas). Estas dos cifras suman exactamente el patrimonio que se muestra.
 */
export function ahorrosMensualesBase(stats) {
    if (stats?.ahorrosMensualesSinUtilidades == null) return num(stats?.totalSavings); // servidor viejo
    return num(stats.ahorrosMensualesSinUtilidades);
}
export function aportesBase(stats) {
    if (stats?.aportesSinUtilidades == null) return num(stats?.totalInitialContributions);
    return num(stats.aportesSinUtilidades);
}
