import { valorMoraAhorro, moraDescontadaHasta, moraPorCobrar, numeroDeDia } from './moraAhorro.js';
// Reglas de negocio para el registro de un ahorro mensual/aporte inicial.
// Debe coincidir con la lógica de penalización del backend (server/routes/admin.js) —
// si cambia una, cambia la otra, o el admin verá en pantalla un valor distinto
// al que finalmente se guarda.

export const MONTH_NAMES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const MONTH_NAME_TO_INDEX = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12
};


export const getMonthIndex = (year, month) => year * 12 + (month - 1);

const getBaseDate = (y, m, d) => {
    const date = new Date(y, m - 1, d);
    date.setHours(0, 0, 0, 0);
    return date;
};

// Exención de penalización para socios nuevos: el mes de ingreso (Aporte Inicial)
// y el mes inmediatamente siguiente (primer Mensual) nunca generan penalización,
// sin importar el día de pago.
export const isExentoPenalizacionNuevoSocio = (fechaIngreso, mesAbonado, anioAbonado) => {
    if (!fechaIngreso) return false;
    const [entryYearStr, entryMonthStr] = String(fechaIngreso).split('-');
    const entryYear = parseInt(entryYearStr);
    const entryMonth = parseInt(entryMonthStr);
    if (isNaN(entryYear) || isNaN(entryMonth)) return false;
    const diff = getMonthIndex(anioAbonado, mesAbonado) - getMonthIndex(entryYear, entryMonth);
    return diff >= 0 && diff <= 1;
};

/**
 * El año de la CUOTA de una fila: el período acreditado (`anioAbonado`), con `year` de respaldo
 * para filas viejas que no lo traen. No es el año de la fecha de pago: un socio puede pagar en
 * diciembre de 2026 la cuota de enero de 2027. Debe coincidir con el filtro del servidor
 * (`server/routes/admin.js`, pago adicional en POST/PUT /savings).
 */
export const anioDeLaCuota = (s) => {
    const n = parseInt(s?.anioAbonado, 10) || parseInt(s?.year, 10);
    return Number.isFinite(n) ? n : null;
};

/**
 * El año de la cuota que el formulario escribe: entero entre 2000 y 2100, o null si lo escrito
 * no sirve. Mismo rango que valida el servidor.
 */
export const anioCuotaValido = (valor) => {
    const texto = String(valor ?? '').trim();
    if (!/^\d{4}$/.test(texto)) return null;
    const n = parseInt(texto, 10);
    return n >= 2000 && n <= 2100 ? n : null;
};

// ¿Lo consignó el socio? Mismo criterio que ES_ABONO_DEL_SOCIO del servidor. Antes la línea «Descuento Total Anual
// Penalizacion» de diciembre contaba como el ahorro de diciembre: la pantalla decía «sin penalización» y el servidor
// guardaba la mora.
const esAbonoDelSocio = (s) => {
    const t = sinTildes(s.status);
    if (['devoluc', 'distribuc', 'descuent', 'penaliz'].some(x => t.includes(x)) || esAbonoSaldoAFavor(s.status)) return false;
    return s.amount === undefined || s.amount === null || Number(s.amount) > 0;
};

// Si el socio ya tiene un ahorro Mensual registrado para el mismo mes/año de la CUOTA,
// cualquier pago adicional ese mes no genera penalización (la cuota ya está cubierta).
// Se compara el período acreditado, no el año de la fecha de pago.
const detectarPagoAdicional = ({ savings, clientId, anio, month, isEditing, externalId }) => {
    if (isEditing || !clientId) return null;
    const mesTexto = (month || '').trim().toLowerCase();
    const existente = savings.find(s =>
        String(s.clientId) === String(clientId) &&
        anioDeLaCuota(s) === anio &&
        (s.month || '').trim().toLowerCase() === mesTexto &&
        s.type !== 'Aporte Inicial' &&
        esAbonoDelSocio(s) && // ni un movimiento del fondo ni un saldo a favor son su ahorro del mes
        String(s.externalId) !== String(externalId)
    );
    return existente ? { existingId: existente.externalId } : null;
};

