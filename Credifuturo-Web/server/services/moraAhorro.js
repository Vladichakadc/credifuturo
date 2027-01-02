/**
 * Valor de la mora del ahorro mensual: cuánto se cobra por los días de atraso.
 *
 * El Tercer informe 2026 aprobó subir la penalización de $1.000 a $1.500 por día
 * (votación: $1.500 con 10 votos, $2.000 con 6). El cambio rige solo hacia
 * adelante: cada día de atraso se cobra con la tarifa vigente ESE día. Vladi fijó
 * el 12 de diciembre de 2026 que el cambio aplica «desde el 1 de enero del 2027»:
 * la mora de enero de 2027 (que corre desde el día 11, como siempre) se cobra
 * entera a $1.500, y un ahorro de 2026 que siga sin pagar paga a $1.000 los días
 * hasta el 31 de diciembre de 2026 y a $1.500 los de 2027.
 *
 * Los días de atraso son los últimos `dias` días que terminan en la fecha de pago
 * (el día de pago cuenta, como siempre: pagar el 11 es 1 día). Así no hace falta
 * saber desde dónde se contaron, y cada cálculo que ya existía conserva su conteo.
 *
 * El cliente tiene la misma regla en client/src/utils/moraAhorro.js;
 * tests/moraAhorro.test.js comprueba que los dos lados dan lo mismo.
 */
const MORA_DIARIA_ANTERIOR = 1000;
const MORA_DIARIA = 1500;
const VIGENCIA_MORA_1500 = '2027-01-01';

const MS_DIA = 24 * 60 * 60 * 1000;

// Número de día del calendario, sin zona horaria. Un Date se lee por sus
// componentes locales (así los construyen los cálculos de mora); un texto
// 'YYYY-MM-DD' se lee tal cual.
const numeroDeDia = (fecha) => {
    if (fecha instanceof Date) {
        return Math.floor(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / MS_DIA);
    }
    const [y, m, d] = String(fecha || '').slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return NaN;
    return Math.floor(Date.UTC(y, m - 1, d) / MS_DIA);
};

/**
 * @param {number} dias días de atraso
 * @param {Date|string} fechaPago último día de atraso (la fecha del pago)
 * @returns {number} pesos a cobrar
 */
const valorMoraAhorro = (dias, fechaPago) => {
    const n = Math.max(0, Math.floor(Number(dias) || 0));
    if (n === 0) return 0;
    const fin = numeroDeDia(fechaPago);
    if (Number.isNaN(fin)) return n * MORA_DIARIA;
    // Días del tramo [fin-n+1, fin] que caen en la vigencia nueva.
    const nuevos = Math.min(n, Math.max(0, fin - numeroDeDia(VIGENCIA_MORA_1500) + 1));
    return nuevos * MORA_DIARIA + (n - nuevos) * MORA_DIARIA_ANTERIOR;
};

/** Origen de la línea con la que el reparto descuenta de las utilidades la mora de un socio. */
const ORIGEN_MORA_DESCONTADA = 'PenalizacionReparto';

/**
 * Hasta qué día ya se le cobró la mora al socio en las utilidades de ese año (caso AM583, 2 ene 2027).
 *
 * El 30 de diciembre se le descontaron $20.000 de sus ganancias por 20 días de atraso de diciembre. Al pagar la
 * cuota el 2 de enero se le volvían a cobrar esos 20 días. La línea del descuento cubre todos los días hasta su
 * fecha, aunque el valor se haya limitado a la utilidad del socio (ese saldo no se arrastra).
 *
 * @param {Array<object>} filas ahorros del socio (o de todos)
 * @param {{clientId:any, anio:number}} p socio y año de la CUOTA que se paga
 * @returns {string|null} 'YYYY-MM-DD' del último descuento, o null si no hubo
 */
const moraDescontadaHasta = (filas, { clientId, anio }) => {
    let ultima = null;
    for (const f of filas || []) {
        if (String(f.origen || '') !== ORIGEN_MORA_DESCONTADA || String(f.clientId) !== String(clientId)) continue;
        if (Number(f.anioAbonado || f.year) !== Number(anio) || !f.date) continue;
        const dia = String(f.date).slice(0, 10);
        if (!ultima || dia > ultima) ultima = dia;
    }
    return ultima;
};

/**
 * La mora que falta por cobrar: los días de atraso menos los ya descontados de las utilidades.
 * @param {{dias:number, fechaPago:Date|string, descontadaHasta?:string|null}} p
 * @returns {{dias:number, valor:number, diasYaCobrados:number}}
 */
const moraPorCobrar = ({ dias, fechaPago, descontadaHasta = null }) => {
    const total = Math.max(0, Math.floor(Number(dias) || 0));
    const desdeDescuento = descontadaHasta ? numeroDeDia(fechaPago) - numeroDeDia(descontadaHasta) : NaN;
    const faltan = Number.isNaN(desdeDescuento) ? total : Math.min(total, Math.max(0, desdeDescuento));
    return { dias: faltan, valor: valorMoraAhorro(faltan, fechaPago), diasYaCobrados: total - faltan };
};

module.exports = { moraDescontadaHasta, moraPorCobrar, ORIGEN_MORA_DESCONTADA, valorMoraAhorro, numeroDeDia, MORA_DIARIA, MORA_DIARIA_ANTERIOR, VIGENCIA_MORA_1500 };
