/**
 * Envío de correo con el proveedor que esté configurado.
 *
 * Por qué existe: desde diciembre de 2026 los correos salían por SMTP de Gmail y en
 * Railway todos terminaban en «Connection timeout». Railway bloquea el SMTP saliente
 * en los planes Free, Trial y Hobby, así que ningún correo llegaba (ni el aviso de
 * clave al administrador, ni las aprobaciones de préstamo). Un servicio que recibe el
 * correo por HTTPS sí pasa.
 *
 * Orden de elección (proveedorCorreo):
 *   1. RESEND_API_KEY        → API HTTPS de Resend (lo recomendado en Railway).
 *   2. GMAIL_USER + GMAIL_APP_PASSWORD → SMTP de Gmail (sirve en local; en Railway
 *      solo con plan Pro).
 *   3. nada                  → no se envía y queda un aviso en el registro.
 *
 * MAIL_FROM fija el remitente con Resend, por ejemplo «Credifuturo <avisos@midominio.co>».
 * Sin dominio propio verificado Resend solo deja enviar desde onboarding@resend.dev y
 * solo a la dirección dueña de la cuenta de Resend.
 */

const RESEND_URL = 'https://api.resend.com/emails';
const REMITENTE_RESEND_PRUEBA = 'Credifuturo <onboarding@resend.dev>';
const TIEMPO_MAXIMO_MS = 15000;

function proveedorCorreo(env = process.env) {
    if (env.RESEND_API_KEY) return 'resend';
    if (env.GMAIL_USER && env.GMAIL_APP_PASSWORD) return 'gmail';
    return null;
}

const correoConfigurado = (env = process.env) => proveedorCorreo(env) !== null;

function remitente(env = process.env) {
    const proveedor = proveedorCorreo(env);
    if (proveedor === 'resend') return env.MAIL_FROM || REMITENTE_RESEND_PRUEBA;
    if (proveedor === 'gmail') return env.MAIL_FROM || `"Credifuturo Sistema" <${env.GMAIL_USER}>`;
    return null;
}

const comoLista = (to) => (Array.isArray(to) ? to : [to]).filter(Boolean);

/** Cuerpo JSON que espera la API de Resend. Adjuntos: { filename, content: Buffer }. */
function cuerpoResend({ from, to, subject, html, attachments }) {
    const cuerpo = { from, to: comoLista(to), subject, html };
    if (attachments && attachments.length) {
        cuerpo.attachments = attachments.map((a) => ({
            filename: a.filename,
            content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : Buffer.from(String(a.content)).toString('base64'),
        }));
    }
    return cuerpo;
}

/**
 * Envía un correo. Lanza un error si el proveedor lo rechaza; devuelve
 * { enviado: false } si no hay proveedor configurado (no es un error: en local
 * es lo normal).
 *
 * `opciones.env` y `opciones.fetch` existen para las pruebas.
 */
async function enviarCorreo({ to, subject, html, attachments = [] }, opciones = {}) {
    const env = opciones.env || process.env;
    const proveedor = proveedorCorreo(env);
    if (!proveedor) {
        console.warn(`[correo] No hay servicio de correo configurado (RESEND_API_KEY o GMAIL_USER/GMAIL_APP_PASSWORD). No se envió «${subject}».`);
        return { enviado: false, proveedor: null };
    }
    const from = remitente(env);

    if (proveedor === 'resend') {
        const hacerFetch = opciones.fetch || globalThis.fetch;
        const respuesta = await hacerFetch(RESEND_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${env.RESEND_API_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(cuerpoResend({ from, to, subject, html, attachments })),
            signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
        });
        if (!respuesta.ok) {
            let detalle = '';
            try { detalle = (await respuesta.text()).slice(0, 300); } catch { /* sin detalle */ }
            throw new Error(`Resend respondió ${respuesta.status}: ${detalle}`);
        }
        let id = null;
        try { id = (await respuesta.json()).id || null; } catch { /* sin id */ }
        return { enviado: true, proveedor, id };
    }

    // Gmail por SMTP. Se carga aquí para que las pruebas puras no necesiten node_modules.
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD },
        connectionTimeout: TIEMPO_MAXIMO_MS,
    });
    const info = await transporter.sendMail({
        from,
        to: comoLista(to).join(', '),
        subject,
        html,
        attachments: attachments.map((a) => ({ filename: a.filename, content: a.content })),
    });
    return { enviado: true, proveedor, id: info && info.messageId };
}

module.exports = { proveedorCorreo, correoConfigurado, remitente, cuerpoResend, enviarCorreo, RESEND_URL };
