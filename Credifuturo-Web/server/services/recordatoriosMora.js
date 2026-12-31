/**
 * Recordatorios de pago: avisar al socio ANTES de que empiece a correr la mora.
 *
 * Contexto (Vladi, 31 dic 2026): desde el 1 de enero de 2027 la mora cuesta $1.500 por día, tanto en el
 * ahorro mensual (corre desde el día 11) como en las cuotas de préstamo (desde el día siguiente a su fecha máxima).
 * Un cobro así de visible sin aviso previo genera reclamos desde el primer mes; el aviso lo evita.
 *
 * Tres momentos por obligación, cada uno UNA sola vez:
 *   · previo — de 5 a 1 días antes del vencimiento (se manda el primer día que la cuenta cae en esa ventana);
 *   · ultimo — el día del vencimiento: pagando hoy no hay recargo;
 *   · mora   — del 1.º al 3.er día de atraso: dice cuánto lleva acumulado. Pasado el 3.er día ya no se insiste: el socio
 *              está en mora y lo ve en su panel; repetirle cada día es ruido.
 *
 * El núcleo es puro (sin base ni reloj) para poder probarlo; `recordar()` lo alimenta con la base y manda la campana
 * y, en «previo» y «mora», el correo. Idempotente: lo ya avisado queda anotado en AppSettings (`recordatorios.enviados`),
 * así que correrlo varias veces al día —o al arrancar— no repite nada. Se anota ANTES de enviar: un recordatorio que se
 * pierde es mejor que uno duplicado.
 *
 * El importe de la mora sale de las MISMAS funciones que la cobran (`valorMoraAhorro`, `recargoCuota`): lo que el aviso
 * promete es lo que luego se cobra.
 */
const { valorMoraAhorro, numeroDeDia, VIGENCIA_MORA_1500 } = require('./moraAhorro');
const { esConcepto } = require('./moraAhorroSocios');
const { RECARGO_DIARIO_PRESTAMO, recargoCuota } = require('./moraPrestamo');

