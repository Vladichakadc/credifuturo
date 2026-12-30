/**
 * La mora del ahorro mensual de cada socio: qué meses debe y cuánta penalización lleva.
 *
 * Es el cálculo que vivía dentro de GET /dashboard-stats («Cartera mora»). Se sacó a un servicio para que el
 * Reparto de Utilidades use LA MISMA definición: cuánto se le descuenta a un socio de sus utilidades tiene que ser
 * exactamente lo que el panel dice que debe, no una segunda cuenta. Puro: no toca la base; quien llama carga los
 * socios y los ahorros del año.
 *
 * Reglas (sin cambios respecto a la versión del panel, salvo las dos marcadas):
 *   · Un mes está cubierto si el socio tiene un ahorro mensual abonado a ese mes. Los socios que ingresaron en el
 *     año empiezan a evaluarse un mes después (mes de gracia).
 *   · La penalización corre desde el día 10 del PRIMER mes sin ahorro hasta hoy (el día 11 cuenta 1 día) y se
 *     congela en el primer ahorro posterior a ese día 10.
 *   · (NUEVO) Una fila de CONCEPTO (distribución, devolución, descuento, penalización o importe negativo) NO cubre un
 *     mes: no es el ahorro mensual del socio. Antes, la línea del reparto —que se fecha en diciembre— le «cubría» el
 *     mes de diciembre y la mora desaparecía sin que el socio pagara.
 *   · (NUEVO) El «Descuento Total Anual Penalizacion» SÍ salda la mora: es la forma en que el fondo cobra la
 *     penalización (se descuenta de las utilidades). Se trata como un pago de penalidad, igual que una fila con
 *     `valorAPenalizar`. La cuota de ahorro atrasada sigue sin pagar, pero la penalización de los meses vencidos
 *     a esa fecha ya está cobrada y no se vuelve a contar.
 */
const { valorMoraAhorro } = require('./moraAhorro');
const { normalizarEstado } = require('./ahorros');

const ESTADO_DESCUENTO_PENALIZACION = 'Descuento Total Anual Penalizacion';

const esDescuentoPenalizacion = (status) => normalizarEstado(status).includes('descuento total anual penalizacion');

// Mismo criterio que `esMovimientoDeConcepto` de routes/admin.js.
const esConcepto = (status, monto) => {
    const t = normalizarEstado(status);
    if (t.includes('devolucion') || t.includes('distribucion') || t.includes('descuento') || t.includes('penaliz')) return true;
    return Number(monto) < 0;
};

/**
 * @param {object} p
 * @param {Array<{id:number,name:string,surname1?:string,cedula?:string,createdAt?:any}>} p.clientes socios a evaluar
 * @param {Array<{clientId:number,mesAbonado?:number,date?:string,valorAPenalizar?:any,status?:string,amount?:any}>} p.ahorros ahorros del año
 * @param {number} p.anio año en curso
 * @param {number} p.mes mes en curso (1-12)
 * @param {Date} p.ahora el instante (se lee con componentes locales, como siempre)
 * @param {string} p.hoyISO hoy en hora del fondo, YYYY-MM-DD
 * @returns {{carteraMora:number, sociosMora:number, detalleMora:Array}}
 */
function calcularMoraAhorros({ clientes, ahorros, anio, mes, ahora, hoyISO }) {
    const now = ahora;
    const currentYear = anio;
    const currentMonth = mes;

    const porSocio = new Map();
    for (const s of ahorros) {
        if (!porSocio.has(s.clientId)) porSocio.set(s.clientId, []);
        porSocio.get(s.clientId).push(s);
    }

    const savingSet = new Set();
    for (const s of ahorros) {
        if (s.mesAbonado && !esConcepto(s.status, s.amount)) savingSet.add(`${s.clientId}-${s.mesAbonado}`);
    }

    let carteraMora = 0;
    let sociosMora = 0;
    const detalleMora = [];

    for (const client of clientes) {
        const clientSavings = porSocio.get(client.id) || [];

        // Fecha de la última vez que el socio pagó (o se le descontó) una penalidad.
        const penaltyPayments = clientSavings
            .filter((s) => (parseFloat(s.valorAPenalizar || 0) > 0 || esDescuentoPenalizacion(s.status)) && s.date)
            .map((s) => new Date(s.date + 'T12:00:00'));
        const lastPenaltyDate = penaltyPayments.length > 0 ? new Date(Math.max(...penaltyPayments)) : null;

        // Los socios que ingresaron en el año en curso tienen un mes de gracia: se evalúan desde registro + 1.
        let firstCheckMonth = 1;
        if (client.createdAt) {
            const reg = new Date(client.createdAt);
            if (reg.getFullYear() === currentYear) firstCheckMonth = reg.getMonth() + 2;
        }

        const mesesPendientes = [];
        for (let m = firstCheckMonth; m <= currentMonth; m++) {
            if (!savingSet.has(`${client.id}-${m}`)) {
                const dia10 = new Date(currentYear, m - 1, 10);
                // Si el día 10 de este mes faltante es anterior al último pago de penalidad, esa mora ya se saldó.
                if (lastPenaltyDate && lastPenaltyDate > dia10) continue;
                mesesPendientes.push(m);
            }
        }
        if (mesesPendientes.length === 0) continue;

        const primerMesSinAhorro = mesesPendientes[0];
        const dia10PrimerMes = new Date(currentYear, primerMesSinAhorro - 1, 10);
        if (now <= dia10PrimerMes) continue;

        // La penalización se congela en el primer ahorro (de cuota) posterior al día 10.
        let endDate = now;
        const fechasPago = clientSavings
            .filter((s) => s.date && !esConcepto(s.status, s.amount))
            .map((s) => new Date(s.date + 'T12:00:00'))
            .filter((d) => d >= dia10PrimerMes);
        if (fechasPago.length > 0) {
            fechasPago.sort((a, b) => a - b);
            endDate = fechasPago[0];
        }

        const diffDays = Math.max(0, Math.floor((endDate.getTime() - dia10PrimerMes.getTime()) / (1000 * 60 * 60 * 24)));
        const penalizacionCliente = valorMoraAhorro(diffDays, endDate === now ? hoyISO : endDate);

        if (penalizacionCliente > 0) {
            carteraMora += penalizacionCliente;
            sociosMora++;
            detalleMora.push({
                clientId: client.id,
                nombre: `${client.name} ${client.surname1 || ''}`.trim(),
                cedula: client.cedula,
                penalizacion: penalizacionCliente,
                diasDesdeDia11: diffDays,
                primerMesSinAhorro,
                mesesPendientes,
            });
        }
    }
    return { carteraMora, sociosMora, detalleMora };
}

module.exports = { calcularMoraAhorros, esDescuentoPenalizacion, ESTADO_DESCUENTO_PENALIZACION, esConcepto };
