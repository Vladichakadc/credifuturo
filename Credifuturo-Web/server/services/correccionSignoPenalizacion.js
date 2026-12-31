/**
 * Corrige al arrancar el signo de la penalización que «Repartir» descuenta de las utilidades (31 dic 2026).
 *
 * La fila «Descuento Total Anual Penalizacion» con `origen = 'PenalizacionReparto'` SIEMPRE nace negativa (es plata que
 * sale de la utilidad del socio). Editarla desde Lista de Ahorros reenviaba el importe en positivo y la ruta lo guardaba
 * tal cual: la penalización de Jesús Vladimir (PEN09, 20 días) quedó en +$20.000 en vez de −$20.000, lo que subió $40.000
 * su ahorro, el patrimonio y la caja (el «Disponible Total» mostraba $32.821.367 en vez de $32.781.367).
 *
 * Esta corrección solo toca filas de ese origen que estén en positivo, las pasa a negativo (importe y valor acreditado)
 * y lo deja en el log. Es idempotente por construcción: una fila ya negativa no vuelve a tocarse. La ruta ya no permite
 * que la edición vuelva a invertirla, así que esto es una reparación de lo que ya estaba escrito, no una regla nueva.
 */
const ORIGEN = 'PenalizacionReparto';
const ESTADO = 'Descuento Total Anual Penalizacion';

/** Pura: de las filas de penalización, cuáles están en positivo y a qué valor deben quedar. */
const filasPorCorregir = (filas) => (filas || [])
    .filter((f) => String(f.origen || '') === ORIGEN && String(f.status || '').trim().toLowerCase() === ESTADO.toLowerCase() && Number(f.amount) > 0)
    .map((f) => ({ id: f.id, externalId: f.externalId, clientId: f.clientId, antes: Number(f.amount), despues: -Math.abs(Number(f.amount)) }));

async function corregirSignoPenalizacion() {
    try {
        const { Saving } = require('../models');
        const filas = await Saving.findAll({ where: { origen: ORIGEN }, attributes: ['id', 'externalId', 'clientId', 'amount', 'valorAhorrado', 'status', 'origen'], raw: true });
        const lista = filasPorCorregir(filas);
        for (const f of lista) {
            await Saving.update({ amount: f.despues, valorAhorrado: f.despues }, { where: { id: f.id } });
            console.log(`[correccion-signo-penalizacion] ${f.externalId || f.id} (socio ${f.clientId}): ${f.antes} → ${f.despues}`);
        }
        if (!lista.length) console.log('[correccion-signo-penalizacion] ninguna fila por corregir.');
        return lista;
    } catch (err) {
        console.error('[correccion-signo-penalizacion] no se pudo revisar:', err.message);
        return [];
    }
}

module.exports = { corregirSignoPenalizacion, filasPorCorregir, ORIGEN, ESTADO };
