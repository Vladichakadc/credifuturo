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

test('Resend tiene prioridad; Gmail solo si no hay Resend; sin nada no hay proveedor', () => {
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
