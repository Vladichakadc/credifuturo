/**
 * Código de un solo uso para que el socio recupere su clave sin esperar al
 * administrador. Reglas puras, sin base de datos (la ruta está en routes/auth.js).
 *
 * - 6 cifras al azar (crypto.randomInt), vigentes 15 minutos.
 * - En la base solo queda un HMAC del código, atado al socio, nunca el código.
 * - 5 intentos como máximo por código; al agotarlos el código deja de servir.
 * - Un código usado no vuelve a servir, y pedir uno nuevo anula el anterior.
 * - Como mucho 3 códigos por socio en una hora (además del límite por IP).
 */
const crypto = require('crypto');

const VIGENCIA_MINUTOS = 15;
const MAX_INTENTOS = 5;
const MAX_CODIGOS_POR_HORA = 3;

function generarCodigo() {
    return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function hashCodigo(codigo, clientId, secreto) {
    if (!secreto) throw new Error('hashCodigo necesita un secreto');
    return crypto.createHmac('sha256', secreto).update(`${clientId}:${codigo}`).digest('hex');
}

const venceEn = (ahora = new Date()) => new Date(ahora.getTime() + VIGENCIA_MINUTOS * 60 * 1000);

/** Solo cifras; el socio puede pegar «123 456» o «123-456». */
const limpiarCodigo = (valor) => String(valor == null ? '' : valor).replace(/\D/g, '');

/**
 * ¿Sirve este código para este registro?
 * registro: { clientId, codeHash, expiresAt, attempts, usedAt }
 * Devuelve { ok: true } o { ok: false, motivo } con motivo en
 * 'sin_codigo' | 'usado' | 'vencido' | 'agotado' | 'incorrecto'.
 * El motivo es para el registro de seguridad: al socio se le dice siempre lo mismo.
 */
function verificarCodigo(registro, codigoIngresado, secreto, ahora = new Date()) {
    if (!registro) return { ok: false, motivo: 'sin_codigo' };
    if (registro.usedAt) return { ok: false, motivo: 'usado' };
    if (new Date(registro.expiresAt).getTime() <= ahora.getTime()) return { ok: false, motivo: 'vencido' };
    if ((registro.attempts || 0) >= MAX_INTENTOS) return { ok: false, motivo: 'agotado' };
    const codigo = limpiarCodigo(codigoIngresado);
    if (codigo.length !== 6) return { ok: false, motivo: 'incorrecto' };
    const esperado = Buffer.from(String(registro.codeHash), 'hex');
    const recibido = Buffer.from(hashCodigo(codigo, registro.clientId, secreto), 'hex');
    if (esperado.length !== recibido.length || !crypto.timingSafeEqual(esperado, recibido)) {
        return { ok: false, motivo: 'incorrecto' };
    }
    return { ok: true };
}


module.exports = {
    VIGENCIA_MINUTOS,
    MAX_INTENTOS,
    MAX_CODIGOS_POR_HORA,
    generarCodigo,
    hashCodigo,
    venceEn,
    limpiarCodigo,
    verificarCodigo,
};
