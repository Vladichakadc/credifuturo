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
 *
 * ── SALDOS ANOTADOS A MANO ──────────────────────────────────────────────────
 *
 * Hay sobrepagos que el motor no puede repartir y por eso nunca llegan a un registro de
 * `AbonosAplicados`: por ejemplo, los $200 de más de SOL19, un préstamo ya cerrado por
 * refinanciación y con intereses condonados. El administrador decide dejarlos a favor del
 * socio y los anota aquí. Se guardan en `AppSettings` `saldosAFavor.manuales` como
 * `{"manual-N": {idVm, clientId, valor, motivo, fecha, por, devueltoEl?, devueltoPor?}}`.
 * No tocan ninguna cuota ni el cronograma: solo hacen que la tarjeta los muestre y se
 * puedan marcar como devueltos igual que los del motor.
 *
 * ── «DEVUELTO» = ABONO AL AHORRO DEL SOCIO ──────────────────────────────────
 *
 * El saldo a favor no se le gira al socio: se le abona a su ahorro. Marcar «Devuelto»
 * (del motor o anotado a mano) crea en la tabla de ahorros una fila con el estado
 * `ESTADO_SALDO_A_FAVOR` (services/ahorros.js), por ese valor y con la fecha del día en
 * Colombia, y deja la marca en el mismo paso (una transacción): o quedan las dos cosas o
 * ninguna. La marca guarda el Id_VM del ahorro creado.
 *
 * Contra un registro doble:
 *   · Solo se marca un saldo PENDIENTE; uno ya devuelto no se puede volver a marcar.
 *   · Las marcas se hacen de a una (`enFila`), así que dos clics seguidos no alcanzan a
 *     leer los dos el mismo saldo como pendiente.
 *   · Cada ahorro lleva en `numeroTransaccion` una referencia fija al saldo
 *     (`SAF-<préstamo>-<registro>`): si ya existe, no se crea otro.
 *   · Si un reajuste posterior del motor vuelve a dejar pendiente el mismo préstamo con
 *     otra cifra, solo se abona la DIFERENCIA con lo que ya pasó al ahorro desde el motor
 *     para ese préstamo, porque el reajuste rehace el sobrante entero desde los pagos reales.
 */

const AbonoAplicado = require('../models/AbonoAplicado');
const AppSetting = require('../models/AppSetting');
const Client = require('../models/Client');
const DisbursedLoan = require('../models/DisbursedLoan');
const Saving = require('../models/Saving');
const sequelize = require('../config/database');
const { Op } = require('sequelize');
const ahorros = require('./ahorros');
const { hoyISOFondo } = require('./fechaFondo');

const CLAVE = 'saldosAFavor.devueltos';
const CLAVE_MANUALES = 'saldosAFavor.manuales';
const PREFIJO_MANUAL = 'manual-';
const MAX_MOTIVO = 300;
const MINIMO = 1; // por debajo de un peso es redondeo, no dinero del socio
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Las marcas se hacen de a una: un proceso de Node, así que una cola en memoria basta.
let cola = Promise.resolve();
const enFila = (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r; };

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const redondear = (n) => parseFloat(num(n).toFixed(2));
const resumenDe = (r) => { try { return JSON.parse(r.resumen || '{}') || {}; } catch { return {}; } };

async function leerDevueltos() {
    const fila = await AppSetting.findOne({ where: { key: CLAVE } });
    try { return { fila, mapa: JSON.parse((fila && fila.value) || '{}') || {} }; } catch { return { fila, mapa: {} }; }
}

async function leerManuales() {
    const fila = await AppSetting.findOne({ where: { key: CLAVE_MANUALES } });
    try { return { fila, mapa: JSON.parse((fila && fila.value) || '{}') || {} }; } catch { return { fila, mapa: {} }; }
}

async function guardarManuales(fila, mapa) {
    if (fila) await fila.update({ value: JSON.stringify(mapa) });
    else await AppSetting.create({ key: CLAVE_MANUALES, value: JSON.stringify(mapa) });
}

const esManual = (registroId) => String(registroId || '').startsWith(PREFIJO_MANUAL);

