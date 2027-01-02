/**
 * El formato de cada dato de un aporte inicial: cómo se escribe y cuándo es válido.
 *
 * Lo usa el formulario «Ingreso de Aportes Iniciales» (InitialContributionsPage)
 * y lo repite el servidor en server/services/datosAporte.js, que es quien decide
 * de verdad (POST y PUT /admin/savings con type «Aporte Inicial»). Las dos copias
 * deben dar lo mismo: tests/datosAporte.test.js las compara caso por caso, así
 * que se cambian juntas.
 *
 * Por qué hace falta (revisión del 15 dic 2026):
 *  - El formulario solo exigía el socio: se podía guardar un aporte de $0, con
 *    fecha futura o anterior a la constitución del fondo, y el servidor lo
 *    aceptaba tal cual.
 *  - La cuenta de origen y el # de transacción se guardaban como se tecleaban
 *    («9763 », «52 F88»), así que la lista no los encontraba al buscar.
 *  - El año del aporte se sacaba siempre de la fecha de pago, pero en el fondo
 *    el aporte de un año se paga desde diciembre del año anterior (los de 2026
 *    se pagaron del 5 dic 2025 en adelante): se podía guardar mal.
 *
 * Puro: sin React ni red.
 */

/** Fecha de constitución del fondo (estatutos firmados el 1 de diciembre de 2024). */
export const FECHA_CONSTITUCION = '2024-12-01';

/** Estados de un aporte: los mismos del socio. */
export const ESTADOS_APORTE = ['Activo', 'Desactivado'];

/** Valor más alto que cabe en la columna (DECIMAL(10,2)), en pesos enteros. */
export const VALOR_MAX = 99999999;
export const CANTIDAD_MAX = 99;
export const TRANSACCION_MAX = 40;
export const CUENTA_MAX = 20;
export const BANCO_MAX = 60;

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const TRANSACCION = /^[A-Za-z0-9-]+$/;
const DIGITOS = /^\d+$/;

const texto = (v) => (v === null || v === undefined ? '' : String(v));

/** Espacios de más fuera: recorta los extremos y deja uno solo entre palabras. */
export const limpiarTexto = (v) => texto(v).normalize('NFC').replace(/\s+/g, ' ').trim();

/** Un dato que la base guarda como «N/A» cuando venía vacío se trata como vacío. */
const sinNA = (v) => (/^n\/?a$/i.test(limpiarTexto(v)) ? '' : limpiarTexto(v));

/**
 * El # de transacción como se guarda: sin espacios (los bancos lo muestran a
 * veces en grupos: «1734 6342 3019»). Letras, cifras y guiones; el resto se deja
 * para que la validación lo rechace en vez de borrarlo en silencio.
 */
export const limpiarTransaccion = (v) => sinNA(v).replace(/\s/g, '');

/**
 * La cuenta de origen como se guarda: solo los dígitos (quita espacios, puntos y
 * guiones). Se guarda como texto para no perder un cero inicial («0508»).
 */
export const limpiarCuenta = (v) => sinNA(v).replace(/[\s.-]/g, '');

/** Fecha real del calendario en formato AAAA-MM-DD. */
export const esFechaISO = (v) => {
    const s = texto(v);
    if (!FECHA_ISO.test(s)) return false;
    const [a, m, d] = s.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1, d));
    return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
};

/**
 * Los años a los que puede corresponder un aporte pagado en `fecha`: el mismo
 * año, o el siguiente (el aporte anual se paga desde diciembre del año anterior).
 */
export const aniosDelAporte = (fecha) => {
    if (!esFechaISO(fecha)) return [];
    const a = Number(texto(fecha).slice(0, 4));
    return [a, a + 1];
};

/** El año que se propone para un pago: diciembre cuenta para el año siguiente. */
export const anioSugerido = (fecha) => {
    if (!esFechaISO(fecha)) return null;
    const a = Number(texto(fecha).slice(0, 4));
    return texto(fecha).slice(5, 7) === '12' ? a + 1 : a;
};

/**
 * Los dos aportes que recibe el fondo (Vladi, 2 ene 2027). Los dos son dinero DEL SOCIO, no del fondo.
 *   · anual:   $100.000 que cada socio abona al comenzar el año, antes del 10 de enero (aprobado desde 2026).
 *   · ingreso: lo que paga un socio nuevo para quedar nivelado con los demás: los $500.000 con que se fundó el fondo
 *              más un aporte anual por cada año desde 2026. En 2027 son $700.000.
 */
export const ESTADO_APORTE_ANUAL = 'Aporte Anual';
export const VALOR_APORTE_ANUAL = 100000;
export const PRIMER_APORTE_ANUAL = 2026;
export const VALOR_INGRESO_FUNDACION = 500000;
export const valorDeIngreso = (anio) => VALOR_INGRESO_FUNDACION + VALOR_APORTE_ANUAL * Math.max(0, Number(anio) - PRIMER_APORTE_ANUAL + 1);
export const valorDelAporte = (concepto, anio) => (concepto === 'anual' ? VALOR_APORTE_ANUAL : valorDeIngreso(anio));
/** Último día para pagar el aporte anual de `anio`. */
export const limiteAporteAnual = (anio) => `${anio}-01-10`;
export const esEstadoAporteAnual = (status) => limpiarTexto(status).toLowerCase() === 'aporte anual';
/**
 * 'anual' si el socio ya venía de antes (tiene un aporte de un año anterior, o ingresó antes de diciembre del año
 * pasado); 'ingreso' si es nuevo. Diciembre cuenta para el año siguiente, igual que en `anioSugerido`.
 */