const DIA_LIMITE_AHORRO = 10;
const DIAS_AVISO_PREVIO = 5;
const DIAS_AVISO_MORA = 3;
const CLAVE_ENVIADOS = 'recordatorios.enviados';
const DIAS_DE_MEMORIA = 120;
const TIPO_NOTIFICACION = 'recordatorio_pago';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const pesos = (n) => `$${String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaLarga = (iso) => {
    const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    return `${d} de ${MESES[m - 1]} de ${y}`;
};

/** En qué momento está una obligación que vence dentro de `diasParaVencer` días (negativo = ya venció). */
function etapaDeAviso(diasParaVencer) {
    if (!Number.isFinite(diasParaVencer)) return null;
    if (diasParaVencer >= 1 && diasParaVencer <= DIAS_AVISO_PREVIO) return 'previo';
    if (diasParaVencer === 0) return 'ultimo';
    if (diasParaVencer <= -1 && diasParaVencer >= -DIAS_AVISO_MORA) return 'mora';
    return null;
}

const sumarDias = (iso, n) => {
    const [y, m, d] = iso.split('-').map(Number);
    const f = new Date(Date.UTC(y, m - 1, d + n));
    return f.toISOString().slice(0, 10);
};

/**
 * Ahorros mensuales por avisar hoy.
 * @param {{clientes:Array, ahorros:Array, hoyISO:string}} p
 *   clientes: {id, createdAt?}; ahorros: {clientId, mesAbonado, anioAbonado?, year?, status?, amount?}
 */
function avisosDeAhorro({ clientes, ahorros, hoyISO }) {
    const [anio, mes] = hoyISO.split('-').map(Number);
    const vence = `${anio}-${String(mes).padStart(2, '0')}-${String(DIA_LIMITE_AHORRO).padStart(2, '0')}`;
    const dias = numeroDeDia(vence) - numeroDeDia(hoyISO);
    const etapa = etapaDeAviso(dias);
    if (!etapa) return [];

    const cubiertos = new Set();
    for (const s of ahorros) {
        const anioCuota = Number(s.anioAbonado || s.year);
        if (anioCuota === anio && Number(s.mesAbonado) === mes && !esConcepto(s.status, s.amount)) cubiertos.add(s.clientId);
    }

    const avisos = [];
    for (const c of clientes) {
        if (cubiertos.has(c.id)) continue;
        // Mismo mes de gracia que la mora del panel: quien ingresó este año se evalúa desde el mes siguiente al de su registro.
        if (c.createdAt) {
            const reg = new Date(c.createdAt);
            if (reg.getFullYear() === anio && mes < reg.getMonth() + 2) continue;
        }
        avisos.push({ clientId: c.id, tipo: 'ahorro', clave: `ahorro:${anio}-${String(mes).padStart(2, '0')}`, etapa, dias, vence, mes, anio });
    }
    return avisos;
}

/**
 * Cuotas de préstamo por avisar hoy. `cuotas` ya viene filtrada a las sin pagar de préstamos vivos, con su fecha máxima
 * ya corregida (`vence`, 'YYYY-MM-DD'): {id, clientId, idVm, numero, vence, valor}.
 */
function avisosDeCuotas({ cuotas, hoyISO }) {
    const avisos = [];
    for (const q of cuotas) {
        if (!q.vence) continue;
        const dias = numeroDeDia(q.vence) - numeroDeDia(hoyISO);
        const etapa = etapaDeAviso(dias);
        if (!etapa) continue;
        avisos.push({ clientId: q.clientId, tipo: 'cuota', clave: `cuota:${q.idVm}:${q.numero}`, etapa, dias, vence: q.vence, idVm: q.idVm, numero: q.numero, valor: q.valor });
    }
    return avisos;
}

/** Título, texto y enlace de un aviso. */
function mensajeDeAviso(a, hoyISO) {
    if (a.tipo === 'ahorro') {
        const mesTxt = MESES[a.mes - 1];
        const primerDiaMora = sumarDias(a.vence, 1);
        const tarifa = valorMoraAhorro(1, primerDiaMora);
        const link = '/dashboard';
        if (a.etapa === 'previo') {
            return { link, title: `Tu ahorro de ${mesTxt} vence en ${plural(a.dias, 'día', 'días')}`,
                message: `Tienes hasta el ${fechaLarga(a.vence)} para consignar tu ahorro mensual sin recargo. Desde el día siguiente, cada día de atraso cuesta ${pesos(tarifa)}.` };
        }
        if (a.etapa === 'ultimo') {
            return { link, title: `Hoy es el último día para tu ahorro de ${mesTxt}`,
                message: `Si lo consignas hoy no pagas recargo. Mañana empieza a correr ${pesos(tarifa)} por cada día de atraso.` };
        }
        const atraso = -a.dias;
        return { link, title: `Tu ahorro de ${mesTxt} está atrasado`,
            message: `Lleva ${plural(atraso, 'día', 'días')} de atraso: ${pesos(valorMoraAhorro(atraso, hoyISO))} acumulados, y suma ${pesos(tarifa)} más por cada día hasta que lo consignes.` };
    }
    const nombre = `cuota ${a.numero} del préstamo ${a.idVm}`;
    const link = '/dashboard/mis-creditos?tab=cuotas';
    const importe = a.valor ? ` Valor: ${pesos(a.valor)}.` : '';
    const cobraMora = numeroDeDia(sumarDias(a.vence, 1)) >= numeroDeDia(require('./moraPrestamo').VIGENCIA_MORA_PRESTAMO || VIGENCIA_MORA_1500);
    if (a.etapa === 'previo') {
        return { link, title: `Tu ${nombre} vence en ${plural(a.dias, 'día', 'días')}`,
            message: `Vence el ${fechaLarga(a.vence)}.${importe}${cobraMora ? ` Desde el día siguiente, cada día de atraso cuesta ${pesos(RECARGO_DIARIO_PRESTAMO)}.` : ''}` };
    }
    if (a.etapa === 'ultimo') {
        return { link, title: `Hoy vence tu ${nombre}`,
            message: `Si pagas hoy no hay recargo.${importe}${cobraMora ? ` Mañana empieza a correr ${pesos(RECARGO_DIARIO_PRESTAMO)} por día.` : ''}` };
    }
    const atraso = -a.dias;
    const recargo = recargoCuota(a.vence, hoyISO).valor;
    return { link, title: `Tu ${nombre} está atrasada`,
        message: `Lleva ${plural(atraso, 'día', 'días')} de atraso.${importe}${recargo > 0 ? ` El recargo acumulado es ${pesos(recargo)} y suma ${pesos(RECARGO_DIARIO_PRESTAMO)} más por día.` : ''}` };
}

const claveDeEnvio = (a) => `${a.clientId}|${a.clave}|${a.etapa}`;

/** Quita de la memoria lo anotado hace más de `DIAS_DE_MEMORIA` días: el mapa no puede crecer para siempre. */
function podarEnviados(mapa, hoyISO) {
    const limite = numeroDeDia(hoyISO) - DIAS_DE_MEMORIA;
    const salida = {};
    for (const [k, fecha] of Object.entries(mapa || {})) if (numeroDeDia(fecha) >= limite) salida[k] = fecha;
    return salida;
}

let enCurso = false;

/** Una pasada: calcula los avisos de hoy, descarta los ya enviados y manda el resto. Nunca lanza. */
async function recordar({ hoyISO } = {}) {
    if (enCurso) return { omitido: true };
    enCurso = true;
    try {
        const { hoyISOFondo } = require('./fechaFondo');
        const hoy = hoyISO || hoyISOFondo();
        const [anio] = hoy.split('-').map(Number);
        const { Op } = require('sequelize');
        const Client = require('../models/Client');
        const Saving = require('../models/Saving');
        const LoanPayment = require('../models/LoanPayment');
        const DisbursedLoan = require('../models/DisbursedLoan');
        const AppSetting = require('../models/AppSetting');
        const { createNotification } = require('./NotificationService');
        const { sendRecordatorioPago, tieneCorreoReal } = require('./EmailService');
        const { correoConfigurado } = require('./correo');

        const clientes = await Client.findAll({ where: { estatus: 'Activo', role: { [Op.in]: ['user', 'admin'] } }, attributes: ['id', 'name', 'surname1', 'email', 'createdAt'] });
        const porId = new Map(clientes.map(c => [c.id, c]));

        let avisos = [];
        const ahorros = await Saving.findAll({
            where: { type: { [Op.ne]: 'Aporte Inicial' }, [Op.or]: [{ anioAbonado: anio }, { year: anio }] },
            attributes: ['clientId', 'mesAbonado', 'anioAbonado', 'year', 'status', 'amount'], raw: true,
        });
        avisos = avisos.concat(avisosDeAhorro({ clientes: clientes.map(c => c.toJSON()), ahorros, hoyISO: hoy }));

        const vivos = await DisbursedLoan.findAll({ where: { estado: { [Op.in]: ['Vigente', 'Activo', 'Desembolsado'] } }, attributes: ['idVm'], raw: true });
        if (vivos.length) {
            const { safeParseDateAdmin } = require('../routes/admin');
            const filas = await LoanPayment.findAll({
                where: { idVm: { [Op.in]: vivos.map(v => v.idVm) }, estado: { [Op.notIn]: ['Pago'] } },
                attributes: ['id', 'clientId', 'idVm', 'itemQuantity', 'fechaPagoMax', 'mesPago', 'valorCuotaVariable', 'esPrepago'], raw: true,
            });
            const cuotas = [];
            for (const f of filas) {
                if (f.esPrepago) continue;
                const d = safeParseDateAdmin(f.fechaPagoMax, f.mesPago);
                if (!d || isNaN(d)) continue;
                const vence = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                cuotas.push({ id: f.id, clientId: f.clientId, idVm: f.idVm, numero: f.itemQuantity, vence, valor: Number(f.valorCuotaVariable) || 0 });
            }
            avisos = avisos.concat(avisosDeCuotas({ cuotas, hoyISO: hoy }));
        }
        avisos = avisos.filter(a => porId.has(a.clientId));

        const fila = await AppSetting.findOne({ where: { key: CLAVE_ENVIADOS } });
        let enviados = {};
        try { enviados = fila?.value ? JSON.parse(fila.value) : {}; } catch { enviados = {}; }
        const nuevos = avisos.filter(a => !enviados[claveDeEnvio(a)]);
        if (!nuevos.length) return { avisos: avisos.length, enviados: 0 };

        // Se anota ANTES de enviar: si algo falla a medias, un aviso perdido es mejor que uno repetido.
        enviados = podarEnviados(enviados, hoy);
        for (const a of nuevos) enviados[claveDeEnvio(a)] = hoy;
        const valor = JSON.stringify(enviados);
        if (fila) await fila.update({ value: valor }); else await AppSetting.create({ key: CLAVE_ENVIADOS, value: valor });

        let correos = 0;
        for (const a of nuevos) {
            const { title, message, link } = mensajeDeAviso(a, hoy);
            await createNotification({ clientId: a.clientId, type: TIPO_NOTIFICACION, title, message, link });
            if ((a.etapa === 'previo' || a.etapa === 'mora') && correoConfigurado()) {
                const socio = porId.get(a.clientId);
                if (tieneCorreoReal(socio.email)) {
                    try { await sendRecordatorioPago(socio, { title, message }); correos++; }
                    catch (e) { console.warn(`[RECORDATORIOS] Correo a ${socio.id} no enviado: ${e.message}`); }
                }
            }
        }
        console.log(`[RECORDATORIOS] ${nuevos.length} aviso(s) nuevos (${correos} por correo) de ${avisos.length} que tocan hoy.`);
        return { avisos: avisos.length, enviados: nuevos.length, correos };
    } catch (err) {
        console.error('[RECORDATORIOS] Error:', err.message);
        return { error: err.message };
    } finally {
        enCurso = false;
    }
}

module.exports = {
    DIA_LIMITE_AHORRO, DIAS_AVISO_PREVIO, DIAS_AVISO_MORA, CLAVE_ENVIADOS, TIPO_NOTIFICACION,
    etapaDeAviso, avisosDeAhorro, avisosDeCuotas, mensajeDeAviso, claveDeEnvio, podarEnviados, recordar,
};
