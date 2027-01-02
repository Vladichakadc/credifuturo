import { pesos } from './pesos.js';
// Fuente ÚNICA de la serie mensual de ahorros (stock/flujo), consumida por
// SavingsEvolutionPage (por socio o de todo el fondo) y por el "Movimiento
// mensual" del Panel de Inteligencia Financiera (siempre de todo el fondo).
// Antes esta cuenta vivía inline en SavingsEvolutionPage; al mover "Movimiento
// mensual" a Inteligencia Financiera, duplicar el cálculo habría arriesgado que
// las dos pantallas mostraran cifras distintas del mismo mes — el mismo
// problema que ya motivó fondoIndicadores.js y fundProjection.js.

export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const fmt = pesos;

// Etiquetas de gráficos: desde el 11 dic 2026 (pedido de Vladi) llevan el
// formato completo de la app («$1.206.913») y no la abreviatura «$1,2M».
// Se conserva el nombre para no tocar a quienes lo importan.
export const fmtCorto = pesos;

/**
 * @param {object} data   Respuesta de GET /admin/savings-evolution ({ serieMensual, aportes }).
 * @param {number} hoyKey Mes actual como `año*12 + (mes-1)`, para distinguir tramo causado de prepagos futuros.
 * @returns {object|null} Serie continua mes a mes (sin huecos) más los derivados de stock/composición, o null sin datos.
 */
export function buildSerieMensual(data, hoyKey) {
    if (!data?.serieMensual?.length) return null;

    // Serie continua mes a mes (meses sin abono = flujo 0, acumulado plano)
    const porKey = {};
    data.serieMensual.forEach(r => {
        const k = Number(r.anio) * 12 + (Number(r.mes) - 1);
        porKey[k] = {
            // Sin las utilidades repartidas ESTE año: ya cuentan como ganancia y el patrimonio mostrado no las trae
            // (patrimonio.js). Las de años cerrados sí son ahorro; `utilidades` (todas) queda para un servidor viejo.
            neto: (Number(r.neto) || 0) - (Number(r.utilidadesAnio ?? r.utilidades) || 0),
            bruto: Number(r.bruto) || 0,
            abonos: Number(r.abonos) || 0,
            retiros: Number(r.retiros) || 0
        };
    });
    const keys = Object.keys(porKey).map(Number);
    const minK = Math.min(...keys);
    const maxK = Math.max(...keys);

    const serie = [];
    let acum = 0;
    for (let k = minK; k <= maxK; k++) {
        const flujo = porKey[k]?.neto || 0;
        const abonos = porKey[k]?.abonos || 0;
        const retiros = porKey[k]?.retiros || 0;
        acum += flujo;
        const esFuturo = k > hoyKey;
        const esBorde = k === hoyKey || (k === minK && minK > hoyKey);
        serie.push({
            key: k,
            label: `${MESES[k % 12]} ${String(Math.floor(k / 12)).slice(2)}`,
            flujo,
            abonos,
            retiros,
            // Dos series para el área: causado (sólido) y futuro/prepagos (punteado).
            // El mes actual pertenece a ambas para que la línea conecte sin salto.
            acumCausado: !esFuturo ? acum : null,
            acumFuturo: esFuturo || esBorde ? acum : null,
            esFuturo,
        });
    }

    const mesesNegativos = serie.filter(s => s.flujo < 0);
    const acumHoy = [...serie].reverse().find(s => !s.esFuturo)?.acumCausado ?? acum;
    const totalNeto = serie.reduce((s, r) => s + r.flujo, 0);
    const aportes = Number(data.aportes?.total) || 0;
    const composicion = [
        { name: 'Ahorros netos', value: Math.max(0, totalNeto), color: '#166534' },
        { name: 'Aportes iniciales', value: aportes, color: '#f59e0b' },
    ].filter(d => d.value > 0);
    const patrimonio = Math.max(0, totalNeto) + aportes;
    const tienePrepagos = serie.some(s => s.esFuturo && s.flujo !== 0);

    return { serie, mesesNegativos, acumHoy, totalNeto, aportes, composicion, patrimonio, tienePrepagos };
}

/**
 * Patrimonio acumulado al cierre de cada mes, sin huecos y hasta el mes en curso. `porMes`: `[{mes:'YYYY-MM', total}]` de
 * GET /savings-evolution (`patrimonio.porMes`), lo que entró o salió cada mes por fecha real de pago.
 */
export function patrimonioMensual(porMes, anio, mes) {
    const por = new Map();
    for (const f of porMes || []) {
        const m = /^(\d{4})-(\d{2})$/.exec(String(f.mes));
        if (m) por.set(Number(m[1]) * 12 + Number(m[2]) - 1, Number(f.total) || 0);
    }
    if (!por.size) return [];
    const puntos = [];
    let acum = 0;
    for (let k = Math.min(...por.keys()); k <= anio * 12 + (mes - 1); k++) {
        acum += por.get(k) || 0;
        puntos.push({ key: k, label: `${MESES[k % 12]} ${String(Math.floor(k / 12)).slice(2)}`, acumCausado: acum });
    }
    return puntos;
}
