/**
 * Recuperar la clave con un código por correo (services/codigoRecuperacion.js) y la
 * regla de clave que comparten servidor y pantalla.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin base de datos: reglas puras.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const c = require('../services/codigoRecuperacion');
const { validatePassword } = require('../services/passwordPolicy');

const SECRETO = 'secreto-de-prueba';
const ahora = new Date('2026-12-15T15:00:00Z');
const registro = (codigo, extra = {}) => ({
    clientId: 7,
    codeHash: c.hashCodigo(codigo, 7, SECRETO),
    expiresAt: c.venceEn(ahora),
    attempts: 0,
    usedAt: null,
    ...extra,
});

test('el código tiene siempre 6 cifras', () => {
    for (let i = 0; i < 500; i++) assert.match(c.generarCodigo(), /^\d{6}$/);
});

test('en la base solo queda un hash atado al socio, nunca el código', () => {
    const h = c.hashCodigo('123456', 7, SECRETO);
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.ok(!h.includes('123456'));
    assert.notEqual(h, c.hashCodigo('123456', 8, SECRETO), 'el mismo código de otro socio no sirve');
    assert.notEqual(h, c.hashCodigo('123456', 7, 'otro-secreto'));
    assert.throws(() => c.hashCodigo('123456', 7, ''));
});

test('el código correcto sirve, también escrito con espacios o guiones', () => {
    assert.deepEqual(c.verificarCodigo(registro('042817'), '042817', SECRETO, ahora), { ok: true });
    assert.deepEqual(c.verificarCodigo(registro('042817'), '042 817', SECRETO, ahora), { ok: true });
    assert.deepEqual(c.verificarCodigo(registro('042817'), '042-817', SECRETO, ahora), { ok: true });
});

test('un código equivocado, vencido, usado o sin intentos no sirve', () => {
    assert.equal(c.verificarCodigo(registro('042817'), '042818', SECRETO, ahora).motivo, 'incorrecto');
    assert.equal(c.verificarCodigo(registro('042817'), '42817', SECRETO, ahora).motivo, 'incorrecto');
    assert.equal(c.verificarCodigo(registro('042817'), '', SECRETO, ahora).motivo, 'incorrecto');
    const despues = new Date(ahora.getTime() + c.VIGENCIA_MINUTOS * 60 * 1000);
    assert.equal(c.verificarCodigo(registro('042817'), '042817', SECRETO, despues).motivo, 'vencido');
    assert.equal(c.verificarCodigo(registro('042817', { usedAt: ahora }), '042817', SECRETO, ahora).motivo, 'usado');
    assert.equal(c.verificarCodigo(registro('042817', { attempts: c.MAX_INTENTOS }), '042817', SECRETO, ahora).motivo, 'agotado');
    assert.equal(c.verificarCodigo(null, '042817', SECRETO, ahora).motivo, 'sin_codigo');
});

test('vence en 15 minutos y deja 5 intentos', () => {
    assert.equal(c.VIGENCIA_MINUTOS, 15);
    assert.equal(c.MAX_INTENTOS, 5);
    assert.equal(c.venceEn(ahora).getTime() - ahora.getTime(), 15 * 60 * 1000);
    const casiAgotado = registro('111111', { attempts: c.MAX_INTENTOS - 1 });
    assert.deepEqual(c.verificarCodigo(casiAgotado, '111111', SECRETO, ahora), { ok: true });
});

test('la pantalla y el servidor aceptan y rechazan las mismas claves', async () => {
    const { validarClave } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'politicaClave.js')).href);
    for (const clave of ['', 'abc', 'abc12345', 'ABC12345', 'Abcdefgh', 'Abc1234', 'Abc12345', 'Credifuturo2026', 'clave123', 'ÑandúCasa9']) {
        assert.equal(validarClave(clave), validatePassword(clave), `desacuerdo con «${clave}»`);
    }
});