/** Referencia fija del ahorro que sale de un saldo: `SAF-SOL19-manual-1` o `SAF-SOL26-R7` (motor). */
const referenciaDe = (idVm, registroId) => `SAF-${idVm}-${esManual(registroId) ? registroId : `R${registroId}`}`;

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
    const { mapa: manuales } = await leerManuales();
    const anotados = Object.entries(manuales).filter(([, m]) => m && num(m.valor) >= MINIMO);

    const ids = [...new Set([...candidatos.map((r) => r.clientId), ...anotados.map(([, m]) => m.clientId)].filter(Boolean))];
    const clientes = ids.length ? await Client.findAll({ where: { id: ids }, attributes: ['id', 'name', 'surname1', 'surname2'] }) : [];
    const nombre = new Map(clientes.map((c) => [c.id, [c.name, c.surname1, c.surname2].filter(Boolean).join(' ').trim()]));

    const pendientes = []; const devueltos = [];
    for (const r of candidatos) {
        const item = {
            idVm: r.idVm, clientId: r.clientId, socio: nombre.get(r.clientId) || '—', valor: sobranteDe(r),
            registroId: r.id, fecha: r.createdAt, politica: r.politica,
        };
        const marca = mapa[r.idVm];
        if (marca && marca.registroId === r.id) devueltos.push({ ...item, devueltoEl: marca.fecha, devueltoPor: marca.por, ahorroId: marca.ahorroId || null });
        else pendientes.push(item);
    }
    for (const [registroId, m] of anotados) {
        const item = {
            idVm: m.idVm, clientId: m.clientId, socio: nombre.get(m.clientId) || '—', valor: redondear(m.valor),
            registroId, fecha: m.fecha, politica: 'manual', motivo: m.motivo, anotadoPor: m.por,
        };
        if (m.devueltoEl) devueltos.push({ ...item, devueltoEl: m.devueltoEl, devueltoPor: m.devueltoPor, ahorroId: m.ahorroId || null });
        else pendientes.push(item);
    }
    return { pendientes, devueltos, totalPendiente: redondear(pendientes.reduce((s, x) => s + x.valor, 0)) };
}

/**
 * Anota a mano un saldo a favor que el motor no calculó. Devuelve `{ ok, ... }`.
 * Solo lo anota: no cambia cuotas, saldos ni el estado del préstamo.
 */
async function registrarManual({ idVm, valor, motivo, por = 'admin' }) {
    const id = String(idVm || '').trim().toUpperCase();
    const cifra = redondear(valor);
    const porque = String(motivo || '').trim();
    if (!id) return { ok: false, motivo: 'Falta el préstamo.' };
    if (!(cifra >= MINIMO)) return { ok: false, motivo: 'El valor debe ser de al menos $1.' };
    if (!porque) return { ok: false, motivo: 'Escribe por qué queda a favor del socio.' };
    if (porque.length > MAX_MOTIVO) return { ok: false, motivo: `El motivo admite hasta ${MAX_MOTIVO} caracteres.` };

    const prestamo = await DisbursedLoan.findOne({ where: { idVm: id } });
    if (!prestamo) return { ok: false, motivo: `No hay un préstamo ${id}.` };

    const { fila, mapa } = await leerManuales();
    // El mismo valor aún pendiente para el mismo préstamo es casi siempre un doble clic.
    const repetido = Object.values(mapa).some((m) => m && m.idVm === id && !m.devueltoEl && Math.abs(num(m.valor) - cifra) < 0.5);
    if (repetido) return { ok: false, motivo: `Ya hay un saldo a favor de ese valor pendiente en ${id}.` };

    const siguiente = 1 + Object.keys(mapa).reduce((max, k) => Math.max(max, parseInt(k.slice(PREFIJO_MANUAL.length), 10) || 0), 0);
    const registroId = `${PREFIJO_MANUAL}${siguiente}`;
    mapa[registroId] = { idVm: id, clientId: prestamo.clientId, valor: cifra, motivo: porque, fecha: new Date().toISOString(), por: String(por) };
    await guardarManuales(fila, mapa);
    return { ok: true, registroId, ...mapa[registroId] };
}

/**
 * Marca como devuelto un saldo pendiente y lo abona al ahorro del socio. Con `registroId` marca
 * ese; sin él, el del motor para ese préstamo (como antes) o, si no hay, el único anotado a mano.
 * Devuelve `{ ok, ..., ahorro: { id, externalId, valor } | null }`.
 */
function marcarDevuelto(args) {
    return enFila(() => marcarDevueltoAhora(args));
}

