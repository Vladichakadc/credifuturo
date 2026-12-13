/**
 * Indicadores de la cartera para Nuestro Fondo (executive-stats): antigüedad de lo vencido, provisión sugerida
 * y tasa promedio de los préstamos. Funciones puras para poder probarlas sin base de datos.
 */

const DIA_MS = 24 * 60 * 60 * 1000;

/** Días que lleva vencida una cuota a la fecha `hoy` (0 si aún no vence). */
function diasVencida(fechaLimite, hoy) {
    if (!fechaLimite || !hoy) return 0;
    const d = Math.floor((hoy.getTime() - fechaLimite.getTime()) / DIA_MS);
    return d > 0 ? d : 0;
}

/** Tramos de antigüedad de la cartera vencida. */
const TRAMOS = [
    { clave: 'hasta30', hasta: 30 },
    { clave: 'de31a90', hasta: 90 },
    { clave: 'de91a180', hasta: 180 },
    { clave: 'mas180', hasta: Infinity },
];

// Parte de cada tramo que se sugiere reservar. Sigue la idea de la Supersolidaria para fondos de empleados
// (más vieja la deuda, más se reserva), simplificada a cuatro tramos.
const PROVISION = { hasta30: 0, de31a90: 0.1, de91a180: 0.5, mas180: 1 };

function antiguedadVacia() {
    const base = Object.fromEntries(TRAMOS.map(t => [t.clave, { cuotas: 0, valor: 0 }]));
    return base;
}

/** Suma una cuota vencida a su tramo. Muta y devuelve `acc`. */
function sumarAntiguedad(acc, dias, valor) {
    if (dias <= 0) return acc;
    const tramo = TRAMOS.find(t => dias <= t.hasta);
    acc[tramo.clave].cuotas += 1;
    acc[tramo.clave].valor += Number(valor) || 0;
    return acc;
}

/** Redondea los valores y agrega el total de más de 90 días (lo que suele mirar un comité). */
function cerrarAntiguedad(acc) {
    const out = {};
    for (const t of TRAMOS) out[t.clave] = { cuotas: acc[t.clave].cuotas, valor: Math.round(acc[t.clave].valor) };
    out.mas90 = {
        cuotas: out.de91a180.cuotas + out.mas180.cuotas,
        valor: out.de91a180.valor + out.mas180.valor,
    };
    return out;
}

/** Provisión sugerida en pesos según la antigüedad. */
function provisionSugerida(antiguedad) {
    return Math.round(TRAMOS.reduce((s, t) => s + (Number(antiguedad?.[t.clave]?.valor) || 0) * PROVISION[t.clave], 0));
}

/**
 * Tasa promedio de los préstamos con saldo, ponderada por lo que se debe de cada uno.
 * @param {Map<string, number>} saldoPorPrestamo  idVm → saldo
 * @param {Array<{idVm:any, tasa:number}>} tasas   tasa mensual en decimal (0.015 = 1,5%)
 * @returns {{mensualPct:number, efectivaAnualPct:number, prestamos:number}|null}
 */
function tasaPonderada(saldoPorPrestamo, tasas) {
    const porId = new Map();
    for (const t of tasas || []) {
        const v = Number(t.tasa);
        if (t.idVm != null && Number.isFinite(v) && v > 0) porId.set(String(t.idVm), v);
    }
    let peso = 0;
    let suma = 0;
    let prestamos = 0;
    for (const [id, saldo] of saldoPorPrestamo) {
        const tasa = porId.get(String(id));
        if (tasa == null || !(saldo > 0)) continue;
        peso += saldo;
        suma += saldo * tasa;
        prestamos++;
    }
    if (peso <= 0) return null;
    const mensual = suma / peso;
    return {
        mensualPct: +(mensual * 100).toFixed(2),
        efectivaAnualPct: +((Math.pow(1 + mensual, 12) - 1) * 100).toFixed(1),
        prestamos,
    };
}

module.exports = { diasVencida, antiguedadVacia, sumarAntiguedad, cerrarAntiguedad, provisionSugerida, tasaPonderada, PROVISION };
