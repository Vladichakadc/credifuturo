const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const Client = require('../models/Client');
const PasswordResetRequest = require('../models/PasswordResetRequest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { verifyToken } = require('../middleware/authMiddleware');
const { validatePassword } = require('../services/passwordPolicy');
const { logSecurityEvent, getClientIp } = require('../services/securityLogger');
const { recordLoginFailure, recordLoginSuccess } = require('../services/bruteForceDetector');
const { sendResetRequestNotification, sendResetCode, tieneCorreoReal } = require('../services/EmailService');
const { correoConfigurado } = require('../services/correo');
const PasswordResetCode = require('../models/PasswordResetCode');
const codigos = require('../services/codigoRecuperacion');

// A07 (Identification and Authentication Failures): protección anti fuerza bruta
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Demasiados intentos. Intente de nuevo en 15 minutos.' },
    handler: (req, res, next, options) => {
        logSecurityEvent('ALERT_RATE_LIMIT_LOGIN', { ip: getClientIp(req) });
        res.status(options.statusCode).json(options.message);
    }
});

const resetLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Demasiadas solicitudes de recuperación. Intente más tarde.' },
    handler: (req, res, next, options) => {
        logSecurityEvent('ALERT_RATE_LIMIT_RESET', { ip: getClientIp(req) });
        res.status(options.statusCode).json(options.message);
    }
});

// A02 (Cryptographic Failures): sin fallback hardcodeado.
// Falla al arrancar si la env var no está configurada.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET no está definido en variables de entorno.');
}

// Login
router.post('/login', loginLimiter, async (req, res) => {
    const { cedula, password } = req.body;
    const ip = getClientIp(req);
    const cedulaTrim = typeof cedula === 'string' ? cedula.trim() : '';
    try {
        if (!cedulaTrim || !password) {
            return res.status(400).json({ message: 'Ingrese su cédula y contraseña.' });
        }
        const user = await Client.findOne({ where: { cedula: cedulaTrim } });
        if (!user) {
            logSecurityEvent('LOGIN_FAIL_USER_NOT_FOUND', { cedula: cedulaTrim, ip });
            recordLoginFailure({ cedula: cedulaTrim, ip, reason: 'USER_NOT_FOUND' });
            return res.status(401).json({ message: 'Credenciales inválidas' });
        }

        if (user.estatus === 'Desactivado') {
            logSecurityEvent('LOGIN_FAIL_DEACTIVATED', { userId: user.id, cedula: cedulaTrim, ip });
            recordLoginFailure({ cedula: cedulaTrim, ip, reason: 'DEACTIVATED' });
            return res.status(403).json({ message: 'Usuario desactivado. No tiene acceso al sistema.' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            logSecurityEvent('LOGIN_FAIL_BAD_PASSWORD', { userId: user.id, cedula: cedulaTrim, ip });
            recordLoginFailure({ cedula: cedulaTrim, ip, reason: 'BAD_PASSWORD' });
            return res.status(401).json({ message: 'Credenciales inválidas' });
        }

        const role = user.role;
        const mustChangePassword = !!user.mustChangePassword;
        logSecurityEvent('LOGIN_SUCCESS', { userId: user.id, cedula: user.cedula, role, ip, mustChangePassword });
        recordLoginSuccess({ cedula: user.cedula, ip });

        const token = jwt.sign(
            { id: user.id, role, name: user.name, customerId: user.customerId, cedula: user.cedula, email: user.email, mustChangePassword },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        res.json({
            token,
            role,
            mustChangePassword,
            user: {
                id: user.id,
                customerId: user.customerId,
                name: user.name,
                surname1: user.surname1,
                surname2: user.surname2,
                cedula: user.cedula,
                email: user.email,
                role,
                mustChangePassword
            }
        });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor: ' + err.message });
    }
});

// Cambiar contraseña (socio autenticado)
router.put('/change-password', verifyToken, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    try {
        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: 'Debe enviar currentPassword y newPassword.' });
        }
        const policyError = validatePassword(newPassword);
        if (policyError) {
            return res.status(400).json({ message: policyError });
        }

        const user = await Client.findByPk(req.user.id);
        if (!user) return res.status(404).json({ message: 'Usuario no encontrado.' });

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            logSecurityEvent('PASSWORD_CHANGE_FAIL_BAD_CURRENT', { userId: user.id, ip: getClientIp(req) });
            return res.status(400).json({ message: 'La contraseña actual es incorrecta.' });
        }

        const hashed = await bcrypt.hash(newPassword, 10);
        await user.update({ password: hashed, mustChangePassword: false });
        logSecurityEvent('PASSWORD_CHANGED', { userId: user.id, ip: getClientIp(req) });

        // Emit new token with mustChangePassword = false
        const newToken = jwt.sign(
            { id: user.id, role: user.role, name: user.name, customerId: user.customerId, cedula: user.cedula, email: user.email, mustChangePassword: false },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        res.json({ ok: true, message: 'Contraseña actualizada correctamente.', token: newToken });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor: ' + err.message });
    }
});

