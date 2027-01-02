/**
 * Credifuturo: envío de correo desde tu cuenta de Gmail.
 *
 * Railway no deja salir el correo por SMTP, pero sí por HTTPS. Este script vive en
 * tu cuenta de Google, recibe el correo del servidor de Credifuturo por HTTPS y lo
 * envía desde tu Gmail con MailApp. No necesita cuenta nueva ni dominio propio.
 *
 * Cómo ponerlo a funcionar (una sola vez):
 *   1. Entra a https://script.google.com con tu cuenta de Gmail y crea un proyecto
 *      nuevo. Borra lo que trae y pega todo este archivo.
 *   2. Cambia el valor de SECRETO por una clave larga que inventes (por ejemplo, 30
 *      letras y números al azar). Es la misma que pondrás en Railway como
 *      APPS_SCRIPT_SECRET.
 *   3. Implementar → Nueva implementación → tipo «Aplicación web».
 *        Ejecutar como: Yo.  Quién tiene acceso: Cualquier usuario.
 *      Google te pedirá permiso para enviar correo en tu nombre: acéptalo (si dice
 *      que la app no está verificada, es porque la hiciste tú: «Configuración
 *      avanzada» → «Ir al proyecto»).
 *   4. Copia la «URL de la aplicación web» (termina en /exec). Va en Railway como
 *      APPS_SCRIPT_URL.
 *
 * Si cambias este código, publica una versión nueva en Implementar → Gestionar
 * implementaciones → editar → Versión: nueva. La URL no cambia.
 *
 * Cupo de Google para cuentas personales: unos 100 destinatarios al día.
 */

const SECRETO = 'CAMBIA-ESTA-CLAVE';
const MAX_DESTINATARIOS = 10;

// No repite el texto de ejemplo completo: quien lo cambiaba también aquí dejaba el correo bloqueado.
function claveLista() {
  return SECRETO.length >= 16 && SECRETO.indexOf('CAMBIA-ESTA') !== 0;
}

/** Elige esta función arriba y toca «Ejecutar»: dice si la clave quedó bien, sin mostrarla. */
function revisarClave() {
  Logger.log(claveLista()
    ? 'La clave está bien. Ahora publica una versión nueva.'
    : 'La clave no sirve: tiene ' + SECRETO.length + ' caracteres y debe tener 16 o más, distinta del ejemplo.');
}

function doPost(e) {
  try {
    if (!claveLista()) {
      return responder({ ok: false, error: 'Falta poner una clave de al menos 16 caracteres en SECRETO, o publicar una versión nueva después de ponerla.' });
    }
    const datos = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (datos.secret !== SECRETO) {
      return responder({ ok: false, error: 'Clave incorrecta.' });
    }
    const destinatarios = String(datos.to || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!destinatarios.length || destinatarios.length > MAX_DESTINATARIOS) {
      return responder({ ok: false, error: 'Destinatarios no válidos.' });
    }
    if (MailApp.getRemainingDailyQuota() < destinatarios.length) {
      return responder({ ok: false, error: 'Se acabó el cupo diario de correo de Google.' });
    }
    const adjuntos = (datos.attachments || []).map(function (a) {
      return Utilities.newBlob(Utilities.base64Decode(a.content), a.contentType || 'application/octet-stream', a.filename || 'adjunto');
    });
    MailApp.sendEmail({
      to: destinatarios.join(','),
      subject: String(datos.subject || '(sin asunto)').slice(0, 250),
      htmlBody: String(datos.html || ''),
      name: String(datos.name || 'Credifuturo').slice(0, 60),
      attachments: adjuntos,
    });
    return responder({ ok: true });
  } catch (err) {
    return responder({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

function responder(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}
