/**
 * El formato de cada dato de un socio: cómo se escribe y cuándo es válido.
 *
 * Lo usan los dos formularios del socio —«Registrar Nuevo Socio» (ClientsPage) y
 * «Editar socio» (ClientForm, desde la ficha)— y lo repite el servidor en
 * server/services/datosSocio.js, que es quien decide de verdad. Las dos copias
 * deben dar lo mismo: tests/datosSocio.test.js las compara caso por caso, así
 * que se cambian juntas.
 *
 * Por qué hace falta (revisión del 15 dic 2026):
 *  - La cédula es el usuario con el que el socio entra, y el login la busca
 *    tal cual. Una cédula guardada como «14.297.227» o con un espacio al final
 *    dejaba al socio sin poder entrar escribiendo sus números.
 *  - Los nombres, la ciudad y el país se guardaban como se tecleaban. La lista
 *    de socios filtra por ciudad con el texto exacto, así que «bogotá»,
 *    «Bogotá» y «Bogotá » salían como tres ciudades.
 *  - El formulario de alta ofrecía el estatus «Inactivo», que el servidor
 *    rechaza (solo existen Activo y Desactivado).
 *
 * Puro: sin React ni red.
 */

/** Fecha de constitución del fondo (estatutos firmados el 1 de diciembre de 2024). */
export const FECHA_CONSTITUCION = '2024-12-01';
/** Los estatutos fijan el 31 de diciembre de 2024 como límite para ser socio fundador. */
export const LIMITE_FUNDADOR = '2024-12-31';

export const CEDULA_MIN = 6;
export const CEDULA_MAX = 10;
export const NOMBRE_MAX = 60;
export const TEXTO_MAX = 80;
export const CORREO_MAX = 254;
/** Tasa mensual de perfil más alta que se acepta, en porcentaje. Las del fondo son 1,4 % y 1,6 %. */
export const TASA_MAX_PCT = 10;

export const GENEROS = [
    { valor: 'M', etiqueta: 'Masculino' },
    { valor: 'F', etiqueta: 'Femenino' },
    { valor: 'O', etiqueta: 'Otro' },
];
export const SI_NO = ['SI', 'NO'];
export const ESTATUS = ['Activo', 'Desactivado'];

// Palabras que van en minúscula dentro de un nombre propio: «María del Pilar», «San José de Cúcuta».
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'das', 'do', 'dos', 'van', 'von', 'di']);

