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
 *   1. APPS_SCRIPT_URL + APPS_SCRIPT_SECRET → un Google Apps Script en la cuenta de
 *      Gmail del gerente recibe el correo por HTTPS y lo envía con MailApp. No pide
 *      cuenta nueva ni dominio, y llega a cualquier dirección (también a los socios).
 *      El script está en server/scripts/correoAppsScript.gs. Cupo de Google para
 *      cuentas personales: unos 100 destinatarios al día.
 *   2. RESEND_API_KEY        → API HTTPS de Resend.
 *   3. GMAIL_USER + GMAIL_APP_PASSWORD → SMTP de Gmail (sirve en local; en Railway
 *      solo con plan Pro).
 *   4. nada                  → no se envía y queda un aviso en el registro.
 *
 * MAIL_FROM fija el remitente con Resend, por ejemplo «Credifuturo <avisos@midominio.co>».
 * Sin dominio propio verificado Resend solo deja enviar desde onboarding@resend.dev y
 * solo a la dirección dueña de la cuenta de Resend.
 */

const RESEND_URL = 'https://api.resend.com/emails';
const REMITENTE_RESEND_PRUEBA = 'Credifuturo <onboarding@resend.dev>';
const TIEMPO_MAXIMO_MS = 15000;
const NOMBRE_APPS_SCRIPT = 'Credifuturo';
const CONTENIDO_BASE64 = (content) => (Buffer.isBuffer(content) ? content : Buffer.from(String(content))).toString('base64');

function proveedorCorreo(env = process.env) {
    if (env.APPS_SCRIPT_URL && env.APPS_SCRIPT_SECRET) return 'appsscript';
    if (env.RESEND_API_KEY) return 'resend';
    if (env.GMAIL_USER && env.GMAIL_APP_PASSWORD) return 'gmail';
    return null;
}

const correoConfigurado = (env = process.env) => proveedorCorreo(env) !== null;

function remitente(env = process.env) {
    const proveedor = proveedorCorreo(env);
    if (proveedor === 'appsscript') return NOMBRE_APPS_SCRIPT; // el script envía desde la cuenta de Gmail que lo publicó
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
            content: CONTENIDO_BASE64(a.content),
        }));
    }
    return cuerpo;
}

/**
 * Cuerpo JSON que espera server/scripts/correoAppsScript.gs. La clave compartida va
 * en el cuerpo, no en la URL, para que no quede en registros de acceso.
 */
function cuerpoAppsScript({ secreto, to, subject, html, attachments }) {
    return {
        secret: secreto,
        to: comoLista(to).join(','),
        subject,
        html,
        name: NOMBRE_APPS_SCRIPT,
        attachments: (attachments || []).map((a) => ({
            filename: a.filename,
            contentType: a.contentType || (/\.pdf$/i.test(a.filename || '') ? 'application/pdf' : 'application/octet-stream'),
            content: CONTENIDO_BASE64(a.content),
        })),
    };
}

/**
 * Llama al Apps Script publicado como aplicación web. Google responde con una
 * redirección 302 a script.googleusercontent.com; fetch la sigue y ahí está la
 * respuesta JSON del script. Si algo falla, Google a veces devuelve una página
 * HTML con estado 200, por eso solo se da por enviado si llega { ok: true }.
 */
async function enviarPorAppsScript({ to, subject, html, attachments }, env, hacerFetch) {
    if (!/^https:\/\//i.test(env.APPS_SCRIPT_URL)) {
        throw new Error('APPS_SCRIPT_URL debe empezar por https://');
    }
    const respuesta = await hacerFetch(env.APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpoAppsScript({ secreto: env.APPS_SCRIPT_SECRET, to, subject, html, attachments })),
        redirect: 'follow',
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
    let texto = '';
    try { texto = await respuesta.text(); } catch { /* sin cuerpo */ }
    let datos = null;
    try { datos = JSON.parse(texto); } catch { /* no es JSON */ }
    if (!respuesta.ok || !datos || datos.ok !== true) {
        const detalle = (datos && datos.error) || texto.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
        throw new Error(`Apps Script respondió ${respuesta.status}: ${detalle || 'sin detalle'}`);
    }
    return { enviado: true, proveedor: 'appsscript', id: null };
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
        console.warn(`[correo] No hay servicio de correo configurado (APPS_SCRIPT_URL/APPS_SCRIPT_SECRET, RESEND_API_KEY o GMAIL_USER/GMAIL_APP_PASSWORD). No se envió «${subject}».`);
        return { enviado: false, proveedor: null };
    }
    const from = remitente(env);
    const hacerFetch = opciones.fetch || globalThis.fetch;

    if (proveedor === 'appsscript') {
        return enviarPorAppsScript({ to, subject, html, attachments }, env, hacerFetch);
    }

    if (proveedor === 'resend') {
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

module.exports = { proveedorCorreo, correoConfigurado, remitente, cuerpoResend, cuerpoAppsScript, enviarCorreo, RESEND_URL };
