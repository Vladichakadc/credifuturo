/**
 * Corrección única: el «Valor de la cuota» que se escribió igual al pago.
 *
 * ── QUÉ PASÓ ─────────────────────────────────────────────────────────────────
 *
 * En SOL26 (11 dic 2026) la cuota 2 (P149) quedó guardada con «Valor de la cuota»
 * $160.000 —lo que la socia pagó— donde el cronograma pide $156.571,43. Con valor y
 * pago iguales el motor no ve ningún pago de más: los $3.429 que el formulario ya
 * había acreditado en el saldo final de esa cuota no se propagaron, el cronograma
 * quedó cortado entre la cuota 2 y la 3, y todo lo que el préstamo llevaba detrás
 * (cinco pagos de más y las dos últimas cuotas) quedó sin recalcular.
 *
 * El motor no corrige esto por sí solo, y a propósito: desde esa fila no se puede
 * distinguir un valor sobrescrito de una cuota siguiente corrupta (ver CLAUDE.md,
 * «Paying quotas with money to spare»). Aquí es un caso identificado a mano, con la
 * cifra a la vista, y lo único que hace falta es ponerle a esa cuota el valor que
 * pide el cronograma y dejar que el reajuste de siempre haga el resto.
 *
 * ── CÓMO SE HACE, Y POR QUÉ ES SEGURO ────────────────────────────────────────
 *
 *  · Solo actúa si la cuota está EXACTAMENTE como se vio: valor y pago iguales a lo
 *    declarado aquí, y el diagnóstico del motor dice `valor-igual-al-pago` sobre esa
 *    cuota. Si alguien ya la corrigió a mano, o cambió cualquier cosa, no toca nada.
 *  · Antes de escribir simula el reajuste con la cuota ya corregida EN MEMORIA: si el
 *    motor no lo aplicaría, no se cambia ni un campo.
 *  · Copia el archivo de la base antes de escribir (la misma red de seguridad del
 *    barrido de abonos).
 *  · El reajuste es el normal (`planificarPrestamo` + `aplicarPlan`): queda en el
 *    historial, avisa a la socia, publica su informe y se puede revertir. El valor
 *    anterior de la cuota viaja en ese mismo registro, así que revertir devuelve
 *    TAMBIÉN el valor que tenía (el reajuste por sí solo no lo restauraría).
 *  · Es idempotente: queda anotado en `AppSettings` (`correcciones.valorCuota`).
 *  · Lo que le sobra a la socia no se devuelve solo: se avisa a los administradores
 *    con la cifra.
 */

const LoanPayment = require('../models/LoanPayment');
const AppSetting = require('../models/AppSetting');
const AbonoAplicado = require('../models/AbonoAplicado');
const { analizarCronograma, ordenarCuotas, TOLERANCIA } = require('./amortizacion');

const CLAVE = 'correcciones.valorCuota';

/** Los casos conocidos. Cada uno se verifica contra la base antes de tocarla. */
const CORRECCIONES = [
    { idVm: 'SOL26', externalId: 'P149', valorGuardado: 160000, motivo: 'Valor de la cuota escrito igual al pago (SOL26, 11 dic 2026)' },
];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const redondear = (n) => parseFloat(num(n).toFixed(2));
const pesos = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;
const aPlano = (c) => (c && typeof c.toJSON === 'function' ? c.toJSON() : { ...c });

async function leerHechas() {
    const fila = await AppSetting.findOne({ where: { key: CLAVE } });
    try { return { fila, lista: JSON.parse((fila && fila.value) || '[]') || [] }; } catch { return { fila, lista: [] }; }
}

async function anotar(entrada) {
    const { fila, lista } = await leerHechas();
    const nueva = JSON.stringify([...lista, { ...entrada, fecha: new Date().toISOString() }]);
    if (fila) await fila.update({ value: nueva });
    else await AppSetting.create({ key: CLAVE, value: nueva });
}

/** Escribe con reintentos: SQLite toma una escritura a la vez y los trabajos de arranque compiten. */
async function conReintento(fn) {
    let ultimo;
    for (let i = 0; i < 6; i++) {
        try { return await fn(); } catch (e) {
            ultimo = e;
            if (!/SQLITE_BUSY|locked/i.test(String(e && e.message))) throw e;
            await new Promise((r) => setTimeout(r, 700));
        }
    }
    throw ultimo;
}

/**
 * Revisa cada caso y, si está exactamente como se describió, lo corrige y aplica el
 * reajuste. Devuelve una entrada por caso: `{ idVm, estado, ... }` con estado
 * `corregido`, `omitido` (con el motivo) o `error`.
 */