const SOLO_LETRAS = /^[\p{L}\p{M}][\p{L}\p{M} '.-]*$/u;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

const texto = (v) => (v === null || v === undefined ? '' : String(v));

/** Espacios de más fuera: recorta los extremos y deja uno solo entre palabras. */
export const limpiarTexto = (v) => texto(v).normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * La cédula como se guarda: solo los dígitos. Quita los separadores con que se
 * suele escribir (puntos, comas, espacios, guiones); cualquier otra cosa se deja
 * para que la validación la rechace en vez de borrarla en silencio.
 */
export const limpiarCedula = (v) => texto(v).replace(/[\s.,-]/g, '');

const capitalizar = (palabra) => palabra
    .split(/([-'])/)
    .map((p) => (p && p !== '-' && p !== "'" ? p.charAt(0).toLocaleUpperCase('es') + p.slice(1) : p))
    .join('');

/**
 * Nombre propio con la mayúscula del resto de la base: «JUAN DE LA CRUZ» y
 * «juan de la cruz» quedan «Juan de la Cruz». Una palabra escrita con
 * mayúsculas y minúsculas mezcladas («McAllister») se respeta tal cual.
 */
export const nombrePropio = (v) => {
    const s = limpiarTexto(v);
    if (!s) return '';
    return s.split(' ').map((palabra, i) => {
        const minus = palabra.toLocaleLowerCase('es');
        const mayus = palabra.toLocaleUpperCase('es');
        if (palabra !== minus && palabra !== mayus) return palabra;
        if (i > 0 && PARTICULAS.has(minus)) return minus;
        return capitalizar(minus);
    }).join(' ');
};

export const limpiarCorreo = (v) => limpiarTexto(v).replace(/\s/g, '').toLowerCase();

/** ¿Es 'YYYY-MM-DD' y existe ese día en el calendario? */
export const esFechaISO = (v) => {
    const s = texto(v);
    if (!FECHA_ISO.test(s)) return false;
    const [a, m, d] = s.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1, d));
    return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
};

/** Socio fundador por fecha de ingreso: SI hasta el 31 dic 2024, NO después. */
export const fundadorPorFecha = (fechaIngreso) => (
    esFechaISO(fechaIngreso) && texto(fechaIngreso) <= LIMITE_FUNDADOR ? 'SI' : 'NO'
);

/**
 * La tasa de perfil, de lo que se escribe en pantalla (porcentaje: «1,5» o
 * «1.5») a como se guarda (decimal: 0.015). Vacío es «sin tasa asignada»
 * (null), que no es lo mismo que 0 %. Devuelve NaN si no es un número.
 */
export const tasaADecimal = (v) => {
    const s = limpiarTexto(v).replace(',', '.');
    if (s === '') return null;
    const n = Number(s);
    if (!Number.isFinite(n)) return NaN;
    return Number((n / 100).toFixed(6));
};

/**
 * Los datos del socio con su formato. Solo toca las llaves que vienen, para
 * servir igual al alta (todos los campos) que a una edición parcial.
 */
export const normalizarSocio = (datos = {}) => {
    const out = { ...datos };
    const hay = (k) => Object.prototype.hasOwnProperty.call(datos, k) && datos[k] !== undefined;
    if (hay('cedula')) out.cedula = limpiarCedula(datos.cedula);
    if (hay('customerId')) out.customerId = limpiarTexto(datos.customerId);
    for (const k of ['name', 'surname1', 'surname2', 'ciudad', 'pais', 'cargo', 'referido']) {
        if (hay(k)) out[k] = datos[k] === null ? null : nombrePropio(datos[k]);
    }
    if (hay('email')) out.email = datos.email === null ? null : limpiarCorreo(datos.email);
    for (const k of ['genero', 'socioFundador']) {
        if (hay(k)) out[k] = datos[k] === null ? null : limpiarTexto(datos[k]).toUpperCase();
    }
    for (const k of ['estatus', 'fechaIngreso', 'fechaBaja']) {
        if (hay(k)) out[k] = datos[k] === null ? null : limpiarTexto(datos[k]);
    }
    return out;
};

/**
 * Las llaves de `datos` cuyo valor difiere del guardado en `original`. Se
 * compara sin espacios de más y, en la cédula, sin separadores, para que
 * reenviar el mismo dato no cuente como cambio. Una tasa se compara como número.
 */
export const soloCambios = (datos = {}, original = {}) => {
    const out = {};
    for (const k of Object.keys(datos)) {
        if (datos[k] === undefined) continue;
        let a = datos[k];
        let b = original ? original[k] : undefined;
        if (k === 'porcentajePrestamo') {
            const na = a === null || a === '' ? null : Number(a);
            const nb = b === null || b === undefined || b === '' ? null : Number(b);
            if (na === nb || (na !== null && nb !== null && Math.abs(na - nb) < 1e-9)) continue;
            out[k] = a;
            continue;
        }
        if (k === 'cedula') { a = limpiarCedula(a); b = limpiarCedula(b); }
        if (limpiarTexto(a) !== limpiarTexto(b)) out[k] = datos[k];
    }
    return out;
};

/**
 * Errores de formato, campo → mensaje. `datos` ya pasado por normalizarSocio.
 *
 * - `nuevo`: es un alta, así que cédula, nombres, primer apellido y fecha de
 *   ingreso son obligatorios. En una edición solo se exige que no se vacíen.
 * - `hoy`: 'YYYY-MM-DD' en Colombia, para no aceptar fechas futuras.
 * - `tasaEnPorcentaje`: la tasa viene como se escribe en pantalla (1.5) y no
 *   como se guarda (0.015). El formulario valida lo primero, el servidor lo
 *   segundo.
 * - `original`: el socio como está guardado. Si viene, solo se validan los
 *   campos que cambian (ver soloCambios).
 */
export const validarSocio = (entrada, { nuevo = false, hoy = null, tasaEnPorcentaje = false, original = null } = {}) => {
    const e = {};
    // En una edición solo se revisa lo que cambió: un socio de los datos
    // heredados (sin fecha de ingreso, con una cédula de otro largo) debe
    // poder corregir su ciudad sin que lo frene un dato que nadie tocó.
    const datos = original ? soloCambios(entrada, original) : entrada;
    const ref = original ? { ...original, ...entrada } : entrada;
    const hay = (k) => Object.prototype.hasOwnProperty.call(datos, k) && datos[k] !== undefined;
    const vacio = (k) => texto(datos[k]).trim() === '';
    const exige = (k, msg) => { if ((nuevo || hay(k)) && vacio(k)) e[k] = msg; };

    exige('cedula', 'La cédula es obligatoria.');
    exige('name', 'Los nombres son obligatorios.');
    if (nuevo) exige('surname1', 'El primer apellido es obligatorio.');
    exige('fechaIngreso', 'La fecha de ingreso es obligatoria.');

    if (!e.cedula && hay('cedula') && !vacio('cedula')) {
        const c = texto(datos.cedula);
        if (!/^\d+$/.test(c)) e.cedula = 'La cédula lleva solo números (sin letras).';
        else if (c.length < CEDULA_MIN || c.length > CEDULA_MAX) e.cedula = `La cédula debe tener entre ${CEDULA_MIN} y ${CEDULA_MAX} dígitos.`;
    }

    if (hay('customerId') && !vacio('customerId') && !/^\d{1,6}$/.test(texto(datos.customerId))) {
        e.customerId = 'El ID del socio lleva solo números.';
    }

    const etiquetas = { name: 'Los nombres', surname1: 'El primer apellido', surname2: 'El segundo apellido', ciudad: 'La ciudad', pais: 'El país' };
    for (const [k, etiqueta] of Object.entries(etiquetas)) {
        if (e[k] || !hay(k) || vacio(k)) continue;
        const v = texto(datos[k]);
        if (v.length > NOMBRE_MAX) e[k] = `${etiqueta} admite hasta ${NOMBRE_MAX} caracteres.`;
        else if (!SOLO_LETRAS.test(v)) e[k] = `${etiqueta} lleva solo letras.`;
    }
    for (const [k, etiqueta] of [['cargo', 'El cargo'], ['referido', 'El referido']]) {
        if (hay(k) && texto(datos[k]).length > TEXTO_MAX) e[k] = `${etiqueta} admite hasta ${TEXTO_MAX} caracteres.`;
    }

    if (hay('email') && !vacio('email')) {
        const v = texto(datos.email);
        if (v.length > CORREO_MAX || !CORREO.test(v)) e.email = 'El correo no tiene un formato válido (ej: nombre.apellido@credifuturo.com).';
    }

    if (hay('genero') && !vacio('genero') && !GENEROS.some((g) => g.valor === datos.genero)) {
        e.genero = 'Género inválido: Masculino, Femenino u Otro.';
    }
    if (hay('socioFundador') && !vacio('socioFundador') && !SI_NO.includes(datos.socioFundador)) {
        e.socioFundador = 'Socio fundador debe ser SI o NO.';
    }
    if (hay('estatus') && !vacio('estatus') && !ESTATUS.includes(datos.estatus)) {
        e.estatus = `Estatus inválido. Valores permitidos: ${ESTATUS.join(', ')}.`;
    }

    if (!e.fechaIngreso && hay('fechaIngreso') && !vacio('fechaIngreso')) {
        const f = texto(datos.fechaIngreso);
        if (!esFechaISO(f)) e.fechaIngreso = 'La fecha de ingreso no es una fecha válida.';
        else if (f < FECHA_CONSTITUCION) e.fechaIngreso = 'La fecha de ingreso no puede ser anterior a la constitución del fondo (1 dic 2024).';
        else if (hoy && f > hoy) e.fechaIngreso = 'La fecha de ingreso no puede ser futura.';
    }
    if (hay('fechaBaja') && !vacio('fechaBaja')) {
        const f = texto(datos.fechaBaja);
        if (!esFechaISO(f)) e.fechaBaja = 'La fecha de baja no es una fecha válida.';
        else if (esFechaISO(ref.fechaIngreso) && f < texto(ref.fechaIngreso)) e.fechaBaja = 'La fecha de baja no puede ser anterior a la de ingreso.';
        else if (hoy && f > hoy) e.fechaBaja = 'La fecha de baja no puede ser futura.';
    }

    if (hay('porcentajePrestamo') && datos.porcentajePrestamo !== null && !vacio('porcentajePrestamo')) {
        const n = tasaEnPorcentaje ? tasaADecimal(datos.porcentajePrestamo) : Number(datos.porcentajePrestamo);
        if (!Number.isFinite(n) || n < 0 || n > TASA_MAX_PCT / 100) {
            e.porcentajePrestamo = `La tasa mensual debe ser un número entre 0 y ${TASA_MAX_PCT} %.`;
        }
    }
    return e;
};
