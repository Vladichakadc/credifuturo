/**
 * «Ajustes de ganancias» del Reparto de Utilidades (pedido de Vladi, 30 dic 2026).
 *
 * Todos los socios pagan el APORTE ANUAL antes del 10 de enero de cada año. Algunos piden que se les tome de su
 * utilidad en vez de pagarlo aparte: esos socios no se reparten «tal cual», pasan por un ajuste en el que el gerente
 * escribe A MANO cuánto de su utilidad va al aporte anual. El resto sigue como ahorro.
 *
 * Por socio, con `utilidad` = lo que le toca del reparto:
 *
 *     utilidad = ahorro (utilidad − aporte) + aporte anual (aporte)
 *
 * Entra lo mismo que sale y la caja no se mueve: es capitalizar (el dinero ya estaba en la cuenta).
 *
 * Reglas:
 *   · El aporte es un valor en pesos enteros, mayor que 0 y SIEMPRE MENOR que la utilidad disponible del socio
 *     (su utilidad menos lo que ya se le descontó por penalización). Decidido por el gerente: por eso es manual,
 *     no un porcentaje general.
 *   · El aporte del reparto de un año corresponde al año SIGUIENTE (el reparto de 2026 paga el aporte anual 2027).
 *   · Es un estado NUEVO, «Aporte Anual», no un cambio de nombre de «Aporte Inicial»: lo guardado no se toca. Se
 *     guarda con `type = 'Aporte Inicial'` (así entra solo a los aportes del socio, a la base patrimonial del fondo
 *     y a las matrices) y `status = 'Aporte Anual'`, con su propia serie de Id_VM («AA»).
 *   · La penalización por mora de ahorro se descuenta ANTES de repartir como una fila negativa
 *     («Descuento Total Anual Penalizacion», el mismo mecanismo que ya usa el fondo), que sube la ganancia del año.
 *
 * Puro, sin base de datos. Pruebas en tests/ajustesGanancias.test.js.
 */

const ESTADO_APORTE_ANUAL = 'Aporte Anual';
const PREFIJO_APORTE_ANUAL = 'AA';
const ORIGEN_AJUSTE = 'AjusteGanancias';
const ORIGEN_PENALIZACION = 'PenalizacionReparto';
const ESTADO_PENALIZACION = 'Descuento Total Anual Penalizacion';

/** Marca de la línea de aporte anual que sale del reparto de `anio`. */
const marcaAjuste = (anio) => `AJUSTE-${anio}`;
/** Marca de la línea de penalización descontada en el reparto de `anio`. */
const marcaPenalizacion = (anio) => `PENALIZACION-${anio}`;
/** El aporte del reparto de `anio` es el del año siguiente. */
const anioDelAporte = (anio) => Number(anio) + 1;

const normalizar = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** ¿Es el estado «Aporte Anual»? */
const esAporteAnual = (status) => normalizar(status) === normalizar(ESTADO_APORTE_ANUAL);

/** Filas que son resultado del reparto de `anio` (y no su base): la distribución, el aporte anual y la penalización. */
const esLineaDeAjuste = (fila, anio) =>
    (String(fila?.origen || '') === ORIGEN_AJUSTE && String(fila?.numeroTransaccion || '') === marcaAjuste(anio))
    || (String(fila?.origen || '') === ORIGEN_PENALIZACION && String(fila?.numeroTransaccion || '') === marcaPenalizacion(anio));

/**
 * Valida el aporte que el gerente escribió para un socio.
 * @param {*} aporte lo escrito
 * @param {number} disponible utilidad − penalización descontada
 * @returns {{ok:true, aporte:number}|{ok:false, error:string}}
 */
function validarAporte(aporte, disponible) {
    const crudo = typeof aporte === 'string' ? aporte.trim() : aporte;
    if (crudo === '' || crudo === null || crudo === undefined) return { ok: false, error: 'Escribe el valor del aporte anual.' };
    const n = Number(crudo);
    if (!Number.isFinite(n)) return { ok: false, error: 'El aporte anual no es un número válido.' };
    if (!Number.isInteger(n)) return { ok: false, error: 'El aporte anual va en pesos enteros, sin decimales.' };
    if (n <= 0) return { ok: false, error: 'El aporte anual debe ser mayor que cero.' };
    if (n > 99999999) return { ok: false, error: 'El aporte anual no puede superar $99.999.999.' };
    const tope = Math.floor(Number(disponible) || 0);
    if (!(n < tope)) {
        return { ok: false, error: `El aporte anual debe ser menor que la utilidad disponible del socio ($${tope.toLocaleString('es-CO')}).` };
    }
    return { ok: true, aporte: n };
}

/**
 * Lo que se le registra a un socio con ajuste.
 * @param {{utilidad:number, penalizacion?:number, aporte:number}} p
 * @returns {{ahorro:number, aporte:number, disponible:number, neto:number}}
 *   `ahorro` es la línea de distribución (utilidad − aporte); `neto` es lo que realmente le queda al socio en su
 *   ahorro tras el aporte y la penalización.
 */
function planDelSocio({ utilidad, penalizacion = 0, aporte }) {
    const u = Math.max(0, Math.round(Number(utilidad) || 0));
    const pen = Math.max(0, Math.round(Number(penalizacion) || 0));
    const a = Math.max(0, Math.round(Number(aporte) || 0));
    return { ahorro: u - a, aporte: a, disponible: u - pen, neto: u - a - pen };
}

/**
 * La penalización a descontar a un socio: nunca más que su utilidad (el año termina y no se deja deuda pendiente
 * de penalización para el siguiente).
 * @returns {{descontar:number, limitada:boolean, sinCobrar:number}}
 */
function penalizacionADescontar({ penalizacion, utilidad }) {
    const pen = Math.max(0, Math.round(Number(penalizacion) || 0));
    const tope = Math.max(0, Math.round(Number(utilidad)));
    const hayTope = Number.isFinite(tope);
    const descontar = hayTope ? Math.min(pen, tope) : pen;
    return { descontar, limitada: descontar < pen, sinCobrar: pen - descontar };
}

module.exports = {
    ESTADO_APORTE_ANUAL, PREFIJO_APORTE_ANUAL, ORIGEN_AJUSTE, ORIGEN_PENALIZACION, ESTADO_PENALIZACION,
    marcaAjuste, marcaPenalizacion, anioDelAporte, esAporteAnual, esLineaDeAjuste,
    validarAporte, planDelSocio, penalizacionADescontar,
};