export const conceptoSugerido = ({ tieneAportePrevio = false, fechaIngreso = null, anio }) => {
    if (Number(anio) < PRIMER_APORTE_ANUAL) return 'ingreso';
    if (tieneAportePrevio) return 'anual';
    const ingreso = limpiarTexto(fechaIngreso).slice(0, 10);
    return esFechaISO(ingreso) && ingreso < `${Number(anio) - 1}-12-01` ? 'anual' : 'ingreso';
};

/** El valor en pesos como número; '' si no hay nada y NaN si no es un número. */
const numero = (v) => {
    if (v === null || v === undefined || limpiarTexto(v) === '') return '';
    if (typeof v === 'number') return v;
    return Number(limpiarTexto(v));
};

/** Los datos del formulario con el formato con que se guardan. */
export const normalizarAporte = (datos = {}) => {
    const d = { ...datos };
    if ('status' in d) d.status = limpiarTexto(d.status);
    if ('banco' in d) d.banco = sinNA(d.banco);
    if ('numeroTransaccion' in d) d.numeroTransaccion = limpiarTransaccion(d.numeroTransaccion);
    if ('origen' in d) d.origen = limpiarCuenta(d.origen);
    if ('date' in d) d.date = limpiarTexto(d.date);
    return d;
};

/**
 * Errores de un aporte, como `{ campo: mensaje }` (vacío si todo está bien).
 *
 * `parcial`: valida solo los campos que trae (una edición que cambia uno solo).
 * `hoy`: fecha de hoy en Bogotá (AAAA-MM-DD), para no aceptar pagos futuros.
 */
export const validarAporte = (entrada = {}, { hoy = null, parcial = false } = {}) => {
    const datos = normalizarAporte(entrada);
    const e = {};
    const hay = (k) => !parcial || Object.prototype.hasOwnProperty.call(entrada, k);

    if (hay('clientId')) {
        const id = Number(datos.clientId);
        if (!Number.isInteger(id) || id <= 0) e.clientId = 'Elige el socio que hizo el aporte.';
    }

    if (hay('status') && !ESTADOS_APORTE.includes(datos.status) && datos.status !== ESTADO_APORTE_ANUAL) {
        e.status = 'El estado debe ser Activo o Desactivado.';
    }

    if (hay('date')) {
        const f = texto(datos.date);
        if (!f) e.date = 'Escribe la fecha en que se pagó el aporte.';
        else if (!esFechaISO(f)) e.date = 'La fecha de pago no es una fecha válida.';
        else if (f < FECHA_CONSTITUCION) e.date = 'La fecha de pago no puede ser anterior a la constitución del fondo (1 dic 2024).';
        else if (hoy && f > hoy) e.date = 'La fecha de pago no puede ser futura.';
    }

    if (hay('year')) {
        const anio = Number(limpiarTexto(datos.year));
        const permitidos = aniosDelAporte(datos.date);
        if (!/^\d{4}$/.test(limpiarTexto(datos.year))) e.year = 'Elige el año al que corresponde el aporte.';
        else if (permitidos.length && !permitidos.includes(anio)) {
            e.year = `El aporte pagado en esa fecha es del ${permitidos[0]} o del ${permitidos[1]}.`;
        }
    }

    if (hay('amount')) {
        const n = numero(datos.amount);
        if (n === '') e.amount = 'Escribe el valor del aporte.';
        else if (!Number.isFinite(n)) e.amount = 'El valor no es un número.';
        else if (n <= 0) e.amount = 'El valor del aporte debe ser mayor a $0.';
        else if (!Number.isInteger(n)) e.amount = 'El valor va en pesos enteros, sin centavos.';
        else if (n > VALOR_MAX) e.amount = 'El valor es demasiado alto para un aporte.';
    }

    if (hay('itemQuantity')) {
        const n = numero(datos.itemQuantity);
        if (n === '' || !Number.isInteger(n) || n < 1 || n > CANTIDAD_MAX) {
            e.itemQuantity = `La cantidad debe ser un número entero entre 1 y ${CANTIDAD_MAX}.`;
        }
    }

    if (hay('banco') && datos.banco && datos.banco.length > BANCO_MAX) {
        e.banco = `El banco no puede pasar de ${BANCO_MAX} caracteres.`;
    }

    if (hay('numeroTransaccion') && datos.numeroTransaccion) {
        if (!TRANSACCION.test(datos.numeroTransaccion)) e.numeroTransaccion = 'Solo letras, números y guiones.';
        else if (datos.numeroTransaccion.length > TRANSACCION_MAX) e.numeroTransaccion = `Máximo ${TRANSACCION_MAX} caracteres.`;
    }

    if (hay('origen') && datos.origen) {
        if (!DIGITOS.test(datos.origen)) e.origen = 'La cuenta de origen lleva solo números.';
        else if (datos.origen.length > CUENTA_MAX) e.origen = `Máximo ${CUENTA_MAX} dígitos.`;
    }

    return e;
};
