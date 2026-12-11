/**
 * Saldo a favor del socio: lo que pagó de más sobre todo lo que debía y hay que devolverle.
 *
 * ── DE DÓNDE SALE LA CIFRA ───────────────────────────────────────────────────
 *
 * Del motor, no de una cuenta paralela. Cuando un pago supera toda la deuda, el
 * reajuste (`planificarReajuste`) o el reparto (`planificarPagoAdelantado`) calcula lo
 * que sobra y lo guarda en el resumen de su registro de `AbonosAplicados`
 * (`sobrante`, o `sobranteADevolver` en un reparto). Aquí se lee el registro VIGENTE más
 * reciente de cada préstamo: un reajuste posterior rehace el cronograma entero desde los
 * pagos reales, así que su sobrante reemplaza al anterior en vez de sumarse; y uno
 * revertido ya no cuenta.
 *
 * ── «DEVUELTO» ──────────────────────────────────────────────────────────────
 *
 * El sistema calcula y avisa, pero no mueve dinero: la devolución la hace una persona.
 * Sin una marca, la tarjeta diría para siempre que se le debe algo a quien ya se le
 * pagó. `AppSettings` `saldosAFavor.devueltos` guarda `{idVm: {registroId, valor, fecha,
 * por}}`: se marca contra el REGISTRO concreto, de modo que si después un reajuste cambia
 * la cifra (otro registro) vuelve a figurar como pendiente.
 */

const AbonoAplicado = require('../models/AbonoAplicado');
const AppSetting = require('../models/AppSetting');
const Client = require('../models/Client');

const CLAVE = 'saldosAFavor.devueltos';
const MINIMO = 1; // por debajo de un peso es redondeo, no dinero del socio

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const redondear = (n) => parseFloat(num(n).toFixed(2));
const resumenDe = (r) => { try { return JSON.parse(r.resumen || '{}') || {}; } catch { return {}; } };

async function leerDevueltos() {
    const fila = await AppSetting.findOne({ where: { key: CLAVE } });
    try { return { fila, mapa: JSON.parse((fila && fila.value) || '{}') || {} }; } catch { return { fila, mapa: {} }; }
}

/** Lo que sobró en un registro, según sea reajuste o reparto. */
const sobranteDe = (registro) => {
    const r = resumenDe(registro);
    // En un reparto `sobrante` es lo que pasa a abonarse a capital, no dinero del socio: solo lo que
    // desborda el crédito entero (`sobranteADevolver`) se le debe.
    return redondear(registro.politica === 'pago-adelantado' ? r.sobranteADevolver : r.sobrante);
};

/**
 * Los saldos a favor vigentes: `{ pendientes, devueltos, totalPendiente }`.
 * Cada uno: `{ idVm, clientId, socio, valor, registroId, fecha, politica }`.
 */
async function saldosAFavor() {
    const vigentes = await AbonoAplicado.findAll({ where: { revertidoEn: null }, order: [['id', 'ASC']] });
    // El último vigente de cada préstamo manda.
    const ultimo = new Map();
    for (const r of vigentes) ultimo.set(r.idVm, r);

    const { mapa } = await leerDevueltos();
    const candidatos = [...ultimo.values()].filter((r) => sobranteDe(r) >= MINIMO);

    const ids = [...new Set(candidatos.map((r) => r.clientId).filter(Boolean))];
    const clientes = ids.length ? await Client.findAll({ where: { id: ids }, attributes: ['id', 'name', 'surname1', 'surname2'] }) : [];
    const nombre = new Map(clientes.map((c) => [c.id, [c.name, c.surname1, c.surname2].filter(Boolean).join(' ').trim()]));

    const pendientes = []; const devueltos = [];
    for (const r of candidatos) {
        const item = {
            idVm: r.idVm, clientId: r.clientId, socio: nombre.get(r.clientId) || '—', valor: sobranteDe(r),
            registroId: r.id, fecha: r.createdAt, politica: r.politica,
        };
        const marca = mapa[r.idVm];
        if (marca && marca.registroId === r.id) devueltos.push({ ...item, devueltoEl: marca.fecha, devueltoPor: marca.por });
        else pendientes.push(item);
    }
    return { pendientes, devueltos, totalPendiente: redondear(pendientes.reduce((s, x) => s + x.valor, 0)) };
}

/** Marca como devuelto el saldo vigente de un préstamo. Devuelve `{ ok, ... }`. */
async function marcarDevuelto({ idVm, por = 'admin' }) {
    const { pendientes } = await saldosAFavor();
    const item = pendientes.find((p) => p.idVm === idVm);
    if (!item) return { ok: false, motivo: 'Ese préstamo no tiene un saldo a favor pendiente de devolver.' };
    const { fila, mapa } = await leerDevueltos();
    mapa[idVm] = { registroId: item.registroId, valor: item.valor, fecha: new Date().toISOString(), por: String(por) };
    if (fila) await fila.update({ value: JSON.stringify(mapa) });
    else await AppSetting.create({ key: CLAVE, value: JSON.stringify(mapa) });
    return { ok: true, ...item };
}

module.exports = { saldosAFavor, marcarDevuelto, CLAVE };