// Si el socio no tiene NINGÚN ahorro Mensual en el año, busca los meses adeudados
// (excluyendo el mes de ingreso y su mes de gracia) y calcula la penalización
// acumulada desde el primer mes vencido.
const detectarMesesAdeudados = ({ savings, clientId, anio, mes, isEditing, externalId, fechaIngreso, paymentDate }) => {
    if (isEditing || !clientId) return null;

    const yaTieneAhorroEsteAnio = savings.some(s =>
        String(s.clientId) === String(clientId) &&
        anioDeLaCuota(s) === anio &&
        s.type !== 'Aporte Inicial' &&
        esAbonoDelSocio(s) &&
        String(s.externalId) !== String(externalId)
    );
    if (yaTieneAhorroEsteAnio) return null;

    let entryMonthIndex = null;
    if (fechaIngreso) {
        const [eYearStr, eMonthStr] = String(fechaIngreso).split('-');
        const eYear = parseInt(eYearStr);
        const eMonth = parseInt(eMonthStr);
        if (!isNaN(eYear) && !isNaN(eMonth)) entryMonthIndex = getMonthIndex(eYear, eMonth);
    }

    const missed = [];
    for (let m = 1; m <= mes; m++) {
        if (entryMonthIndex !== null && getMonthIndex(anio, m) <= entryMonthIndex + 1) continue;
        if (paymentDate > getBaseDate(anio, m, 10)) missed.push(m);
    }
    if (missed.length === 0) return null;

    const startPenaltyDate = getBaseDate(anio, missed[0], 10);
    const days = Math.max(0, Math.floor((paymentDate - startPenaltyDate) / (1000 * 60 * 60 * 24)));

    return {
        months: missed.map(m => MONTH_NAMES[m - 1]).join(', '),
        days,
        penalty: valorMoraAhorro(days, paymentDate)
    };
};

/**
 * Calcula penalización y valor neto para el formulario de ahorro en curso,
 * replicando la lógica del backend para que el admin vea en pantalla el mismo
 * resultado que se va a guardar.
 *
 * @returns {{
 *   anioFecha: number|undefined, anioCuota: number, mesAbonado: number,
 *   penalizacion: 'SI'|'NO', diasPenalizacion: number,
 *   valorAPenalizar: number, valorAhorrado: number,
 *   pagoAdicionalInfo: {existingId: string}|null,
 *   moraDescontadaInfo: {dias: number, hasta: string}|null — días de atraso ya cobrados de las utilidades
 *   dormantInfo: {months: string, penalty: number}|null
 * }}
 */
export const calcularAhorro = ({ date, month, anioAbonado, amount, clientId, isEditing, externalId, fechaIngresoCliente, savings }) => {
    const [yearStr, monthStr, dayStr] = (date || '').split('-');
    const dia = parseInt(dayStr);
    const anio = parseInt(yearStr);
    const mes = parseInt(monthStr);
    const paymentDate = getBaseDate(anio, mes, dia);

    const mesAbonadoCalc = MONTH_NAME_TO_INDEX[(month || '').toLowerCase().trim()] || mes;
    const anioAbonadoUser = parseInt(anioAbonado) || anio;
    const monto = parseFloat(amount) || 0;

    const isPagoAdelantado = (anioAbonadoUser > anio) || (anioAbonadoUser === anio && mesAbonadoCalc > mes);
    const isPagoAtrasado = (anioAbonadoUser < anio) || (anioAbonadoUser === anio && mesAbonadoCalc < mes);
    const isNuevoSocioExento = isExentoPenalizacionNuevoSocio(fechaIngresoCliente, mesAbonadoCalc, anioAbonadoUser);
    const pagoAdicionalInfo = detectarPagoAdicional({ savings, clientId, anio: anioAbonadoUser, month, isEditing, externalId });

    let penalizacion = 'NO';
    let diasPenalizacion = 0;
    let valorAPenalizar = 0;
    let moraDescontadaInfo = null;

    if (!pagoAdicionalInfo && !isNuevoSocioExento) {
        if (isPagoAtrasado) {
            // getBaseDate ya recibe el mes de 1 a 12: restarle 1 contaba la mora desde un mes antes.
            diasPenalizacion = Math.max(0, numeroDeDia(paymentDate) - numeroDeDia(getBaseDate(anioAbonadoUser, mesAbonadoCalc, 10)));
        } else if (dia > 10 && !isPagoAdelantado) {
            diasPenalizacion = dia - 10;
        }
        // Lo que ya se le descontó de las utilidades por ese atraso no se cobra otra vez.
        const descontadaHasta = moraDescontadaHasta(savings, { clientId, anio: anioAbonadoUser });
        const mora = moraPorCobrar({ dias: diasPenalizacion, fechaPago: paymentDate, descontadaHasta });
        if (mora.diasYaCobrados > 0) moraDescontadaInfo = { dias: mora.diasYaCobrados, hasta: descontadaHasta };
        diasPenalizacion = mora.dias;
        valorAPenalizar = mora.valor;
        penalizacion = mora.dias > 0 ? 'SI' : 'NO';
    }

    let dormantInfo = null;
    if (!pagoAdicionalInfo) {
        const missedInfo = detectarMesesAdeudados({ savings, clientId, anio, mes, isEditing, externalId, fechaIngreso: fechaIngresoCliente, paymentDate });
        if (missedInfo) {
            if (missedInfo.penalty > valorAPenalizar) {
                valorAPenalizar = missedInfo.penalty;
                diasPenalizacion = missedInfo.days;
                penalizacion = 'SI';
            }
            dormantInfo = { months: missedInfo.months, penalty: valorAPenalizar };
        }
    }

    return {
        // El año de la FECHA de pago, solo para avisos. El año de la cuota lo escribe el
        // administrador (el formulario ya no lo saca de la fecha).
        anioFecha: isNaN(anio) ? undefined : anio,
        anioCuota: anioAbonadoUser,
        mesAbonado: mesAbonadoCalc,
        penalizacion,
        diasPenalizacion,
        valorAPenalizar,
        valorAhorrado: monto - valorAPenalizar,
        pagoAdicionalInfo,
        moraDescontadaInfo,
        dormantInfo
    };
};