async function marcarDevueltoAhora({ idVm, registroId = null, por = 'admin' }) {
    const { pendientes } = await saldosAFavor();
    const delPrestamo = pendientes.filter((p) => p.idVm === idVm);
    let item;
    if (registroId !== null && registroId !== undefined && registroId !== '') {
        item = delPrestamo.find((p) => String(p.registroId) === String(registroId));
    } else {
        item = delPrestamo.find((p) => !esManual(p.registroId));
        if (!item) {
            const aMano = delPrestamo.filter((p) => esManual(p.registroId));
            if (aMano.length > 1) return { ok: false, motivo: 'Ese préstamo tiene varios saldos anotados a mano: indica cuál.' };
            item = aMano[0];
        }
    }
    if (!item) return { ok: false, motivo: 'Ese préstamo no tiene un saldo a favor pendiente de devolver.' };
    if (!item.clientId) return { ok: false, motivo: `No se sabe de qué socio es el saldo de ${idVm}.` };

    const quien = String(por);
    const referencia = referenciaDe(item.idVm, item.registroId);

    // Lo que pasa al ahorro: el saldo entero, salvo lo que ya pasó desde el motor para este
    // préstamo con un registro anterior (un reajuste rehace el sobrante entero).
    let valorAhorro = item.valor;
    if (!esManual(item.registroId)) {
        const previos = await Saving.findAll({
            where: { numeroTransaccion: { [Op.like]: `SAF-${item.idVm}-R%` } },
            attributes: ['amount', 'numeroTransaccion'], raw: true,
        });
        const yaAbonado = previos.filter((f) => f.numeroTransaccion !== referencia).reduce((t, f) => t + num(f.amount), 0);
        valorAhorro = redondear(item.valor - yaAbonado);
    }

    // El Id_VM se calcula antes de abrir la transacción (lee toda la tabla); las marcas van de a
    // una, así que nadie más lo toma entre medio.
    const { externalId } = await ahorros.proximoIdVm(ahorros.ESTADO_SALDO_A_FAVOR);

    let creado = false;
    const resultado = await sequelize.transaction(async (transaction) => {
        let ahorro = await Saving.findOne({ where: { numeroTransaccion: referencia }, transaction });
        if (!ahorro && valorAhorro >= MINIMO) {
            const hoy = hoyISOFondo();
            const [anio, mes] = hoy.split('-').map((x) => parseInt(x, 10));
            ahorro = await Saving.create({
                clientId: item.clientId,
                externalId,
                date: hoy,
                year: anio,
                month: MESES[mes - 1],
                monthInt: mes,
                mesAbonado: mes,
                anioAbonado: anio,
                type: 'Mensual',
                status: ahorros.ESTADO_SALDO_A_FAVOR,
                amount: valorAhorro,
                valorAhorrado: valorAhorro,
                penalizacion: 'NO',
                diasPenalizacion: 0,
                valorAPenalizar: 0,
                itemQuantity: 1,
                banco: 'N/A',
                numeroTransaccion: referencia,
                origen: 'Saldo a favor',
                observaciones: `Saldo a favor del préstamo ${item.idVm} pasado al ahorro del socio.`
                    + (item.motivo ? ` ${item.motivo}` : ''),
            }, { transaction });
            creado = true;
        }
        const resumenAhorro = ahorro ? { id: ahorro.id, externalId: ahorro.externalId, valor: redondear(ahorro.amount) } : null;
        const marca = { devueltoEl: new Date().toISOString(), devueltoPor: quien, ahorroId: resumenAhorro && resumenAhorro.externalId };

        if (esManual(item.registroId)) {
            const fila = await AppSetting.findOne({ where: { key: CLAVE_MANUALES }, transaction });
            let mapa = {};
            try { mapa = JSON.parse((fila && fila.value) || '{}') || {}; } catch { mapa = {}; }
            mapa[item.registroId] = { ...mapa[item.registroId], ...marca };
            if (fila) await fila.update({ value: JSON.stringify(mapa) }, { transaction });
            else await AppSetting.create({ key: CLAVE_MANUALES, value: JSON.stringify(mapa) }, { transaction });
        } else {
            const fila = await AppSetting.findOne({ where: { key: CLAVE }, transaction });
            let mapa = {};
            try { mapa = JSON.parse((fila && fila.value) || '{}') || {}; } catch { mapa = {}; }
            mapa[idVm] = { registroId: item.registroId, valor: item.valor, fecha: marca.devueltoEl, por: quien, ahorroId: marca.ahorroId };
            if (fila) await fila.update({ value: JSON.stringify(mapa) }, { transaction });
            else await AppSetting.create({ key: CLAVE, value: JSON.stringify(mapa) }, { transaction });
        }
        return resumenAhorro;
    });

    // El mismo aviso que recibe el socio por cualquier ahorro registrado. Si falla, el ahorro ya
    // quedó: no se deshace por un aviso.
    if (creado && resultado) {
        try {
            const { createNotification } = require('./NotificationService');
            await createNotification({
                clientId: item.clientId,
                type: 'saving_registered',
                title: 'Se registró un nuevo ahorro',
                message: `Se registró un ahorro de $${Math.round(resultado.valor).toLocaleString('es-CO')} a tu cuenta: el saldo a favor de tu préstamo ${item.idVm}.`,
                link: '/dashboard/cuenta',
            });
        } catch (err) {
            console.error('No se pudo avisar al socio del saldo a favor pasado al ahorro:', err.message);
        }
    }

    return { ok: true, ...item, ahorro: resultado };
}

module.exports = { saldosAFavor, marcarDevuelto, registrarManual, CLAVE, CLAVE_MANUALES };