async function corregirValoresDeCuota({ correcciones = CORRECCIONES } = {}) {
    const abono = require('./abonoCapital');
    const resultados = [];

    for (const caso of correcciones) {
        const clave = `${caso.idVm}|${caso.externalId}`;
        try {
            const { lista } = await leerHechas();
            if (lista.some((h) => h.clave === clave)) { resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: 'ya se hizo' }); continue; }

            const filasDb = await LoanPayment.findAll({ where: { idVm: caso.idVm } });
            if (filasDb.length === 0) { resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: 'el préstamo no existe en esta base' }); continue; }
            const filas = ordenarCuotas(filasDb.map(aPlano));
            const cuota = filas.find((c) => c.externalId === caso.externalId);
            if (!cuota) { resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: `no existe la cuota ${caso.externalId}` }); continue; }

            // ¿Está exactamente como se vio?
            if (Math.abs(num(cuota.valorCuotaVariable) - caso.valorGuardado) > 0.5 || Math.abs(num(cuota.valorCuotaPago) - caso.valorGuardado) > 0.5 || String(cuota.estado) !== 'Pago') {
                resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: 'la cuota ya no está como se describió (alguien la cambió)' });
                continue;
            }
            const diagnostico = analizarCronograma(filas);
            const h = diagnostico.hallazgo;
            if (diagnostico.recalculable || !h || h.causa !== 'valor-igual-al-pago' || !String(h.cuota).includes(caso.externalId)) {
                resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: 'el motor no reconoce este corte como «valor igual al pago» en esa cuota' });
                continue;
            }
            const valorNuevo = redondear(h.valorSegunCronograma);

            // Simulación en memoria con la cuota ya corregida: si no se aplicaría, no se toca nada.
            const hipotesis = filas.map((c) => (c.id === cuota.id ? { ...c, valorCuotaVariable: valorNuevo } : c));
            const simulado = await abono.planificarPrestamo({ idVm: caso.idVm, cuotas: hipotesis, intencion: 'abonar-capital', respetarReversion: false });
            if (!simulado.aplicable) {
                resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: `con el valor corregido el reajuste no se aplicaría: ${simulado.motivo}` });
                continue;
            }

            // Escritura: copia de la base, valor de la cuota, reajuste.
            const copia = abono.copiaDeSeguridad();
            await conReintento(() => LoanPayment.update({ valorCuotaVariable: valorNuevo }, { where: { id: cuota.id } }));
            const plan = await abono.planificarPrestamo({ idVm: caso.idVm, intencion: 'abonar-capital', respetarReversion: false });
            if (!plan.aplicable) {
                // No debería pasar tras la simulación; se deshace lo único que se escribió.
                await conReintento(() => LoanPayment.update({ valorCuotaVariable: caso.valorGuardado }, { where: { id: cuota.id } }));
                resultados.push({ idVm: caso.idVm, estado: 'omitido', motivo: `tras corregir el valor el reajuste no se pudo aplicar (${plan.motivo}); se dejó como estaba` });
                continue;
            }
            const aplicado = await abono.aplicarPlan(plan, { origen: 'manual', aplicadoPor: `corrección ${caso.idVm} (${caso.externalId})` });

            // El valor anterior viaja en el registro del reajuste: revertir lo devuelve.
            try {
                const registro = await AbonoAplicado.findByPk(aplicado.registroId);
                const previo = JSON.parse(registro.estadoAnterior || '[]');
                previo.push({ id: cuota.id, antes: { valorCuotaVariable: caso.valorGuardado } });
                await registro.update({ estadoAnterior: JSON.stringify(previo) });
            } catch (e) {
                console.warn('[ABONOS] No se pudo anotar el valor anterior en el registro del reajuste:', e.message);
            }

            await anotar({ clave, idVm: caso.idVm, externalId: caso.externalId, antes: caso.valorGuardado, despues: valorNuevo, registroId: aplicado.registroId, copia, motivo: caso.motivo });

            // Avisos: la socia y los administradores. Un aviso que falle no deshace nada.
            try {
                const { createNotification, notifyAdmins } = require('./NotificationService');
                if (plan.clientId) {
                    await createNotification({
                        clientId: plan.clientId, type: 'abono_capital',
                        title: 'Se aplicó a capital lo que pagaste de más', message: abono.mensajeParaElSocio(plan),
                        link: '/dashboard/mis-creditos?tab=cuotas',
                    });
                }
                const sobrante = num(plan.resumen.sobrante);
                await notifyAdmins({
                    type: 'abono_capital',
                    title: `Se recalculó ${caso.idVm}${plan.cancelaElCredito ? ' y quedó cancelado' : ''}`,
                    message: `${caso.motivo}. Se aplicaron ${pesos(plan.resumen.excedente)} a capital.`
                        + (sobrante > 0 ? ` Quedan ${pesos(sobrante)} a favor del socio: hay que devolvérselos.` : ''),
                    link: '/admin/payments',
                });
            } catch (e) {
                console.warn('[ABONOS] Avisos de la corrección no enviados:', e.message);
            }

            resultados.push({
                idVm: caso.idVm, estado: 'corregido', cuota: caso.externalId, antes: caso.valorGuardado, despues: valorNuevo,
                excedente: plan.resumen.excedente, sobrante: plan.resumen.sobrante, cancelaElCredito: plan.cancelaElCredito,
                registroId: aplicado.registroId, copia,
            });
        } catch (e) {
            resultados.push({ idVm: caso.idVm, estado: 'error', motivo: e.message });
        }
    }
    return resultados;
}

/** Las líneas de log de lo hecho. Lo omitido «porque ya se hizo» o «no existe aquí» no hace ruido. */
function bitacora(resultados) {
    const lineas = [];
    for (const r of resultados) {
        if (r.estado === 'corregido') {
            lineas.push(`Corrección ${r.idVm} (${r.cuota}): valor de la cuota ${pesos(r.antes)} → ${pesos(r.despues)}; reajuste aplicado (${pesos(r.excedente)} a capital`
                + `${r.cancelaElCredito ? ', crédito cancelado' : ''}${num(r.sobrante) > 0 ? `, ${pesos(r.sobrante)} a favor del socio` : ''}). Copia previa: ${r.copia || 'no disponible'}.`);
        } else if (r.estado === 'error') {
            lineas.push(`Corrección ${r.idVm}: no se pudo hacer (${r.motivo}).`);
        } else if (!/ya se hizo|no existe en esta base/.test(r.motivo || '')) {
            lineas.push(`Corrección ${r.idVm}: no se hizo — ${r.motivo}.`);
        }
    }
    return lineas;
}

module.exports = { corregirValoresDeCuota, bitacora, CORRECCIONES, CLAVE, TOLERANCIA };
