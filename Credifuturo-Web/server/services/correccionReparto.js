/**
 * Corrige el saldo final que los repartos anteriores dejaron sin rehacer.
 *
 * ── QUÉ PASÓ ─────────────────────────────────────────────────────────────────
 *
 * «Cubrir cuotas siguientes» mueve el dinero de más de la cuota donde se anotó a
 * las cuotas que cubre, y le deja a la de origen solo su valor (más el resto que no
 * alcanzó para otra cuota). Lo que NO hacía era rehacer el saldo final de esa
 * cuota de origen: el formulario de pagos lo había calculado con el pago ENTERO
 * —saldoInicial + interés − pagado—, y tras el reparto seguía diciendo que el
 * socio había amortizado el capital de las tres cuotas.
 *
 * El resultado era un cronograma cortado entre la cuota de origen y la siguiente.
 * Ese corte no lo explicaba ningún pago, así que el motor de abonos lo leía como
 * «carga histórica» y se negaba a recalcular el préstamo:
 *
 *     «El saldo de este préstamo no encadena entre cuotas: viene de una carga
 *      histórica y no de un cronograma calculado.»
 *
 * Y con él quedaba sin aplicar cualquier abono posterior, incluido el resto que el
 * propio reparto dejó (la firma que se veía en el barrido de cada noche: un
 * préstamo «sin recalcular» con un excedente chico, de unos pocos miles de pesos).
 *
 * `aplicarReparto` ya rehace ese saldo. Esto arregla los repartos hechos antes, y
 * es lo único que puede hacerlo en producción: no hay acceso a esa base salvo el
 * propio servidor al arrancar.
 *
 * ── CÓMO SE SABE QUE LA FILA ESTÁ ASÍ Y NO POR OTRA RAZÓN ────────────────────
 *
 * Solo se toca una cuota de origen cuyo saldo final es EXACTAMENTE el que producía
 * el pago que tenía ANTES del reparto (queda anotado en el registro) y no es el que
 * produce el pago que tiene ahora. Cualquier otra diferencia es de otra historia
 * —una edición a mano, un reajuste posterior— y se deja como está.
 *
 * Es idempotente: una fila ya corregida cumple saldo final = el de su pago actual
 * y no se vuelve a tocar. Cada cambio queda anotado en `reparto.saldosCorregidos`
 * (AppSettings), con el valor de antes, para poder deshacerlo a mano.
 */

const AbonoAplicado = require('../models/AbonoAplicado');
const LoanPayment = require('../models/LoanPayment');
const AppSetting = require('../models/AppSetting');
const { saldoPorPago, TOLERANCIA } = require('./amortizacion');

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const redondear = (n) => parseFloat(num(n).toFixed(2));
const pesos = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;
const CLAVE = 'reparto.saldosCorregidos';

const filasDe = (registro) => { try { return JSON.parse(registro.estadoAnterior || '[]') || []; } catch { return []; } };

/**
 * Recorre los repartos vigentes y rehace el saldo final de su cuota de origen si
 * quedó con el de antes del reparto. Devuelve qué corrigió.
 */
async function corregirRepartosAnteriores() {
    const registros = await AbonoAplicado.findAll({ where: { politica: 'pago-adelantado', revertidoEn: null }, order: [['id', 'ASC']] });
    const corregidos = [];

    for (const registro of registros) {
        const origen = await LoanPayment.findByPk(registro.loanPaymentId);
        if (!origen) continue;

        const guardada = filasDe(registro).find((f) => f.id === origen.id);
        // Los repartos nuevos ya guardan el saldo; los antiguos solo el pago de antes.
        const pagoAntes = guardada && guardada.antes ? num(guardada.antes.valorCuotaPago) : null;
        if (pagoAntes === null) continue;

        const actual = num(origen.saldoFinal);
        const queDebeTener = saldoPorPago(origen);
        if (Math.abs(actual - queDebeTener) <= TOLERANCIA) continue;               // ya está bien

        const queTeniaAntesDelReparto = saldoPorPago({ ...origen.toJSON(), valorCuotaPago: pagoAntes });
        if (Math.abs(actual - queTeniaAntesDelReparto) > TOLERANCIA) continue;      // otra historia: no se toca

        await origen.update({ saldoFinal: queDebeTener });
        corregidos.push({
            idVm: registro.idVm, cuota: origen.externalId || origen.itemQuantity, loanPaymentId: origen.id,
            registroId: registro.id, antes: redondear(actual), despues: redondear(queDebeTener),
        });
    }

    if (corregidos.length > 0) {
        try {
            const previo = await AppSetting.findOne({ where: { key: CLAVE } });
            let lista = [];
            try { lista = JSON.parse((previo && previo.value) || '[]') || []; } catch { lista = []; }
            const nueva = JSON.stringify([...lista, ...corregidos.map((c) => ({ ...c, fecha: new Date().toISOString() }))]);
            if (previo) await previo.update({ value: nueva });
            else await AppSetting.create({ key: CLAVE, value: nueva });
        } catch (e) {
            console.warn('[ABONOS] Se corrigieron saldos de repartos, pero no se pudo anotar la bitácora:', e.message);
        }
    }
    return corregidos;
}

/** Las líneas de log de lo corregido. */
function bitacora(corregidos) {
    return corregidos.map((c) => `Reparto de ${c.idVm} (cuota ${c.cuota}): saldo final ${pesos(c.antes)} → ${pesos(c.despues)} `
        + '(el formulario lo había calculado con el pago entero, antes de repartirlo; el cronograma no encadenaba).');
}

module.exports = { corregirRepartosAnteriores, bitacora };