// Siguiente ID secuencial disponible con un prefijo dado, a partir del mayor
// existente en `list` (ej. autoIncrementId(savings, { prefix: 'AM', start: 339 })
// → "AM339", "AM340"...; autoIncrementId(savings, { prefix: 'AI', start: 1, pad: 3 })
// → "AI001", "AI002"...). Usado tanto por el formulario de Ahorros como por el
// de Aportes Iniciales — mismo concepto, prefijo/formato distintos.
export const autoIncrementId = (list, { prefix, start = 1, pad = 0 }) => {
    const pattern = new RegExp(`^${prefix}(\\d+)$`);
    const numbers = (list || [])
        .map(item => item.externalId)
        .filter(id => id && pattern.test(id))
        .map(id => parseInt(id.match(pattern)[1], 10))
        .filter(n => !isNaN(n));
    const next = numbers.length === 0 ? start : Math.max(...numbers) + 1;
    return `${prefix}${String(next).padStart(pad, '0')}`;
};

// ——— Descuento de «Distribución de intereses ahorros mensuales» ———

const sinTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * El estado que DESCUENTA del ahorro del socio al registrarlo: la devolución de sus AHORROS.
 * No es lo mismo que «Devolucion Total Intereses Ahorros Mensuales» ni que «Distribucion
 * Intereses Ahorros Mensuales», que llevan además los intereses (las ganancias del socio); por
 * eso tiene nombre propio. Debe coincidir con `esDevolucionAhorrosAnuales` de
 * server/services/ahorros.js: cámbialas juntas (server/tests/ahorros.test.js comprueba que dan
 * lo mismo).
 */
/**
 * El estado con el que entra al ahorro un saldo a favor de un préstamo marcado como devuelto.
 * Suma al ahorro, pero no cuenta como el ahorro del mes del socio. Debe coincidir con
 * `esAbonoSaldoAFavor` de server/services/ahorros.js: cámbialas juntas.
 */
export const ESTADO_SALDO_A_FAVOR = 'Abono Saldo a Favor';
export function esAbonoSaldoAFavor(status) {
    return sinTildes(status).replace(/\s+/g, ' ').includes('saldo a favor');
}

export const ESTADO_DEVOLUCION_ANUAL = 'Devolución Ahorros Anuales';
export const esDevolucionAhorrosAnuales = (status) => {
    const t = sinTildes(status).replace(/\s+/g, ' ');
    return t.includes('devoluc') && t.includes('ahorros anuales');
};

/**
 * Estados que el formulario ofrece aunque todavía no exista ninguna fila con ellos. La lista
 * desplegable se arma con los estados que ya hay en los datos, así que un estado nuevo no
 * aparecería hasta que alguien lo guardara — y no se podría guardar sin que apareciera.
 */
export const ESTADOS_DE_CONCEPTO = [ESTADO_DEVOLUCION_ANUAL];

/**
 * Lo que el formulario muestra al descontar: ahorro actual − valor = ahorro final.
 * `saldoActual` es el ahorro REAL que calcula el servidor (aporte inicial incluido); null si
 * todavía no se ha podido leer. Se redondea a centavos para que 10.000,10 − 5.000,05 no
 * arrastre errores de coma flotante.
 */
export const calcularDescuento = (saldoActual, valor) => {
    const centavos = (n) => Math.round(n * 100) / 100;
    const v = parseFloat(valor);
    const descuento = Number.isFinite(v) && v > 0 ? centavos(v) : 0;
    if (saldoActual === null || saldoActual === undefined || !Number.isFinite(Number(saldoActual))) {
        return { saldo: null, descuento, saldoFinal: null, excede: false };
    }
    const saldo = centavos(Number(saldoActual));
    return { saldo, descuento, saldoFinal: centavos(saldo - descuento), excede: descuento > saldo + 0.005 };
};
