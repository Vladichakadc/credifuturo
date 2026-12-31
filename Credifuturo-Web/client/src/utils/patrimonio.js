// Patrimonio de los socios y el reparto de utilidades del año.
//
// Lo que se reparte ya era de los socios: la utilidad del año es de ellos desde que se gana. Repartirla la pasa de
// «utilidades por distribuir» al ahorro de cada uno, así que el patrimonio SUBE (y está bien que se vea) sin que haya
// entrado capital nuevo. Cualquier rendimiento que divida la ganancia del año entre el patrimonio tiene que usar el
// patrimonio ANTES de ese reparto: con el patrimonio ya inflado cuenta el resultado del año dentro de su propia base,
// y cada clic de «Repartir» bajaría el rendimiento sin que el fondo hubiera ganado menos.
//
// El servidor (`GET /dashboard-stats`) manda las dos cifras; aquí solo se leen, sin recalcular nada.
import { pesos } from './pesos.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Patrimonio de los socios sin lo que el reparto del año en curso le metió: la base sobre la que se ganó la utilidad. */
export function patrimonioBase(stats) {
    const total = num(stats?.totalAhorradoGeneral);
    if (stats?.patrimonioAntesDelReparto == null) return total; // servidor viejo: se comporta como antes
    return num(stats.patrimonioAntesDelReparto);
}

/** Lo que el reparto del año ya metió al patrimonio (0 si no se ha repartido). */
export function repartoEnPatrimonio(stats) {
    return num(stats?.repartoDelAnioEnPatrimonio);
}

/** Frase para las tarjetas de patrimonio, o null si el reparto del año no ha movido nada. */
export function notaRepartoEnPatrimonio(stats) {
    const r = repartoEnPatrimonio(stats);
    if (!(Math.abs(r) >= 1)) return null;
    return `incluye ${pesos(r)} de utilidades del año ya repartidas`;
}