// Deja la solicitud para que el administrador restablezca la clave (el camino de
// siempre). Lo usa /request-reset y, como respaldo, /forgot/start cuando el socio no
// tiene correo real o el código no se pudo enviar.
async function registrarSolicitudAdmin(user) {
    const existing = await PasswordResetRequest.findOne({
        where: { clientId: user.id, status: 'pending' }
    });
    if (existing) return false;
    await PasswordResetRequest.create({
        clientId: user.id,
        cedula: user.cedula,
        nombre: `${user.name} ${user.surname1 || ''}`.trim(),
        email: user.email || null,
        status: 'pending'
    });

    // Solo se avisa (correo + campana in-app) cuando es una solicitud NUEVA.
    // El correo es best-effort; la notificación in-app no depende de ningún
    // servicio externo, así que es el aviso garantizado.
    sendResetRequestNotification(user).catch(err =>
        console.error('[EmailService] Error enviando notificación de reset:', err.message)
    );

    const { notifyAdmins } = require('../services/NotificationService');
    await notifyAdmins({
        type: 'password_reset_requested',
        title: 'Nueva solicitud de restablecimiento',
        message: `${user.name} ${user.surname1 || ''} (cédula ${user.cedula}) solicitó restablecer su contraseña.`.trim(),
        link: '/admin/clients'
    });
    return true;
}

// ── Recuperar la clave sin esperar al administrador ─────────────────────────
// 1. /forgot/start  { cedula }                       → manda un código de 6 cifras al correo del socio
// 2. /forgot/verify { cedula, code, newPassword }    → cambia la clave y deja al socio adentro
// La respuesta de /forgot/start es siempre la misma, exista o no la cédula. Si el
// socio no tiene correo real, o el correo falla, la solicitud pasa al administrador.

const MENSAJE_FORGOT = 'Si la cédula está registrada y tiene un correo, le enviamos un código que vence en '
    + `${codigos.VIGENCIA_MINUTOS} minutos. Si no tiene correo registrado, su solicitud le llega al administrador.`;

const verifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Demasiados intentos. Intente de nuevo en 15 minutos.' },
    handler: (req, res, next, options) => {
        logSecurityEvent('ALERT_RATE_LIMIT_RESET_VERIFY', { ip: getClientIp(req) });
        res.status(options.statusCode).json(options.message);
    }
});

async function enviarCodigoOPasarAlAdmin(user, ip) {
    const { Op } = require('sequelize');
    try {
        if (!correoConfigurado() || !tieneCorreoReal(user.email)) {
            const nueva = await registrarSolicitudAdmin(user);
            logSecurityEvent('PASSWORD_RESET_TO_ADMIN', { userId: user.id, ip, motivo: 'sin_correo', nueva });
            return;
        }
        const haceUnaHora = new Date(Date.now() - 60 * 60 * 1000);
        const recientes = await PasswordResetCode.count({ where: { clientId: user.id, createdAt: { [Op.gte]: haceUnaHora } } });
        if (recientes >= codigos.MAX_CODIGOS_POR_HORA) {
            logSecurityEvent('PASSWORD_RESET_CODE_THROTTLED', { userId: user.id, ip });
            return;
        }
        // Pedir un código nuevo anula los anteriores que sigan vivos.
        await PasswordResetCode.update({ usedAt: new Date() }, { where: { clientId: user.id, usedAt: null } });
        const codigo = codigos.generarCodigo();
        await PasswordResetCode.create({
            clientId: user.id,
            codeHash: codigos.hashCodigo(codigo, user.id, JWT_SECRET),
            expiresAt: codigos.venceEn(),
        });
        try {
            await sendResetCode(user, codigo, codigos.VIGENCIA_MINUTOS);
            logSecurityEvent('PASSWORD_RESET_CODE_SENT', { userId: user.id, ip });
        } catch (err) {
            console.error('[forgot] No se pudo enviar el código, pasa al administrador:', err.message);
            // Se borra el código que no salió: así no sirve ni le gasta al socio uno de los códigos de la hora.
            await PasswordResetCode.destroy({ where: { clientId: user.id, usedAt: null } });
            await registrarSolicitudAdmin(user);
            logSecurityEvent('PASSWORD_RESET_TO_ADMIN', { userId: user.id, ip, motivo: 'correo_fallo' });
        }
    } catch (err) {
        console.error('[forgot] Error preparando la recuperación:', err.message);
    }
}

