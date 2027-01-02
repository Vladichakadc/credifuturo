/**
 * Envío de correo (services/correo.js): qué proveedor se usa y qué se le manda a Resend.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin red: el fetch es falso.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const correo = require('../services/correo');

test('Apps Script va primero, luego Resend, luego Gmail; sin nada no hay proveedor', () => {
    const appsScript = { APPS_SCRIPT_URL: 'https://script.google.com/macros/s/x/exec', APPS_SCRIPT_SECRET: 'clave-larga-de-prueba' };
    assert.equal(correo.proveedorCorreo({ ...appsScript, RESEND_API_KEY: 're_x' }), 'appsscript');
    assert.equal(correo.proveedorCorreo({ APPS_SCRIPT_URL: appsScript.APPS_SCRIPT_URL, RESEND_API_KEY: 're_x' }), 'resend');
    assert.equal(correo.remitente(appsScript), 'Credifuturo');
    assert.equal(correo.proveedorCorreo({ RESEND_API_KEY: 're_x', GMAIL_USER: 'a', GMAIL_APP_PASSWORD: 'b' }), 'resend');
    assert.equal(correo.proveedorCorreo({ GMAIL_USER: 'a', GMAIL_APP_PASSWORD: 'b' }), 'gmail');
    assert.equal(correo.proveedorCorreo({ GMAIL_USER: 'a' }), null);
    assert.equal(correo.proveedorCorreo({}), null);
    assert.equal(correo.correoConfigurado({}), false);
});

test('el remitente sale de MAIL_FROM, o del de prueba de Resend', () => {
    assert.equal(correo.remitente({ RESEND_API_KEY: 'x' }), 'Credifuturo <onboarding@resend.dev>');
    assert.equal(correo.remitente({ RESEND_API_KEY: 'x', MAIL_FROM: 'Credifuturo <avisos@fondo.co>' }), 'Credifuturo <avisos@fondo.co>');
    assert.equal(correo.remitente({ GMAIL_USER: 'yo@gmail.com', GMAIL_APP_PASSWORD: 'p' }), '"Credifuturo Sistema" <yo@gmail.com>');
});

test('a Resend le llega el correo con el PDF en base64', async () => {
    let llamada;
    const fetch = async (url, opciones) => {
        llamada = { url, opciones };
        return { ok: true, json: async () => ({ id: 'abc' }) };
    };
    const pdf = Buffer.from('%PDF-1.4 prueba');
    const r = await correo.enviarCorreo(
        { to: 'gerente@ejemplo.com', subject: 'Soporte', html: '<p>hola</p>', attachments: [{ filename: 's.pdf', content: pdf }] },
        { env: { RESEND_API_KEY: 're_123' }, fetch }
    );
    assert.deepEqual(r, { enviado: true, proveedor: 'resend', id: 'abc' });
    assert.equal(llamada.url, correo.RESEND_URL);
    assert.equal(llamada.opciones.headers.Authorization, 'Bearer re_123');
    const cuerpo = JSON.parse(llamada.opciones.body);
    assert.deepEqual(cuerpo.to, ['gerente@ejemplo.com']);
    assert.equal(cuerpo.attachments[0].filename, 's.pdf');
    assert.equal(Buffer.from(cuerpo.attachments[0].content, 'base64').toString(), '%PDF-1.4 prueba');
});

test('si Resend rechaza el correo, el error sube con el detalle', async () => {
    const fetch = async () => ({ ok: false, status: 403, text: async () => 'You can only send testing emails to your own email address' });
    await assert.rejects(
        correo.enviarCorreo({ to: 'socio@ejemplo.com', subject: 'x', html: 'x' }, { env: { RESEND_API_KEY: 're_1' }, fetch }),
        /Resend respondió 403: You can only send testing emails/
    );
});

test('sin proveedor no se envía ni falla', async () => {
    const original = console.warn;
    console.warn = () => {};
    try {
        assert.deepEqual(await correo.enviarCorreo({ to: 'a@b.co', subject: 'x', html: 'x' }, { env: {} }), { enviado: false, proveedor: null });
    } finally {
        console.warn = original;
    }
});

const ENV_APPS_SCRIPT = { APPS_SCRIPT_URL: 'https://script.google.com/macros/s/abc/exec', APPS_SCRIPT_SECRET: 'clave-larga-de-prueba-123' };

test('al Apps Script le llega la clave, el destinatario y el PDF en base64', async () => {
    let llamada;
    const fetch = async (url, opciones) => {
        llamada = { url, opciones };
        return { ok: true, status: 200, text: async () => '{"ok":true}' };
    };
    const r = await correo.enviarCorreo(
        { to: ['gerente@ejemplo.com', 'otro@ejemplo.com'], subject: 'Soporte', html: '<p>hola</p>', attachments: [{ filename: 's.pdf', content: Buffer.from('%PDF-1.4 prueba') }] },
        { env: ENV_APPS_SCRIPT, fetch }
    );
    assert.deepEqual(r, { enviado: true, proveedor: 'appsscript', id: null });
    assert.equal(llamada.url, ENV_APPS_SCRIPT.APPS_SCRIPT_URL);
    assert.equal(llamada.opciones.redirect, 'follow');
    const cuerpo = JSON.parse(llamada.opciones.body);
    assert.equal(cuerpo.secret, 'clave-larga-de-prueba-123');
    assert.equal(cuerpo.to, 'gerente@ejemplo.com,otro@ejemplo.com');
    assert.equal(cuerpo.subject, 'Soporte');
    assert.equal(cuerpo.attachments[0].contentType, 'application/pdf');
    assert.equal(Buffer.from(cuerpo.attachments[0].content, 'base64').toString(), '%PDF-1.4 prueba');
    assert.ok(!llamada.url.includes(cuerpo.secret), 'la clave no va en la URL');
});

test('si el Apps Script responde ok:false o una página HTML, el envío falla con el detalle', async () => {
    const conError = async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"Clave incorrecta."}' });
    await assert.rejects(
        correo.enviarCorreo({ to: 'a@b.co', subject: 'x', html: 'x' }, { env: ENV_APPS_SCRIPT, fetch: conError }),
        /Apps Script respondió 200: Clave incorrecta\./
    );
    const pagina = async () => ({ ok: true, status: 200, text: async () => '<html><body><p>Script function not found: doPost</p></body></html>' });
    await assert.rejects(
        correo.enviarCorreo({ to: 'a@b.co', subject: 'x', html: 'x' }, { env: ENV_APPS_SCRIPT, fetch: pagina }),
        /Script function not found: doPost/
    );
});

test('una APPS_SCRIPT_URL que no es https no se usa', async () => {
    const fetch = async () => { throw new Error('no debía llamarse'); };
    await assert.rejects(
        correo.enviarCorreo({ to: 'a@b.co', subject: 'x', html: 'x' }, { env: { ...ENV_APPS_SCRIPT, APPS_SCRIPT_URL: 'http://script.google.com/x' }, fetch }),
        /debe empezar por https/
    );
});

test('el script de Google existe y comprueba la clave antes de enviar', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const gs = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'correoAppsScript.gs'), 'utf8');
    assert.match(gs, /function doPost\(e\)/);
    assert.ok(gs.indexOf('datos.secret !== SECRETO') < gs.indexOf('MailApp.sendEmail'), 'la clave se revisa antes de enviar');
    // El texto de ejemplo aparece una sola vez: «reemplazar todo» no puede dañar la comprobación.
    assert.equal(gs.split('CAMBIA-ESTA-CLAVE').length - 1, 1);
    const lista = (clave) => new Function(`${gs.replace('CAMBIA-ESTA-CLAVE', clave)}; return claveLista();`)();
    assert.equal(lista('CAMBIA-ESTA-CLAVE'), false);
    assert.equal(lista('corta'), false);
    assert.equal(lista('unaClaveLargaDe30LetrasYNumeros'), true);
});
