/**
 * Corrección única: la mora de diciembre que se cobró dos veces (AM583, 2 ene 2027).
 *
 * El 30 de diciembre se le descontaron al socio $20.000 de sus utilidades por 20 días de atraso (PEN09). El 2 de enero
 * pagó la cuota de diciembre ($100.000) y el registro le cobró otra vez los 23 días completos: $24.000. Faltaban por
 * cobrar 3 días: el 31 de diciembre a $1.000 y el 1 y 2 de enero a $1.500 = $4.000.
 *
 * La regla ya está corregida en POST/PUT /savings (services/moraAhorro.js); esto repara solo la fila que quedó escrita,
 * y solo si sigue EXACTAMENTE como se vio. Si alguien la editó antes, no toca nada. Por eso mismo es idempotente. El
 * valor nuevo no se escribe a mano: lo calcula la misma regla que usa el formulario.
 */
const { moraDescontadaHasta, moraPorCobrar, ORIGEN_MORA_DESCONTADA } = require('./moraAhorro');

const CASO = { externalId: 'AM583', date: '2027-01-02', mesAbonado: 12, anioAbonado: 2026, amount: 100000, valorAPenalizar: 24000, diasPenalizacion: 23 };
const ESPERADO = { dias: 3, valor: 4000 };

/** Pura: los valores corregidos de la fila, o null si no es el caso. */
function corregida(fila, descuentos) {
    if (!fila) return null;
    const igual = Object.entries(CASO).every(([k, v]) => (typeof v === 'number' ? Number(fila[k]) === v : String(fila[k]) === v));
    if (!igual) return null;
    const descontadaHasta = moraDescontadaHasta(descuentos, { clientId: fila.clientId, anio: CASO.anioAbonado });
    const mora = moraPorCobrar({ dias: CASO.diasPenalizacion, fechaPago: CASO.date, descontadaHasta });
    if (mora.dias !== ESPERADO.dias || mora.valor !== ESPERADO.valor) return null;
    return { diasPenalizacion: mora.dias, valorAPenalizar: mora.valor, valorAhorrado: CASO.amount - mora.valor };
}

async function corregirMoraDescontada() {
    try {
        const { Saving } = require('../models');
        const fila = await Saving.findOne({ where: { externalId: CASO.externalId } });
        const descuentos = fila ? await Saving.findAll({ where: { clientId: fila.clientId, origen: ORIGEN_MORA_DESCONTADA }, raw: true }) : [];
        const nuevos = corregida(fila && fila.toJSON(), descuentos);
        if (!nuevos) { console.log(`[correccion-mora-descontada] ${CASO.externalId}: nada que corregir.`); return null; }
        await fila.update(nuevos);
        console.log(`[correccion-mora-descontada] ${CASO.externalId}: mora ${CASO.valorAPenalizar} → ${nuevos.valorAPenalizar}, días ${CASO.diasPenalizacion} → ${nuevos.diasPenalizacion}, ahorrado → ${nuevos.valorAhorrado}`);
        return nuevos;
    } catch (err) {
        console.error('[correccion-mora-descontada] no se pudo revisar:', err.message);
        return null;
    }
}

module.exports = { corregirMoraDescontada, corregida, CASO };