router.post('/forgot/start', resetLimiter, async (req, res) => {
    const cedula = typeof req.body?.cedula === 'string' ? req.body.cedula.trim() : '';
    const ip = getClientIp(req);
    if (!cedula) return res.status(400).json({ message: 'Ingrese su cédula.' });
    try {
        const user = await Client.findOne({ where: { cedula } });
        logSecurityEvent('PASSWORD_RESET_REQUESTED', { ip, matched: !!user, userId: user?.id || null, via: 'codigo' });
        // Se responde antes de enviar: así la respuesta tarda lo mismo exista o no la
        // cédula, y no se puede saber quién es socio midiendo el tiempo.
        res.json({ ok: true, message: MENSAJE_FORGOT });
        if (user && user.estatus !== 'Desactivado') setImmediate(() => enviarCodigoOPasarAlAdmin(user, ip));
    } catch (err) {
        if (!res.headersSent) res.status(500).json({ error: 'Error del servidor: ' + err.message });
    }
});

router.post('/forgot/verify', verifyLimiter, async (req, res) => {
    const cedula = typeof req.body?.cedula === 'string' ? req.body.cedula.trim() : '';
    const { code, newPassword } = req.body || {};
    const ip = getClientIp(req);
    const INVALIDO = 'El código no es válido o ya venció. Revise el correo más reciente o pida uno nuevo.';
    try {
        if (!cedula || !code || !newPassword) {
            return res.status(400).json({ message: 'Ingrese la cédula, el código y la clave nueva.' });
        }
        // La clave se revisa primero: un error de formato no debe gastar intentos del código.
        const policyError = validatePassword(newPassword);
        if (policyError) return res.status(400).json({ message: policyError });

        const user = await Client.findOne({ where: { cedula } });
        if (!user || user.estatus === 'Desactivado') {
            logSecurityEvent('PASSWORD_RESET_CODE_FAIL', { ip, matched: !!user, motivo: user ? 'desactivado' : 'sin_socio' });
            return res.status(400).json({ message: INVALIDO });
        }
        const registro = await PasswordResetCode.findOne({
            where: { clientId: user.id, usedAt: null },
            order: [['createdAt', 'DESC']]
        });
        const resultado = codigos.verificarCodigo(registro, code, JWT_SECRET);
        if (!resultado.ok) {
            if (registro && resultado.motivo === 'incorrecto') await registro.increment('attempts');
            logSecurityEvent('PASSWORD_RESET_CODE_FAIL', { userId: user.id, ip, motivo: resultado.motivo });
            recordLoginFailure({ cedula, ip, reason: 'RESET_CODE_' + resultado.motivo.toUpperCase() });
            return res.status(400).json({ message: INVALIDO });
        }

        // Se marca usado antes de cambiar la clave: dos envíos al tiempo no pueden usarlo dos veces.
        const [marcados] = await PasswordResetCode.update(
            { usedAt: new Date() },
            { where: { id: registro.id, usedAt: null } }
        );
        if (marcados !== 1) return res.status(400).json({ message: INVALIDO });

        const hashed = await bcrypt.hash(newPassword, 10);
        await user.update({ password: hashed, mustChangePassword: false });
        await PasswordResetRequest.update({ status: 'resolved' }, { where: { clientId: user.id, status: 'pending' } });
        logSecurityEvent('PASSWORD_RESET_SELF', { userId: user.id, ip });
        recordLoginSuccess({ cedula: user.cedula, ip });

        const token = jwt.sign(
            { id: user.id, role: user.role, name: user.name, customerId: user.customerId, cedula: user.cedula, email: user.email, mustChangePassword: false },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        res.json({
            ok: true,
            message: 'Listo, su clave quedó cambiada.',
            token,
            role: user.role,
            mustChangePassword: false,
            user: {
                id: user.id,
                customerId: user.customerId,
                name: user.name,
                surname1: user.surname1,
                surname2: user.surname2,
                cedula: user.cedula,
                email: user.email,
                role: user.role,
                mustChangePassword: false
            }
        });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor: ' + err.message });
    }
});

// Solicitud de recuperación al administrador (el camino de respaldo; sin autenticación)
router.post('/request-reset', resetLimiter, async (req, res) => {
    const { cedula, email } = req.body;
    try {
        if (!cedula && !email) {
            return res.status(400).json({ message: 'Ingrese cédula o correo electrónico.' });
        }

        const where = {};
        if (cedula) where.cedula = cedula.trim();
        else if (email) where.email = email.trim().toLowerCase();

        const user = await Client.findOne({ where });
        logSecurityEvent('PASSWORD_RESET_REQUESTED', {
            ip: getClientIp(req),
            matched: !!user,
            userId: user?.id || null
        });
        if (!user) {
            // Respuesta genérica por seguridad
            return res.json({ ok: true, message: 'Si el dato coincide con un socio registrado, el administrador recibirá la solicitud.' });
        }

        await registrarSolicitudAdmin(user);

        res.json({ ok: true, message: 'Solicitud registrada. El administrador restablecerá su acceso pronto.' });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor: ' + err.message });
    }
});

module.exports = router;
