const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const multer = require('multer');
const { Client, Saving, Soporte, Loan, DisbursedLoan, LoanPayment } = require('../models');
const bcrypt = require('bcryptjs');
const { verifyToken, requireRole, requireFreshPassword } = require('../middleware/authMiddleware');
const { validatePassword, generateTempPassword } = require('../services/passwordPolicy');
const { aISOFondo, hoyISOFondo, anioFondo, ahoraFondo } = require('../services/fechaFondo');

// El año de una cuota, de su fecha máxima (también en las importadas YYYY-DD-MM el año va primero). Forma parte de la
// clave con que se reconoce «la misma cuota»: `mesPago` no trae año, y en un préstamo de más de 12 meses enero de 2026 y
// enero de 2027 son dos cuotas distintas.
const anioDeCuota = (p) => {
    const f = p && p.fechaPagoMax;
    return Number((f instanceof Date ? f.toISOString() : String(f || '')).slice(0, 4)) || 0;
};
const datosSocio = require('../services/datosSocio');
const datosAporte = require('../services/datosAporte');
const { recargoDelAnio, SQL_ANIO_RECARGO, SQL_MES_RECARGO } = require('../services/recargoAhorro');
const { moraDescontadaHasta, moraPorCobrar, ORIGEN_MORA_DESCONTADA } = require('../services/moraAhorro');
const { calcularMoraAhorros } = require('../services/moraAhorroSocios');
const { datosDeAhorro, datosDePrestamo } = require('../services/comprobanteRegistro');
const { correoConfigurado } = require('../services/correo');

// Soporte por correo de cada ahorro, aporte o préstamo que se registra: va al correo del
// gerente con el PDF adjunto (services/comprobanteRegistro.js). Corre después de guardar
// y de responder, así que nunca frena ni tumba el registro; si falla, solo queda en el log.
function enviarSoporteEnSegundoPlano(armarDatos, etiqueta) {
    if (!correoConfigurado()) return;
    setImmediate(async () => {
        try {
            const datos = await armarDatos();
            const r = await require('../services/EmailService').enviarSoporteRegistro(datos);
            if (r && r.enviado) console.log(`[soporte] Soporte de ${etiqueta} enviado al gerente`);
        } catch (e) {
            console.warn(`[soporte] No se pudo enviar el soporte de ${etiqueta}:`, e.message);
        }
    });
}
// Registra la tabla de recargos por mora de cuotas antes de cualquier sync().
require('../models/RecargoMoraCuota');
const tasaSocio = require('../services/tasaSocio');
const { deudaDelSocio } = require('../services/deuda');
const { ahorroPorAnioDelFondo } = require('../services/ahorroPorAnio');
const ahorros = require('../services/ahorros');
const { logSecurityEvent, getClientIp } = require('../services/securityLogger');
const { getLastActivity } = require('../services/sessionActivity');
const { verifyFileMagicBytes, sanitizeFilename } = require('../services/fileValidator');
const { rehacerConcentracion, pesoMayores } = require('../services/concentracionCartera');
const indicadoresCartera = require('../services/indicadoresCartera');

// --- Funciones de Utilidad ---
/**
 * Formatea un string de fecha de AAAA-MM-DD a DD-MM-AAAA.
 * Devuelve el string original si el formato no es el esperado.
 * @param {string | null | undefined} dateString - La fecha en formato AAAA-MM-DD.
 * @returns {string | null | undefined} La fecha en formato DD-MM-AAAA.
 */
const formatDateToDMY = (dateString) => {
    if (!dateString || typeof dateString !== 'string') {
        return dateString;
    }
    const datePart = dateString.split('T')[0]; // Maneja 'AAAA-MM-DDTHH:mm:ss.sssZ'
    const parts = datePart.split('-');
    if (parts.length === 3 && parts[0].length === 4) { // Chequeo básico para AAAA-MM-DD
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return dateString; // Devuelve original si no está en el formato esperado
};

const normalizeEmailPart = (str) => {
    if (!str || typeof str !== 'string') return '';
    const firstWord = str.trim().split(/\s+/)[0];
    return firstWord
        .normalize('NFD')
        .replace(/\p{Mn}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
};

const generateUniqueEmail = async (name, surname1, excludeId = null) => {
    const { Op } = require('sequelize');
    const first = normalizeEmailPart(name);
    const last  = normalizeEmailPart(surname1);
    if (!first && !last) return null;
    const baseLocal = `${first}.${last}`;
    const domain    = '@credifuturo.com';
    let candidate   = `${baseLocal}${domain}`;
    let counter     = 1;
    while (true) {
        const where = { email: candidate };
        if (excludeId) where.id = { [Op.ne]: excludeId };
        const conflict = await Client.findOne({ where });
        if (!conflict) return candidate;
        counter++;
        candidate = `${baseLocal}${counter}${domain}`;
    }
};

// Multer: almacenar archivo en memoria para guardar como BLOB en SQLite
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB máximo
    fileFilter: (req, file, cb) => {
        const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
        if (allowed.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Solo se permiten imágenes (JPG, PNG, GIF, WEBP) y PDF'));
        }
    }
});


// --- Loan Status Validation Helper ---
// La regla vive en services/revisionBase.js, que es quien la comparte con la
// revisión de la base del panel. Aquí se conserva el contrato de siempre: cuántos
// préstamos cerró, y nunca lanza.
async function validateAndFixLoanStatuses() {
    try {
        return (await require('../services/revisionBase').cerrarPrestamosPagados()).length;
    } catch (err) {
        console.error('Error en validateAndFixLoanStatuses:', err);
        return 0;
    }
}

// A01 (Broken Access Control): deny-by-default.
// /my/* lleva su propia auth por ruta. /dashboard-stats lo puede leer cualquier socio
// autenticado (el panel de Inicio lo comparte). /executive-stats y /savings-evolution
// se suman por la misma razón: sus agregados alimentan Nuestro Fondo (/dashboard/fondo), la vista
// de solo lectura para socios, y /dashboard-stats también el Panel Principal (/dashboard/panel-principal,
// DashboardHome). El resto exige rol admin.
// A07: ademas exigimos que el usuario no tenga mustChangePassword pendiente.
// /year-comparison acompaña a /dashboard-stats: alimenta el mismo Panel de
// Nuestro Fondo (antes Inteligencia Financiera), que se monta en /dashboard/fondo para socios.
// Son agregados por año/mes del fondo, sin nombres ni cédulas de nadie.
// /anios-fondo es la lista de años que ofrece el filtro de años de esas mismas pantallas: solo años, sin datos de nadie.
const READ_ONLY_FOR_ALL = new Set(['/dashboard-stats', '/executive-stats', '/savings-evolution', '/year-comparison', '/anios-fondo']);
const READ_ONLY_PREFIXES = ['/settings/'];

// Cédulas del antiguo grupo beta (Lady Torres, Xiomara Rojas, Leonardo Rojas). El Reparto de Utilidades salió de beta el
// 13 dic 2026 y ya no depende de esta lista; la siguen usando otras consultas más abajo.
const BETA_CEDULAS = new Set(['36304875', '52496873', '79863805']); // Lady Torres, Xiomara Rojas, Leonardo Rojas

// El Buzón de Propuestas es de TODOS los socios: la razón de que exista es que
// cualquiera pueda proponer y que la propuesta se vea, porque lo que se decide en
// asamblea afecta a todos por igual.
//
// Escribir un estado o borrar una propuesta NO está aquí: caen al gate por
// defecto (solo admin). El socio propone y vota; el comité resuelve.
const SOCIO_ROUTES = [
    // Listar y leer informes. Cualquiera autenticado puede pedirlos: QUÉ ve cada
    // quien lo decide el propio handler, que es donde está la información para
    // decidirlo — el institucional lo ve la Junta, y el personal, su dueño. Un
    // gate por ruta no puede distinguir eso, porque depende del archivo.
    // El DELETE no está aquí: cae al gate por defecto (solo admin).
    { method: 'GET', path: '/informes' },
    { method: 'GET', test: p => /^\/informes\/[^/]+$/.test(p) },
    { method: 'GET', path: '/propuestas' },
    { method: 'POST', path: '/propuestas' },
    { method: 'PUT', test: p => /^\/propuestas\/\d+\/voto$/.test(p) },
    { method: 'PUT', test: p => /^\/propuestas\/\d+$/.test(p) },
];

// Junta Administrativa del fondo: gerente (admin) + subgerente + tesorera. Un
// préstamo solo se puede desembolsar cuando los 3 hayan votado y los 3 hayan
// aprobado — ver PUT /loan-requests/:id/vote. El gerente entra por role==='admin';
// los otros dos, por cédula (igual que BETA_CEDULAS). Desde el 14 dic 2026 la
// subgerente y la tesorera también son admin (services/promocionAdministradores.js):
// getJuntaClientIds() quita los repetidos, así que la Junta sigue siendo de 3.
const JUNTA_CEDULAS = new Set(['79863805', '52496873']); // Leonardo Rojas (Subgerente), Xiomara Rojas (Tesorera)
function isJuntaMember(user) {
    return user?.role === 'admin' || JUNTA_CEDULAS.has(user?.cedula);
}
function requireJuntaMember(req, res, next) {
    if (isJuntaMember(req.user)) return next();
    return res.status(403).json({ error: 'Esta función es exclusiva de la Junta Administrativa.' });
}
async function getJuntaClientIds() {
    const admins = await Client.findAll({ where: { role: 'admin' }, attributes: ['id'] });
    const otros = await Client.findAll({ where: { cedula: Array.from(JUNTA_CEDULAS) }, attributes: ['id'] });
    return [...new Set([...admins.map(a => a.id), ...otros.map(o => o.id)])];
}
const JUNTA_ROUTES = [
    // El reparto de TODOS los socios (nombres, cédulas y capital de cada uno). Pedido de Vladi (13 dic 2026): el
    // Reparto de Utilidades sale de beta para todos, pero «solo se mostrará los datos de rentabilidad del socio, no de
    // todos; esto es solo para la junta». El socio corriente lee lo suyo en GET /my/reparto.
    { method: 'GET', path: '/savings/ranking' },
    { method: 'GET', path: '/loan-requests' },
    { method: 'GET', test: p => /^\/loan-requests\/\d+$/.test(p) },
    // Las cuotas del préstamo de una solicitud del Historial (15 dic 2026): las reales si ya se desembolsó, las
    // proyectadas si no. Solo lectura; la Junta ya ve el cronograma proyectado de cada solicitud que vota.
    { method: 'GET', test: p => /^\/loan-requests\/\d+\/cuotas$/.test(p) },
    { method: 'PUT', test: p => /^\/loan-requests\/\d+\/vote$/.test(p) },
    // Corregir una solicitud mal diligenciada. Va aquí y no en el gate por defecto
    // porque la Junta es quien la revisa: obligarla a pedirle al gerente que arregle
    // un cero de más convertiría una corrección de treinta segundos en dos pasos.
    // El handler se encarga de lo que sí es delicado: solo mientras esté pendiente, y
    // borrando los votos si cambian las condiciones económicas.
    { method: 'PUT', test: p => /^\/loan-requests\/\d+$/.test(p) },
    { method: 'GET', test: p => /^\/clients\/\d+\/loan-capacity$/.test(p) },
    { method: 'GET', path: '/junta/members' },

    // Las dos matrices de control. La Junta aprueba créditos y responde por la
    // cartera, así que necesita ver el comportamiento de cada socio: quién
    // ahorra al día y quién lleva cuotas en descubierto. Son de solo lectura y
    // calculan sobre datos que la Junta ya consulta al votar una solicitud;
    // ninguna de las dos permite escribir. Aplicar un abono o repartir un pago
    // sigue cayendo al gate por defecto, que es solo admin.
    { method: 'GET', path: '/savings/matriz' },
    { method: 'GET', path: '/payments/matriz' },
    // El detalle que abre una casilla de la matriz de ahorros. Va aquí para que
    // la Junta vea exactamente la misma pantalla que el gerente: media función
    // —la rejilla sí, el detalle no— confunde más que ayuda, y el dato que
    // añade es el mismo que la matriz ya agrega, solo que movimiento a
    // movimiento. No expone nada nuevo del socio: la identidad que devuelve es
    // la que la propia matriz ya muestra, y del soporte solo el nombre.
    { method: 'GET', path: '/savings/list' },
    // Lo retenido del reparto, año por año, con su destino: la Junta ya ve el
    // panel del reparto y esta es la cifra que tendría que poder citar en un
    // acta. Solo lectura; registrarlo (POST) sigue siendo del gerente.
    { method: 'GET', path: '/reparto/retenciones' },
    { method: 'GET', path: '/reparto/registrados' },
];

router.use((req, res, next) => {
    if (req.path.startsWith('/my/')) return next();
    if (req.method === 'GET' && (READ_ONLY_FOR_ALL.has(req.path) || READ_ONLY_PREFIXES.some(p => req.path.startsWith(p)))) {
        return verifyToken(req, res, () => requireFreshPassword(req, res, next));
    }
    const socioRoute = SOCIO_ROUTES.some(r => r.method === req.method && (r.path === req.path || (r.test && r.test(req.path))));
    if (socioRoute) {
        return verifyToken(req, res, () => requireFreshPassword(req, res, next));
    }
    const juntaRoute = JUNTA_ROUTES.some(r => r.method === req.method && (r.path === req.path || (r.test && r.test(req.path))));
    if (juntaRoute) {
        return verifyToken(req, res, () => requireFreshPassword(req, res, () => requireJuntaMember(req, res, next)));
    }
    verifyToken(req, res, () =>
        requireFreshPassword(req, res, () =>
            requireRole('admin')(req, res, next)
        )
    );
});

// --- Clients ---
router.get('/clients', async (req, res) => {
    try {
        const clients = await Client.findAll({
            attributes: { exclude: ['password'] } // A02: no exponer hashes bcrypt
        });
        res.json(clients);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Construye el `where` de búsqueda/filtro de socios a partir del query string.
// Centraliza los Op.like/Op.in que antes estaban duplicados en varios endpoints.
// Params soportados (todos opcionales): q, estatus, tipoCliente, socioFundador,
// ciudad. `estatus`/`tipoCliente`/`ciudad` aceptan lista separada por comas.
function buildClientWhere(query = {}) {
    const { Op } = require('sequelize');
    const and = [];

    const q = (query.q || '').trim();
    if (q) {
        and.push({
            [Op.or]: [
                { name: { [Op.like]: `%${q}%` } },
                { surname1: { [Op.like]: `%${q}%` } },
                { surname2: { [Op.like]: `%${q}%` } },
                { cedula: { [Op.like]: `%${q}%` } },
                { customerId: { [Op.like]: `%${q}%` } },
                { email: { [Op.like]: `%${q}%` } }
            ]
        });
    }

    const addIn = (field, value) => {
        if (value === undefined || value === null || String(value).trim() === '') return;
        const arr = String(value).split(',').map(s => s.trim()).filter(Boolean);
        if (arr.length === 1) and.push({ [field]: arr[0] });
        else if (arr.length > 1) and.push({ [field]: { [Op.in]: arr } });
    };
    addIn('estatus', query.estatus);
    addIn('tipoCliente', query.tipoCliente);
    addIn('socioFundador', query.socioFundador);
    addIn('ciudad', query.ciudad);

    return and.length ? { [Op.and]: and } : {};
}

// GET /clients/list - Lista de socios para tabla (ordenada por PK ASC).
// Compatibilidad: sin params de paginación devuelve TODOS los socios como antes
// (misma forma { ok, data, total }); con ?page/?limit pagina y añade page/limit.
router.get('/clients/list', async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const paginate = req.query.page !== undefined || req.query.limit !== undefined;
        const sinTasa = String(req.query.sinTasa) === 'true' || String(req.query.sinTasa) === '1';
        const whereClause = buildClientWhere(req.query);

        const clients = await Client.findAll({
            where: whereClause,
            // Order by customerId (official business PK) as integer for correct sorting
            order: [[require('sequelize').Sequelize.literal('CAST(customerId AS INTEGER)'), 'ASC']],
            attributes: { exclude: ['password'] } // No exponer contraseñas hasheadas
        });

        // Normalizar datos: trim strings, nulls seguros, fechas ISO
        const normalizedData = clients.map(c => {
            const raw = c.toJSON();
            const normalized = {};
            for (const [key, value] of Object.entries(raw)) {
                if (typeof value === 'string') {
                    normalized[key] = value.trim();
                } else if (value === undefined) {
                    normalized[key] = null;
                } else {
                    normalized[key] = value;
                }
            }

            // Formatear fecha a DD-MM-AAAA
            normalized.fechaPrestamo = formatDateToDMY(normalized.fechaPrestamo);
            return normalized;
        });

        // Calcular % Préstamos efectivo: préstamo activo del año actual tiene prioridad
        // sobre el valor manual almacenado en el socio. Se acota la consulta a los
        // socios devueltos (evita traer préstamos de socios que no están en la lista).
        const DisbursedLoan = require('../models/DisbursedLoan');
        const anioActual = anioFondo();
        const clientIds = clients.map(c => c.id);
        const prestamosActivos = clientIds.length ? await DisbursedLoan.findAll({
            where: {
                anioDesembolso: anioActual,
                estado: { [Op.in]: ['Activo', 'Vigente', 'Pendiente'] },
                clientId: { [Op.in]: clientIds }
            },
            attributes: ['clientId', 'interesMensual']
        }) : [];
        // Mapa clientId → interesMensual del préstamo más reciente del año
        const loanRateMap = {};
        prestamosActivos.forEach(l => {
            if (l.clientId && !loanRateMap[l.clientId]) {
                loanRateMap[l.clientId] = parseFloat(l.interesMensual || 0);
            }
        });

        normalizedData.forEach(client => {
            const loanRate = loanRateMap[client.id];
            if (loanRate !== undefined && loanRate > 0) {
                // Convertir decimal a porcentaje (0.015 → 1.5)
                client.porcentajeEfectivo = parseFloat((loanRate * 100).toFixed(4));
                client.porcentajeFuente = 'loan';
            } else if (client.porcentajePrestamo !== null && client.porcentajePrestamo !== undefined) {
                client.porcentajeEfectivo = parseFloat((client.porcentajePrestamo * 100).toFixed(4));
                client.porcentajeFuente = 'manual';
            } else {
                client.porcentajeEfectivo = null;
                client.porcentajeFuente = null;
            }
        });

        // Filtro "sin tasa asignada": se aplica sobre la tasa EFECTIVA ya calculada
        // (ni manual ni por préstamo activo), por eso va aquí y no en el where SQL.
        let result = sinTasa
            ? normalizedData.filter(c => c.porcentajeEfectivo === null)
            : normalizedData;

        const total = result.length;
        let page = 1;
        let limit = total;
        if (paginate) {
            page = Math.max(1, parseInt(req.query.page, 10) || 1);
            limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 20, 500));
            const start = (page - 1) * limit;
            result = result.slice(start, start + limit);
        }

        res.json({
            ok: true,
            data: result,
            total,
            page,
            limit
        });
    } catch (err) {
        console.error('Error en /clients/list:', err);
        res.status(500).json({ ok: false, error: err.message, data: [], total: 0 });
    }
});

router.get('/clients/cedula/:cedula', async (req, res) => {
    try {
        const client = await Client.findOne({
            where: { cedula: req.params.cedula },
            attributes: { exclude: ['password'] } // A02: no exponer hashes bcrypt
        });
        if (!client) return res.status(404).json({ error: 'Socio no encontrado con esa cédula.' });
        res.json(client);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/clients', async (req, res) => {
    try {
        const {
            cedula, name, surname1, surname2, email, password,
            genero, pais, ciudad, tipoCliente, socioFundador,
            referido, cargo, fechaIngreso, fechaBaja, estatus, customerId,
            porcentajePrestamo
        } = req.body;

        // Cada dato con su formato (services/datosSocio.js, espejo del formulario):
        // cédula solo con dígitos —es el usuario del login, que la busca tal
        // cual—, nombres y ciudad con mayúscula inicial, correo en minúsculas.
        const hoy = hoyISOFondo();
        const datos = datosSocio.normalizarSocio({
            cedula, name, surname1, surname2, email, genero, pais, ciudad,
            socioFundador, referido, cargo, fechaIngreso, fechaBaja, estatus,
            customerId, porcentajePrestamo,
        });
        if (!datos.fechaIngreso) datos.fechaIngreso = hoy;
        if (!datos.estatus) datos.estatus = 'Activo';
        if (!datos.socioFundador) datos.socioFundador = datosSocio.fundadorPorFecha(datos.fechaIngreso);
        const errores = datosSocio.validarSocio(datos, { nuevo: true, hoy });
        if (Object.keys(errores).length) {
            return res.status(400).json({ error: Object.values(errores).join(' '), errores });
        }

        const existing = await Client.findOne({ where: { cedula: datos.cedula } });
        if (existing) {
            return res.status(400).json({ error: 'Ya existe un socio registrado con esta cédula.' });
        }

        let nextCustomerId = datos.customerId;
        if (!nextCustomerId) {
            const lastClient = await Client.findOne({
                where: { customerId: { [require('sequelize').Op.ne]: null } },
                order: [
                    [require('sequelize').Sequelize.literal('CAST(customerId AS INTEGER)'), 'DESC'],
                    ['customerId', 'DESC']
                ]
            });
            nextCustomerId = lastClient ? (parseInt(lastClient.customerId) + 1).toString() : "1";
        }

        // A07: sin contraseña por defecto compartida. Si el admin no la provee,
        // generamos una temporal aleatoria que cumple política y la devolvemos
        // UNA SOLA VEZ en la respuesta para que se la comunique al socio.
        const providedPassword = password && String(password).trim();
        let tempPasswordForResponse = null;
        if (providedPassword) {
            const policyError = validatePassword(providedPassword);
            if (policyError) return res.status(400).json({ error: policyError });
        } else {
            tempPasswordForResponse = generateTempPassword();
        }
        const hashedPassword = await bcrypt.hash(providedPassword || tempPasswordForResponse, 10);

        let resolvedEmail = (datos.email === '' || datos.email === 'null' || datos.email === 'undefined') ? null : datos.email;
        if (!resolvedEmail) {
            resolvedEmail = await generateUniqueEmail(datos.name, datos.surname1);
        }

        const newClient = await Client.create({
            customerId: nextCustomerId,
            cedula: datos.cedula,
            name: datos.name,
            surname1: datos.surname1,
            surname2: datos.surname2 || null,
            email: resolvedEmail,
            password: hashedPassword,
            role: 'user',
            genero: datos.genero || null,
            pais: datos.pais || null,
            ciudad: datos.ciudad || null,
            tipoCliente,
            socioFundador: datos.socioFundador,
            referido: datos.referido || null,
            cargo: datos.cargo || null,
            fechaIngreso: datos.fechaIngreso,
            fechaBaja: datos.fechaBaja || null,
            estatus: datos.estatus,
            // La tasa de perfil del socio (la que usa el Simulador) faltaba en
            // esta lista: el formulario de alta la enviaba y Client.create la
            // descartaba en silencio, así que el socio quedaba creado siempre
            // sin tasa y sin ningún aviso de que se había perdido.
            //
            // Ya viene validada (decimal entre 0 y 0,10). Vacío es "sin tasa
            // asignada" (null), no 0 %, que sería una tasa real de cero.
            porcentajePrestamo: (datos.porcentajePrestamo === undefined || datos.porcentajePrestamo === null || datos.porcentajePrestamo === '')
                ? null
                : Number(datos.porcentajePrestamo),
            mustChangePassword: true
        });
        logSecurityEvent('CLIENT_CREATED', { actorId: req.user?.id, newClientId: newClient.id, ip: getClientIp(req) });
        // Un socio que ingresa este año arranca en 1,6 % (services/tasaSocio.js).
        await tasaSocio.recalcular({ clientIds: [newClient.id], notificar: false });
        await newClient.reload();
        const safeClient = newClient.toJSON();
        delete safeClient.password;
        // tempPassword se devuelve solo si el admin no proveyó una — debe comunicársela al socio
        res.status(201).json({ ...safeClient, tempPassword: tempPasswordForResponse });
    } catch (err) {
        console.error("Error creating client:", err);
        if (err.name === 'SequelizeValidationError') {
            const messages = err.errors.map(e => e.message).join(', ');
            return res.status(400).json({ error: `Datos inválidos: ${messages}` });
        }
        if (err.name === 'SequelizeUniqueConstraintError') {
            const field = err.errors[0].path;
            const value = err.errors[0].value;
            return res.status(409).json({ error: `El valor '${value}' para '${field}' ya está registrado.` });
        }
        res.status(400).json({ error: err.message });
    }
});

// A08 (Software and Data Integrity Failures): whitelist explícita de campos
// editables. Bloquea mass-assignment de role, customerId, password,
// mustChangePassword, externalId, idVm, etc.
//
// pickFields(body, allowed) → solo conserva las llaves de la whitelist.
// Aplicar antes de cualquier .update(body) o .create({ ...body }) directo.
function pickFields(body, allowed) {
    if (!body || typeof body !== 'object') return {};
    const out = {};
    for (const k of allowed) {
        if (body[k] !== undefined) out[k] = body[k];
    }
    return out;
}

// Ahorros que NO son aporte inicial — a prueba de nulos.
//
// El filtro natural, `type: { [Op.ne]: 'Aporte Inicial' }`, tiene una trampa:
// en SQL `NULL != 'Aporte Inicial'` no se evalúa como verdadero sino como NULL,
// así que TODA fila con `type` nulo queda fuera sin que nadie lo note. Y esas
// filas existen: las devoluciones anuales de intereses se guardaron sin `type`.
//
// El efecto era que un socio no veía sus propias devoluciones en el extracto
// (el admin sí, porque su pantalla pide `type=Todos`, que quita el filtro
// entero), su saldo no cuadraba con la suma de sus movimientos —el saldo se
// calcula sin filtrar por tipo— y un ahorro con tipo nulo no contaba como
// cubierto al evaluar la mora.
const NO_ES_APORTE_INICIAL = () => {
    const { Op } = require('sequelize');
    return { [Op.or]: [{ [Op.ne]: 'Aporte Inicial' }, { [Op.is]: null }] };
};

// Filas cuyo período ACREDITADO es ese año: `anioAbonado`, o `year` en las filas viejas que no
// lo traen. Así «ya pagó este mes» mira la cuota (enero de 2027) y no el año en que se consignó
// (diciembre de 2026). Mismo criterio que `anioDeLaCuota` del cliente.
const MISMO_ANIO_DE_CUOTA = (anio) => {
    const { Op } = require('sequelize');
    return {
        [Op.or]: [
            { anioAbonado: anio },
            { [Op.and]: [{ [Op.or]: [{ anioAbonado: null }, { anioAbonado: 0 }] }, { year: anio }] },
        ],
    };
};
const { anioCuotaDelCuerpo } = ahorros;

// ── Movimientos de concepto vs. abonos del socio ──────────────────────
//
// En la tabla de ahorros conviven dos cosas distintas. Un ABONO es plata que
// el socio consigna, y solo sobre él tiene sentido la penalización por pagar
// tarde. Un MOVIMIENTO DE CONCEPTO —devolución de ahorros, descuento anual por
// mora, distribución de intereses— lo mueve el fondo, no el socio: no se
// "paga tarde" una devolución.
//
// El estado se normaliza (minúsculas, sin tildes) porque viene del histórico en
// Excel y no tiene una redacción única; es el mismo criterio con el que la
// pantalla del socio clasifica sus movimientos, para que las dos no discrepen.
const { normalizarEstado } = ahorros;

const esMovimientoDeConcepto = (status, monto) => {
    const t = normalizarEstado(status);
    if (t.includes('devolucion') || t.includes('distribucion')
        || t.includes('descuento') || t.includes('penaliz')) return true;
    // Un importe negativo nunca es un abono, aunque su estado no lo diga.
    return Number(monto) < 0;
};

// Hasta qué día ya se le descontó la mora de las utilidades de ese año (services/moraAhorro.js). Sin esto, pagar en
// enero la cuota de diciembre volvía a cobrar los días que el reparto ya había cobrado.
const moraYaDescontada = async (clientId, anio) => {
    if (!clientId) return null;
    const filas = await Saving.findAll({
        where: { clientId, origen: ORIGEN_MORA_DESCONTADA },
        attributes: ['clientId', 'origen', 'anioAbonado', 'year', 'date'], raw: true,
    });
    return moraDescontadaHasta(filas, { clientId, anio });
};

// Importe de dinero recibido por API. Descarta NaN e Infinity, que `parseFloat`
// sí acepta ("Infinity" es una cadena válida para él) y que en una columna
// DECIMAL quedarían guardados como un valor sin sentido.
const importeValido = (valor, porDefecto) => {
    const n = parseFloat(valor);
    return Number.isFinite(n) ? n : porDefecto;
};

// La versión SQL de lo anterior: "esta fila es un abono del socio".
//
// Hace falta para detectar si el socio YA pagó un mes —lo que exime de mora al
// siguiente pago de ese mes—. Sin esta condición, una devolución o un descuento
// registrados en el mismo mes contarían como si el socio hubiera abonado, y le
// perdonarían la mora a un pago que sí llegó tarde.
//
// Se comparan fragmentos sin la primera letra ('evoluc' en vez de 'devoluc')
// para que un estado con tilde —"Devolución"— también coincida.
const ES_ABONO_DEL_SOCIO = () => {
    const { Op } = require('sequelize');
    return {
        amount: { [Op.gt]: 0 },
        status: {
            [Op.or]: [
                { [Op.is]: null },
                {
                    [Op.and]: [
                        { [Op.notLike]: '%evoluc%' },
                        { [Op.notLike]: '%istribuc%' },
                        { [Op.notLike]: '%escuent%' },
                        { [Op.notLike]: '%enaliz%' },
                        // Un saldo a favor de un préstamo pasado al ahorro suma, pero no es el
                        // ahorro del mes del socio (services/ahorros.js, ESTADO_SALDO_A_FAVOR).
                        { [Op.notLike]: '%aldo a favor%' },
                    ],
                },
            ],
        },
    };
};

const ALLOWED_CLIENT_FIELDS = [
    'cedula', 'name', 'surname1', 'surname2', 'email',
    'genero', 'pais', 'ciudad', 'tipoCliente', 'socioFundador',
    'referido', 'cargo', 'fechaIngreso', 'fechaBaja', 'estatus',
    'porcentajePrestamo'
];

// El vocabulario de `estatus` (Activo, Desactivado) y el formato del resto de
// campos del socio viven en services/datosSocio.js: SQLite no fuerza el ENUM del
// modelo, así que se valida a mano en create/update.

const ALLOWED_DISBURSED_LOAN_FIELDS = [
    'clientId', 'estado', 'fechaPrestamo', 'mesDesembolso', 'anioDesembolso',
    'valorPrestado', 'cuotas', 'interesMensual', 'diasPagoMax', 'itemQuantity',
    'banco', 'numeroTransaccion', 'cuentaAhorros', 'observaciones',
    // legacy
    'socio', 'fechaDesembolso', 'monto', 'cuenta'
    // NOTA: 'idVm' y 'orderId' deliberadamente excluidos — no cambian por API.
];

const ALLOWED_LOAN_PAYMENT_FIELDS = [
    'clientId', 'mesDesembolso', 'saldoInicial', 'cuotasPrestamo',
    'interesMensual', 'valorInteresesAmortizados', 'fechaPagoMax', 'mesPago',
    'valorCuotaVariable', 'estado', 'valorCuotaPago', 'saldoFinal',
    'itemQuantity', 'banco', 'numeroTransaccion', 'cuentaAhorros',
    'observaciones', 'idVm', 'estadoPrestamo', 'esPrepago'
    // NOTA: 'externalId' deliberadamente excluido — se autogenera en POST.
];

/** Lo que el administrador dijo que fue el pago —cuotas completas o abono a capital—, o null si no lo dijo. */
const intencionDelPago = (body) => (['cubrir-cuotas', 'abonar-capital'].includes(body && body.intencionPago) ? body.intencionPago : null);

router.put('/clients/:id', async (req, res) => {
    try {
        const client = await Client.findByPk(req.params.id);
        if (!client) return res.status(404).json({ error: 'Socio no encontrado' });

        // Rechaza cambios de contraseña por este endpoint — existe /clients/:id/reset-password
        if (req.body.password !== undefined) {
            return res.status(400).json({
                error: 'Use /clients/:id/reset-password para cambiar contraseñas.'
            });
        }

        const tasaAnterior = client.porcentajePrestamo;
        // Snapshot previo (solo campos editables) para la traza de auditoría
        const beforeSnapshot = pickFields(client.toJSON(), ALLOWED_CLIENT_FIELDS);

        // Solo se toca —y se valida— lo que cambió (services/datosSocio.js). Un
        // formulario reenvía todos los campos; un dato heredado que nadie editó
        // no debe frenar la corrección de otro ni reescribirse en silencio.
        const recibidos = pickFields(req.body, ALLOWED_CLIENT_FIELDS);
        if (recibidos.fechaBaja === 'Invalid date') recibidos.fechaBaja = '';
        const updates = datosSocio.normalizarSocio(datosSocio.soloCambios(recibidos, beforeSnapshot));
        const errores = datosSocio.validarSocio(updates, { hoy: hoyISOFondo(), original: beforeSnapshot });
        if (Object.keys(errores).length) {
            return res.status(400).json({ error: Object.values(errores).join(' '), errores });
        }
        for (const k of ['fechaBaja', 'email', 'surname2', 'genero', 'pais', 'ciudad', 'referido', 'cargo', 'socioFundador']) {
            if (updates[k] === '' || updates[k] === 'null') updates[k] = null;
        }
        if (updates.porcentajePrestamo === '') updates.porcentajePrestamo = null;
        if (updates.porcentajePrestamo != null) updates.porcentajePrestamo = Number(updates.porcentajePrestamo);
        await client.update(updates);

        // Auditoría: registra qué campos cambiaron (antes → después), sin secretos
        const changed = {};
        for (const k of Object.keys(updates)) {
            if (String(beforeSnapshot[k] ?? '') !== String(updates[k] ?? '')) {
                changed[k] = { from: beforeSnapshot[k] ?? null, to: updates[k] ?? null };
            }
        }
        if (Object.keys(changed).length) {
            logSecurityEvent('CLIENT_UPDATED', { actorId: req.user?.id, clientId: client.id, cedula: client.cedula, changed, ip: getClientIp(req) });
        }

        // Notifica al socio solo si su tasa asignada realmente cambió a un valor
        // nuevo (no cuando se limpia/deja en null, ni en ediciones de otros campos).
        if ('porcentajePrestamo' in updates && client.porcentajePrestamo != null
            && Number(tasaAnterior) !== Number(client.porcentajePrestamo)) {
            const { createNotification } = require('../services/NotificationService');
            await createNotification({
                clientId: client.id,
                type: 'tasa_actualizada',
                title: 'Tu tasa de interés fue actualizada',
                message: `El comité definió tu nueva tasa mensual: ${(Number(client.porcentajePrestamo) * 100).toFixed(2)}%.`,
                link: '/dashboard/mis-creditos'
            });
        }

        // Cambiar la fecha de ingreso puede cambiar la tasa de sus préstamos nuevos.
        if ('fechaIngreso' in updates) {
            await tasaSocio.recalcular({ clientIds: [client.id] });
            await client.reload();
        }

        const safe = client.toJSON();
        delete safe.password;
        res.json(safe);
    } catch (err) {
        console.error("Error updating client:", err);
        if (err.name === 'SequelizeValidationError') {
            const messages = err.errors.map(e => e.message).join(', ');
            return res.status(400).json({ error: `Datos inválidos: ${messages}` });
        }
        if (err.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ error: 'Ya existe otro socio con este dato único (Cédula/Email).' });
        }
        res.status(400).json({ error: err.message });
    }
});

// DELETE /clients/:id — por defecto DESACTIVA (soft-delete reversible vía
// estatus/fechaBaja), preservando el historial financiero del socio. El borrado
// físico (?hard=true) solo se permite si el socio no tiene NINGÚN registro
// financiero. Ambas ramas dejan traza de auditoría.
router.delete('/clients/:id', async (req, res) => {
    try {
        const client = await Client.findByPk(req.params.id);
        if (!client) return res.status(404).json({ error: 'Socio no encontrado' });

        const hard = String(req.query.hard) === 'true';

        if (hard) {
            const LoanRequest = require('../models/LoanRequest');
            const [savingsCount, loansCount, disbCount, payCount, reqCount] = await Promise.all([
                Saving.count({ where: { clientId: req.params.id } }),
                Loan.count({ where: { clientId: req.params.id } }),
                DisbursedLoan.count({ where: { clientId: req.params.id } }),
                LoanPayment.count({ where: { clientId: req.params.id } }),
                LoanRequest.count({ where: { clientId: req.params.id } })
            ]);
            if (savingsCount || loansCount || disbCount || payCount || reqCount) {
                return res.status(400).json({
                    error: 'No se puede eliminar definitivamente un socio con registros financieros (ahorros, préstamos, cuotas o solicitudes). Use la desactivación.'
                });
            }
            await client.destroy();
            logSecurityEvent('CLIENT_HARD_DELETED', { actorId: req.user?.id, clientId: client.id, cedula: client.cedula, ip: getClientIp(req) });
            return res.json({ message: 'Socio eliminado definitivamente', mode: 'hard' });
        }

        // Soft-delete: desactivar (reversible)
        if (client.estatus === 'Desactivado') {
            return res.status(400).json({ error: 'El socio ya está desactivado.' });
        }
        const before = { estatus: client.estatus, fechaBaja: client.fechaBaja };
        // Fecha de NEGOCIO: en Colombia, no en el UTC del contenedor. Con
        // toISOString() una baja registrada de noche quedaba fechada mañana.
        await client.update({ estatus: 'Desactivado', fechaBaja: hoyISOFondo() });
        logSecurityEvent('CLIENT_DEACTIVATED', {
            actorId: req.user?.id, clientId: client.id, cedula: client.cedula,
            before, after: { estatus: 'Desactivado', fechaBaja: client.fechaBaja }, ip: getClientIp(req)
        });
        res.json({ message: 'Socio desactivado con éxito', mode: 'soft', estatus: 'Desactivado' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/clients/search', async (req, res) => {
    try {
        const { query } = req.query;
        if (!query) return res.json([]);

        const { Op } = require('sequelize');
        const clients = await Client.findAll({
            where: {
                [Op.or]: [
                    { name: { [Op.like]: `%${query}%` } },
                    { surname1: { [Op.like]: `%${query}%` } },
                    { surname2: { [Op.like]: `%${query}%` } },
                    { cedula: { [Op.like]: `%${query}%` } }
                ]
            },
            attributes: { exclude: ['password'] } // A02: no exponer hashes bcrypt
        });
        res.json(clients);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// GET /clients/:id — un socio por PK (sin hash). Registrado DESPUÉS de las rutas
// literales (/clients/list, /search, /cedula/:cedula) para no ensombrecerlas.
router.get('/clients/:id', async (req, res) => {
    try {
        const client = await Client.findByPk(req.params.id, {
            attributes: { exclude: ['password'] } // A02: no exponer hashes bcrypt
        });
        if (!client) return res.status(404).json({ error: 'Socio no encontrado' });
        res.json(client);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/clients/:id/balance', async (req, res) => {
    try {
        const clientId = req.params.id;

        // Calculate total savings
        const totalSavings = await Saving.sum('amount', { where: { clientId } }) || 0;

        // Deuda = capital que debe hoy de sus préstamos vigentes (services/deuda.js). Antes era
        // «todo lo desembolsado − todo lo pagado», que no correspondía a nada que el socio debiera.
        const deuda = await deudaDelSocio(clientId);

        const balance = totalSavings;

        res.json({
            balance: parseFloat(balance).toFixed(2),
            debt: parseFloat(deuda.total).toFixed(2),
            debtCapital: parseFloat(deuda.capital).toFixed(2),
            debtIntereses: parseFloat(deuda.intereses).toFixed(2),
            totalSavings: parseFloat(totalSavings).toFixed(2),
            prestamosVigentes: deuda.prestamos
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Reconstruye una fecha cuando día y mes vienen invertidos (bug de importación ya
// documentado en CLAUDE.md: afecta fechaPagoMax en ~72 de 183 cuotas del fondo) usando
// mesPago como referencia confiable (se genera correctamente al crear la cuota y el bug
// nunca lo toca). Misma lógica que las copias ya usadas en getLoanCapacityAnalysis y
// dashboard-stats para mora EP — aquí se reutiliza para no volver a calcular "días
// transcurridos" contra una fecha corrida un mes.
/**
 * Número de mes (1-12) a partir de `mesPago`, que guarda unas veces el nombre y otras el
 * número como texto — está documentado en CLAUDE.md y `mesDe()` de la Matriz de Cuotas ya
 * lo contempla. Aquí solo se reconocía el nombre, así que en las filas con el mes numérico
 * la fecha invertida se quedaba sin corregir y el arranque del período del retanqueo caía
 * meses fuera. Devuelve 0 cuando no se puede determinar.
 */
function mesDeReferencia(mesRef) {
    if (mesRef === null || mesRef === undefined) return 0;
    const texto = String(mesRef).toLowerCase().trim();
    if (!texto) return 0;
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const porNombre = MESES.indexOf(texto) + 1;
    if (porNombre > 0) return porNombre;
    const porNumero = parseInt(texto, 10);
    return (porNumero >= 1 && porNumero <= 12) ? porNumero : 0;
}

function safeParseDateAdmin(dateVal, mesRef) {
    if (!dateVal) return null;
    let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
    if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];
    const parts = dateStr.split('-');
    if (parts.length !== 3) return new Date(dateStr + 'T00:00:00');
    const [y, m, d] = parts.map(Number);
    const targetIdx = mesDeReferencia(mesRef);
    if (targetIdx > 0) {
        if (m === targetIdx) return new Date(y, m - 1, d);
        if (d === targetIdx) return new Date(y, d - 1, m);
    }
    return new Date(dateStr + 'T00:00:00');
}

// El conteo de días de un retanqueo es CALENDARIO, no cronómetro: entre el 17 y el 30 hay
// 13 días, sea la hora que sea. Para contarlos hay que anclar los dos extremos al mismo
// día a medianoche, y para eso hay que distinguir DOS clases de valor que aquí se cruzan.
// Confundirlas cuesta exactamente un día de interés en cada retanqueo.
//
//   1. UN INSTANTE REAL — `new Date()`. Lleva hora, y la hora decide de qué día se trata:
//      a las 20:00 en Colombia ya es el día siguiente en UTC, que es el huso del
//      contenedor. Hay que preguntarle a Colombia qué día es.
//
//   2. UN DÍA DE CALENDARIO YA DECIDIDO — una columna DATEONLY, que Sequelize entrega como
//      'YYYY-MM-DD', o un Date construido con componentes locales (lo que devuelve
//      safeParseDateAdmin). Aquí NO hay husos que convertir: el día ya está dicho.
//      Convertirlo a Colombia resta un día, porque medianoche UTC son las 19:00 del día
//      anterior en Bogotá.

/** Día de calendario en Colombia correspondiente a un instante real. */
function diaEnBogota(instante) {
    // en-CA da 'YYYY-MM-DD' ya convertido al huso del fondo
    return new Date(instante.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) + 'T00:00:00Z');
}

/** Día de calendario que un valor YA denota. No convierte husos: los leería mal. */
function diaCalendario(valor) {
    if (valor instanceof Date) {
        return new Date(Date.UTC(valor.getFullYear(), valor.getMonth(), valor.getDate()));
    }
    return new Date(String(valor).split('T')[0] + 'T00:00:00Z');
}

/** Cualquiera de los dos, según lo que sea: string de fecha, o instante con hora. */
function aDiaCalendario(valor) {
    return valor instanceof Date ? diaEnBogota(valor) : diaCalendario(valor);
}

/**
 * Día del mes en que vencen las cuotas de un préstamo, según la regla de gracia del fondo
 * (aprobada por la Junta el 6 de septiembre de 2026):
 *
 *   - Los primeros diez días del mes son de gracia: quien desembolsa el día 1 o el día 10
 *     paga igualmente el 10 del mes siguiente.
 *   - Quien desembolsa DESPUÉS del 10 conserva ese mismo margen: si recibe el dinero el
 *     día 15, paga hasta el 15. Fijarle el 10 le habría recortado la gracia a cinco días
 *     por el mero hecho de desembolsar más tarde.
 *
 * Antes el vencimiento estaba fijo en el día 10 para todos, y el campo "Días máximos de
 * pago" que pide el formulario no lo leía ningún cálculo.
 */
function diaVencimientoDe(fechaDesembolso) {
    return Math.max(10, diaCalendario(fechaDesembolso).getUTCDate());
}

/**
 * Arma 'YYYY-MM-DD' con el día pedido, recortado al último del mes destino. Sin el recorte,
 * un desembolso del 31 generaría un vencimiento el 31 de febrero — una fecha que no existe
 * y que la base guardaría corrida.
 */
function fechaVencimiento(anio, mesIdx, dia) {
    const ultimoDelMes = new Date(Date.UTC(anio, mesIdx + 1, 0)).getUTCDate();
    const d = Math.min(dia, ultimoDelMes);
    return `${anio}-${String(mesIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Un mes antes, sin desbordar. `setUTCMonth(m - 1)` sobre un día 29, 30 o 31 cae en un mes
 * que no tiene ese día y JavaScript lo empuja hacia adelante: el 31 de marzo menos un mes
 * da el 3 de MARZO, no el 28 de febrero. En el retanqueo eso mueve el arranque del periodo
 * casi un mes entero y deja el interés causado por el suelo.
 */
function unMesAntes(dia) {
    const y = dia.getUTCFullYear(), m = dia.getUTCMonth(), d = dia.getUTCDate();
    const ultimoDelMesAnterior = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1, Math.min(d, ultimoDelMesAnterior)));
}

// Interés proporcional en retanqueos — cálculo compartido entre la previsualización
// (GET /clients/:id/active-loan, lo que el admin ve ANTES de confirmar) y la operación
// real (POST /disbursed-loans, sección REFINANCIACIÓN). Antes vivía duplicado en un solo
// lugar (solo en POST /disbursed-loans) — la advertencia que veía el admin seguía
// mostrando "interés condonado" por el 100%, sin reflejar lo que en realidad se iba a
// cobrar. Extraído a una sola función para que ambos lados nunca puedan volver a
// desincronizarse.
function calcularInteresRetanqueo({ prestamoAnterior, cuotasPendientesAnteriores, fechaNuevoDesembolso }) {
    let interesCondonado = cuotasPendientesAnteriores.reduce(
        (s, c) => s + parseFloat(c.valorInteresesAmortizados || 0), 0
    );
    let interesCausado = 0;
    let diasTranscurridos = 0;

    if (cuotasPendientesAnteriores.length > 0) {
        const ordenadas = [...cuotasPendientesAnteriores].sort((a, b) => a.itemQuantity - b.itemQuantity);
        const primeraCuota = ordenadas[0];

        let fechaInicio;
        if (primeraCuota.itemQuantity === 1 && prestamoAnterior.fechaPrestamo) {
            // DATEONLY: llega como 'YYYY-MM-DD', un día ya decidido.
            fechaInicio = diaCalendario(prestamoAnterior.fechaPrestamo);
        } else if (primeraCuota.fechaPagoMax) {
            // safeParseDateAdmin devuelve un Date con componentes LOCALES, no un instante:
            // pasarlo por la conversión a Colombia le restaba un día y le cobraba al socio
            // una jornada de interés que no había corrido.
            const fechaMax = safeParseDateAdmin(primeraCuota.fechaPagoMax, primeraCuota.mesPago) || new Date(primeraCuota.fechaPagoMax);
            fechaInicio = unMesAntes(diaCalendario(fechaMax));
        } else {
            fechaInicio = diaEnBogota(new Date());
        }

        // Ambos extremos anclados al mismo día calendario: la resta da días enteros y
        // Math.ceil ya no tiene fracción que redondear.
        const fechaActual = aDiaCalendario(fechaNuevoDesembolso);
        const diffTime = fechaActual.getTime() - fechaInicio.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        diasTranscurridos = Math.max(0, Math.min(30, diffDays));

        const saldoPendiente = parseFloat(primeraCuota.saldoInicial || 0);
        const tasaAnterior = parseFloat(prestamoAnterior.interesMensual || 0);
        interesCausado = saldoPendiente * tasaAnterior * (diasTranscurridos / 30);

        interesCondonado = interesCondonado - interesCausado;
        if (interesCondonado < 0) interesCondonado = 0;
    }

    return { interesCausado, interesCondonado, diasTranscurridos };
}

// GET /clients/:id/active-loan — Verifica si el socio tiene un préstamo Vigente
// Usado por el formulario "Registrar Nuevo Desembolso" para mostrar alerta previa.
router.get('/clients/:id/active-loan', async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const clientId = req.params.id;

        const prestamoVigente = await DisbursedLoan.findOne({
            where: {
                client_id: clientId,
                estado: { [Op.like]: '%Vigente%' }
            },
            order: [['id', 'DESC']]
        });

        if (!prestamoVigente) {
            return res.json({ tienePrestamoActivo: false, prestamo: null });
        }

        // Cuotas pendientes del préstamo vigente
        const cuotasPendientes = await LoanPayment.findAll({
            where: {
                idVm: prestamoVigente.idVm,
                estado: 'Pendiente'
            },
            order: [['item_quantity', 'ASC']]
        });

        // saldoPendiente = saldoInicial de la primera cuota pendiente (balance actual outstanding)
        const saldoPendiente = cuotasPendientes.length > 0 ? parseFloat(cuotasPendientes[0].saldoInicial || 0) : 0;

        // Misma fórmula que se aplica de verdad al guardar (POST /disbursed-loans), y ahora
        // también sobre la MISMA fecha: el formulario manda la que tenga elegida en el campo
        // "Fecha Préstamo". Antes aquí se usaba `new Date()` mientras el guardado usaba la
        // fecha del formulario, así que lo que el gerente veía no era lo que se cobraba.
        const fechaPrevia = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.fecha || ''))
            ? req.query.fecha
            : new Date();

        const { interesCausado, interesCondonado, diasTranscurridos } = calcularInteresRetanqueo({
            prestamoAnterior: prestamoVigente,
            cuotasPendientesAnteriores: cuotasPendientes,
            fechaNuevoDesembolso: fechaPrevia
        });

        res.json({
            tienePrestamoActivo: true,
            prestamo: {
                id: prestamoVigente.id,
                idVm: prestamoVigente.idVm,
                valorPrestado: parseFloat(prestamoVigente.valorPrestado || prestamoVigente.monto || 0),
                cuotas: prestamoVigente.cuotas,
                cuotasPendientes: cuotasPendientes.length,
                saldoPendiente: Math.round(saldoPendiente),
                // La tasa del préstamo que se cancela. La necesita el formulario para
                // recalcular el interés cuando el gerente corrige los días: sin ella
                // el tope del ajuste daba cero y bloqueaba cualquier corrección.
                interesMensual: parseFloat(prestamoVigente.interesMensual || 0),
                interesCausado: Math.round(interesCausado),
                interesCondonable: Math.round(interesCondonado),
                diasTranscurridos,
                // Lo ya abonado a las cuotas pendientes es efectivo que el fondo recibió; si
                // no se descuenta, el socio lo paga dos veces.
                yaAbonado: Math.round(cuotasPendientes.reduce((s2, c) => s2 + parseFloat(c.valorCuotaPago || 0), 0)),
                // Lo que de verdad se salda con el desembolso nuevo. La pantalla resta esto
                // —no el saldo pelado— para decir cuánto entregarle al socio: el interés
                // causado ya queda contabilizado como cobrado, así que si no se retiene, el
                // fondo reporta un ingreso que nunca entró.
                totalACancelar: Math.round(saldoPendiente + interesCausado
                    - cuotasPendientes.reduce((s2, c) => s2 + parseFloat(c.valorCuotaPago || 0), 0))
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /clients/:id/loan-capacity — Análisis de capacidad de segundo préstamo
async function getLoanCapacityAnalysis(clientId) {
    const { Op } = require('sequelize');
    const client = await Client.findByPk(clientId, { attributes: { exclude: ['password'] } });
    if (!client) throw new Error('Socio no encontrado');

    // ── Ahorros ────────────────────────────────────────────────────────────
    // Decisión del comité (plan Detalle de Cuenta + Capacidad, 7-jul-2026): el cupo 3×
    // se calcula sobre el ahorro NETO acreditado (valorAhorrado), no sobre el bruto —
    // el recargo por mora es una sanción, no capital del socio. Las devoluciones de
    // intereses (amount negativo, sin valorAhorrado) restan del acumulado.
    const savingRows = await Saving.findAll({
        where: { clientId },
        attributes: ['type', 'amount', 'valorAhorrado']
    });
    const { netoDe } = ahorros; // la misma regla que el saldo del formulario de ahorros
    const ahorroTotal = savingRows.reduce((t, s) => t + netoDe(s), 0);
    const aporteInicial = savingRows.filter(s => s.type === 'Aporte Inicial').reduce((t, s) => t + netoDe(s), 0);
    const ahorroMensual = savingRows.filter(s => s.type === 'Mensual').reduce((t, s) => t + netoDe(s), 0);

    // ── Parámetros del comité (AppSettings, editables vía PUT /admin/settings/:key) ──
    // referenteConstanciaAhorro: techo del promedio mensual para el componente Constancia
    // tasasInteresVigentes: tasas mensuales ofrecidas en el simulador (ej. "1.4,1.6")
    const AppSetting = require('../models/AppSetting');
    const [referenteSetting, tasasSetting] = await Promise.all([
        AppSetting.findOne({ where: { key: 'referenteConstanciaAhorro' } }),
        AppSetting.findOne({ where: { key: 'tasasInteresVigentes' } }),
    ]);
    const referenteConstancia = referenteSetting && Number(referenteSetting.value) > 0
        ? Number(referenteSetting.value)
        : 200000;
    const tasasVigentes = String(tasasSetting?.value || '1.4,1.6')
        .split(',').map(Number).filter(n => n > 0);

    // ── Todas las cuotas pendientes del socio ──────────────────────────────
    const cuotasPendientes = await LoanPayment.findAll({
        where: { clientId, estado: 'Pendiente' },
        order: [['fechaPagoMax', 'ASC']]
    });

    // ── Pagos realizados (para excluir del cálculo de mora EP) ─────────────
    // Doble clave: mesPago Y itemQuantity para evitar falsos positivos por formato.
    const pagosRealizados = await LoanPayment.findAll({
        where: { clientId, estado: { [Op.in]: ['Pago', 'Abono'] } },
        attributes: ['clientId', 'idVm', 'mesPago', 'itemQuantity', 'fechaPagoMax']
    });
    const paidKeySet = new Set();
    pagosRealizados.forEach(p => {
        const base = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}`;
        paidKeySet.add(`${base}|mes:${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`);
        if (p.itemQuantity != null) paidKeySet.add(`${base}|cuota:${p.itemQuantity}`);
    });

    // ── Umbral de mora EP: misma lógica que dashboard-stats ───────────────
    const nowLocal = ahoraFondo();
    const todayThreshold = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate());
    const monthsLower = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

    const safeParseDate = (dateVal, mesRef) => {
        if (!dateVal) return null;
        let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
        if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];
        const parts = dateStr.split('-');
        if (parts.length !== 3) return new Date(dateStr + 'T00:00:00');
        const [y, m, d] = parts.map(Number);
        if (mesRef) {
            const targetIdx = monthsLower.indexOf(mesRef.toLowerCase().trim()) + 1;
            if (targetIdx > 0) {
                if (m === targetIdx) return new Date(y, m - 1, d);
                if (d === targetIdx) return new Date(y, d - 1, m);
            }
        }
        return new Date(dateStr + 'T00:00:00');
    };

    // ── Clasificar cuotas: mora EP vs pendiente normal ─────────────────────
    // Mora EP: pendiente + fechaPagoMax < hoy + sin pago/abono registrado
    const cuotasMoraEP = [];
    const cuotasPendientesNormales = [];

    for (const q of cuotasPendientes) {
        const base2 = `${q.clientId}|${(q.idVm || '').trim().toLowerCase()}`;
        const keyMes2 = `${base2}|mes:${(q.mesPago || '').trim().toLowerCase()}|${anioDeCuota(q)}`;
        const keyCuota2 = `${base2}|cuota:${q.itemQuantity}`;
        if (paidKeySet.has(keyMes2) || (q.itemQuantity != null && paidKeySet.has(keyCuota2))) continue;

        const fechaMax = safeParseDate(q.fechaPagoMax, q.mesPago);
        if (fechaMax && fechaMax < todayThreshold) {
            cuotasMoraEP.push(q);  // vencida = mora EP
        } else {
            cuotasPendientesNormales.push(q);  // no vencida = pendiente normal
        }
    }

    // ── Historial completo para scoring crediticio ─────────────────────────
    const historialPagoTotal = await LoanPayment.count({ where: { clientId, estado: { [Op.in]: ['Pago', 'Abono'] } } });
    // Mora histórica directa (legacy: cuotas con estado='Mora'; en la BD actual nadie usa ese estado)
    const historialMoraDirecta = await LoanPayment.count({ where: { clientId, estado: 'Mora' } });
    const historialPendTotal = cuotasPendientes.length; // total pendientes del socio

    // ── Mora histórica real (P1.1): pagos tardíos ─────────────────────────
    // Una cuota se pagó tarde si updatedAt > fecha_pago_max. Excluimos cuotas
    // cargadas en la migración masiva del 12-mar-2026 (createdAt ≤ ese día) porque
    // no tenemos fecha real de pago — solo la fecha en que se cargó el dato heredado.
    // Solo cuentan cuotas creadas nativamente en el sistema (post-migración).
    const MIGRATION_CUTOFF = new Date('2026-03-13T00:00:00');
    const pagosCompletados = await LoanPayment.findAll({
        where: { clientId, estado: { [Op.in]: ['Pago', 'Abono'] } },
        attributes: ['fechaPagoMax', 'mesPago', 'createdAt', 'updatedAt']
    });
    let pagosTardios = 0;
    let pagosEvaluables = 0;
    for (const p of pagosCompletados) {
        const limite = safeParseDate(p.fechaPagoMax, p.mesPago);
        const real = p.updatedAt ? new Date(p.updatedAt) : null;
        const creado = p.createdAt ? new Date(p.createdAt) : null;
        if (!limite || !real || !creado) continue;
        if (creado < MIGRATION_CUTOFF) continue; // saltar migrados
        pagosEvaluables++;
        // Comparar SOLO la parte de fecha (truncar hora) para evitar falso positivo:
        // pagar a las 17:00 del mismo día del vencimiento NO es tardío.
        // updatedAt almacena datetime con hora; safeParseDate devuelve medianoche,
        // así que sin truncar cualquier pago en el día de vencimiento aparece tardío.
        const limiteDay = new Date(limite.getFullYear(), limite.getMonth(), limite.getDate());
        const realDay   = new Date(real.getFullYear(),   real.getMonth(),   real.getDate());
        if (realDay > limiteDay) pagosTardios++;
    }

    // ── Agrupar todas las cuotas activas por idVm ─────────────────────────
    const todasActivas = [...cuotasMoraEP, ...cuotasPendientesNormales];
    const porIdVm = {};

    for (const q of todasActivas) {
        const vm = (q.idVm || '').trim() || `_sin_id_${q.id}`;
        if (!porIdVm[vm]) {
            porIdVm[vm] = {
                idVm: vm,
                // Primera cuota (más antigua) = saldo real pendiente del préstamo
                saldoPendiente: parseFloat(q.saldoInicial || 0),
                cuotasMoraEPCount: 0,
                cuotasPendientesCount: 0,
                enMoraEP: false,
                interesMensual: parseFloat(q.interesMensual || 0) * 100,
                valorCuotasPendientes: 0,
                cuotasDetalle: []
            };
        }
        const esMora = cuotasMoraEP.includes(q);
        if (esMora) {
            porIdVm[vm].cuotasMoraEPCount++;
            porIdVm[vm].enMoraEP = true;
        } else {
            porIdVm[vm].cuotasPendientesCount++;
        }
        porIdVm[vm].valorCuotasPendientes += parseFloat(q.valorCuotaVariable || 0);
        porIdVm[vm].cuotasDetalle.push({
            mes: q.mesPago,
            fecha: q.fechaPagoMax,
            valor: parseFloat(q.valorCuotaVariable || 0),
            esMora
        });
    }

    // ── Enriquecer con DisbursedLoan ───────────────────────────────────────
    const idVmsList = Object.keys(porIdVm);
    const disbursedMap = {};
    if (idVmsList.length > 0) {
        const disbursed = await DisbursedLoan.findAll({
            where: { clientId, idVm: { [Op.in]: idVmsList } }
        });
        disbursed.forEach(d => { disbursedMap[(d.idVm || '').trim()] = d; });
    }

    // ── Última cuota por préstamo (para regla "cruza fin de año" del Primer Informe 2026) ──
    // La fecha más tardía de fechaPagoMax entre TODAS las cuotas (pagadas+pendientes+mora) representa el fin del préstamo.
    const finPorIdVm = {};
    if (idVmsList.length > 0) {
        const todasCuotas = await LoanPayment.findAll({
            where: { clientId, idVm: { [Op.in]: idVmsList } },
            attributes: ['idVm', 'fechaPagoMax', 'mesPago']
        });
        for (const q of todasCuotas) {
            const vm = (q.idVm || '').trim();
            const f = safeParseDate(q.fechaPagoMax, q.mesPago);
            if (!f) continue;
            if (!finPorIdVm[vm] || f > finPorIdVm[vm]) finPorIdVm[vm] = f;
        }
    }

    // Regla Primer Informe 2026: préstamos cuya última cuota supera el 31-dic del año en curso
    // requieren compromiso de no retirar ahorros mientras esté vigente.
    const yearActual = nowLocal.getFullYear();
    const finDeAnio = new Date(yearActual, 11, 31, 23, 59, 59);

    const detallesPrestamos = idVmsList.map(vm => {
        const d = disbursedMap[vm];
        const info = porIdVm[vm];
        const fechaUltimaCuota = finPorIdVm[vm] || null;
        const cuotasTotales = d ? d.cuotas : null;
        const cruzaFinDeAnio = !!(fechaUltimaCuota && fechaUltimaCuota > finDeAnio);
        // El compromiso aplica a préstamos largos (>12 cuotas) que además crucen el 31-dic.
        // El paréntesis del informe aclara qué se entiende por "mayores a 12 cuotas".
        const aplicaCompromisoNoRetiro = cruzaFinDeAnio && (cuotasTotales == null || cuotasTotales > 12);
        return {
            idVm: vm,
            valorPrestado: d ? parseFloat(d.valorPrestado || 0) : 0,
            cuotas: cuotasTotales,
            interesMensual: info.interesMensual,
            saldoPendiente: info.saldoPendiente,
            valorCuotasPendientes: Math.round(info.valorCuotasPendientes),
            cuotasPendientesCount: info.cuotasPendientesCount,
            cuotasMoraEPCount: info.cuotasMoraEPCount,
            enMoraEP: info.enMoraEP,
            fechaPrestamo: d ? d.fechaPrestamo : null,
            fechaUltimaCuota: fechaUltimaCuota ? fechaUltimaCuota.toISOString().split('T')[0] : null,
            cruzaFinDeAnio,
            aplicaCompromisoNoRetiro,
            estado: d ? d.estado : 'Vigente',
            cuotasDetalle: info.cuotasDetalle
        };
    });

    const totalDeudaPendiente = detallesPrestamos.reduce((s, l) => s + l.saldoPendiente, 0);
    const enMoraActual = detallesPrestamos.some(l => l.enMoraEP);
    const totalCuotasMoraEP = cuotasMoraEP.length;
    const totalMoraEPValor = cuotasMoraEP.reduce((s, q) => s + parseFloat(q.valorCuotaVariable || 0), 0);
    const tieneCompromisoNoRetiroAhorros = detallesPrestamos.some(l => l.aplicaCompromisoNoRetiro);

    // ── P1.3: préstamos liquidados (estado='Cancelado' en la convención del fondo) ─
    const prestamosLiquidados = await DisbursedLoan.count({ where: { clientId, estado: 'Cancelado' } });

    // ── P1.4: antigüedad como socio ──────────────────────────────────────────
    let mesesComoSocio = null;
    if (client.fechaIngreso) {
        const ing = new Date(client.fechaIngreso);
        if (!isNaN(ing)) {
            const diff = nowLocal - ing;
            mesesComoSocio = Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24 * 30.44)));
        }
    }

    // ── Penalizaciones por Ahorro: historial completo (todos los años) ───────
    // Se usa el ratio penalizaciones/meses para que sea justo entre socios
    // con distinta antigüedad — un socio de 5 años no es penalizado por tener
    // más datos que uno de 1 año.
    const totalAhorrosConPenalizacion = await Saving.count({
        where: { clientId, penalizacion: 'SI' }
    });
    const totalDiasPenalizacionAhorro = parseInt(await Saving.sum('diasPenalizacion', {
        where: { clientId }
    }) || 0);

    // ── Constancia de ahorro: meses con aporte mensual + valor promedio ─────
    // Reconoce al socio que ahorra con regularidad y con monto significativo.
    const ahorrosMensuales = await Saving.findAll({
        where: { clientId, type: 'Mensual' },
        attributes: ['anioAbonado', 'mesAbonado', 'valorAhorrado', 'amount']
    });
    const periodosUnicos = new Set();
    let sumaValorAhorradoMensual = 0;
    for (const a of ahorrosMensuales) {
        if (a.anioAbonado && a.mesAbonado) {
            periodosUnicos.add(`${a.anioAbonado}-${String(a.mesAbonado).trim().toLowerCase()}`);
        }
        sumaValorAhorradoMensual += parseFloat(a.valorAhorrado || a.amount || 0);
    }
    const mesesConAhorroMensual = periodosUnicos.size;
    const promedioAhorroMensual = mesesConAhorroMensual > 0
        ? sumaValorAhorradoMensual / mesesConAhorroMensual
        : 0;

    return {
        clientId,
        nombre: `${client.name} ${client.surname1 || ''} ${client.surname2 || ''}`.trim(),
        cedula: client.cedula,
        estatus: client.estatus,
        fechaIngreso: client.fechaIngreso || null,
        mesesComoSocio,
        ahorroTotal,
        aporteInicial,
        ahorroMensual,
        prestamosVigentes: detallesPrestamos,
        totalPrestamosVigentes: detallesPrestamos.length,
        prestamosLiquidados,
        totalDeudaPendiente,
        enMoraActual,
        totalCuotasMoraEP,
        totalMoraEPValor: Math.round(totalMoraEPValor),
        historialMoraTotal: historialMoraDirecta + totalCuotasMoraEP,
        // P1.1: nuevo campo - cuotas pagadas después de la fecha límite (excluyendo datos heredados)
        pagosTardios,
        pagosEvaluables,
        historialPagoTotal,
        historialPendTotal,
        tieneCompromisoNoRetiroAhorros,
        totalAhorrosConPenalizacion,
        totalDiasPenalizacionAhorro,
        mesesConAhorroMensual,
        promedioAhorroMensual,
        yearActual,
        // Parámetros del comité: el cliente (calcScore/simulador) los usa en lugar de constantes
        referenteConstancia,
        tasasVigentes,
        // Tasa mensual asignada al socio (regla de devoluciones: 1,6% si retiró
        // ahorros el año anterior, 1,4% si no). En %, ej. 1.6; null si no está fijada.
        tasaAsignada: client.porcentajePrestamo
            ? Number((Number(client.porcentajePrestamo) * 100).toFixed(2))
            : null,
        definicionAhorro: 'neto', // el cupo 3× se calcula sobre ahorro neto de recargos
        // Resolución vigente del fondo (mostrada al socio y al admin)
        resolucionVigente: {
            titulo: 'Primer Informe 2026',
            regla: 'Se aprueban los préstamos mayores a 12 cuotas (que superen el 31 de diciembre), con el requisito de no retirar los ahorros mientras el préstamo esté vigente.',
            anioReferencia: yearActual
        }
    };
}

router.get('/clients/:id/loan-capacity', async (req, res) => {
    try {
        const analysis = await getLoanCapacityAnalysis(req.params.id);
        res.json(analysis);
    } catch (err) {
        console.error('loan-capacity error:', err);
        if (err.message === 'Socio no encontrado') {
            res.status(404).json({ error: err.message });
        } else {
            res.status(500).json({ error: err.message });
        }
    }
});

// --- Savings ---
router.get('/savings', async (req, res) => {
    try {
        const { q, year, status } = req.query;
        const { Op } = require('sequelize');
        let whereClause = {};

        // Filtro año
        if (year && year.trim()) {
            whereClause.year = parseInt(year);
        }

        // Filtro estado
        if (status && status.trim()) {
            whereClause.status = status.trim();
        }

        // Búsqueda por nombre/apellido del socio
        let includeOpts = [
            {
                model: Client,
                attributes: ['id', 'customerId', 'name', 'surname1', 'surname2', 'cedula']
            }
        ];

        if (q && q.trim()) {
            const searchTerm = q.trim();
            includeOpts[0].where = {
                [Op.or]: [
                    { name: { [Op.like]: `%${searchTerm}%` } },
                    { surname1: { [Op.like]: `%${searchTerm}%` } },
                    { surname2: { [Op.like]: `%${searchTerm}%` } }
                ]
            };
            includeOpts[0].required = true; // INNER JOIN when searching by name
        }

        const savings = await Saving.findAll({
            where: whereClause,
            include: includeOpts,
            order: [['date', 'DESC']] // Parte D: ordenar por fecha más reciente
        });
        res.json(savings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /savings/list - Lista completa de ahorros para tabla
// El detalle que abre una casilla de la matriz. Con `forzarClientId` sirve a la
// pantalla del socio: el id sale del token y pisa cualquier clientId del query,
// que es lo que impide pedir los movimientos de otro cambiando la URL.
const listaAhorros = async (req, res, forzarClientId = null) => {
    try {
        const { q, year, status, type } = req.query;
        const clientId = forzarClientId != null ? forzarClientId : req.query.clientId;
        const { Op } = require('sequelize');
        let whereClause = {};

        // Filtro opcional por socio (usado por la ficha 360° del admin)
        if (clientId) whereClause.clientId = clientId;

        // Filtro tipo (Mensual o Aporte Inicial)
        if (type && type.trim() && type.trim() !== 'Todos') {
            whereClause.type = type.trim();
        } else {
            // Default filter for "Lista de Ahorro": EXCLUDE "Aporte Inicial"
            whereClause.type = NO_ES_APORTE_INICIAL();
        }

        // Text search on saving fields
        if (q && q.trim()) {
            const searchTerm = q.trim();
            whereClause = {
                [Op.and]: [
                    whereClause, // Keep the type filtering
                    {
                        [Op.or]: [
                            { externalId: { [Op.like]: `%${searchTerm}%` } },
                            { banco: { [Op.like]: `%${searchTerm}%` } },
                            { numeroTransaccion: { [Op.like]: `%${searchTerm}%` } },
                            { month: { [Op.like]: `%${searchTerm}%` } },
                            { status: { [Op.like]: `%${searchTerm}%` } }
                        ]
                    }
                ]
            };
        }

        // Filtro año
        if (year && year.trim()) {
            whereClause.year = parseInt(year);
        }

        // Filtro estado: usa LIKE para tolerar espacios sobrantes en los datos heredados
        if (status && status.trim()) {
            whereClause.status = { [Op.like]: `%${status.trim()}%` };
        }

        const savings = await Saving.findAll({
            where: whereClause,
            include: [
                {
                    model: Client,
                    attributes: ['cedula', 'name', 'surname1', 'surname2', 'customerId', 'estatus']
                },
                {
                    model: Soporte
                }
            ],
            order: [['date', 'DESC']]
        });

        const normalizedData = savings.map(s => {
            const raw = s.get({ plain: true });
            const normalized = {};

            // Mapeo manual de campos conocidos para asegurar consistencia
            normalized.id = raw.id;
            normalized.clientId = raw.clientId;
            normalized.amount = raw.amount;
            normalized.date = raw.date;
            normalized.type = raw.type;
            normalized.banco = raw.banco ? raw.banco.trim() : '';
            normalized.numeroTransaccion = raw.numeroTransaccion ? raw.numeroTransaccion.trim() : '';
            normalized.origen = raw.origen ? raw.origen.trim() : '';
            normalized.penalizacion = raw.penalizacion || 'NO';
            normalized.diasPenalizacion = raw.diasPenalizacion || 0;
            normalized.valorAhorrado = raw.valorAhorrado || raw.amount || 0;
            normalized.valorAPenalizar = raw.valorAPenalizar || 0;
            normalized.mesAbonado = raw.mesAbonado;
            normalized.anioAbonado = raw.anioAbonado;
            normalized.year = raw.year;
            normalized.month = raw.month;
            normalized.monthInt = raw.monthInt;
            normalized.externalId = raw.externalId;
            normalized.status = raw.status;
            normalized.itemQuantity = raw.itemQuantity;
            normalized.observaciones = raw.observaciones ? raw.observaciones.trim() : '';

            // Client data
            const c = raw.Client || raw.client;
            normalized.clientName = c ? (c.name || '').trim() : '';
            normalized.clientSurname = c ? `${c.surname1 || ''} ${c.surname2 || ''}`.trim() : '';
            normalized.clientCedula = c ? c.cedula : '';
            normalized.clientCustomerId = c ? c.customerId : '';
            normalized.clientEstatus = c ? c.estatus : '';

            // Soporte data
            const sop = raw.Soporte || raw.soporte;
            normalized.soporte = sop ? { id: sop.id, name: sop.originalName || sop.name || 'Soporte' } : null;

            return normalized;
        });

        res.json({
            ok: true,
            data: normalizedData,
            total: normalizedData.length
        });
    } catch (err) {
        console.error('Error en /savings/list:', err);
        res.status(500).json({ ok: false, error: err.message, data: [], total: 0 });
    }
};

router.get('/savings/list', (req, res) => listaAhorros(req, res));
router.get('/my/savings/list', verifyToken, requireFreshPassword, requireRole('user', 'admin'),
    (req, res) => listaAhorros(req, res, req.user.id));

// GET /savings/ranking - Ranking de socios activos con análisis mes a mes
// ─────────────────────────────────────────────
// MATRIZ DE CONTROL DE AHORROS — socio × mes
// ─────────────────────────────────────────────
//
// Una rejilla de socios por meses para ver de un vistazo quién aportó y quién
// no. Devuelve DOS cifras por celda porque responden a preguntas distintas:
//
//   · abonos   — solo lo que el socio consignó. Es la cifra de control: si en
//                marzo no hay abono, en marzo no ahorró, y da igual que ese mes
//                le hayan devuelto intereses.
//   · neto     — todo el movimiento del mes, devoluciones y descuentos
//                incluidos. Es la cifra que cuadra con su ahorro acumulado.
//
// Mezclarlas sería el error clásico: una devolución en un mes taparía la falta
// de aporte de ese mes, o al revés, un socio al día aparecería en rojo.
// La matriz de ahorros la usan dos pantallas: la de control (admin y Junta, con
// todos los socios) y la del socio, que ve exactamente la suya. Es una sola
// función y no dos copias: una rejilla de control que discrepe de la que ve el
// socio es peor que no tenerla — discutirían sobre cifras distintas.
// `soloClientId` es lo único que cambia, y lo pone el gate, nunca el query.
const matrizAhorros = async (req, res, soloClientId = null) => {
    try {
        const { Sequelize, Op } = require('sequelize');

        // El período que se acredita, no la fecha en que se hizo la transacción:
        // quien paga el año entero en enero tiene doce meses acreditados, no uno.
        const periodo = (s) => ({
            anio: Number(s.anioAbonado || s.year || 0),
            mes: Number(s.mesAbonado || s.monthInt || 0),
        });

        const clientes = await Client.findAll({
            where: soloClientId ? { id: soloClientId } : {},
            attributes: ['id', 'customerId', 'name', 'surname1', 'surname2', 'cedula', 'estatus', 'fechaIngreso'],
            order: [[Sequelize.literal('CAST(customerId AS INTEGER)'), 'ASC']],
        });

        // Los aportes iniciales viven en su propio menú y no son ahorro mensual.
        // Ahora entran TAMBIÉN los aportes iniciales, pero como una cifra aparte
        // —ver más abajo—, nunca sumados a `abonos` ni a `neto`: esas dos
        // conservan exactamente el significado que ya tenían, y el cuadre de la
        // rejilla contra el acumulado del socio sigue dando lo mismo.
        const movimientos = await Saving.findAll({
            // Se acota en la consulta, no filtrando después: traer los movimientos
            // de todo el fondo para descartarlos en memoria sería leer la vida
            // financiera de los demás socios para no usarla.
            where: soloClientId ? { clientId: soloClientId } : {},
            attributes: ['id', 'clientId', 'year', 'monthInt', 'mesAbonado', 'anioAbonado',
                'valorAhorrado', 'amount', 'status', 'diasPenalizacion', 'type'],
        });

        const aniosDisponibles = new Set();
        for (const m of movimientos) {
            const { anio } = periodo(m);
            if (anio > 0) aniosDisponibles.add(anio);
        }
        const anios = [...aniosDisponibles].sort((a, b) => b - a);
        // `anio` admite un año, varios separados por coma («2024,2025») o «todos». Con varios, cada casilla suma
        // los años marcados —como ya hace «todos» con todos—, que es lo que permite el filtro de selección múltiple.
        // `aniosPedidos` es null cuando se piden todos.
        const aniosPedidos = (() => {
            if (req.query.anio === 'todos') return null;
            const lista = String(req.query.anio ?? '').split(',').map((v) => parseInt(v, 10)).filter((n) => Number.isFinite(n) && n > 0);
            if (lista.length) return new Set(lista);
            return new Set([anios[0] || anioFondo()]);
        })();
        // Compatibilidad: con exactamente un año, `anioPedido` es ese año, como siempre; con varios o con todos, null.
        const anioPedido = aniosPedidos && aniosPedidos.size === 1 ? [...aniosPedidos][0] : null;

        // Un movimiento es "de concepto" cuando lo mueve el fondo —devolución,
        // descuento, distribución— y no el socio. El mismo criterio que usa la
        // pantalla del socio, para que las dos no discrepen.
        const esConcepto = (m) => {
            const e = normalizarEstado(m.status);
            return parseFloat(m.amount) < 0
                || e.includes('evoluc') || e.includes('istribuc') || e.includes('escuent') || e.includes('enaliz');
        };

        // El aporte inicial es una tercera cifra, no una suma a las otras dos.
        // `abonos` responde "¿ahorró este mes?" y `neto` "¿cuánto cuadra con su
        // acumulado?"; el aporte de entrada no responde ninguna de las dos —se
        // paga una sola vez al entrar al fondo— y mezclarlo pintaría de verde un
        // mes en que el socio no ahorró, que es justo lo que la rejilla existe
        // para detectar.
        const esAporteInicial = (m) => String(m.type || '') === 'Aporte Inicial';
        const vacio = () => Array.from({ length: 12 }, () => ({ abonos: 0, neto: 0, conceptos: 0, aportes: 0, n: 0, nAportes: 0 }));
        const porSocio = new Map();
        for (const c of clientes) {
            porSocio.set(c.id, {
                clientId: c.id,
                customerId: c.customerId,
                nombre: [c.name, c.surname1, c.surname2].filter(Boolean).join(' ').trim(),
                cedula: c.cedula,
                estatus: c.estatus,
                fechaIngreso: c.fechaIngreso,
                meses: vacio(),
                totalAnio: 0,
                abonosAnio: 0,
                // El acumulado de toda la vida del socio, para cuadrar la fila
                // contra lo que lleva ahorrado desde que entró al fondo.
                historico: 0,
                // El acumulado de aportes, para la columna de la derecha cuando
                // se está mirando esa cifra.
                aportesAnio: 0,
                historicoAportes: 0,
                mesesConAbono: 0,
            });
        }

        for (const m of movimientos) {
            const fila = porSocio.get(m.clientId);
            if (!fila) continue;
            const { anio, mes } = periodo(m);
            // valorAhorrado es el neto acreditado; amount, el bruto recibido. Se
            // prefiere el neto y se cae al bruto cuando no está, que es el mismo
            // criterio del Ranking de Ahorro: las dos pantallas deben cuadrar.
            const valor = parseFloat(m.valorAhorrado > 0 ? m.valorAhorrado : m.amount) || 0;
            const aporte = esAporteInicial(m);

            // El acumulado de siempre sigue siendo el del ahorro mensual: es el
            // que cuadra con "lo que llevo ahorrado" en la pantalla del socio.
            if (aporte) fila.historicoAportes += valor;
            else fila.historico += valor;

            if (aniosPedidos !== null && !aniosPedidos.has(anio)) continue;
            if (!(mes >= 1 && mes <= 12)) continue;
            const celda = fila.meses[mes - 1];

            if (aporte) {
                celda.aportes += valor;
                celda.nAportes += 1;
                continue;
            }

            celda.neto += valor;
            celda.n += 1;
            if (esConcepto(m)) celda.conceptos += valor;
            else celda.abonos += valor;
        }

        const filas = [...porSocio.values()];
        for (const f of filas) {
            f.totalAnio = f.meses.reduce((s, c) => s + c.neto, 0);
            f.abonosAnio = f.meses.reduce((s, c) => s + c.abonos, 0);
            f.mesesConAbono = f.meses.filter((c) => c.abonos > 0).length;
            f.aportesAnio = f.meses.reduce((s, c) => s + c.aportes, 0);
            f.meses = f.meses.map((c) => ({
                abonos: parseFloat(c.abonos.toFixed(2)),
                neto: parseFloat(c.neto.toFixed(2)),
                conceptos: parseFloat(c.conceptos.toFixed(2)),
                aportes: parseFloat(c.aportes.toFixed(2)),
                n: c.n,
                nAportes: c.nAportes,
            }));
            f.totalAnio = parseFloat(f.totalAnio.toFixed(2));
            f.abonosAnio = parseFloat(f.abonosAnio.toFixed(2));
            f.aportesAnio = parseFloat(f.aportesAnio.toFixed(2));
            f.historico = parseFloat(f.historico.toFixed(2));
            f.historicoAportes = parseFloat(f.historicoAportes.toFixed(2));
        }

        // Totales de cada columna, que es la otra mitad del control: cuánto
        // entró al fondo cada mes, y en cuántos socios.
        const totalesMes = Array.from({ length: 12 }, (_, i) => {
            const abonos = filas.reduce((s, f) => s + f.meses[i].abonos, 0);
            const neto = filas.reduce((s, f) => s + f.meses[i].neto, 0);
            const aportes = filas.reduce((s, f) => s + f.meses[i].aportes, 0);
            return {
                mes: i + 1,
                abonos: parseFloat(abonos.toFixed(2)),
                neto: parseFloat(neto.toFixed(2)),
                aportes: parseFloat(aportes.toFixed(2)),
                socios: filas.filter((f) => f.meses[i].abonos > 0).length,
            };
        });

        res.json({
            ok: true,
            anio: anioPedido,
            aniosSeleccionados: aniosPedidos ? [...aniosPedidos].sort((a, b) => a - b) : [],
            anios,
            // El mes hasta el que tiene sentido exigir aporte: en el año en curso
            // no se puede marcar en rojo un mes que todavía no ha llegado.
            // Varios años (o todos): basta que uno ya haya terminado para exigir los doce meses; si todos los marcados
            // son futuros, ninguno. Con uno solo, como siempre.
            mesLimite: (() => {
                const hoy = ahoraFondo();
                if (aniosPedidos === null) return 12;
                const lista = [...aniosPedidos];
                if (lista.every((a) => a > hoy.getFullYear())) return 0;
                if (lista.length === 1) return lista[0] === hoy.getFullYear() ? hoy.getMonth() + 1 : 12;
                return lista.some((a) => a < hoy.getFullYear()) ? 12 : hoy.getMonth() + 1;
            })(),
            data: filas,
            totalesMes,
            totales: {
                abonos: parseFloat(filas.reduce((s, f) => s + f.abonosAnio, 0).toFixed(2)),
                neto: parseFloat(filas.reduce((s, f) => s + f.totalAnio, 0).toFixed(2)),
                historico: parseFloat(filas.reduce((s, f) => s + f.historico, 0).toFixed(2)),
                aportes: parseFloat(filas.reduce((s, f) => s + f.aportesAnio, 0).toFixed(2)),
                historicoAportes: parseFloat(filas.reduce((s, f) => s + f.historicoAportes, 0).toFixed(2)),
                socios: filas.length,
                sociosActivos: filas.filter((f) => f.estatus === 'Activo').length,
            },
        });
    } catch (err) {
        console.error('Error al construir la matriz de ahorros:', err);
        res.status(500).json({ error: 'No se pudo construir la matriz de ahorros.' });
    }
};

router.get('/savings/matriz', (req, res) => matrizAhorros(req, res));
// La del socio: el id sale del token, nunca del query — si viniera del query,
// cualquiera podría pedir la matriz de otro cambiando un número en la URL.
router.get('/my/savings/matriz', verifyToken, requireFreshPassword, requireRole('user', 'admin'),
    (req, res) => matrizAhorros(req, res, req.user.id));

// ── GET /savings/ranking — el reparto de utilidades ──────────────────────────
//
// Reparte la ganancia del fondo en proporción al CAPITAL que cada socio puso a
// trabajar, ponderado por los MESES que ese dinero estuvo disponible para
// prestar. Es el método de las entidades de ahorro: enero pesa 100%, julio 50%,
// diciembre 8%.
//
//     capitalPonderado = Σ ( importe × meses que trabajará ÷ 12 )
//
// Lo que se corrigió, y por qué importa
// -------------------------------------
// El cálculo original ponderaba cada movimiento por su MES ACREDITADO
// (mesAbonado), no por el mes en que el dinero llegó. Como quien paga el año
// entero por adelantado genera doce filas con mesAbonado 1..12, el fondo le
// reconocía exactamente el mismo peso que a quien pagaba mes a mes — y que a
// quien pagaba los doce meses en diciembre. Medido sobre doce cuotas de
// $200.000: $1.300.000 para los tres, cuando el de enero puso $2.400.000 a
// trabajar el año completo y el de diciembre solo un mes.
//
// Ahora el mes sale de `date`, la Fecha Pago — el único campo que significa lo
// mismo lo haya creado el formulario o la importación de Excel. Ver
// services/reparto.js, que explica por qué year/monthInt no sirven para esto.
//
// Qué entra en el capital
// -----------------------
// TODO el ahorro del socio, incluido el APORTE INICIAL: ese dinero también está
// en el fondo prestándose, y dejarlo fuera subestimaba a los socios antiguos.
// Lo de años anteriores que el socio no retiró entra como capital de apertura
// con peso completo; un retiro —total o parcial— descuenta con el peso de SU
// mes, no del principio del año, porque hasta ese mes el dinero sí trabajó.
//
// Lo único que decide la Junta
// ----------------------------
// `reparto.factorPermanencia`: cuánto premiar de más a quien no retiró sus
// ahorros del año anterior. Arranca en 1 (sin premio) y se simula en pantalla
// antes de guardarse. El capital ponderado no se negocia; el premio sí, y por eso
// van separados y se muestran por separado.
//
// Qué se devuelve, y a quién
// --------------------------
// A todos, los AGREGADOS de cada socio y su desglose por mes, que es lo que la
// pantalla necesita para recomponer el reparto con cualquier parámetro sin
// volver a pedir nada. El DETALLE movimiento a movimiento solo del propio socio
// —y de todos, para el gerente y la Junta, que son quienes lo auditan—.
// Los socios activos con su capital ponderado del período — la base del reparto de utilidades. La usan DOS rutas y por eso
// vive aquí y no dentro de una: `GET /savings/ranking` (la pantalla del gerente y la Junta, que ve a todos) y
// `GET /my/utilidades` (el socio, que ve SOLO lo suyo). Si el cálculo viviera copiado en las dos, la cifra que ve el socio
// y la que ve la Junta acabarían siendo distintas. `puedeVerTodo` solo decide quién recibe el detalle movimiento a movimiento.
async function cargarSociosParaReparto({ anio, anioActual, hoy, userId, puedeVerTodo }) {
    const { Op } = require('sequelize');
    const reparto = require('../services/reparto');
    const periodo = reparto.construirPeriodo(anio, hoy);

    const clients = await Client.findAll({
        where: { estatus: 'Activo' },
        attributes: ['id', 'customerId', 'name', 'surname1', 'surname2', 'cedula', 'fechaIngreso'],
    });
    const ids = clients.map(c => c.id);

    // Todo el histórico: el capital de apertura del período se construye
    // sumando lo anterior a él, así que no se puede filtrar por año. Y sin
    // filtrar por `type`, porque el aporte inicial también es capital.
    const movimientos = await Saving.findAll({
        where: { clientId: { [Op.in]: ids } },
        attributes: ['id', 'clientId', 'date', 'mesAbonado', 'anioAbonado', 'amount',
            'valorAhorrado', 'status', 'type', 'origen', 'numeroTransaccion'],
        order: [['date', 'ASC'], ['id', 'ASC']],
    });
    // La línea que dejó el botón Repartir para ESTE año es el resultado de este reparto, no su base: si entrara al
    // capital, cada clic movería el reparto que la produjo. Desde el año siguiente sí cuenta (services/repartir.js).
    const { esLineaDeRepartir } = require('../services/repartir');
    const { esLineaDeAjuste } = require('../services/ajustesGanancias');

    // valorAhorrado es el neto acreditado y amount el bruto recibido; se
    // prefiere el neto y se cae al bruto cuando no está, que es el mismo
    // criterio de la Matriz de Ahorros — las dos pantallas deben cuadrar.
    const porSocio = new Map(ids.map(id => [id, []]));
    const diagnostico = { pago: 0, periodo: 0, sin: 0, total: 0, aportesIniciales: 0 };
    for (const m of movimientos) {
        const lista = porSocio.get(m.clientId);
        if (!lista) continue;
        if (esLineaDeRepartir(m, anio) || esLineaDeAjuste(m, anio)) continue;
        const neto = parseFloat(m.valorAhorrado > 0 ? m.valorAhorrado : m.amount) || 0;
        const esAporteInicial = String(m.type || '') === 'Aporte Inicial';
        if (esAporteInicial) diagnostico.aportesIniciales += 1;
        lista.push({
            id: m.id,
            valor: neto,
            date: m.date,
            mesAbonado: m.mesAbonado,
            anioAbonado: m.anioAbonado,
            status: m.status,
            esAporteInicial,
            esConcepto: esMovimientoDeConcepto(m.status, m.amount),
            // El vocabulario de estados vive aquí, no en el servicio: la
            // regla de la Junta —la distribución solo cuenta si el socio no
            // retiró— necesita distinguir un retiro que el socio pidió de un
            // descuento que el fondo cobró, y esa distinción es de texto.
            esDistribucion: normalizarEstado(m.status).includes('istribuc') && neto > 0,
            esDevolucion: normalizarEstado(m.status).includes('evoluc'),
        });
        diagnostico.total += 1;
        diagnostico[reparto.fechaValorDe({ date: m.date, mesAbonado: m.mesAbonado, anioAbonado: m.anioAbonado }).origen] += 1;
    }

    const anomalias = [];
    const socios = clients.map(c => {
        const agg = reparto.ponderarSocio(porSocio.get(c.id) || [], periodo);

        if (agg.capitalAperturaCrudo < 0) {
            anomalias.push({
                clientId: c.id,
                fullName: `${c.name} ${c.surname1} ${c.surname2 || ''}`.trim(),
                tipo: 'capital_apertura_negativo',
                detalle: `Las devoluciones registradas superan lo ahorrado antes de ${anio} por $${Math.round(Math.abs(agg.capitalAperturaCrudo)).toLocaleString('es-CO')}. El capital de apertura se protege en cero, pero conviene revisar los movimientos de este socio antes de repartir.`,
            });
        }

        const propio = userId === c.id;
        return {
            id: c.id,
            customerId: c.customerId,
            cedula: c.cedula,
            fullName: `${c.name} ${c.surname1} ${c.surname2 || ''}`.trim(),
            fechaIngreso: c.fechaIngreso,
            esYo: propio,
            capitalApertura: Math.round(agg.capitalApertura),
            capitalCierre: Math.round(agg.capitalCierre),
            // El capital sin ponderar viaja junto al ponderado a propósito:
            // la pantalla los muestra lado a lado porque una cifra ponderada
            // sola no se puede juzgar, y la distancia entre las dos es el peso.
            capitalBase: Math.round(agg.capitalBase),
            capitalPonderado: Math.round(agg.capitalPonderado),
            pesoEfectivo: Number(agg.pesoEfectivo.toFixed(6)),
            aperturaPermanente: Math.round(agg.aperturaPermanente),
            // Lo que consignó el socio y lo que movió el fondo van por
            // separado: sumarlos daba una cifra que no cuadraba con la
            // Matriz de Ahorros ni con lo que el socio recordaba haber
            // ahorrado. Es la misma separación que la matriz hace entre
            // `abonos` y `neto`.
            ahorroPeriodo: Math.round(agg.ahorroPeriodo),
            fondoPeriodo: Math.round(agg.fondoPeriodo),
            huboRetiro: agg.huboRetiro,
            distribucionNoContada: Math.round(agg.distribucionNoContada),
            // El peso de cada mes, que es lo que la pantalla muestra y lo que
            // permite al socio reconstruir su propia cifra con una calculadora.
            porMes: agg.porMes.map(f => ({
                mes: f.mes,
                peso: Number(f.peso.toFixed(6)),
                ahorro: Math.round(f.ahorro),
                fondo: Math.round(f.fondo),
                ponderado: Math.round(f.ponderado),
                n: f.n,
            })),
            movimientos: (puedeVerTodo || propio)
                ? agg.detalle.map(d => ({
                    id: d.id, fecha: d.fecha, valor: Math.round(d.valor),
                    mes: d.mes, peso: d.peso === null ? 0 : Number(d.peso.toFixed(6)),
                    ponderado: Math.round(d.ponderado),
                    origenFecha: d.origenFecha, previo: !!d.previo, futuro: !!d.futuro,
                    dentroPeriodo: d.dentroPeriodo, status: d.status,
                    esAporteInicial: d.esAporteInicial, esConcepto: d.esConcepto,
                    esDistribucion: d.esDistribucion, noCuenta: !!d.noCuenta,
                    mesAbonado: d.mesAbonado, anioAbonado: d.anioAbonado,
                }))
                : null,
        };
    });

    // Los años sobre los que tiene sentido repartir: aquellos en los que hubo
    // movimiento, más el año en curso.
    const aniosSet = new Set([anioActual]);
    for (const m of movimientos) {
        const f = reparto.fechaValorDe({ date: m.date, mesAbonado: m.mesAbonado, anioAbonado: m.anioAbonado }).fecha;
        if (f) aniosSet.add(f.getUTCFullYear());
    }
    const anios = [...aniosSet].sort((a, b) => b - a);
    return { periodo, socios, diagnostico, anomalias, anios };
}

router.get('/savings/ranking', async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const reparto = require('../services/reparto');
        const AppSetting = require('../models/AppSetting');

        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const puedeVerTodo = isJuntaMember(req.user);
        const { periodo, socios, diagnostico, anomalias, anios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId: req.user?.id, puedeVerTodo });

        const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
        const factorLeido = Number(filaFactor?.value);
        const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;

        // ── Lo que la asamblea decidió no repartir ───────────────────────────
        // La ganancia es un hecho contable y no se toca; lo que se decide es
        // cuánto se retiene y para qué. Las dos van en JSON porque llevan más de
        // un dato (tipo, valor y destino), y AppSetting.value es TEXT.
        const leerJson = async (clave, porDefecto) => {
            try {
                const fila = await AppSetting.findOne({ where: { key: clave } });
                return fila?.value ? JSON.parse(fila.value) : porDefecto;
            } catch { return porDefecto; }
        };
        const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
        const descuentos = await leerJson('reparto.descuentos', {});

        res.json({
            ok: true,
            periodo: {
                anio,
                inicio: periodo.inicio.toISOString().slice(0, 10),
                // El 31 de diciembre: el otro extremo de la rampa de pesos. Sin
                // él, el simulador del socio no puede calcular el peso de una
                // fecha y devolvía 0% para cualquier día.
                fin: periodo.fin.toISOString().slice(0, 10),
                corte: periodo.corte,
                // Los días del año son el denominador de todos los pesos: el
                // reparto se pondera por día, no por mes.
                dias: periodo.dias,
                meses: periodo.meses,
                mesActual: periodo.mesActual,
                cerrado: periodo.cerrado,
                esAnioActual: anio === anioActual,
            },
            anios,
            parametros: { factorPermanencia, retencion, reservaPrevista, descuentos },
            puedeVerTodo,
            yoId: req.user?.id || null,
            socios,
            // Cuántos movimientos se pudieron fechar de verdad. Una pantalla de
            // reparto que no dice de qué calidad son sus datos invita a confiar
            // en una cifra que quizá se apoya en fechas supuestas.
            diagnostico,
            anomalias,
            calculatedAt: new Date().toISOString(),
        });
    } catch (err) {
        console.error('Error en /savings/ranking:', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular el reparto de utilidades.' });
    }
});

// ── GET /my/utilidades — «Tu parte de las utilidades» ─────────────────────────
//
// Lo que le corresponde a ESTE socio del reparto, y nada de los demás. `GET /savings/ranking` devuelve la fila de cada
// socio (la pantalla del gerente y la Junta las necesita todas), así que no puede servir al socio corriente: se la daría
// a todos. Aquí el reparto se hace completo en el servidor — hacen falta las bases de todos para el redondeo exacto y
// para el peso de cada uno — pero lo que SALE es la fila del que pregunta, el total del fondo (cifras agregadas) y SU
// descuento si lo tiene. Ni nombres, ni cédulas, ni capital de otros, ni los descuentos de otros.
//
// La ganancia a repartir la manda el cliente en `?monto=`: es la «Ganancia total del fondo» del Panel de Administración
// (utils/fundProjection.js), una fórmula que solo existe del lado del cliente. Con ese número solo se calcula la parte
// del propio socio; no puede alterar la de nadie más. Sin monto, se devuelve la participación y no los pesos.
// Esta ruta carga los ahorros de TODO el fondo para repartir (hacen falta las bases de todos para el redondeo exacto), así
// que es la consulta más pesada que un socio puede disparar. Abrir «Mi Panel» hace una sola petición; un límite holgado no
// estorba a nadie y acota a un cliente en bucle o a un token robado (CodeQL: js/missing-rate-limiting).
const utilidadesLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas consultas seguidas. Espera unos minutos.' },
});

router.get('/my/utilidades', utilidadesLimiter, verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const reparto = require('../services/reparto');
        const AppSetting = require('../models/AppSetting');
        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const montoPedido = req.query.monto === undefined ? NaN : Number(req.query.monto);
        const monto = Number.isFinite(montoPedido) && montoPedido >= 0 ? Math.round(montoPedido) : null;

        const leerJson = async (clave, porDefecto) => {
            try {
                const fila = await AppSetting.findOne({ where: { key: clave } });
                return fila?.value ? JSON.parse(fila.value) : porDefecto;
            } catch { return porDefecto; }
        };

        // La decisión del comité manda en el SERVIDOR, no solo en la pantalla: el comité decidió que la estimación de la parte
        // de cada socio empieza oculta («no es una cifra aprobada ni distribuida»), y si solo la escondiera la interfaz bastaría
        // llamar a esta ruta a mano para verla. Solo se entrega si el comité la activó en «Cambios» (visibilidadSecciones);
        // el gerente la recibe siempre para poder previsualizarla.
        const visibilidad = await leerJson('visibilidadSecciones', {});
        if (visibilidad['miPanel.tuParteUtilidades'] !== true && req.user.role !== 'admin') {
            return res.json({ ok: true, oculto: true });
        }

        const { periodo, socios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId: req.user.id, puedeVerTodo: false });
        const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
        const factorLeido = Number(filaFactor?.value);
        const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;
        const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
        const descuentos = await leerJson('reparto.descuentos', {});

        const resultado = {
            ok: true,
            periodo: { anio, esAnioActual: anio === anioActual, cerrado: periodo.cerrado, corte: periodo.corte },
            monto,
            miParte: null,
            fondo: null,
            parametros: { factorPermanencia, retencion: { tipo: retencion?.tipo, valor: retencion?.valor, alcance: retencion?.alcance, destino: retencion?.destino || '' }, reservaPrevista },
        };

        const soyActivo = socios.some((s) => s.id === req.user.id);
        if (!soyActivo) return res.json(resultado); // un socio retirado no participa del reparto

        // Sin monto no hay pesos que repartir, pero la participación (qué fracción es del socio) sí se puede dar: se calcula
        // con un monto nominal y los pesos salen en null, para que ninguna pantalla muestre un 0 que parezca un resultado.
        const r = reparto.construirReparto(socios, { factorPermanencia, monto: monto ?? 1_000_000, retencion, descuentos, excluirDeRetencion: await penalizacionRepartoDe(anio) });
        const mi = r.filas.find((f) => f.id === req.user.id);
        const pesos = (v) => (monto === null ? null : v);
        resultado.miParte = {
            participacion: mi.participacion,
            utilidadBruta: pesos(mi.utilidadBruta),
            aporteGeneral: pesos(mi.aporteGeneral),
            descuentoIndividual: pesos(mi.descuentoIndividual),
            descuento: pesos(mi.descuento),
            descuentoMotivo: mi.descuentoRegla?.motivo || '',
            utilidad: pesos(mi.utilidad),
            premioPermanencia: Math.round(mi.premioPermanencia || 0),
            capitalBase: mi.capitalBase,
            capitalPonderado: mi.capitalPonderado,
            pesoEfectivo: mi.pesoEfectivo,
            ahorroPeriodo: mi.ahorroPeriodo,
            fondoPeriodo: mi.fondoPeriodo,
            huboRetiro: mi.huboRetiro,
            distribucionNoContada: mi.distribucionNoContada,
            porMes: mi.porMes,
        };
        // Solo agregados: lo que el socio necesita para situar su cifra (cuánto ganó el fondo, cuánto rindió el capital que
        // trabajó, entre cuántos se reparte), nunca la lista de los demás.
        resultado.fondo = {
            ganancia: pesos(r.ganancia),
            retenido: pesos(r.retenido),
            aRepartir: pesos(r.aRepartir),
            socios: r.filas.length,
            rendimiento: monto !== null && r.totalCapitalPonderado > 0 ? r.ganancia / r.totalCapitalPonderado : null,
        };
        res.json(resultado);
    } catch (err) {
        console.error('Error en /my/utilidades:', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular tu parte de las utilidades.' });
    }
});

// ── GET /my/reparto — «Tu reparto» en Reparto de Utilidades ───────────────────
//
// La pantalla del Reparto de Utilidades para el socio que NO es de la Junta (pedido de Vladi, 13 dic 2026: sale de beta
// para todos, cada uno con lo suyo; el reparto de todos es solo para la Junta). Igual que /my/utilidades, el reparto se
// calcula completo aquí y sale SOLO la fila del que pregunta y cifras agregadas (services/miReparto.js).
//
// A diferencia de /my/utilidades, no la apaga el interruptor del comité «miPanel.tuParteUtilidades»: ese interruptor es
// de la tarjeta de Mi Panel, y esta pantalla es el reparto mismo, que el gerente decidió abrir a todos los socios.
//
// `historial` trae, para los últimos años con movimientos, lo que el socio ahorró y lo que ahorraron todos: con eso la
// pantalla compara su rendimiento con el del fondo año a año. Son cifras de capital, no de reparto, y no dependen del
// monto. Como recorre varios años, la ruta lleva su propio límite de frecuencia (CodeQL: js/missing-rate-limiting).
const miRepartoLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas consultas seguidas. Espera unos minutos.' },
});
const ANIOS_HISTORIAL = 5;

router.get('/my/reparto', miRepartoLimiter, verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const reparto = require('../services/reparto');
        const { resumenMiReparto, capitalDelAnio } = require('../services/miReparto');
        const AppSetting = require('../models/AppSetting');
        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const montoPedido = req.query.monto === undefined ? NaN : Number(req.query.monto);
        const monto = Number.isFinite(montoPedido) && montoPedido >= 0 ? Math.round(montoPedido) : null;

        const leerJson = async (clave, porDefecto) => {
            try {
                const fila = await AppSetting.findOne({ where: { key: clave } });
                return fila?.value ? JSON.parse(fila.value) : porDefecto;
            } catch { return porDefecto; }
        };

        const userId = req.user.id;
        const { periodo, socios, anios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId, puedeVerTodo: false });
        const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
        const factorLeido = Number(filaFactor?.value);
        const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;
        const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
        const descuentos = await leerJson('reparto.descuentos', {});

        const r = reparto.construirReparto(socios, { factorPermanencia, monto: monto ?? 0, retencion, descuentos, excluirDeRetencion: await penalizacionRepartoDe(anio) });
        const mio = resumenMiReparto(r, userId);

        // El capital de los años anteriores, uno por uno. El del año pedido ya está cargado.
        const historial = [capitalDelAnio(socios, userId, anio)];
        for (const a of anios.filter((x) => x !== anio).slice(0, ANIOS_HISTORIAL - 1)) {
            const otro = await cargarSociosParaReparto({ anio: a, anioActual, hoy, userId, puedeVerTodo: false });
            historial.push(capitalDelAnio(otro.socios, userId, a));
        }
        historial.sort((x, y) => x.anio - y.anio);

        // Lo que el fondo distribuyó a los socios activos cada año, en total: la vara del comparativo para los años
        // cerrados («el promedio del fondo» = lo distribuido sobre lo que ahorraron todos). Es una sola cifra por año,
        // la suma de todos: no deja ver la de nadie. El año de cada distribución es el de su fecha, como en Mi cuenta.
        const distribuidoPorAnio = {};
        try {
            const { Op } = require('sequelize');
            const activos = await Client.findAll({ where: { estatus: 'Activo' }, attributes: ['id'] });
            const dist = await Saving.findAll({
                where: { clientId: { [Op.in]: activos.map((c) => c.id) }, status: { [Op.like]: '%istribuc%' } },
                attributes: ['date', 'amount', 'valorAhorrado'],
            });
            const aniosHistorial = new Set(historial.map((h) => h.anio));
            for (const m of dist) {
                const neto = parseFloat(m.valorAhorrado > 0 ? m.valorAhorrado : m.amount) || 0;
                const anioMov = Number(String(m.date || '').slice(0, 4));
                if (!(neto > 0) || !aniosHistorial.has(anioMov)) continue;
                distribuidoPorAnio[anioMov] = Math.round((distribuidoPorAnio[anioMov] || 0) + neto);
            }
        } catch (e) {
            console.warn('No se pudo sumar lo distribuido por año en /my/reparto:', e.message);
        }

        res.json({
            ok: true,
            periodo: {
                anio,
                inicio: periodo.inicio.toISOString().slice(0, 10),
                fin: periodo.fin.toISOString().slice(0, 10),
                corte: periodo.corte,
                dias: periodo.dias,
                meses: periodo.meses,
                mesActual: periodo.mesActual,
                cerrado: periodo.cerrado,
                esAnioActual: anio === anioActual,
            },
            anios,
            monto,
            // De los parámetros, lo general: el factor de permanencia y la retención que aplica a todos. Los descuentos
            // son por socio, y el del propio socio ya viene en su fila.
            parametros: { factorPermanencia, retencion: { tipo: retencion?.tipo, valor: retencion?.valor, alcance: retencion?.alcance, destino: retencion?.destino || '' }, reservaPrevista },
            yoId: userId,
            yo: mio?.yo || null,
            fondo: mio?.fondo || null,
            historial,
            distribuidoPorAnio,
            calculatedAt: new Date().toISOString(),
        });
    } catch (err) {
        console.error('Error en /my/reparto:', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular tu reparto de utilidades.' });
    }
});

// ─── Lo retenido del reparto de utilidades (tabla RetencionesReparto) ──────────
// `reparto.retencion` en AppSettings es la regla de HOY y se sobrescribe; esta
// tabla guarda una foto por año de lo que de verdad se retuvo y para qué destino.
// POST lo escribe el gerente al guardar el reparto del año en curso (PanelJunta);
// GET lo leen el gerente y la Junta para la tarjeta «Total retenido».
// Las dos cargan los ahorros de todo el fondo o consultan la base, así que llevan
// límite de frecuencia (CodeQL: js/missing-rate-limiting).
// Penalización por ahorro atrasado descontada a los socios en el reparto de `anio` (origen PenalizacionReparto). Se
// redistribuye entre los socios: no cuenta en la base de un porcentaje de retención, así que ni sube lo retenido ni baja el
// disponible total (30 dic 2026). Cero si no hay.
async function penalizacionRepartoDe(anio) {
    try {
        const { ORIGEN_PENALIZACION } = require('../services/ajustesGanancias');
        const total = await Saving.sum('amount', {
            where: { origen: ORIGEN_PENALIZACION, numeroTransaccion: `PENALIZACION-${anio}` },
            include: [{ model: Client, attributes: [], where: { estatus: 'Activo' }, required: true }],
        });
        return Math.abs(Number(total) || 0);
    } catch { return 0; }
}

// 120 por 5 min: la pantalla del Reparto lee varias rutas por cada acción (deudas, ajustes, estado, retenciones) y con
// 30 el propio gerente se topaba con el 429 tras cuatro clics seguidos (30 dic 2026). Siguen siendo rutas de admin.
const retencionesLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas consultas seguidas. Espera unos minutos.' },
});

/** La reserva del fondo que rige en `anio`, y la que quedó prevista del año anterior sin aplicar (services/retenciones.js). */
async function leerReserva(anio) {
    const AppSetting = require('../models/AppSetting');
    const { reservaDelAnio } = require('../services/retenciones');
    const fila = await AppSetting.findOne({ where: { key: 'reparto.retencion' } });
    let regla = null;
    try { regla = fila?.value ? JSON.parse(fila.value) : null; } catch { /* ilegible: como si no hubiera */ }
    return reservaDelAnio(regla, fila ? Number(aISOFondo(fila.updatedAt).slice(0, 4)) : null, anio);
}
const RESERVA_SIN_DECIDIR = 'La reserva del fondo de este año está prevista pero sin aplicar. En «Decisiones de la Junta», aplícala o indica que este año no habrá, y guarda el reparto antes de repartir.';

const filaRetencionJson = (f) => ({
    id: f.id,
    anio: f.anio,
    fechaRegistro: f.fechaRegistro,
    tipo: f.tipo,
    valor: Number(f.valor) || 0,
    alcance: f.alcance,
    ganancia: Math.round(Number(f.ganancia) || 0),
    montoRetenido: Math.round(Number(f.montoRetenido) || 0),
    aRepartir: Math.round(Number(f.aRepartir) || 0),
    destino: f.destino || '',
    registradoPor: f.registradoPor || '',
    vigente: !!f.vigente,
    reemplazadaEn: f.reemplazadaEn,
    createdAt: f.createdAt,
});

// Los repartos ya registrados en los ahorros de los socios, de todos los años (también 2025), y el detalle por socio de un
// año. Solo lectura: lo que el módulo de Reparto de Utilidades muestra como «Repartos registrados».
router.get('/reparto/registrados', retencionesLimiter, async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const svc = require('../services/repartosRegistrados');
        const filas = await Saving.findAll({
            where: {
                [Op.or]: [
                    { origen: { [Op.in]: ['Repartir', 'PenalizacionReparto', 'AjusteGanancias'] } },
                    { status: { [Op.like]: '%istribuc%' } },
                    { status: { [Op.like]: '%escuento total anual%' } },
                    { status: { [Op.like]: 'Aporte Anual' } },
                ],
            },
            attributes: ['clientId', 'amount', 'status', 'origen', 'numeroTransaccion', 'anioAbonado', 'year', 'date'],
            raw: true,
        });
        const { total, porAnio } = svc.resumirRepartos(filas);
        const pedido = Number(req.query.anio);
        const anio = Number.isInteger(pedido) && porAnio.some((a) => a.anio === pedido) ? pedido : (porAnio[0]?.anio ?? null);
        const clientes = await Client.findAll({ attributes: ['id', 'name', 'apellido1', 'apellido2'], raw: true });
        const nombres = new Map(clientes.map((c) => [c.id, [c.name, c.apellido1, c.apellido2].filter(Boolean).join(' ')]));
        res.json({ ok: true, total, porAnio, anio, socios: anio == null ? [] : svc.repartoDelAnioPorSocio(filas, anio, nombres) });
    } catch (err) {
        console.error('Error en GET /reparto/registrados:', err);
        res.status(500).json({ ok: false, error: 'No se pudieron leer los repartos registrados.' });
    }
});

router.get('/reparto/retenciones', retencionesLimiter, async (req, res) => {
    try {
        const RetencionReparto = require('../models/RetencionReparto');
        const { totalizar } = require('../services/retenciones');
        const filas = await RetencionReparto.findAll({ order: [['anio', 'DESC'], ['createdAt', 'DESC'], ['id', 'DESC']] });
        const historial = filas.map(filaRetencionJson);
        res.json({ ok: true, ...totalizar(historial), historial });
    } catch (err) {
        console.error('Error en GET /reparto/retenciones:', err);
        res.status(500).json({ ok: false, error: 'No se pudo leer la reserva del fondo.' });
    }
});

// Lo retenido por destino, para todos los socios (Nuestro Fondo y Panel Principal, 13 dic 2026). Va bajo /my/ para
// que cualquier socio lo lea, y devuelve solo cifras del fondo agrupadas por destino: sin quién lo registró, sin
// cédulas, sin la regla por socio. El detalle completo (GET /reparto/retenciones) sigue siendo de la Junta.
router.get('/my/retenciones-destino', retencionesLimiter, verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const RetencionReparto = require('../models/RetencionReparto');
        const { totalizar, porDestino } = require('../services/retenciones');
        const filas = await RetencionReparto.findAll({ where: { vigente: true }, order: [['anio', 'DESC'], ['id', 'DESC']] });
        const { porAnio } = totalizar(filas.map(filaRetencionJson));
        res.json({ ok: true, ...porDestino(porAnio) });
    } catch (err) {
        console.error('Error en GET /my/retenciones-destino:', err);
        res.status(500).json({ ok: false, error: 'No se pudo leer la reserva del fondo.' });
    }
});

router.post('/reparto/retenciones', retencionesLimiter, async (req, res) => {
    try {
        const reparto = require('../services/reparto');
        const { fotoDeRetencion, esLaMisma } = require('../services/retenciones');
        const RetencionReparto = require('../models/RetencionReparto');
        const AppSetting = require('../models/AppSetting');
        const sequelize = require('../config/database');

        const hoy = hoyISOFondo();
        const anioActual = Number(hoy.slice(0, 4));
        const anio = parseInt(req.body?.anio, 10);
        // Solo el año en curso: la ganancia que llega es la del año corriente (la
        // pantalla la calcula así), y una foto de un año cerrado con esa cifra
        // sería falsa. Para un año cerrado hace falta primero un cierre del reparto.
        if (anio !== anioActual) {
            return res.status(400).json({ ok: false, error: `Solo se registra la reserva del año en curso (${anioActual}).` });
        }
        // Number(null) y Number('') valen 0: sin esta guarda, una pantalla que aún
        // no calculó la ganancia dejaría registrada una retención sobre cero.
        const crudo = req.body?.monto;
        const montoPedido = (crudo === null || crudo === undefined || crudo === '') ? NaN : Number(crudo);
        if (!Number.isFinite(montoPedido) || montoPedido < 0 || montoPedido > 1e13) {
            return res.status(400).json({ ok: false, error: 'La ganancia a repartir no es válida.' });
        }
        const monto = Math.round(montoPedido);

        const leerJson = async (clave, porDefecto) => {
            try {
                const fila = await AppSetting.findOne({ where: { key: clave } });
                return fila?.value ? JSON.parse(fila.value) : porDefecto;
            } catch { return porDefecto; }
        };
        const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
        const descuentos = await leerJson('reparto.descuentos', {});
        const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
        const factorLeido = Number(filaFactor?.value);
        const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;

        // El monto retenido se calcula AQUÍ, con la misma aritmética del reparto,
        // y no se acepta de la pantalla: así la cifra guardada es la que de verdad
        // salió de las utilidades con la regla que quedó guardada.
        const { socios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId: req.user.id, puedeVerTodo: false });
        const resultado = reparto.construirReparto(socios, { factorPermanencia, monto, retencion, descuentos, excluirDeRetencion: await penalizacionRepartoDe(anio) });
        const foto = fotoDeRetencion(resultado, retencion);

        const vigente = await RetencionReparto.findOne({ where: { anio, vigente: true }, order: [['id', 'DESC']] });
        // La reserva de un año es una decisión de ESE año y se aplica al final: con la regla del anterior no se registra
        // nada (2 ene 2027: habría retenido toda la ganancia de 2027 y bajado el Disponible total).
        if (reservaPrevista) return res.json({ ok: true, creada: false, retencion: null, reglaDeOtroAnio: true });
        if (esLaMisma(foto, vigente ? filaRetencionJson(vigente) : null)) {
            return res.json({ ok: true, creada: false, retencion: filaRetencionJson(vigente) });
        }
        // Sin retención y sin nada registrado antes, no hay nada que dejar en el acta.
        if (!vigente && foto.valor <= 0) {
            return res.json({ ok: true, creada: false, retencion: null });
        }

        const registradoPor = (req.user && req.user.cedula) || 'admin'; // mismo criterio que aplicadoPor/revertidoPor
        const nueva = await sequelize.transaction(async (t) => {
            await RetencionReparto.update(
                { vigente: false, reemplazadaEn: new Date() },
                { where: { anio, vigente: true }, transaction: t },
            );
            return RetencionReparto.create({ anio, fechaRegistro: hoy, ...foto, registradoPor }, { transaction: t });
        });
        res.status(201).json({ ok: true, creada: true, retencion: filaRetencionJson(nueva) });
    } catch (err) {
        console.error('Error en POST /reparto/retenciones:', err);
        res.status(500).json({ ok: false, error: 'No se pudo registrar la reserva del fondo.' });
    }
});

// ─── POST /reparto/repartir — el botón «Repartir» (pedido de Vladi, 13 dic 2026) ──────────────────────────────────
// Pasa a los ahorros de cada socio lo que le toca del reparto del año en curso, después de lo retenido. Una línea por
// socio y año: oprimir otra vez la actualiza, hasta que termina el 31 de diciembre; desde ahí el año queda cerrado y
// lo siguiente es del año nuevo, en una línea nueva. Las reglas viven en services/repartir.js.
//
// Solo el gerente (cae en el gate por defecto, que es admin). La Junta simula y ve el reparto, pero mover dinero a
// los ahorros de los socios es una escritura y se queda con quien ya guarda los parámetros.
//
// Todo se recalcula aquí con lo GUARDADO (factor, retención, descuentos). La pantalla manda la ganancia, como al
// registrar lo retenido, y lo que espera repartir: si no coincide con lo que sale aquí, es que en pantalla hay
// cambios sin guardar, y se rechaza en vez de repartir algo distinto de lo que el gerente vio.
let repartiendo = false;
router.post('/reparto/repartir', retencionesLimiter, async (req, res) => {
    if (repartiendo) return res.status(409).json({ ok: false, error: 'Ya se está repartiendo. Espera un momento.' });
    repartiendo = true;
    try {
        const reparto = require('../services/reparto');
        const repartir = require('../services/repartir');
        const AppSetting = require('../models/AppSetting');
        const sequelize = require('../config/database');
        const { Op } = require('sequelize');

        const hoy = hoyISOFondo();
        const anioActual = Number(hoy.slice(0, 4));
        const anio = parseInt(req.body?.anio, 10);
        if (anio !== anioActual) {
            return res.status(400).json({ ok: false, error: `Solo se reparte el año en curso (${anioActual}).` });
        }
        if (!repartir.anioAbierto(anio, hoy)) {
            return res.status(400).json({ ok: false, error: `El reparto de ${anio} ya se cerró al terminar el 31 de diciembre. Lo que se reparta ahora entra como una línea nueva del año siguiente.` });
        }
        const crudo = req.body?.monto;
        const montoPedido = (crudo === null || crudo === undefined || crudo === '') ? NaN : Number(crudo);
        if (!Number.isFinite(montoPedido) || montoPedido <= 0 || montoPedido > 1e13) {
            return res.status(400).json({ ok: false, error: 'La ganancia a repartir no es válida.' });
        }
        const monto = Math.round(montoPedido);

        const leerJson = async (clave, porDefecto) => {
            try {
                const fila = await AppSetting.findOne({ where: { key: clave } });
                return fila?.value ? JSON.parse(fila.value) : porDefecto;
            } catch { return porDefecto; }
        };
        const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
        if (reservaPrevista) return res.status(409).json({ ok: false, reservaPendiente: true, error: RESERVA_SIN_DECIDIR });
        const descuentos = await leerJson('reparto.descuentos', {});
        const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
        const factorLeido = Number(filaFactor?.value);
        const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;

        const { socios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId: req.user.id, puedeVerTodo: false });
        const resultadoTodos = reparto.construirReparto(socios, { factorPermanencia, monto, retencion, descuentos, excluirDeRetencion: await penalizacionRepartoDe(anio) });
        if (!(resultadoTodos.totalRepartido > 0)) {
            return res.status(400).json({ ok: false, error: 'Con lo guardado ningún socio recibiría nada. Revisa el reparto antes de repartir.' });
        }

        // Socio a socio (30 dic 2026): se reparte solo a los socios marcados, que no pidieron ninguna modificación.
        // Sin `clientIds` se reparte a todos, como antes. Los socios que ya tienen un AJUSTE de ganancias (parte de su
        // utilidad fue al aporte anual) no se reparten aquí: su línea la mantiene el ajuste.
        const ajustes = require('../services/ajustesGanancias');
        let seleccion = null;
        if (req.body?.clientIds !== undefined) {
            if (!Array.isArray(req.body.clientIds) || req.body.clientIds.length > 2000) {
                return res.status(400).json({ ok: false, error: 'La selección de socios no es válida.' });
            }
            seleccion = new Set(req.body.clientIds.map((x) => parseInt(x, 10)).filter(Number.isInteger));
            if (seleccion.size === 0) return res.status(400).json({ ok: false, error: 'Marca al menos un socio para repartir.' });
        }
        const conAjusteIds = new Set((await Saving.findAll({
            where: { origen: ajustes.ORIGEN_AJUSTE, numeroTransaccion: ajustes.marcaAjuste(anio), status: ajustes.ESTADO_APORTE_ANUAL },
            attributes: ['clientId'], raw: true,
        })).map((r) => r.clientId));
        const filasARepartir = resultadoTodos.filas.filter((f) => (!seleccion || seleccion.has(f.id)) && !conAjusteIds.has(f.id));
        const omitidosPorAjuste = resultadoTodos.filas.filter((f) => (!seleccion || seleccion.has(f.id)) && conAjusteIds.has(f.id)).length;
        if (!filasARepartir.length) {
            return res.status(400).json({ ok: false, error: 'Los socios marcados ya tienen un ajuste de ganancias: se actualizan desde «Ajustes de ganancias».' });
        }

        // Antes de repartir hay que descontar las penalizaciones: esa plata suma a la ganancia que se reparte.
        const deudas = await penalizacionesPendientes(anio, hoy);
        const deudasDeLosElegidos = deudas.filter((d) => (!seleccion || seleccion.has(d.clientId)) && !conAjusteIds.has(d.clientId));
        if (deudasDeLosElegidos.length) {
            return res.status(409).json({
                ok: false,
                requiereDescuento: true,
                error: `Hay ${deudasDeLosElegidos.length} socio(s) con penalización por ahorro atrasado. Descuéntala primero: suma a la ganancia que se reparte.`,
                deudas: deudasDeLosElegidos,
            });
        }

        const resultado = { ...resultadoTodos, filas: filasARepartir };
        const totalSeleccion = filasARepartir.reduce((t, f) => t + (Number(f.utilidad) || 0), 0);
        resultado.totalRepartido = totalSeleccion;
        const esperado = Number(req.body?.totalEsperado);
        if (Number.isFinite(esperado) && Math.abs(esperado - totalSeleccion) > Math.max(1, socios.length)) {
            return res.status(409).json({
                ok: false,
                error: 'Lo que ves en pantalla tiene cambios sin guardar. Guarda el reparto y vuelve a oprimir Repartir.',
                totalGuardado: totalSeleccion,
            });
        }

        const marca = repartir.marcaDelAnio(anio);
        const resumen = await sequelize.transaction(async (transaction) => {
            const existentes = await Saving.findAll({
                where: { origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: marca },
                attributes: ['id', 'clientId', 'amount', 'date'],
                raw: true,
                transaction,
            });
            const plan = repartir.planDeRepartir({ anio, hoy, filas: resultado.filas, existentes });

            // Los Id_VM nuevos siguen la serie de las distribuciones (DI…); se leen una vez y se van apartando.
            const filasId = await Saving.findAll({ attributes: ['id', 'externalId', 'status'], raw: true, transaction });
            let idFalso = Number.MAX_SAFE_INTEGER;
            const creadas = [];
            for (const c of plan.crear) {
                const { externalId } = ahorros.siguienteIdVm(filasId, repartir.ESTADO_REPARTO);
                filasId.push({ id: idFalso--, externalId, status: repartir.ESTADO_REPARTO });
                const fila = await Saving.create(repartir.datosDeLinea({ ...c, anio, hoy, externalId }), { transaction });
                creadas.push({ id: fila.id, clientId: c.clientId, monto: c.monto, externalId });
            }
            for (const a of plan.actualizar) {
                // Solo valor y fecha: el Id_VM y las marcas de la línea no cambian.
                const d = repartir.datosDeLinea({ clientId: a.clientId, monto: a.monto, anio, hoy });
                await Saving.update(
                    { amount: d.amount, valorAhorrado: d.valorAhorrado, date: d.date, year: d.year, month: d.month,
                        monthInt: d.monthInt, mesAbonado: d.mesAbonado, observaciones: d.observaciones },
                    { where: { id: a.id, origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: marca }, transaction },
                );
            }
            return { plan, creadas };
        });

        // Un aviso a cada socio cuya línea se creó o cambió de valor. Fuera de la transacción: si un aviso falla, lo
        // repartido ya quedó en los ahorros y no se debe decir lo contrario.
        try {
            const { createNotification } = require('../services/NotificationService');
            const pesosAviso = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;
            for (const c of resumen.creadas) {
                await createNotification({
                    clientId: c.clientId, type: 'saving_registered',
                    title: `Tu parte de las utilidades de ${anio}`,
                    message: `Se abonaron ${pesosAviso(c.monto)} a tu ahorro por el reparto de utilidades de ${anio}. Puede cambiar hasta el 31 de diciembre.`,
                    link: '/dashboard/cuenta',
                });
            }
            for (const a of resumen.plan.actualizar.filter((x) => x.antes !== x.monto)) {
                await createNotification({
                    clientId: a.clientId, type: 'saving_registered',
                    title: `Se actualizó tu parte de las utilidades de ${anio}`,
                    message: `Tu abono por el reparto de utilidades de ${anio} pasó de ${pesosAviso(a.antes)} a ${pesosAviso(a.monto)}.`,
                    link: '/dashboard/cuenta',
                });
            }
        } catch (err) {
            console.error('Repartir: no se pudieron enviar los avisos:', err);
        }

        console.log(`💸 Repartir ${anio}: ${resumen.creadas.length} creadas, ${resumen.plan.actualizar.length} actualizadas, ${resumen.plan.sinCambio.length} sin cambio, por ${req.user?.cedula || 'admin'}`);
        res.json({
            ok: true,
            anio,
            cierre: repartir.fechaDeCierre(anio),
            total: resumen.plan.total,
            creadas: resumen.creadas.length,
            actualizadas: resumen.plan.actualizar.length,
            sinCambio: resumen.plan.sinCambio.length,
            sinTocar: resumen.plan.sinTocar.length,
            omitidosPorAjuste,
        });
    } catch (err) {
        console.error('Error en POST /reparto/repartir:', err);
        if (err.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ ok: false, error: 'Se cruzó con otro registro de ahorros. Intenta de nuevo.' });
        }
        res.status(500).json({ ok: false, error: 'No se pudo repartir.' });
    } finally {
        repartiendo = false;
    }
});

// GET /reparto/repartir?anio= — cómo está la línea del año: cuántos socios ya la tienen, cuánto suma y si el año
// sigue abierto. La pantalla lo usa para decir «Actualizar reparto» en vez de «Repartir» y cuándo se cierra.
router.get('/reparto/repartir', retencionesLimiter, async (req, res) => {
    try {
        const repartir = require('../services/repartir');
        const hoy = hoyISOFondo();
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const lineas = await Saving.findAll({
            where: { origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: repartir.marcaDelAnio(anio) },
            attributes: ['amount', 'date'],
            raw: true,
        });
        const ultima = lineas.reduce((u, l) => (String(l.date) > u ? String(l.date) : u), '');
        res.json({
            ok: true,
            anio,
            abierto: anio === anioActual && repartir.anioAbierto(anio, hoy),
            cierre: repartir.fechaDeCierre(anio),
            socios: lineas.length,
            total: Math.round(lineas.reduce((t, l) => t + (Number(l.amount) || 0), 0)),
            ultimaFecha: ultima || null,
        });
    } catch (err) {
        console.error('Error en GET /reparto/repartir:', err);
        res.status(500).json({ ok: false, error: 'No se pudo leer el estado del reparto.' });
    }
});

// ─── Penalizaciones, ajustes de ganancias y reparto socio a socio (30 dic 2026) ───────────────────────────────────
// Ver services/ajustesGanancias.js y services/moraAhorroSocios.js: las reglas viven ahí; aquí se carga y se escribe.

/** Los socios activos con penalización por ahorro atrasado, con la MISMA definición que la «Cartera mora» del panel. */
async function penalizacionesPendientes(anio, hoy) {
    const { Op } = require('sequelize');
    const clientes = await Client.findAll({ where: { estatus: { [Op.like]: '%Activo%' } } });
    const ahorrosDelAnio = await Saving.findAll({
        where: { clientId: { [Op.in]: clientes.map((c) => c.id) }, anioAbonado: anio, type: NO_ES_APORTE_INICIAL() },
        attributes: ['clientId', 'mesAbonado', 'anioAbonado', 'type', 'date', 'valorAPenalizar', 'status', 'amount'],
    });
    const mes = Number(String(hoy).slice(5, 7));
    const { detalleMora } = calcularMoraAhorros({ clientes, ahorros: ahorrosDelAnio, anio, mes, ahora: new Date(), hoyISO: hoy });
    return detalleMora.map((d) => ({
        clientId: d.clientId, nombre: d.nombre, cedula: d.cedula,
        penalizacion: d.penalizacion, dias: d.diasDesdeDia11, mesesPendientes: d.mesesPendientes,
    }));
}

/** El reparto con lo GUARDADO (factor, retención y descuentos) para el año en curso, y los socios que lo componen. */
async function repartoConLoGuardado({ anio, anioActual, hoy, userId, monto }) {
    const reparto = require('../services/reparto');
    const AppSetting = require('../models/AppSetting');
    const leerJson = async (clave, porDefecto) => {
        try {
            const fila = await AppSetting.findOne({ where: { key: clave } });
            return fila?.value ? JSON.parse(fila.value) : porDefecto;
        } catch { return porDefecto; }
    };
    const { retencion, prevista: reservaPrevista } = await leerReserva(anio);
    const descuentos = await leerJson('reparto.descuentos', {});
    const filaFactor = await AppSetting.findOne({ where: { key: 'reparto.factorPermanencia' } });
    const factorLeido = Number(filaFactor?.value);
    const factorPermanencia = Number.isFinite(factorLeido) && factorLeido >= 1 ? factorLeido : 1;
    const { socios } = await cargarSociosParaReparto({ anio, anioActual, hoy, userId, puedeVerTodo: false });
    return { reservaPrevista, socios, resultado: reparto.construirReparto(socios, { factorPermanencia, monto, retencion, descuentos, excluirDeRetencion: await penalizacionRepartoDe(anio) }) };
}

/** Validación común de las rutas del reparto que escriben: año en curso, abierto y ganancia válida. */
function validarEntradaDeReparto(req, hoy) {
    const repartir = require('../services/repartir');
    const anioActual = Number(hoy.slice(0, 4));
    const anio = parseInt(req.body?.anio, 10);
    if (anio !== anioActual) return { error: `Solo se trabaja el año en curso (${anioActual}).` };
    if (!repartir.anioAbierto(anio, hoy)) return { error: `El reparto de ${anio} ya se cerró al terminar el 31 de diciembre.` };
    const crudo = req.body?.monto;
    const montoPedido = (crudo === null || crudo === undefined || crudo === '') ? NaN : Number(crudo);
    if (!Number.isFinite(montoPedido) || montoPedido <= 0 || montoPedido > 1e13) return { error: 'La ganancia a repartir no es válida.' };
    return { anio, anioActual, monto: Math.round(montoPedido) };
}

const MESES_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const pesosAvisoReparto = (n) => `$${Math.round(Math.abs(Number(n) || 0)).toLocaleString('es-CO')}`;

// GET /reparto/deudas?anio= — qué socios deben penalización por ahorro atrasado y cuáles ya se descontaron.
router.get('/reparto/deudas', retencionesLimiter, async (req, res) => {
    try {
        const ajustes = require('../services/ajustesGanancias');
        const hoy = hoyISOFondo();
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const pendientes = anio === anioActual ? await penalizacionesPendientes(anio, hoy) : [];
        const lineas = await Saving.findAll({
            where: { origen: ajustes.ORIGEN_PENALIZACION, numeroTransaccion: ajustes.marcaPenalizacion(anio) },
            attributes: ['clientId', 'amount', 'diasPenalizacion', 'date'],
            include: [{ model: Client, attributes: ['name', 'surname1', 'cedula'], required: true }],
        });
        const descontadas = lineas.map((l) => ({
            clientId: l.clientId,
            nombre: `${l.Client?.name || ''} ${l.Client?.surname1 || ''}`.trim(),
            cedula: l.Client?.cedula,
            monto: Math.round(Math.abs(Number(l.amount) || 0)),
            dias: l.diasPenalizacion || 0,
            fecha: l.date,
        }));
        res.json({
            ok: true, anio, pendientes,
            totalPendiente: pendientes.reduce((t, d) => t + d.penalizacion, 0),
            descontadas,
            totalDescontado: descontadas.reduce((t, d) => t + d.monto, 0),
        });
    } catch (err) {
        console.error('Error en GET /reparto/deudas:', err);
        res.status(500).json({ ok: false, error: 'No se pudieron leer las deudas de ahorro.' });
    }
});

// POST /reparto/penalizaciones — descuenta de las utilidades de cada socio con ahorro atrasado SOLO la penalización
// (la cuota sigue pendiente). Una fila negativa «Descuento Total Anual Penalizacion»: el mecanismo que el fondo ya usa y
// que sube la ganancia del año, que luego se reparte entre todos. Nunca más que la utilidad del socio.
let descontandoPenalizaciones = false;
router.post('/reparto/penalizaciones', retencionesLimiter, async (req, res) => {
    if (descontandoPenalizaciones) return res.status(409).json({ ok: false, error: 'Ya se están descontando las penalizaciones. Espera un momento.' });
    descontandoPenalizaciones = true;
    try {
        const ajustes = require('../services/ajustesGanancias');
        const sequelize = require('../config/database');
        const hoy = hoyISOFondo();
        const entrada = validarEntradaDeReparto(req, hoy);
        if (entrada.error) return res.status(400).json({ ok: false, error: entrada.error });
        const { anio, anioActual, monto } = entrada;

        const pendientes = await penalizacionesPendientes(anio, hoy);
        if (!pendientes.length) return res.json({ ok: true, anio, creadas: 0, total: 0, detalle: [], mensaje: 'No hay penalizaciones por descontar.' });

        const { resultado } = await repartoConLoGuardado({ anio, anioActual, hoy, userId: req.user.id, monto });
        const utilidadDe = new Map(resultado.filas.map((f) => [f.id, Number(f.utilidad) || 0]));

        const [, mesHoy] = hoy.split('-').map((x) => parseInt(x, 10));
        const detalle = await sequelize.transaction(async (transaction) => {
            const filasId = await Saving.findAll({ attributes: ['id', 'externalId', 'status'], raw: true, transaction });
            let idFalso = Number.MAX_SAFE_INTEGER;
            const hechas = [];
            for (const d of pendientes) {
                const cobro = ajustes.penalizacionADescontar({ penalizacion: d.penalizacion, utilidad: utilidadDe.has(d.clientId) ? utilidadDe.get(d.clientId) : 0 });
                if (cobro.descontar <= 0) { hechas.push({ ...d, descontado: 0, limitada: true, sinCobrar: d.penalizacion }); continue; }
                const { externalId } = ahorros.siguienteIdVm(filasId, ajustes.ESTADO_PENALIZACION);
                filasId.push({ id: idFalso--, externalId, status: ajustes.ESTADO_PENALIZACION });
                await Saving.create({
                    clientId: d.clientId, externalId, date: hoy, year: anio, month: MESES_ES[mesHoy - 1], monthInt: mesHoy,
                    // Sin mes abonado: esta fila cobra una penalización, no cubre ninguna cuota de ahorro.
                    mesAbonado: null, anioAbonado: anio, type: 'Mensual', status: ajustes.ESTADO_PENALIZACION,
                    amount: -cobro.descontar, valorAhorrado: -cobro.descontar,
                    // valorAPenalizar queda en 0 a propósito: el valor vive negativo en `amount` y entra a la ganancia por
                    // `descuentoAnualVigente`; ponerlo también ahí lo contaría dos veces.
                    penalizacion: 'NO', diasPenalizacion: d.dias, valorAPenalizar: 0, itemQuantity: 1, banco: 'N/A',
                    numeroTransaccion: ajustes.marcaPenalizacion(anio), origen: ajustes.ORIGEN_PENALIZACION,
                    observaciones: `Penalización por ${d.dias} día(s) de retraso en el ahorro, descontada de las utilidades de ${anio}. La cuota de ahorro atrasada sigue pendiente.`,
                }, { transaction });
                hechas.push({ ...d, descontado: cobro.descontar, limitada: cobro.limitada, sinCobrar: cobro.sinCobrar });
            }
            return hechas;
        });

        try {
            const { createNotification } = require('../services/NotificationService');
            for (const h of detalle.filter((x) => x.descontado > 0)) {
                await createNotification({
                    clientId: h.clientId, type: 'saving_registered',
                    title: 'Penalización descontada de tus utilidades',
                    message: `Se descontaron ${pesosAvisoReparto(h.descontado)} de tus utilidades de ${anio} por ${h.dias} día(s) de retraso en tu ahorro mensual. Tu cuota de ahorro atrasada sigue pendiente.`,
                    link: '/dashboard/cuenta',
                });
            }
        } catch (err) { console.error('Penalizaciones: no se pudieron enviar los avisos:', err); }

        const total = detalle.reduce((t, h) => t + h.descontado, 0);
        console.log(`⚖️ Penalizaciones ${anio}: ${detalle.filter((h) => h.descontado > 0).length} socio(s), $${total}, por ${req.user?.cedula || 'admin'}`);
        res.json({ ok: true, anio, creadas: detalle.filter((h) => h.descontado > 0).length, total, detalle });
    } catch (err) {
        console.error('Error en POST /reparto/penalizaciones:', err);
        if (err.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ ok: false, error: 'Se cruzó con otro registro de ahorros. Intenta de nuevo.' });
        res.status(500).json({ ok: false, error: 'No se pudieron descontar las penalizaciones.' });
    } finally {
        descontandoPenalizaciones = false;
    }
});

// GET /reparto/ajustes?anio= — el estado de cada socio frente al reparto: repartido, con ajuste o pendiente.
router.get('/reparto/ajustes', retencionesLimiter, async (req, res) => {
    try {
        const ajustes = require('../services/ajustesGanancias');
        const repartir = require('../services/repartir');
        const hoy = hoyISOFondo();
        const anioActual = Number(hoy.slice(0, 4));
        const anioPedido = parseInt(req.query.anio, 10);
        const anio = (anioPedido >= 2000 && anioPedido <= 2100) ? anioPedido : anioActual;
        const [lineasReparto, lineasAporte] = await Promise.all([
            Saving.findAll({ where: { origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: repartir.marcaDelAnio(anio) }, attributes: ['clientId', 'amount'], raw: true }),
            Saving.findAll({ where: { origen: ajustes.ORIGEN_AJUSTE, numeroTransaccion: ajustes.marcaAjuste(anio), status: ajustes.ESTADO_APORTE_ANUAL }, attributes: ['clientId', 'amount'], raw: true }),
        ]);
        const repartido = new Map(lineasReparto.map((l) => [l.clientId, Math.round(Number(l.amount) || 0)]));
        const aporte = new Map(lineasAporte.map((l) => [l.clientId, Math.round(Number(l.amount) || 0)]));
        res.json({
            ok: true, anio, anioAporte: ajustes.anioDelAporte(anio),
            repartido: [...repartido].map(([clientId, monto]) => ({ clientId, monto })),
            conAjuste: [...aporte].map(([clientId, aporteAnual]) => ({ clientId, aporteAnual, ahorro: repartido.get(clientId) ?? null })),
        });
    } catch (err) {
        console.error('Error en GET /reparto/ajustes:', err);
        res.status(500).json({ ok: false, error: 'No se pudo leer el estado de los ajustes.' });
    }
});

// POST /reparto/ajustes — «Ajustes de ganancias»: del reparto de un socio, una parte va al APORTE ANUAL del año
// siguiente (valor escrito a mano, siempre menor que su utilidad disponible) y el resto queda como ahorro.
// Sirve también para un socio ya repartido: su línea de ahorro se reduce en el valor del aporte. Oprimirlo otra vez
// actualiza las mismas dos líneas (no crea otras). Mientras el año siga abierto.
let ajustando = false;
router.post('/reparto/ajustes', retencionesLimiter, async (req, res) => {
    if (ajustando) return res.status(409).json({ ok: false, error: 'Ya se está registrando un ajuste. Espera un momento.' });
    ajustando = true;
    try {
        const ajustes = require('../services/ajustesGanancias');
        const repartir = require('../services/repartir');
        const sequelize = require('../config/database');
        const { Op } = require('sequelize');
        const hoy = hoyISOFondo();
        const entrada = validarEntradaDeReparto(req, hoy);
        if (entrada.error) return res.status(400).json({ ok: false, error: entrada.error });
        const { anio, anioActual, monto } = entrada;

        const clientId = parseInt(req.body?.clientId, 10);
        if (!Number.isInteger(clientId)) return res.status(400).json({ ok: false, error: 'Elige el socio.' });

        const deudas = await penalizacionesPendientes(anio, hoy);
        if (deudas.some((d) => d.clientId === clientId)) {
            return res.status(409).json({ ok: false, requiereDescuento: true, error: 'Este socio tiene una penalización por ahorro atrasado. Descuéntala primero.', deudas: deudas.filter((d) => d.clientId === clientId) });
        }

        const { resultado, reservaPrevista } = await repartoConLoGuardado({ anio, anioActual, hoy, userId: req.user.id, monto });
        if (reservaPrevista) return res.status(409).json({ ok: false, reservaPendiente: true, error: RESERVA_SIN_DECIDIR });
        const fila = resultado.filas.find((f) => f.id === clientId);
        if (!fila) return res.status(404).json({ ok: false, error: 'Ese socio no está en el reparto de este año.' });
        const utilidad = Math.round(Number(fila.utilidad) || 0);

        const descontado = Math.round(Math.abs((await Saving.sum('amount', {
            where: { clientId, origen: ajustes.ORIGEN_PENALIZACION, numeroTransaccion: ajustes.marcaPenalizacion(anio) },
        })) || 0));
        const valida = ajustes.validarAporte(req.body?.aporte, utilidad - descontado);
        if (!valida.ok) return res.status(400).json({ ok: false, error: valida.error, utilidad, descontado, disponible: utilidad - descontado });
        const plan = ajustes.planDelSocio({ utilidad, penalizacion: descontado, aporte: valida.aporte });

        const anioAporte = ajustes.anioDelAporte(anio);
        const [, mesHoy] = hoy.split('-').map((x) => parseInt(x, 10));
        const marcaRep = repartir.marcaDelAnio(anio);

        const resultadoTx = await sequelize.transaction(async (transaction) => {
            const filasId = await Saving.findAll({ attributes: ['id', 'externalId', 'status'], raw: true, transaction });
            let idFalso = Number.MAX_SAFE_INTEGER;
            const nuevoId = (estado) => {
                const { externalId } = ahorros.siguienteIdVm(filasId, estado);
                filasId.push({ id: idFalso--, externalId, status: estado });
                return externalId;
            };

            // 1) La línea de ahorro (distribución): utilidad − aporte.
            const lineaReparto = await Saving.findOne({ where: { clientId, origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: marcaRep }, transaction });
            if (lineaReparto) {
                await lineaReparto.update({ amount: plan.ahorro, valorAhorrado: plan.ahorro, date: hoy }, { transaction });
            } else if (plan.ahorro > 0) {
                await Saving.create(repartir.datosDeLinea({ clientId, monto: plan.ahorro, anio, hoy, externalId: nuevoId(repartir.ESTADO_REPARTO) }), { transaction });
            }

            // 2) La línea del aporte anual del año siguiente.
            const datosAporte = {
                date: hoy, year: anioAporte, month: MESES_ES[mesHoy - 1], monthInt: mesHoy, mesAbonado: mesHoy, anioAbonado: anioAporte,
                amount: plan.aporte, valorAhorrado: plan.aporte,
                observaciones: `Aporte anual ${anioAporte} tomado de las utilidades de ${anio}, por decisión del socio. Vence el 10 de enero de ${anioAporte}.`,
            };
            const lineaAporte = await Saving.findOne({ where: { clientId, origen: ajustes.ORIGEN_AJUSTE, numeroTransaccion: ajustes.marcaAjuste(anio), status: ajustes.ESTADO_APORTE_ANUAL }, transaction });
            let antes = null;
            if (lineaAporte) {
                antes = Math.round(Number(lineaAporte.amount) || 0);
                await lineaAporte.update(datosAporte, { transaction });
            } else {
                await Saving.create({
                    clientId, externalId: nuevoId(ajustes.ESTADO_APORTE_ANUAL), type: 'Aporte Inicial', status: ajustes.ESTADO_APORTE_ANUAL,
                    penalizacion: 'NO', diasPenalizacion: 0, valorAPenalizar: 0, itemQuantity: 1, banco: 'N/A',
                    numeroTransaccion: ajustes.marcaAjuste(anio), origen: ajustes.ORIGEN_AJUSTE, ...datosAporte,
                }, { transaction });
            }
            return { antes, yaRepartido: !!lineaReparto };
        });

        try {
            const { createNotification } = require('../services/NotificationService');
            await createNotification({
                clientId, type: 'saving_registered',
                title: `Aporte anual ${anioAporte} tomado de tus utilidades`,
                message: `De tus utilidades de ${anio} se tomaron ${pesosAvisoReparto(plan.aporte)} para tu aporte anual ${anioAporte}. El resto, ${pesosAvisoReparto(plan.ahorro)}, entró a tu ahorro.`,
                link: '/dashboard/cuenta',
            });
        } catch (err) { console.error('Ajustes: no se pudo enviar el aviso:', err); }

        console.log(`🧾 Ajuste ${anio}: socio ${clientId}, aporte anual ${anioAporte} $${plan.aporte}, ahorro $${plan.ahorro}, por ${req.user?.cedula || 'admin'}`);
        res.json({ ok: true, anio, anioAporte, clientId, utilidad, descontado, aporte: plan.aporte, ahorro: plan.ahorro, neto: plan.neto, actualizado: resultadoTx.antes !== null });
    } catch (err) {
        console.error('Error en POST /reparto/ajustes:', err);
        if (err.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ ok: false, error: 'Se cruzó con otro registro de ahorros. Intenta de nuevo.' });
        res.status(500).json({ ok: false, error: 'No se pudo registrar el ajuste.' });
    } finally {
        ajustando = false;
    }
});

// DELETE /reparto/ajustes — quita el ajuste de un socio: borra su línea de aporte anual y devuelve su línea de ahorro a
// la utilidad completa. Solo mientras el año siga abierto.
router.delete('/reparto/ajustes', retencionesLimiter, async (req, res) => {
    if (ajustando) return res.status(409).json({ ok: false, error: 'Ya se está registrando un ajuste. Espera un momento.' });
    ajustando = true;
    try {
        const ajustes = require('../services/ajustesGanancias');
        const repartir = require('../services/repartir');
        const sequelize = require('../config/database');
        const hoy = hoyISOFondo();
        const entrada = validarEntradaDeReparto(req, hoy);
        if (entrada.error) return res.status(400).json({ ok: false, error: entrada.error });
        const { anio, anioActual, monto } = entrada;
        const clientId = parseInt(req.body?.clientId, 10);
        if (!Number.isInteger(clientId)) return res.status(400).json({ ok: false, error: 'Elige el socio.' });

        const lineaAporte = await Saving.findOne({ where: { clientId, origen: ajustes.ORIGEN_AJUSTE, numeroTransaccion: ajustes.marcaAjuste(anio), status: ajustes.ESTADO_APORTE_ANUAL } });
        if (!lineaAporte) return res.status(404).json({ ok: false, error: 'Este socio no tiene un ajuste de ganancias.' });

        const { resultado } = await repartoConLoGuardado({ anio, anioActual, hoy, userId: req.user.id, monto });
        const utilidad = Math.round(Number(resultado.filas.find((f) => f.id === clientId)?.utilidad) || 0);
        await sequelize.transaction(async (transaction) => {
            await lineaAporte.destroy({ transaction });
            const lineaReparto = await Saving.findOne({ where: { clientId, origen: repartir.ORIGEN_REPARTIR, numeroTransaccion: repartir.marcaDelAnio(anio) }, transaction });
            if (lineaReparto) await lineaReparto.update({ amount: utilidad, valorAhorrado: utilidad, date: hoy }, { transaction });
        });
        console.log(`🧾 Ajuste ${anio} quitado: socio ${clientId}, por ${req.user?.cedula || 'admin'}`);
        res.json({ ok: true, anio, clientId, ahorro: utilidad });
    } catch (err) {
        console.error('Error en DELETE /reparto/ajustes:', err);
        res.status(500).json({ ok: false, error: 'No se pudo quitar el ajuste.' });
    } finally {
        ajustando = false;
    }
});

// Exención de penalización para socios nuevos: el mes de ingreso (Aporte Inicial)
// y el mes inmediatamente siguiente (primer Mensual) nunca generan penalización,
// sin importar el día en que se registre el pago. A partir del segundo mes
// posterior al ingreso aplican las reglas normales de penalización (día > 10 / pago atrasado).
function isExentoPenalizacionNuevoSocio(fechaIngreso, mesAbonado, anioAbonado) {
    if (!fechaIngreso) return false;
    const [entryYearStr, entryMonthStr] = String(fechaIngreso).split('-');
    const entryYear = parseInt(entryYearStr);
    const entryMonth = parseInt(entryMonthStr);
    if (isNaN(entryYear) || isNaN(entryMonth)) return false;

    const entryIndex = entryYear * 12 + (entryMonth - 1);
    const abonadoIndex = anioAbonado * 12 + (mesAbonado - 1);
    const diff = abonadoIndex - entryIndex;
    return diff >= 0 && diff <= 1;
}

// Siguiente Id_VM de un estado: lo que el formulario muestra al elegirlo y lo que el POST
// asigna al guardar. Una sola función (services/ahorros.js) para las dos, de modo que el
// número que se ve es el que se guarda.
router.get('/savings/siguiente-id', async (req, res) => {
    try {
        const r = await ahorros.proximoIdVm(req.query.status || 'Abono');
        res.json({ ok: true, ...r });
    } catch (err) {
        console.error('Error en /savings/siguiente-id:', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular el siguiente Id_VM.' });
    }
});

// Ahorro actual de un socio, para mostrar «saldo → valor → saldo final» antes de descontar.
// Se calcula aquí y no con la lista del formulario, que NO incluye el aporte inicial: un saldo
// sin él no sería el del socio. `?excluir=<id>` deja fuera la fila que se está editando.
router.get('/savings/saldo/:clientId', async (req, res) => {
    try {
        const clientId = parseInt(req.params.clientId, 10);
        if (!clientId) return res.status(400).json({ ok: false, error: 'Socio inválido.' });
        const saldo = await ahorros.saldoDelSocio(clientId, { excluirId: req.query.excluir ? req.query.excluir : null });
        res.json({ ok: true, clientId, saldo });
    } catch (err) {
        console.error('Error en /savings/saldo:', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular el ahorro del socio.' });
    }
});

// ── Aporte inicial: formato de cada campo y que el socio exista ──
// Las reglas son las del formulario «Ingreso de Aportes Iniciales» (services/datosAporte.js,
// copia de client/src/utils/datosAporte.js). `actual` es la fila que se edita (PUT): en una
// edición solo cuenta lo que llega en el cuerpo (y el año si cambia la fecha), para que tocar
// un campo suelto no tropiece con un dato viejo que nadie cambió.
const ES_APORTE_INICIAL = 'Aporte Inicial';
const erroresDeAporte = async (body, actual = null) => {
    const base = actual ? {
        clientId: actual.clientId, status: actual.status, date: actual.date, year: actual.year,
        amount: actual.amount, itemQuantity: actual.itemQuantity, banco: actual.banco,
        numeroTransaccion: actual.numeroTransaccion, origen: actual.origen,
    } : {};
    const datos = { ...base, ...body };
    let errores = datosAporte.validarAporte(datos, { hoy: hoyISOFondo() });
    if (actual) {
        const tocados = new Set(Object.keys(body));
        if (tocados.has('date')) tocados.add('year');
        errores = Object.fromEntries(Object.entries(errores).filter(([k]) => tocados.has(k)));
    }
    if (!errores.clientId && datos.clientId && (!actual || 'clientId' in body)) {
        const existe = await Client.findByPk(parseInt(datos.clientId, 10), { attributes: ['id'] });
        if (!existe) errores.clientId = 'El socio elegido no existe.';
    }
    return errores;
};

router.post('/savings', async (req, res) => {
    try {
        // ==== 0. APORTE INICIAL: cada campo con su formato (antes solo se exigía el socio) ====
        const esAporte = req.body.type === ES_APORTE_INICIAL;
        if (esAporte) {
            Object.assign(req.body, datosAporte.normalizarAporte(req.body));
            const errores = await erroresDeAporte(req.body);
            if (Object.keys(errores).length) {
                return res.status(400).json({ error: Object.values(errores).join(' '), errores });
            }
        }

        // ==== 1. ID_VM: continúa la serie del último registro guardado de ESTE estado ====
        // Antes era siempre la serie AM (AM338 → AM339) sin mirar el estado. Un estado con su
        // propia serie (devoluciones, aportes) quedaba fuera de ella.
        const { externalId: nextExternalId, origen: origenId } = await ahorros.proximoIdVm(req.body.status || 'Abono');
        console.log(`🔢 ID_VM generado (${origenId}): ${nextExternalId}`);

        // ==== 2. CÁLCULOS AUTOMÁTICOS ====
        // Extraer día, mes y año de Fecha Pago
        const fechaPago = req.body.date; // YYYY-MM-DD
        if (!fechaPago) throw new Error("Fecha Pago es requerida");

        const [yearStr, monthStr, dayStr] = fechaPago.split('-');
        const dia = parseInt(dayStr);
        const mes = parseInt(monthStr);
        const anio = parseInt(yearStr);

        // Mapeo Mes Abonado (Texto -> Número)
        // OBTENER MESE ABONADO DIRECTAMENTE DEL FRONTEND, O FALLBACK AL STRING SI ENVIAN POSTMAN
        let mesAbonadoNum = parseInt(req.body.mesAbonado);
        if (isNaN(mesAbonadoNum)) {
            const mesMap = {
                'enero': 1, 'febrero': 2, 'marzo': 3, 'abril': 4, 'mayo': 5, 'junio': 6,
                'julio': 7, 'agosto': 8, 'septiembre': 9, 'setiembre': 9, 'octubre': 10, 'noviembre': 11, 'diciembre': 12
            };
            const mesPagoTexto = (req.body.month || '').toLowerCase().trim();
            mesAbonadoNum = mesMap[mesPagoTexto] || mes; // Fallback al mes de la fecha
        }

        // Validar rangos de mesAbonado y anioAbonado
        if (mesAbonadoNum < 1 || mesAbonadoNum > 12) {
            return res.status(400).json({ error: 'El mes abonado debe estar entre 1 (enero) y 12 (diciembre).' });
        }
        // «Año Pago» del formulario = año de la CUOTA, escrito a mano: un socio puede pagar en 2026
        // la cuota de 2027. Si viene, manda sobre el año de la fecha; si no (API, importaciones),
        // se usa el año de «Fecha Pago» como siempre.
        const anioCuotaBody = anioCuotaDelCuerpo(req.body);
        if (anioCuotaBody === false) {
            return res.status(400).json({ error: 'El año de pago debe ser un año entre 2000 y 2100.' });
        }
        const anioAbonadoReq = parseInt(req.body.anioAbonado) || anioCuotaBody || anio;
        if (anioAbonadoReq < 2000 || anioAbonadoReq > 2100) {
            return res.status(400).json({ error: 'El año abonado debe estar entre 2000 y 2100.' });
        }

        // Penalización (Día > 10)
        let penalizacion = "NO";
        let diasPenalizacion = 0;
        let valorAPenalizar = 0;
        const montoSolicitado = parseFloat(req.body.amount) || 0;

        // «Devolución Ahorros Anuales» registrada desde el formulario DESCUENTA del ahorro del
        // socio. El formulario manda el valor en positivo (lo que se devuelve) y la bandera
        // `descuento`; el signo lo pone el servidor, en un solo sitio. Sin la bandera (importaciones,
        // API) el importe se guarda tal cual, como siempre. Los estados que llevan intereses
        // («Distribucion…», «Devolucion Total Intereses…») NO pasan por aquí: ver services/ahorros.js.
        const esDescuentoAhorro = req.body.descuento === true && ahorros.esDevolucionAhorrosAnuales(req.body.status);
        if (esDescuentoAhorro && !(montoSolicitado > 0)) {
            return res.status(400).json({ error: 'El valor a devolver debe ser mayor a 0.' });
        }
        const monto = esDescuentoAhorro ? -Math.abs(montoSolicitado) : montoSolicitado;

        // Una devolución, un descuento o una distribución no se "pagan tarde":
        // los mueve el fondo. Sin esta salida temprana se les calculaba una mora
        // inventada (a una devolución del día 13 se le estampaban 3 días y
        // $3.000 de recargo) y después el guardián de más abajo rechazaba la
        // operación, porque un importe negativo nunca supera su penalización.
        const esConcepto = esMovimientoDeConcepto(req.body.status, monto);

        // Regla: A partir del día 11 se cobra. Día 10 NO paga.
        // PAGO ADELANTADO NO PAGA PENALIDAD.
        // PAGO ATRASADO (mes anterior) SIEMPRE PAGA PENALIDAD.
        const isPagoAdelantado = (anioAbonadoReq > anio) || (anioAbonadoReq === anio && mesAbonadoNum > mes);
        const isPagoAtrasado = (anioAbonadoReq < anio) || (anioAbonadoReq === anio && mesAbonadoNum < mes);

        // ── VALIDACIÓN: Pago adicional del mes actual (sin penalización) ──
        // Si el socio ya tiene un ahorro registrado para el mismo mes/año,
        // cualquier pago adicional NO genera penalización.
        const { Op } = require('sequelize');
        const mesTextoBody = (req.body.month || '').trim();
        const clientIdForCheck = parseInt(req.body.clientId);
        let isPagoAdicionalMesActual = false;

        if (clientIdForCheck && mesTextoBody && anioAbonadoReq) {
            const existePagoMesActual = await Saving.findOne({
                where: {
                    clientId: clientIdForCheck,
                    // Mismo período ACREDITADO (mes + año de la cuota), no el año de la fecha.
                    ...MISMO_ANIO_DE_CUOTA(anioAbonadoReq),
                    month: { [Op.like]: mesTextoBody },
                    type: NO_ES_APORTE_INICIAL(),
                    // Solo un abono cuenta como "ya pagó este mes".
                    ...ES_ABONO_DEL_SOCIO()
                }
            });
            isPagoAdicionalMesActual = !!existePagoMesActual;
            if (isPagoAdicionalMesActual) {
                console.log(`✅ Pago adicional detectado: socio ${clientIdForCheck} ya pagó ${mesTextoBody} ${anioAbonadoReq} (ID: ${existePagoMesActual.externalId}). Sin penalización.`);
            }
        }

        // ── VALIDACIÓN: Exención por socio nuevo (mes de ingreso y mes siguiente) ──
        let isNuevoSocioExento = false;
        if (clientIdForCheck) {
            const clienteSocio = await Client.findByPk(clientIdForCheck, { attributes: ['fechaIngreso'] });
            if (clienteSocio) {
                isNuevoSocioExento = isExentoPenalizacionNuevoSocio(clienteSocio.fechaIngreso, mesAbonadoNum, anioAbonadoReq);
                if (isNuevoSocioExento) {
                    console.log(`✅ Exención nuevo socio: cliente ${clientIdForCheck} (ingreso ${clienteSocio.fechaIngreso}) - mes abonado ${mesAbonadoNum}/${anioAbonadoReq}. Sin penalización.`);
                }
            }
        }

        if (esConcepto || esAporte) {
            // Movimiento del fondo, no un abono del socio: sin penalización. Tampoco el aporte
            // inicial: es un pago único de entrada (o el aporte anual), no la cuota mensual que
            // vence el día 10. Antes un aporte pagado un día 14 salía con mora y con su valor
            // ahorrado rebajado.
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isPagoAdicionalMesActual) {
            // Pago adicional: el socio ya pagó este mes, NO genera penalización
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isNuevoSocioExento) {
            // Socio nuevo: el mes de ingreso (Aporte Inicial) y el mes siguiente (primer Mensual)
            // no generan penalización, sin importar el día de pago.
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isPagoAtrasado) {
            penalizacion = "SI";
            // Calcula los días desde el día 10 del mes y año que debió haber pagado, 
            // hasta el día de hoy (fecha de pago actual).
            const graceDate = new Date(anioAbonadoReq, mesAbonadoNum - 1, 10);
            const currentDateFull = new Date(anio, mes - 1, dia);
            const diffTime = currentDateFull.getTime() - graceDate.getTime();
            const diffDays = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

            ({ dias: diasPenalizacion, valor: valorAPenalizar } = moraPorCobrar({
                dias: diffDays, fechaPago: currentDateFull, descontadaHasta: await moraYaDescontada(clientIdForCheck, anioAbonadoReq),
            }));
            if (diasPenalizacion === 0) penalizacion = "NO";
        } else if (dia > 10 && !isPagoAdelantado) {
            penalizacion = "SI";
            ({ dias: diasPenalizacion, valor: valorAPenalizar } = moraPorCobrar({
                dias: dia - 10, fechaPago, descontadaHasta: await moraYaDescontada(clientIdForCheck, anioAbonadoReq),
            }));
            if (diasPenalizacion === 0) penalizacion = "NO";
        }

        // En un movimiento de concepto el valor acreditado es el propio importe:
        // no hay recargo que restarle. Se permite enviarlo explícito porque el
        // histórico no es uniforme — los descuentos anuales se guardaron con
        // valorAhorrado en cero y las devoluciones con el importe completo.
        const valorAhorrado = esDescuentoAhorro || esAporte
            ? monto // lo que se devuelve (o se aporta) es exactamente el importe: no hay recargo ni neto distinto
            : esConcepto
                ? (req.body.valorAhorrado !== undefined ? importeValido(req.body.valorAhorrado, monto) : monto)
                : monto - valorAPenalizar;

        // Validar monto suficiente. Solo aplica a un abono del socio: un
        // movimiento negativo nunca "cubre" su penalización, y exigírselo
        // bloqueaba por completo registrarlo o editarlo.
        if (!esConcepto && valorAhorrado < 0) {
            return res.status(400).json({
                error: `El Valor Mensual ($${monto}) no cubre la penalización ($${valorAPenalizar}).`,
                detalles: { diasPenalizacion, valoraPenalizar: valorAPenalizar }
            });
        }

        // Funciones auxiliares de sanitización (FRONT -> BACKEND)
        const parseNum = (val, fallback = null) => {
            if (val === undefined || val === null || val === '') return fallback;
            // Remover símbolos de moneda, comas o espacios antes de parsear
            // Ej: "$ 50.000,00" -> "50000.00"
            const cleanedVal = String(val)
                .replace(/\$/g, '')
                .replace(/\s/g, '')
                .replace(/\./g, '') // Quita separadores de miles (asumiendo formato local es-CO)
                .replace(/,/g, '.'); // Convierte coma decimal a punto

            const parsed = Number(cleanedVal);
            return isNaN(parsed) ? fallback : parsed;
        };
        const parseStr = (val, fallback = null) => {
            if (val === undefined || val === null || val === '') return fallback;
            return String(val).trim();
        };

        const finalClientId = parseNum(req.body.clientId);
        if (!finalClientId) {
            return res.status(400).json({ error: 'Falta seleccionar un Socio válido (clientId).' });
        }

        // Devolver ahorros no puede dejar el ahorro del socio en negativo: devolver más de lo que
        // tiene ahorrado no es una devolución, es un error de captura. Se valida contra el ahorro
        // REAL (aporte inicial incluido), no contra lo que alcance a ver la pantalla. El límite es
        // de ESTE estado: uno que lleva intereses (una distribución) sí puede superar lo ahorrado.
        let saldoDescuento = null;
        if (esDescuentoAhorro) {
            const antes = await ahorros.saldoDelSocio(finalClientId);
            if (-monto > antes + 0.005) {
                return res.status(400).json({
                    error: `La devolución ($${Math.round(-monto).toLocaleString('es-CO')}) supera el ahorro del socio ($${Math.round(antes).toLocaleString('es-CO')}).`,
                    saldoActual: antes,
                });
            }
            saldoDescuento = { antes, descuento: -monto, despues: antes + monto };
        }

        // `year` («Año pago» de las listas y filtros) es el año de la cuota cuando el formulario lo
        // manda; si no, el de la fecha de pago, como antes.
        const finalYear = anioCuotaBody || parseNum(anio);
        const finalMonthInt = parseNum(req.body.monthInt) || parseNum(mesAbonadoNum);
        const finalMesAbonado = parseNum(mesAbonadoNum);
        const finalAnioAbonado = parseNum(req.body.anioAbonado, finalYear);

        // Construir objeto data asegurando campos calculados y tipos correctos estrictos
        const savingData = {
            clientId: finalClientId,
            externalId: parseStr(nextExternalId),
            date: parseStr(fechaPago),
            year: finalYear,
            month: parseStr(req.body.month),
            monthInt: finalMonthInt,
            mesAbonado: finalMesAbonado,
            anioAbonado: finalAnioAbonado,
            penalizacion: parseStr(penalizacion, 'NO'),
            diasPenalizacion: parseNum(diasPenalizacion, 0),
            valorAPenalizar: parseNum(valorAPenalizar, 0),
            valorAhorrado: parseNum(valorAhorrado, 0),
            amount: parseNum(monto, 0),
            type: parseStr(req.body.type, 'Mensual'),
            itemQuantity: parseNum(req.body.itemQuantity, 1),
            banco: parseStr(req.body.banco, 'N/A'),
            numeroTransaccion: parseStr(req.body.numeroTransaccion, 'N/A'),
            origen: parseStr(req.body.origen, 'N/A'),
            observaciones: parseStr(req.body.observaciones, ''),
            status: parseStr(req.body.status, 'Abono')
        };

        // Regla especial: Si el estado es "Descuento Total Anual Penalizacion", 
        // calcular los días basado en el monto (1000 por día)
        if (savingData.status === 'Descuento Total Anual Penalizacion') {
            savingData.diasPenalizacion = Math.abs(Math.round(savingData.amount / 1000));
        }

        console.log('🛠️ PRE-INSERT PAYLOAD (SAVING):', JSON.stringify({
            clientId: savingData.clientId,
            amount: savingData.amount,
            date: savingData.date,
            penalizacion: savingData.penalizacion,
            diasPenalizacion: savingData.diasPenalizacion,
            valorAPenalizar: savingData.valorAPenalizar,
            valorAhorrado: savingData.valorAhorrado,
            mesAbonado: savingData.mesAbonado,
            anioAbonado: savingData.anioAbonado,
            year: savingData.year,
            monthInt: savingData.monthInt,
            itemQuantity: savingData.itemQuantity
        }, null, 2));

        const saving = await Saving.create(savingData);

        // Un retiro de ahorros cambia la tasa de sus préstamos NUEVOS (services/tasaSocio.js).
        if (tasaSocio.esRetiroDeAhorros(saving.status)) await tasaSocio.recalcular({ clientIds: [saving.clientId] });

        const { createNotification } = require('../services/NotificationService');
        // Un importe negativo no es «un ahorro de $-5.000»: es un valor que sale del ahorro.
        const sale = Number(saving.amount || 0) < 0;
        const pesos = (n) => `$${Math.round(Math.abs(Number(n || 0))).toLocaleString('es-CO')}`;
        await createNotification({
            clientId: saving.clientId,
            type: 'saving_registered',
            title: sale ? 'Se descontó un valor de tu ahorro' : esAporte ? 'Se registró tu aporte' : 'Se registró un nuevo ahorro',
            message: sale
                ? `Se descontaron ${pesos(saving.amount)} de tu ahorro (${saving.status}).`
                    + (saldoDescuento ? ` Tu ahorro quedó en ${pesos(saldoDescuento.despues)}.` : '')
                : esAporte
                    ? `Se registró tu ${datosAporte.esEstadoAporteAnual(saving.status) ? `aporte anual ${saving.year}` : 'aporte'} de ${pesos(saving.amount)}. Es dinero tuyo: se suma a lo que tienes en el fondo.`
                    : `Se registró un ahorro de ${pesos(saving.amount)} a tu cuenta.`,
            link: '/dashboard/cuenta'
        });

        enviarSoporteEnSegundoPlano(
            async () => datosDeAhorro(saving, await Client.findByPk(saving.clientId), { registradoPor: req.user?.name || null }),
            `ahorro ${saving.externalId}`
        );

        res.status(201).json({ ...saving.toJSON(), ...(saldoDescuento ? { _saldo: saldoDescuento } : {}) });

    } catch (err) {
        console.error('❌ SQLITE INSERT ERROR EN POST /savings:', err);
        if (err.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ error: 'ID_VM duplicado (concurrencia). Intente de nuevo.' });
        }
        res.status(400).json({ error: err.message, payload: req.body });
    }
});

router.put('/savings/:id', async (req, res) => {
    try {
        const saving = await Saving.findByPk(req.params.id);
        if (!saving) return res.status(404).json({ error: 'Registro no encontrado' });

        // Aporte inicial: mismas reglas de formato que al registrarlo.
        const esAporte = (req.body.type !== undefined ? req.body.type : saving.type) === ES_APORTE_INICIAL;
        if (esAporte) {
            Object.assign(req.body, datosAporte.normalizarAporte(req.body));
            const errores = await erroresDeAporte(req.body, saving);
            if (Object.keys(errores).length) {
                return res.status(400).json({ error: Object.values(errores).join(' '), errores });
            }
        }

        // Recalcular lógica al editar
        const fechaPago = req.body.date || saving.date;
        const [yearStr, monthStr, dayStr] = fechaPago.split('-');
        const dia = parseInt(dayStr);
        const anio = parseInt(yearStr);

        const mes = parseInt(monthStr);

        const montoSolicitado = parseFloat(req.body.amount !== undefined ? req.body.amount : saving.amount) || 0;
        const estadoResultante = req.body.status !== undefined ? req.body.status : saving.status;

        // Igual que en POST: la devolución de ahorros anuales llega en positivo con la bandera
        // `descuento` y el servidor la guarda en negativo.
        const esDescuentoAhorro = req.body.descuento === true && ahorros.esDevolucionAhorrosAnuales(estadoResultante);
        if (esDescuentoAhorro && !(montoSolicitado > 0)) {
            return res.status(400).json({ error: 'El valor a devolver debe ser mayor a 0.' });
        }
        // El «Descuento Total Anual Penalizacion» SIEMPRE se guarda en negativo (es plata que sale de la utilidad del
        // socio). Editar la fila desde Lista de Ahorros reenvía el importe en positivo y la volvía a +: el 31 dic 2026 la
        // penalización de Jesús Vladimir quedó en +$20.000 y subió $40.000 su ahorro, el patrimonio y la caja.
        const esDescuentoPenalizacion = String(estadoResultante || '').trim().toLowerCase() === 'descuento total anual penalizacion';
        const monto = (esDescuentoAhorro || esDescuentoPenalizacion) ? -Math.abs(montoSolicitado) : montoSolicitado;

        let saldoDescuento = null;
        if (esDescuentoAhorro) {
            const socioId = req.body.clientId !== undefined ? parseInt(req.body.clientId, 10) : saving.clientId;
            // El ahorro SIN esta fila: lo que el socio tenía antes de este descuento.
            const antes = await ahorros.saldoDelSocio(socioId, { excluirId: saving.id });
            if (-monto > antes + 0.005) {
                return res.status(400).json({
                    error: `La devolución ($${Math.round(-monto).toLocaleString('es-CO')}) supera el ahorro del socio ($${Math.round(antes).toLocaleString('es-CO')}).`,
                    saldoActual: antes,
                });
            }
            saldoDescuento = { antes, descuento: -monto, despues: antes + monto };
        }
        const mesPagoTexto = (req.body.month || saving.month || '').toLowerCase().trim();

        // Mapeo Mes Abonado
        const mesMap = {
            'enero': 1, 'febrero': 2, 'marzo': 3, 'abril': 4, 'mayo': 5, 'junio': 6,
            'julio': 7, 'agosto': 8, 'septiembre': 9, 'setiembre': 9, 'octubre': 10, 'noviembre': 11, 'diciembre': 12
        };
        const mesAbonadoNum = parseInt(req.body.mesAbonado) || mesMap[mesPagoTexto] || mes;

        // Validar rangos de mesAbonado y anioAbonado
        if (mesAbonadoNum < 1 || mesAbonadoNum > 12) {
            return res.status(400).json({ error: 'El mes abonado debe estar entre 1 (enero) y 12 (diciembre).' });
        }
        const anioCuotaBody = anioCuotaDelCuerpo(req.body);
        if (anioCuotaBody === false) {
            return res.status(400).json({ error: 'El año de pago debe ser un año entre 2000 y 2100.' });
        }
        const anioAbonadoReq = parseInt(req.body.anioAbonado) || anioCuotaBody || saving.anioAbonado || anio;
        if (anioAbonadoReq < 2000 || anioAbonadoReq > 2100) {
            return res.status(400).json({ error: 'El año abonado debe estar entre 2000 y 2100.' });
        }

        // Penalización
        let penalizacion = "NO";
        let diasPenalizacion = 0;
        let valorAPenalizar = 0;

        // Igual que en POST: una devolución, un descuento o una distribución no
        // llevan mora. Se mira el estado que quedará tras la edición, no solo el
        // enviado, para que cambiar un campo suelto no reclasifique la fila.
        const esConcepto = esMovimientoDeConcepto(
            req.body.status !== undefined ? req.body.status : saving.status,
            monto
        );

        // Lógica de penalización tomada de la ruta POST /savings para asegurar consistencia
        const isPagoAdelantado = (anioAbonadoReq > anio) || (anioAbonadoReq === anio && mesAbonadoNum > mes);
        const isPagoAtrasado = (anioAbonadoReq < anio) || (anioAbonadoReq === anio && mesAbonadoNum < mes);

        // ── VALIDACIÓN: Pago adicional del mes actual (sin penalización) ──
        const { Op } = require('sequelize');
        const mesTextoForCheck = (req.body.month || saving.month || '').trim();
        const clientIdForCheck = req.body.clientId !== undefined ? parseInt(req.body.clientId) : saving.clientId;
        let isPagoAdicionalMesActual = false;

        if (clientIdForCheck && mesTextoForCheck && anioAbonadoReq) {
            const existePagoMesActual = await Saving.findOne({
                where: {
                    clientId: clientIdForCheck,
                    ...MISMO_ANIO_DE_CUOTA(anioAbonadoReq),
                    month: { [Op.like]: mesTextoForCheck },
                    type: NO_ES_APORTE_INICIAL(),
                    // Solo un abono cuenta como "ya pagó este mes".
                    ...ES_ABONO_DEL_SOCIO(),
                    id: { [Op.ne]: saving.id } // Excluir el registro que se está editando
                }
            });
            isPagoAdicionalMesActual = !!existePagoMesActual;
            if (isPagoAdicionalMesActual) {
                console.log(`✅ [PUT] Pago adicional detectado: socio ${clientIdForCheck} ya pagó ${mesTextoForCheck} ${anio}. Sin penalización.`);
            }
        }

        // ── VALIDACIÓN: Exención por socio nuevo (mes de ingreso y mes siguiente) ──
        let isNuevoSocioExento = false;
        if (clientIdForCheck) {
            const clienteSocio = await Client.findByPk(clientIdForCheck, { attributes: ['fechaIngreso'] });
            if (clienteSocio) {
                isNuevoSocioExento = isExentoPenalizacionNuevoSocio(clienteSocio.fechaIngreso, mesAbonadoNum, anioAbonadoReq);
                if (isNuevoSocioExento) {
                    console.log(`✅ [PUT] Exención nuevo socio: cliente ${clientIdForCheck} (ingreso ${clienteSocio.fechaIngreso}) - mes abonado ${mesAbonadoNum}/${anioAbonadoReq}. Sin penalización.`);
                }
            }
        }

        if (esConcepto || esAporte) {
            // El aporte inicial no es cuota mensual: no lleva mora (igual que en POST).
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isPagoAdicionalMesActual) {
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isNuevoSocioExento) {
            penalizacion = "NO";
            diasPenalizacion = 0;
            valorAPenalizar = 0;
        } else if (isPagoAtrasado) {
            penalizacion = "SI";
            const graceDate = new Date(anioAbonadoReq, mesAbonadoNum - 1, 10);
            const currentDateFull = new Date(anio, mes - 1, dia);
            const diffTime = currentDateFull.getTime() - graceDate.getTime();
            const diffDays = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

            ({ dias: diasPenalizacion, valor: valorAPenalizar } = moraPorCobrar({
                dias: diffDays, fechaPago: currentDateFull, descontadaHasta: await moraYaDescontada(clientIdForCheck, anioAbonadoReq),
            }));
            if (diasPenalizacion === 0) penalizacion = "NO";
        } else if (dia > 10 && !isPagoAdelantado) {
            penalizacion = "SI";
            ({ dias: diasPenalizacion, valor: valorAPenalizar } = moraPorCobrar({
                dias: dia - 10, fechaPago, descontadaHasta: await moraYaDescontada(clientIdForCheck, anioAbonadoReq),
            }));
            if (diasPenalizacion === 0) penalizacion = "NO";
        }

        // En un movimiento de concepto se CONSERVA el valor acreditado que ya
        // tenía, salvo que la edición lo cambie explícitamente. Recalcularlo
        // reescribiría una cifra que el administrador no tocó: los descuentos
        // anuales están guardados con valorAhorrado en cero, y volverlos a
        // calcular como `monto` los pondría en negativo, alterando el ranking
        // de ahorro por editar, por ejemplo, una observación.
        const valorAhorrado = esDescuentoAhorro || esDescuentoPenalizacion || esAporte
            ? monto
            : esConcepto
                ? (req.body.valorAhorrado !== undefined
                    ? importeValido(req.body.valorAhorrado, parseFloat(saving.valorAhorrado) || 0)
                    : parseFloat(saving.valorAhorrado) || 0)
                : monto - valorAPenalizar;

        // Solo un abono del socio tiene que cubrir su penalización.
        if (!esConcepto && valorAhorrado < 0) {
            return res.status(400).json({
                error: `El Valor Mensual ($${monto}) no cubre la penalización ($${valorAPenalizar}).`
            });
        }

        // Funciones auxiliares de sanitización
        const parseNum = (val, fallback = null) => {
            if (val === undefined || val === null || val === '') return fallback;
            const cleanedVal = String(val).replace(/\$/g, '').replace(/\s/g, '').replace(/\./g, '').replace(/,/g, '.');
            const parsed = Number(cleanedVal);
            return isNaN(parsed) ? fallback : parsed;
        };
        const parseStr = (val, fallback = null) => {
            if (val === undefined || val === null || val === '') return fallback;
            return String(val).trim();
        };

        const updateData = {
            clientId: req.body.clientId !== undefined ? parseNum(req.body.clientId) : saving.clientId,
            date: parseStr(fechaPago), // Aseguramos que la fecha de pago se actualice
            // Año de la cuota si el formulario lo manda; si no, el de la fecha (como antes).
            year: anioCuotaBody || parseNum(anio),
            month: req.body.month !== undefined ? parseStr(req.body.month) : saving.month,
            monthInt: req.body.monthInt !== undefined ? parseNum(req.body.monthInt) : (parseNum(mesAbonadoNum) || saving.monthInt),
            mesAbonado: parseNum(mesAbonadoNum),
            anioAbonado: req.body.anioAbonado !== undefined ? parseNum(req.body.anioAbonado) : (anioCuotaBody || (req.body.date ? anio : saving.anioAbonado)),
            penalizacion: parseStr(penalizacion, 'NO'),
            diasPenalizacion: parseNum(diasPenalizacion, 0),
            valorAPenalizar: parseNum(valorAPenalizar, 0),
            valorAhorrado: parseNum(valorAhorrado, 0),
            amount: parseNum(monto, 0),
            type: req.body.type !== undefined ? parseStr(req.body.type) : saving.type,
            banco: req.body.banco !== undefined ? parseStr(req.body.banco) : saving.banco,
            numeroTransaccion: req.body.numeroTransaccion !== undefined ? parseStr(req.body.numeroTransaccion) : saving.numeroTransaccion,
            origen: req.body.origen !== undefined ? parseStr(req.body.origen) : saving.origen,
            observaciones: req.body.observaciones !== undefined ? parseStr(req.body.observaciones) : saving.observaciones,
            itemQuantity: req.body.itemQuantity !== undefined ? parseNum(req.body.itemQuantity) : saving.itemQuantity,
            status: req.body.status !== undefined ? parseStr(req.body.status) : saving.status
            // externalId NO cambia en edición
        };

        // Regla especial: Si el estado es "Descuento Total Anual Penalizacion",
        // calcular los días basado en el monto (1000 por día).
        //
        // Solo cuando la edición cambia el importe. Antes esta línea era
        // inalcanzable —el guardián de más arriba rechazaba toda edición de un
        // movimiento negativo—, y al volverse alcanzable recalculaba los días en
        // CUALQUIER edición: corregir una observación le ponía 42 días a un
        // descuento que estaba guardado con cero. Esos días se suman en el KPI
        // "Días en retraso", y como cada abono tardío ya aporta los suyos, el
        // descuento anual —que es su resumen— los contaría dos veces.
        if (updateData.status === 'Descuento Total Anual Penalizacion' && req.body.amount !== undefined) {
            updateData.diasPenalizacion = Math.abs(Math.round(updateData.amount / 1000));
        }

        console.log('🛠️ PRE-UPDATE PAYLOAD (SAVING):', JSON.stringify(updateData, null, 2));

        const antesRetiro = tasaSocio.esRetiroDeAhorros(saving.status);
        const socioAntes = saving.clientId;
        await saving.update(updateData);
        // Editar puede convertir una fila en retiro, o dejar de serlo, o pasarla a otro socio.
        if (antesRetiro || tasaSocio.esRetiroDeAhorros(saving.status)) {
            await tasaSocio.recalcular({ clientIds: [...new Set([socioAntes, saving.clientId])] });
        }
        res.json(saldoDescuento ? { ...saving.toJSON(), _saldo: saldoDescuento } : saving);

    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/savings/:id', async (req, res) => {
    try {
        const saving = await Saving.findByPk(req.params.id);
        if (!saving) return res.status(404).json({ error: 'Registro no encontrado' });
        const eraRetiro = tasaSocio.esRetiroDeAhorros(saving.status);
        const socioId = saving.clientId;
        await saving.destroy();
        if (eraRetiro) await tasaSocio.recalcular({ clientIds: [socioId] });
        res.json({ message: 'Registro eliminado' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Soportes de Pago (imágenes adjuntas a un ahorro) ─────────────────

// POST /savings/:id/soporte — subir imagen de soporte
router.post('/savings/:id/soporte', upload.single('soporte'), verifyFileMagicBytes, async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });
        const saving = await Saving.findByPk(req.params.id);
        if (!saving) return res.status(404).json({ error: 'Ahorro no encontrado' });

        // Reemplazar soporte anterior si existe
        const existing = await Soporte.findOne({ where: { savingId: saving.id } });
        if (existing) await existing.destroy();

        const soporte = await Soporte.create({
            savingId: saving.id,
            originalName: req.file.originalname,
            mimeType: req.file.mimetype,
            data: req.file.buffer
        });
        res.json({ ok: true, id: soporte.id, name: soporte.originalName });
    } catch (err) {
        console.error('Error subiendo soporte:', err);
        res.status(500).json({ error: err.message });
    }
});

// GET /savings/:id/soporte — descargar imagen de soporte
router.get('/savings/:id/soporte', async (req, res) => {
    try {
        const soporte = await Soporte.findOne({ where: { savingId: req.params.id } });
        if (!soporte) return res.status(404).json({ error: 'Soporte no encontrado' });
        res.setHeader('Content-Type', soporte.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(soporte.originalName)}"`);
        res.send(soporte.data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /savings/:id/soporte/info — solo metadata (sin el binario)
router.get('/savings/:id/soporte/info', async (req, res) => {
    try {
        const soporte = await Soporte.findOne({
            where: { savingId: req.params.id },
            attributes: ['id', 'originalName', 'mimeType', 'uploadedAt']
        });
        if (!soporte) return res.json({ exists: false });
        res.json({ exists: true, name: soporte.originalName, mimeType: soporte.mimeType });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /savings/:id/soporte — eliminar soporte
router.delete('/savings/:id/soporte', async (req, res) => {
    try {
        const soporte = await Soporte.findOne({ where: { savingId: req.params.id } });
        if (!soporte) return res.status(404).json({ error: 'Soporte no encontrado' });
        await soporte.destroy();
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Loans ---
router.get('/loans', async (req, res) => {
    try {
        // A02: excluir password del Client embebido para no filtrar hashes bcrypt.
        const loans = await Loan.findAll({
            include: [{ model: Client, attributes: { exclude: ['password'] } }],
            limit: 500
        });
        res.json(loans);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/loans', async (req, res) => {
    try {
        const { clientId, amount, date, purpose } = req.body;
        const loan = await Loan.create({ clientId, amount, date, purpose, status: 'Pendiente' });

        res.status(201).json(loan);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.put('/loans/:id', async (req, res) => {
    try {
        const { status } = req.body;
        const loan = await Loan.findByPk(req.params.id);
        if (!loan) return res.status(404).json({ message: 'Préstamo no encontrado' });
        loan.status = status;
        await loan.save();
        res.json(loan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Disbursed Loans (Préstamos Desembolsados) ---
router.get('/disbursed-loans', async (req, res) => {
    try {
        // A02: excluir password del Client embebido para no filtrar hashes bcrypt.
        const disbursedLoans = await DisbursedLoan.findAll({
            include: [{ model: Client, attributes: { exclude: ['password'] } }],
            order: [['fechaPrestamo', 'DESC']]
        });
        res.json(disbursedLoans);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /disbursed-loans/orphans - Préstamos sin clientId asignado (datos huérfanos)
router.get('/disbursed-loans/orphans', verifyToken, requireRole('admin'), async (_req, res) => {
    try {
        const orphans = await DisbursedLoan.findAll({
            where: { clientId: null },
            order: [['id', 'ASC']]
        });
        res.json({ ok: true, total: orphans.length, data: orphans });
    } catch (err) {
        console.error('orphans error:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// PUT /disbursed-loans/:id/assign - Asignar un préstamo huérfano a un socio
router.put('/disbursed-loans/:id/assign', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const { clientId } = req.body;
        if (!clientId) return res.status(400).json({ ok: false, error: 'clientId requerido' });
        const loan = await DisbursedLoan.findByPk(req.params.id);
        if (!loan) return res.status(404).json({ ok: false, error: 'Préstamo no encontrado' });
        const client = await Client.findByPk(clientId);
        if (!client) return res.status(404).json({ ok: false, error: 'Socio no encontrado' });
        await loan.update({ clientId });
        // También actualizar las cuotas asociadas (si el préstamo tiene idVm conocido)
        if (loan.idVm) {
            await LoanPayment.update(
                { clientId },
                { where: { idVm: loan.idVm, clientId: null } }
            );
        }
        res.json({ ok: true, message: `Préstamo asignado a ${client.name} ${client.surname1 || ''}.` });
    } catch (err) {
        console.error('assign orphan error:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// GET /disbursed-loans/list - Lista completa para tabla (ordenada por PK ASC)
router.get('/disbursed-loans/list', async (req, res) => {
    try {
        const { q } = req.query;
        let whereClause = {};

        if (q && q.trim()) {
            const { Op } = require('sequelize');
            const searchTerm = q.trim();
            whereClause = {
                [Op.or]: [
                    { socio: { [Op.like]: `%${searchTerm}%` } },
                    { idVm: { [Op.like]: `%${searchTerm}%` } },
                    { orderId: { [Op.like]: `%${searchTerm}%` } },
                    { estado: { [Op.like]: `%${searchTerm}%` } },
                    { banco: { [Op.like]: `%${searchTerm}%` } },
                    { numeroTransaccion: { [Op.like]: `%${searchTerm}%` } }
                ]
            };
        }

        const loans = await DisbursedLoan.findAll({
            where: whereClause,
            include: [{
                model: Client,
                attributes: ['cedula', 'name', 'surname1', 'surname2', 'customerId']
            }],
            order: [['fechaPrestamo', 'DESC']],
            limit: 3000 // tope de seguridad — ver nota en /payments/list
        });

        const normalizedData = loans.map(l => {
            const raw = l.toJSON();
            const normalized = {};
            for (const [key, value] of Object.entries(raw)) {
                if (key === 'Client') {
                    // Flatten client info for display
                    normalized.clientName = value ? `${value.name || ''} ${value.surname1 || ''}`.trim() : (raw.socio || '');
                    normalized.clientCedula = value ? value.cedula : '';
                    normalized.clientCustomerId = value ? value.customerId : '';
                    continue;
                }
                if (typeof value === 'string') {
                    normalized[key] = value.trim();
                } else if (value === undefined) {
                    normalized[key] = null;
                } else {
                    normalized[key] = value;
                }
            }
            return normalized;
        });

        // Enrich with payment counts per loan (pagas / pendientes)
        const { Sequelize } = require('sequelize');
        const paymentCounts = await LoanPayment.findAll({
            attributes: [
                'idVm',
                'estado',
                [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']
            ],
            group: ['idVm', 'estado'],
            raw: true
        });

        const paymentMap = {};
        paymentCounts.forEach(row => {
            const vm = (row.idVm || '').trim();
            if (!paymentMap[vm]) paymentMap[vm] = { pagas: 0, pendientes: 0 };
            if (row.estado === 'Pago' || row.estado === 'Abono') paymentMap[vm].pagas += parseInt(row.count || 0);
            if (row.estado === 'Pendiente') paymentMap[vm].pendientes += parseInt(row.count || 0);
        });

        normalizedData.forEach(loan => {
            const vm = (loan.idVm || '').trim();
            const counts = paymentMap[vm] || { pagas: 0, pendientes: 0 };
            loan.cuotasPagas = counts.pagas;
            loan.cuotasPendientes = counts.pendientes;
        });

        res.json({
            ok: true,
            data: normalizedData,
            total: normalizedData.length
        });
    } catch (err) {
        console.error('Error en /disbursed-loans/list:', err);
        res.status(500).json({ ok: false, error: err.message, data: [], total: 0 });
    }
});

// GET /loans-capacity-analysis — Capacidad de Pago por Socio
// Compara capital ahorrado vs cartera pendiente (cuotas estado != 'Pago')
router.get('/loans-capacity-analysis', async (req, res) => {
    try {
        const { Op, fn, col } = require('sequelize');

        // 1. Total ahorrado por socio (sum of valorAhorrado)
        const savingsRaw = await Saving.findAll({
            attributes: ['clientId', [fn('SUM', col('valorAhorrado')), 'totalAhorrado']],
            group: ['clientId'],
            raw: true
        });
        const savingsMap = {};
        savingsRaw.forEach(s => { savingsMap[s.clientId] = parseFloat(s.totalAhorrado || 0); });

        // 2. Cartera pendiente por socio (cuotas con estado != 'Pago' de préstamos vigentes)
        const pendingRaw = await LoanPayment.findAll({
            attributes: ['clientId', [fn('SUM', col('valor_cuota_variable')), 'totalPendiente']],
            where: {
                estado: { [Op.ne]: 'Pago' },
                estadoPrestamo: { [Op.ne]: 'Cancelado' }
            },
            group: ['clientId'],
            raw: true
        });
        const pendingMap = {};
        pendingRaw.forEach(p => { pendingMap[p.clientId] = parseFloat(p.totalPendiente || 0); });

        // 3. Get client names
        const clientIds = [...new Set([...Object.keys(savingsMap), ...Object.keys(pendingMap)])].map(Number);
        const clients = await Client.findAll({
            where: { id: { [Op.in]: clientIds } },
            attributes: ['id', 'name', 'surname1']
        });
        const clientMap = {};
        clients.forEach(c => { clientMap[c.id] = `${c.name || ''} ${c.surname1 || ''}`.trim(); });

        // 4. Build per-partner analysis (only partners with active loans)
        const partnerIds = [...new Set(Object.keys(pendingMap).map(Number))];
        const analysis = partnerIds.map(cid => {
            const ahorrado = savingsMap[cid] || 0;
            const pendiente = pendingMap[cid] || 0;
            const cobertura = pendiente > 0 ? ((ahorrado / pendiente) * 100) : (ahorrado > 0 ? 100 : 0);
            return {
                clientId: cid,
                clientName: clientMap[cid] || `Socio ${cid}`,
                ahorrado,
                pendiente,
                cobertura: Math.min(cobertura, 999)
            };
        }).sort((a, b) => a.cobertura - b.cobertura);

        // 5. Aggregated totals
        const totalAhorrado = analysis.reduce((s, a) => s + a.ahorrado, 0);
        const totalPendiente = analysis.reduce((s, a) => s + a.pendiente, 0);
        const coberturaGlobal = totalPendiente > 0 ? ((totalAhorrado / totalPendiente) * 100) : 0;

        res.json({
            ok: true,
            totalAhorrado,
            totalPendiente,
            coberturaGlobal: parseFloat(coberturaGlobal.toFixed(1)),
            partners: analysis
        });
    } catch (err) {
        console.error('Error en /loans-capacity-analysis:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.post('/disbursed-loans', async (req, res) => {
    const sequelize = require('../config/database');
    const t = await sequelize.transaction();

    // Cierra la transacción SOLO si sigue abierta. Sequelize lanza al revertir una
    // transacción ya confirmada ("cannot be rolled back because it has been finished
    // with state: commit"), y ese throw ocurría DENTRO del catch, así que escapaba del
    // handler: Express no respondía nada, la petición se quedaba colgada y no quedaba
    // ninguna línea de estado en los registros — mientras el desembolso y la cancelación
    // del préstamo anterior YA estaban confirmados. El gerente veía un fallo y el
    // retanqueo se había hecho; reintentar creaba un segundo préstamo.
    const cerrarTransaccion = async () => {
        if (t.finished) return;
        try { await t.rollback(); }
        catch (e) { console.warn('[disbursed-loans] no se pudo revertir la transacción:', e.message); }
    };

    try {
        // ==== 1. ID_VM CONSECUTIVO (MODELO: SOL{N}) ====
        // El consecutivo sale del máximo actual. `lock: t.LOCK.UPDATE` no protege nada aquí:
        // SQLite no implementa SELECT ... FOR UPDATE y Sequelize lo ignora en este dialecto,
        // así que dos desembolsos simultáneos pueden leer el mismo máximo. Se deja porque no
        // molesta y porque el día que esto corra sobre Postgres sí serviría.
        //
        // Lo que de verdad protege es el índice único `ux_disbursed_id_vm`: el segundo
        // INSERT falla con SequelizeUniqueConstraintError y el catch lo convierte en un 409
        // "ID_VM duplicado (concurrencia). Intente de nuevo." Es decir, la carrera existe
        // pero termina en un mensaje claro, no en dos préstamos con el mismo identificador.
        const allLoans = await DisbursedLoan.findAll({
            attributes: ['idVm', 'orderId'],
            transaction: t,
            lock: t.LOCK.UPDATE
        });

        // Patrón más flexible: Case insensitive, espacios opcionales
        const solPattern = /^SOL\s*(\d+)$/i;

        const solNumbers = allLoans
            .map(l => l.idVm || l.orderId)
            .filter(id => id && solPattern.test(id))
            .map(id => {
                const match = id.match(solPattern);
                return parseInt(match[1]);
            })
            .filter(n => !isNaN(n));

        let nextIdVm;
        if (solNumbers.length === 0) {
            // Si no hay consecutivos SOL, iniciamos en SOL1
            nextIdVm = 'SOL1';
            console.log('🆕 Sin registros previos SOL -> Iniciando en SOL1');
        } else {
            // Máximo ID encontrado + 1
            const maxSOL = Math.max(...solNumbers);
            nextIdVm = `SOL${maxSOL + 1}`;
            console.log(`🔢 Consecutivo encontrado: Max(SOL${maxSOL}) -> Nuevo: ${nextIdVm}`);
        }

        // ==== 2. VALIDAR CLIENT_ID ====
        const clientId = parseInt(req.body.clientId);
        if (!clientId) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'Debe seleccionar un socio válido.' });
        }

        const client = await Client.findByPk(clientId);
        if (!client) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'El socio seleccionado no existe.' });
        }

        // ==== 3. VALIDAR FECHA PRESTAMO ====
        const fechaPrestamo = req.body.fechaPrestamo; // YYYY-MM-DD
        if (!fechaPrestamo) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'Fecha de Préstamo es requerida.' });
        }

        // Anclado al día de calendario que el formulario escribió, y leído en UTC.
        // `new Date('YYYY-MM-DD')` es medianoche UTC, pero getMonth()/getFullYear()
        // leen en el huso del proceso: con el huso de Colombia un desembolso del día 1
        // caería en el mes anterior y correría el cronograma entero.
        const fechaDate = diaCalendario(fechaPrestamo);
        if (isNaN(fechaDate.getTime())) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'Fecha de Préstamo inválida.' });
        }

        // ==== 4. CALCULAR MES Y AÑO DESEMBOLSO ====
        const monthNames = [
            'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
            'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
        ];
        const mesDesembolso = monthNames[fechaDate.getUTCMonth()];
        const anioDesembolso = fechaDate.getUTCFullYear();

        // ==== 5. VALIDAR VALOR PRESTADO ====
        const valorPrestado = parseFloat(req.body.valorPrestado);
        if (!valorPrestado || valorPrestado <= 0) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'El Valor Prestado debe ser mayor a 0.' });
        }

        // ==== 6. VALIDAR # CUOTAS ====
        const cuotas = parseInt(req.body.cuotas);
        if (!cuotas || cuotas <= 0) {
            await cerrarTransaccion();
            return res.status(400).json({ error: 'El número de cuotas debe ser mayor a 0.' });
        }

        // ==== 7. VALIDAR INTERES MENSUAL ====
        let interesMensual = req.body.interesMensual;
        if (interesMensual) {
            interesMensual = parseFloat(interesMensual);
            if (isNaN(interesMensual) || interesMensual < 0 || interesMensual > 1) {
                await cerrarTransaccion();
                return res.status(400).json({ error: 'El Interés Mensual debe estar entre 0 y 1 (ej: 0.015 para 1.5%).' });
            }
        }

        // ==== 8. CONSTRUIR OBJETO DE DATOS ====
        const loanData = {
            idVm: nextIdVm,
            clientId,
            estado: req.body.estado || 'Pendiente',
            fechaPrestamo,
            mesDesembolso,
            anioDesembolso,
            valorPrestado,
            cuotas,
            interesMensual: interesMensual || null,
            // Se guarda el día de vencimiento que de verdad se aplicó, no lo que venga del
            // formulario: el campo existía y ningún cálculo lo leía, así que anunciaba una
            // gracia que no era la real.
            diasPagoMax: diaVencimientoDe(fechaPrestamo),
            itemQuantity: parseInt(req.body.itemQuantity) || 1,
            banco: req.body.banco || null,
            numeroTransaccion: req.body.numeroTransaccion || null,
            cuentaAhorros: req.body.cuentaAhorros || null,
            observaciones: req.body.observaciones || null,
            // Campos legacy para compatibilidad
            orderId: nextIdVm, // Usar mismo ID
            socio: `${client.name} ${client.surname1 || ''}`.trim(),
            fechaDesembolso: fechaPrestamo,
            monto: valorPrestado,
            cuenta: req.body.cuentaAhorros || null
        };

        // ==== 9. REFINANCIACIÓN: cancelar préstamo vigente si existe ====
        const { Op } = require('sequelize');
        const prestamoAnterior = await DisbursedLoan.findOne({
            where: {
                client_id: clientId,
                estado: { [Op.like]: '%Vigente%' }
            },
            order: [['id', 'DESC']],
            transaction: t
        });

        let cuotasPendientesAnteriores = [];
        if (prestamoAnterior) {
            cuotasPendientesAnteriores = await LoanPayment.findAll({
                where: { idVm: prestamoAnterior.idVm, estado: 'Pendiente' },
                transaction: t
            });
            // Orden ascendente por itemQuantity: calcularInteresRetanqueo() ordena su propia
            // copia internamente, pero el loop de abajo (i === 0 → cobra interesCausado)
            // necesita que ESTE array también quede ordenado — si no, se le podría cobrar
            // el interés a una cuota que no es la más antigua.
            cuotasPendientesAnteriores.sort((a, b) => a.itemQuantity - b.itemQuantity);
        }

        // ==== 9.1 VALIDAR CAPACIDAD DE CRÉDITO Y MORA (política del fondo) ====
        // Antes, "Registrar Nuevo Desembolso" no aplicaba NINGUNA de las reglas que el
        // propio Analizador de Capacidad le muestra al admin como asesoría (regla 3× y
        // bloqueo por mora EP) — eran solo texto informativo en otra pantalla, nunca se
        // exigían al mover el dinero de verdad. Se reutiliza getLoanCapacityAnalysis
        // (misma fuente que el Analizador) para que la regla se aplique en el único
        // punto donde de verdad importa.
        // Un retanqueo sustituye AL crédito vigente, en singular. La búsqueda de arriba
        // toma uno solo (el de id más alto), así que con dos vigentes se cancelaría uno y
        // el otro quedaría vivo sin que nadie lo decidiera — y sin forma de que un
        // retanqueo posterior lo alcance, porque volvería a tomar el más nuevo. Cuál de
        // los dos se cancela es una decisión del fondo, no un desempate por id.
        if (prestamoAnterior) {
            const vigentes = await DisbursedLoan.findAll({
                where: { client_id: clientId, estado: { [Op.like]: '%Vigente%' } },
                attributes: ['idVm'],
                transaction: t
            });
            if (vigentes.length > 1) {
                await cerrarTransaccion();
                return res.status(409).json({
                    error: `${client.name} tiene ${vigentes.length} préstamos vigentes a la vez (${vigentes.map(v => v.idVm).join(', ')}), y un retanqueo solo puede cancelar uno. ` +
                        `Regularice primero cuál sigue vigente — normalmente esto indica un retanqueo anterior que quedó a medias.`
                });
            }
        }

        const capacidad = await getLoanCapacityAnalysis(clientId);

        if (capacidad.enMoraActual) {
            await cerrarTransaccion();
            return res.status(400).json({
                error: `No se puede desembolsar: ${capacidad.nombre} tiene ${capacidad.totalCuotasMoraEP} cuota(s) en mora EP vigente por $${Math.round(capacidad.totalMoraEPValor).toLocaleString('es-CO')}. El reglamento del fondo no autoriza nuevos desembolsos con mora vigente — regularice los pagos primero.`
            });
        }

        // Si es un retanqueo, el saldo del préstamo que se está cancelando en esta misma
        // operación ya no debe contar contra el cupo — se está extinguiendo ahora mismo.
        const saldoPrestamoQueSeCancela = cuotasPendientesAnteriores[0]
            ? parseFloat(cuotasPendientesAnteriores[0].saldoInicial || 0) : 0;
        const deudaEfectiva = Math.max(0, capacidad.totalDeudaPendiente - saldoPrestamoQueSeCancela);
        const cupoMaximo = capacidad.ahorroTotal * 3; // misma regla 3× del Analizador (utils/loanCapacity.js)
        const capacidadDisponible = cupoMaximo - deudaEfectiva;

        // Un préstamo ya aprobado por la Junta (solicitud + votación unánime, módulo
        // Aprobación de Préstamos) queda exento del tope 3× sin votación — ya pasó por
        // el canal de gobierno correcto antes de llegar aquí.
        //
        // La aprobación cubre lo que se votó y nada más: mismo socio, solicitud aún
        // `approved` (no desembolsada) y un monto que no pase del aprobado. Si el
        // formulario no trae la solicitud —el gerente abrió "Ingresar Préstamo" en vez
        // de "Desembolsar"— se busca la aprobación vigente del socio que cubra el monto.
        // Antes la aprobación solo valía si se llegaba por el botón, y un préstamo que
        // la Junta ya había aprobado salía como "requiere votación de la Junta".
        const LoanRequest = require('../models/LoanRequest');
        const loanRequestId = req.body.loanRequestId ? parseInt(req.body.loanRequestId) : null;
        const cubreMonto = s => Math.round(parseFloat(s.amount)) >= Math.round(valorPrestado);
        let solicitudAprobada = null;
        if (loanRequestId) {
            const solicitud = await LoanRequest.findByPk(loanRequestId, { transaction: t });
            if (solicitud && solicitud.clientId === clientId && solicitud.status === 'approved') {
                if (cubreMonto(solicitud)) solicitudAprobada = solicitud;
                else if (valorPrestado > capacidadDisponible && req.body.gerenteAprueba !== true) {
                    await cerrarTransaccion();
                    return res.status(400).json({
                        error: `El monto ($${Math.round(valorPrestado).toLocaleString('es-CO')}) supera lo que aprobó la Junta en la solicitud ($${Math.round(parseFloat(solicitud.amount)).toLocaleString('es-CO')}). Registra el monto aprobado, o usa "Aprobar como Gerente" si decides autorizar la diferencia.`
                    });
                }
            }
        } else if (valorPrestado > capacidadDisponible) {
            // Solo se busca cuando hace falta la aprobación: un préstamo dentro del cupo
            // no necesita a la Junta, y enlazarlo a una solicitud que no le corresponde
            // la daría por desembolsada.
            const aprobadas = await LoanRequest.findAll({
                where: { clientId, status: 'approved', disbursedLoanId: null },
                order: [['reviewedAt', 'DESC'], ['id', 'DESC']],
                transaction: t
            });
            solicitudAprobada = aprobadas.find(cubreMonto) || null;
        }
        const vieneDeSolicitudAprobada = !!solicitudAprobada;

        // El gerente (único rol que llega a este endpoint — la ruta ya exige
        // requireRole('admin')) puede aprobar directamente un monto sobre cupo sin
        // esperar la votación completa de la Junta. No aplica al bloqueo por mora EP
        // (ese es absoluto, sin excepción, por reglamento del fondo). Queda auditado:
        // log de seguridad + nota permanente en observaciones del préstamo.
        const gerenteAprueba = req.body.gerenteAprueba === true;

        if (!vieneDeSolicitudAprobada && !gerenteAprueba && valorPrestado > capacidadDisponible) {
            await cerrarTransaccion();
            return res.status(400).json({
                error: `El monto solicitado ($${valorPrestado.toLocaleString('es-CO')}) supera el cupo máximo sin votación de ${capacidad.nombre} (3× ahorro: $${Math.round(cupoMaximo).toLocaleString('es-CO')}, disponible: $${Math.round(Math.max(0, capacidadDisponible)).toLocaleString('es-CO')}). Este monto requiere aprobación de la Junta Administrativa — regístralo primero como solicitud en Aprobación de Préstamos, o usa "Aprobar como Gerente" si decides autorizarlo directamente.`
            });
        }

        const aprobadoDirectoPorGerente = gerenteAprueba && !vieneDeSolicitudAprobada && valorPrestado > capacidadDisponible;
        if (aprobadoDirectoPorGerente) {
            logSecurityEvent('GERENTE_APRUEBA_SOBRE_CUPO', {
                actorId: req.user?.id,
                clientId,
                valorPrestado,
                cupoMaximo: Math.round(cupoMaximo),
                capacidadDisponible: Math.round(Math.max(0, capacidadDisponible)),
                ip: getClientIp(req)
            });
            const notaGerente = `[Aprobado directamente por el gerente el ${new Date().toISOString().split('T')[0]}, sin votación completa de la Junta — monto ($${valorPrestado.toLocaleString('es-CO')}) supera el cupo 3× disponible ($${Math.round(Math.max(0, capacidadDisponible)).toLocaleString('es-CO')})]`;
            loanData.observaciones = loanData.observaciones ? `${notaGerente} ${loanData.observaciones}` : notaGerente;
        }

        let refinanciacion = null;

        if (prestamoAnterior) {
            // NOTA: si hay más de una cuota pendiente (el socio ya lleva 2+ meses sin pagar
            // antes de retanquear), solo la primera recibe el cargo proporcional (topado a
            // 30 días); el resto se sigue condonando al 100% aunque hayan pasado más de un
            // mes real desde su vencimiento. Es una limitación conocida — evaluar si vale la
            // pena calcular el interés causado cuota por cuota si en la práctica llegan a
            // darse retanqueos con mora de varios meses.
            const calculado = calcularInteresRetanqueo({
                prestamoAnterior,
                cuotasPendientesAnteriores,
                fechaNuevoDesembolso: fechaPrestamo // fecha del nuevo desembolso elegida en el formulario
            });

            // ── El gerente puede corregir el interés causado ────────────────
            //
            // El cálculo automático parte de la fecha que el sistema conoce, y esa
            // fecha no siempre es la de los hechos: un desembolso que se registró
            // días después de mover el dinero, una cuota con la fecha invertida de
            // la importación, un acuerdo de la Junta sobre un caso concreto. Antes
            // la única salida era registrar el desembolso con una cifra que el
            // gerente sabía equivocada, o no registrarlo.
            //
            // Pero esta cifra no es un campo más: entra a "Intereses de préstamos"
            // y al recaudo, o sea que el fondo la declara como ingreso cobrado, y
            // además decide cuánto dinero sale por la ventanilla. Por eso el ajuste
            // NO se acepta a secas:
            //
            //   · exige justificación escrita — un número que nadie puede explicar
            //     seis meses después es peor que un número mal calculado, porque el
            //     mal calculado al menos se puede recalcular;
            //   · se topa en el mismo límite del cálculo automático (30 días de
            //     interés sobre el saldo), para que un cero de más no se lleve el
            //     desembolso por delante;
            //   · y queda escrito lo que el sistema calculó Y lo que se aplicó, no
            //     solo el resultado. Sin las dos cifras la diferencia es invisible.
            const ajuste = req.body.ajusteInteresRetanqueo || null;
            let interesCausado = calculado.interesCausado;
            let interesCondonado = calculado.interesCondonado;
            let diasTranscurridos = calculado.diasTranscurridos;
            let ajusteAplicado = null;

            if (ajuste && (ajuste.interesCausado != null || ajuste.dias != null)) {
                const motivo = String(ajuste.motivo || '').trim();
                if (motivo.length < 10) {
                    await t.rollback();
                    return res.status(400).json({
                        error: 'Para ajustar el interés causado hay que escribir el motivo (mínimo 10 caracteres). Queda en las observaciones del préstamo.',
                    });
                }

                const primera = [...cuotasPendientesAnteriores].sort((a, b) => a.itemQuantity - b.itemQuantity)[0];
                const saldoBase = parseFloat(primera?.saldoInicial || 0);
                const tasa = parseFloat(prestamoAnterior.interesMensual || 0);
                // El mismo techo que ya aplica el cálculo automático: 30 días.
                const techo = Math.max(0, saldoBase * tasa);

                let propuesto;
                if (ajuste.interesCausado != null) {
                    propuesto = Number(ajuste.interesCausado);
                    diasTranscurridos = ajuste.dias != null ? Math.max(0, Math.min(30, Number(ajuste.dias))) : diasTranscurridos;
                } else {
                    diasTranscurridos = Math.max(0, Math.min(30, Number(ajuste.dias)));
                    propuesto = saldoBase * tasa * (diasTranscurridos / 30);
                }

                if (!Number.isFinite(propuesto) || propuesto < 0) {
                    await t.rollback();
                    return res.status(400).json({ error: 'El interés causado ajustado debe ser un número positivo.' });
                }
                if (propuesto > techo + 1) {
                    await t.rollback();
                    return res.status(400).json({
                        error: `El interés causado no puede pasar de ${Math.round(techo).toLocaleString('es-CO')}, que es un mes completo sobre el saldo de ${Math.round(saldoBase).toLocaleString('es-CO')}.`,
                    });
                }

                interesCausado = propuesto;
                // Lo condonado es el resto del interés pendiente: si se cobra más,
                // se condona menos. Recalcularlo aquí evita que las dos cifras
                // sumen algo distinto del interés que el cronograma tenía pactado.
                const interesPendienteTotal = cuotasPendientesAnteriores.reduce(
                    (acc, c) => acc + parseFloat(c.valorInteresesAmortizados || 0), 0);
                interesCondonado = Math.max(0, interesPendienteTotal - interesCausado);

                ajusteAplicado = {
                    motivo,
                    calculado: Math.round(calculado.interesCausado),
                    diasCalculados: calculado.diasTranscurridos,
                    aplicado: Math.round(interesCausado),
                    diasAplicados: diasTranscurridos,
                    por: req.user?.name || req.user?.cedula || 'admin',
                };
            }

            // Lo que el socio ya había abonado a estas cuotas es dinero que el fondo YA
            // recibió en efectivo. Si no se descuenta, se le cobra dos veces: una cuando lo
            // pagó y otra al netearlo contra el préstamo nuevo — medido sobre un parcial de
            // $250.000, el socio recibía $1.981.800 donde le tocaban $2.231.800.
            //
            // Se lee AQUÍ, antes del bucle de saldado: ese bucle sobrescribe valorCuotaPago
            // con capital + interés causado, así que leerlo después devuelve el importe del
            // propio retanqueo en vez del abono previo.
            const yaAbonado = Math.round(cuotasPendientesAnteriores
                .reduce((acc, c) => acc + parseFloat(c.valorCuotaPago || 0), 0));

            // Marcar todas las cuotas ya pagadas/mora del préstamo anterior como estadoPrestamo=Cancelado
            await LoanPayment.update(
                { estadoPrestamo: 'Cancelado' },
                {
                    where: {
                        idVm: prestamoAnterior.idVm,
                        estado: { [Op.notIn]: ['Pendiente'] }
                    },
                    transaction: t
                }
            );

            // Marcar cada cuota pendiente como Pago (prepago).
            // A la primera cuota pendiente se le cobra el interés causado proporcional. A las demás 0.
            for (let i = 0; i < cuotasPendientesAnteriores.length; i++) {
                const cuota = cuotasPendientesAnteriores[i];
                let interesCobradoCuota = 0;
                
                if (i === 0) {
                    interesCobradoCuota = interesCausado;
                }

                const capitalCuota = parseFloat(cuota.valorCuotaVariable || 0) - parseFloat(cuota.valorInteresesAmortizados || 0);
                const saldoInicial = parseFloat(cuota.saldoInicial || 0);
                const saldoFinalCal = Math.max(0, parseFloat((saldoInicial - capitalCuota).toFixed(2)));
                
                const valorCuotaAjustado = capitalCuota + interesCobradoCuota;

                await cuota.update({
                    estado: 'Pago',
                    estadoPrestamo: 'Cancelado',
                    valorInteresesAmortizados: interesCobradoCuota, // interés realmente cobrado por días
                    valorCuotaVariable: Math.max(0, valorCuotaAjustado),
                    valorCuotaPago: Math.max(0, valorCuotaAjustado),
                    saldoFinal: saldoFinalCal,
                    esPrepago: true,
                    observaciones: `Cancelado por refinanciación ${nextIdVm} — interés causado por ${diasTranscurridos} días.`
                }, { transaction: t });
            }

            // Cambiar estado del préstamo anterior a Cancelado
            // Usamos la instancia directamente (evita el bug de nombre de columna raw vs atributo Sequelize)
            await prestamoAnterior.update(
                { estado: 'Cancelado' },
                { transaction: t }
            );

            // Liquidación de la operación. El retanqueo no mueve dos sumas de dinero: el
            // fondo entrega la DIFERENCIA entre el préstamo nuevo y lo que se salda del
            // viejo — capital más el interés de los días corridos. Ese neto se calcula
            // aquí y se devuelve para que la pantalla lo muestre, porque hasta ahora el
            // gerente tenía que deducirlo de memoria: la contabilidad ya daba el interés
            // por cobrado (entra a "Intereses de préstamos" y al recaudo de Caja
            // Disponible) sin que nadie le dijera que había que retenerlo.
            const capitalCancelado = Math.round(saldoPrestamoQueSeCancela);
            const totalCancelado = capitalCancelado + Math.round(interesCausado) - yaAbonado;
            const netoEntregado = Math.round(valorPrestado) - totalCancelado;

            refinanciacion = {
                idVmAnterior: prestamoAnterior.idVm,
                cuotasSaldadas: cuotasPendientesAnteriores.length,
                diasTranscurridos,
                capitalCancelado,
                interesCausado: Math.round(interesCausado),
                interesCondonado: Math.round(interesCondonado),
                yaAbonado,
                totalCancelado,
                netoEntregado,
                ajusteInteres: ajusteAplicado,
            };

            // Constancia permanente en el préstamo nuevo. Sin esto la operación no se puede
            // auditar después: el sistema guarda banco, número de transferencia y cuenta,
            // pero nunca el valor que salió, así que no había forma de comprobar si el
            // interés causado se retuvo o se entregó de más.
            const pesos = (n) => `$${Math.round(n).toLocaleString('es-CO')}`;
            const detalleAbonado = yaAbonado > 0 ? ` − ${pesos(yaAbonado)} ya abonados por el socio` : '';
            const notaRetanqueo = netoEntregado >= 0
                ? `[Retanqueo de ${prestamoAnterior.idVm}: se cancelan ${pesos(capitalCancelado)} de capital + ${pesos(interesCausado)} de interés por ${diasTranscurridos} día(s)${detalleAbonado} = ${pesos(totalCancelado)}. Interés condonado: ${pesos(interesCondonado)}. Neto entregado al socio: ${pesos(netoEntregado)}]`
                : `[Retanqueo de ${prestamoAnterior.idVm}: se cancelan ${pesos(capitalCancelado)} de capital + ${pesos(interesCausado)} de interés por ${diasTranscurridos} día(s)${detalleAbonado} = ${pesos(totalCancelado)}. Interés condonado: ${pesos(interesCondonado)}. El préstamo nuevo no alcanza a cubrirlo: el socio debe consignar ${pesos(Math.abs(netoEntregado))}]`;
            // Si el gerente corrigió el interés, la constancia lleva LAS DOS cifras
            // y el motivo. Guardar solo la aplicada dejaría la diferencia invisible:
            // quien audite vería un interés que no cuadra con los días y no tendría
            // cómo saber si fue una decisión o un error.
            const notaAjuste = ajusteAplicado
                ? ` [Interés ajustado por ${ajusteAplicado.por}: el sistema calculó ${pesos(ajusteAplicado.calculado)} por ${ajusteAplicado.diasCalculados} día(s) y se aplicaron ${pesos(ajusteAplicado.aplicado)} por ${ajusteAplicado.diasAplicados} día(s). Motivo: ${ajusteAplicado.motivo}]`
                : '';
            loanData.observaciones = loanData.observaciones
                ? `${notaRetanqueo}${notaAjuste} ${loanData.observaciones}`
                : `${notaRetanqueo}${notaAjuste}`;

            console.log(`🔄 Refinanciación: préstamo ${prestamoAnterior.idVm} cancelado. ` +
                `${cuotasPendientesAnteriores.length} cuotas saldadas, ` +
                `interés condonado: $${Math.round(interesCondonado)}, ` +
                `neto entregado: $${netoEntregado}`);
        }

        // ==== 10. CREAR NUEVO PRÉSTAMO ====
        const loan = await DisbursedLoan.create(loanData, { transaction: t });

        // La solicitud aprobada queda desembolsada en la MISMA transacción: si se
        // vinculara después (como hacía solo la pantalla, con una segunda llamada), un
        // fallo intermedio la dejaría aprobada y disponible para un segundo desembolso.
        if (solicitudAprobada) {
            await solicitudAprobada.update({ status: 'disbursed', disbursedLoanId: loan.id }, { transaction: t });
        }

        // ====================================================================
        // AUTO-GENERAR TABLA "ESTADO DE PRÉSTAMOS" (N cuotas en LoanPayment)
        // ====================================================================
        let schedule = [];
        if (interesMensual && cuotas > 0) {
            const allExistingPayments = await LoanPayment.findAll({ attributes: ['externalId'], transaction: t });
            const pPattern = /^P\s*(\d+)$/i;
            const pNumbers = allExistingPayments
                .map(p => p.externalId)
                .filter(id => id && pPattern.test(id))
                .map(id => parseInt(id.match(pPattern)[1]))
                .filter(n => !isNaN(n));

            let nextPNumber = pNumbers.length === 0 ? 1 : Math.max(...pNumbers) + 1;

            const capitalPorCuota = valorPrestado / cuotas;
            const disbMes = fechaDate.getUTCMonth();
            const disbAnio = fechaDate.getUTCFullYear();
            // Regla de gracia del fondo: el 10, o el día del desembolso si fue después.
            const diaVencimiento = diaVencimientoDe(fechaPrestamo);

            const monthNamesList = [
                'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
            ];

            const scheduleRows = [];
            let saldoInicialActual = valorPrestado;

            for (let i = 1; i <= cuotas; i++) {
                const interesesCuota = parseFloat((saldoInicialActual * interesMensual).toFixed(2));
                // La última cuota amortiza lo que quede, no una porción teórica. Repartir
                // el capital en partes iguales deja un residuo de céntimos cuando la
                // división no es exacta ($5.500.000 entre 6 cerraba en −$0,02), y ese
                // residuo hace que el cuadre de la Matriz de Cuotas nunca dé exacto y que
                // el crédito no se extinga del todo. Mismo criterio que ya aplica el motor
                // de abonos al rehacer un cronograma.
                const esUltima = i === cuotas;
                const capitalCuota = esUltima ? saldoInicialActual : capitalPorCuota;
                const valorCuotaVariable = parseFloat((capitalCuota + interesesCuota).toFixed(2));
                const saldoFinal = esUltima ? 0 : parseFloat((saldoInicialActual - capitalCuota).toFixed(2));
                const pagoMesIdx = (disbMes + i) % 12;
                const pagoAnio = disbAnio + Math.floor((disbMes + i) / 12);

                scheduleRows.push({
                    externalId: `P${nextPNumber++}`,
                    clientId,
                    mesDesembolso,
                    saldoInicial: parseFloat(saldoInicialActual.toFixed(2)),
                    cuotasPrestamo: cuotas,
                    interesMensual,
                    valorInteresesAmortizados: interesesCuota,
                    fechaPagoMax: fechaVencimiento(pagoAnio, pagoMesIdx, diaVencimiento),
                    mesPago: monthNamesList[pagoMesIdx],
                    valorCuotaVariable,
                    estado: 'Pendiente',
                    valorCuotaPago: 0,
                    saldoFinal: Math.max(0, saldoFinal),
                    itemQuantity: i,
                    banco: req.body.banco || null,
                    numeroTransaccion: req.body.numeroTransaccion || null,
                    cuentaAhorros: req.body.cuentaAhorros || null,
                    observaciones: null,
                    idVm: nextIdVm,
                    estadoPrestamo: req.body.estado || 'Pendiente'
                });

                saldoInicialActual = saldoFinal;
            }

            await LoanPayment.bulkCreate(scheduleRows, { transaction: t });
            schedule = scheduleRows;
            console.log(`✅ ${scheduleRows.length} cuotas generadas para ${nextIdVm}`);
        }

        await t.commit();

        // A partir de aquí el desembolso YA está registrado y el préstamo anterior YA está
        // cancelado. Nada de lo que siga puede presentarse como un fallo de la operación:
        // avisar al socio es un extra. Antes iba sin protección y su excepción caía en el
        // catch de abajo, que intentaba revertir una transacción ya confirmada; el rollback
        // lanzaba, el throw escapaba del handler y Express se quedaba sin responder. Para el
        // gerente eso es un error sin mensaje y sin rastro en los registros, sobre una
        // operación que en realidad sí se hizo — y reintentarla crea un segundo préstamo.
        try {
            const { createNotification } = require('../services/NotificationService');
            await createNotification({
                clientId: loan.clientId,
                type: 'loan_disbursed',
                title: 'Se registró tu préstamo',
                message: `Tu préstamo de $${Math.round(Number(loan.valorPrestado)).toLocaleString('es-CO')} (${loan.idVm}) fue registrado.`,
                link: '/dashboard/loans'
            });
        } catch (e) {
            console.warn(`[disbursed-loans] ${loan.idVm} quedó registrado, pero no se pudo notificar al socio:`, e.message);
        }

        enviarSoporteEnSegundoPlano(
            async () => datosDePrestamo(loan, await Client.findByPk(loan.clientId), { schedule, refinanciacion, registradoPor: req.user?.name || null }),
            `préstamo ${loan.idVm}`
        );

        return res.status(201).json({ loan, schedule, refinanciacion, solicitudVinculada: solicitudAprobada ? solicitudAprobada.id : null });

    } catch (err) {
        await cerrarTransaccion();
        if (err.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ error: 'ID_VM duplicado (concurrencia). Intente de nuevo.' });
        }
        return res.status(400).json({ error: err.message });
    }
});

router.put('/disbursed-loans/:id', async (req, res) => {
    try {
        const loan = await DisbursedLoan.findByPk(req.params.id);
        if (!loan) return res.status(404).json({ error: 'Préstamo no encontrado' });

        // Recalcular Mes y Año si se cambia la fecha
        const fechaPrestamo = req.body.fechaPrestamo || loan.fechaPrestamo;
        // Anclado al día de calendario que el formulario escribió, y leído en UTC.
        // `new Date('YYYY-MM-DD')` es medianoche UTC, pero getMonth()/getFullYear()
        // leen en el huso del proceso: con el huso de Colombia un desembolso del día 1
        // caería en el mes anterior y correría el cronograma entero.
        const fechaDate = diaCalendario(fechaPrestamo);

        if (isNaN(fechaDate.getTime())) {
            return res.status(400).json({ error: 'Fecha de Préstamo inválida.' });
        }

        const monthNames = [
            'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
            'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
        ];
        const mesDesembolso = monthNames[fechaDate.getUTCMonth()];
        const anioDesembolso = fechaDate.getUTCFullYear();

        // Validar Valor Prestado
        const valorPrestado = parseFloat(req.body.valorPrestado !== undefined ? req.body.valorPrestado : loan.valorPrestado);
        if (valorPrestado <= 0) {
            return res.status(400).json({ error: 'El Valor Prestado debe ser mayor a 0.' });
        }

        // Validar Cuotas
        const cuotas = parseInt(req.body.cuotas !== undefined ? req.body.cuotas : loan.cuotas);
        if (cuotas <= 0) {
            return res.status(400).json({ error: 'El número de cuotas debe ser mayor a 0.' });
        }

        // Validar Interés
        let interesMensual = req.body.interesMensual !== undefined ? req.body.interesMensual : loan.interesMensual;
        if (interesMensual) {
            interesMensual = parseFloat(interesMensual);
            if (isNaN(interesMensual) || interesMensual < 0 || interesMensual > 1) {
                return res.status(400).json({ error: 'El Interés Mensual debe estar entre 0 y 1.' });
            }
        }

        // Capturar clientId original antes de la actualización para detectar cambios
        const originalClientId = loan.clientId;

        // Si se cambia el clientId, actualizar el nombre del socio
        let socio = loan.socio;
        if (req.body.clientId && req.body.clientId !== loan.clientId) {
            const client = await Client.findByPk(req.body.clientId);
            if (!client) {
                return res.status(400).json({ error: 'El socio seleccionado no existe.' });
            }
            socio = `${client.name} ${client.surname1 || ''}`.trim();
        }

        // La negativa a regenerar se comprueba ANTES de escribir nada. Estaba después del
        // update, así que el 409 llegaba con la cabecera del préstamo ya modificada: el
        // gerente veía "no se puede regenerar", daba por hecho que no había pasado nada, y
        // la fecha de desembolso quedaba cambiada en la base. Como el interés proporcional
        // de un retanqueo se cuenta desde esa fecha, un préstamo así deja de cobrar lo que
        // le corresponde — hasta $0 si la fecha quedó en el día de hoy.
        if (interesMensual && cuotas > 0) {
            const pagosPrevios = await LoanPayment.count({
                where: { idVm: loan.idVm, estado: ['Pago', 'Mora'] }
            });
            if (pagosPrevios > 0) {
                return res.status(409).json({
                    error: `No se puede regenerar el plan de cuotas: el préstamo ${loan.idVm} tiene ${pagosPrevios} cuota(s) con pago registrado. Edite las cuotas individuales en su lugar.`
                });
            }
        }

        // A08: whitelist explícita. Bloquea mass-assignment de idVm, orderId, etc.
        const updateData = {
            ...pickFields(req.body, ALLOWED_DISBURSED_LOAN_FIELDS),
            mesDesembolso,
            anioDesembolso,
            valorPrestado,
            cuotas,
            interesMensual,
            // Sincronizar campos legacy
            fechaDesembolso: fechaPrestamo,
            monto: valorPrestado,
            socio,
            cuenta: req.body.cuentaAhorros || loan.cuentaAhorros
            // idVm NO cambia
        };

        await loan.update(updateData);

        // Sincronizar clientId en todas las cuotas si el socio propietario cambió
        if (req.body.clientId && parseInt(req.body.clientId) !== parseInt(originalClientId) && loan.idVm) {
            await LoanPayment.update(
                { clientId: parseInt(req.body.clientId) },
                { where: { idVm: loan.idVm } }
            );
        }

        // ====================================================================
        // REGENERAR TABLA "ESTADO DE PRÉSTAMOS" si hay interés y cuotas
        // ====================================================================
        if (interesMensual && cuotas > 0) {
            const idVmActual = loan.idVm; // El idVm NO cambia en edición
            const sequelize = require('../config/database');

            // La guarda de cuotas con pago ya se aplicó arriba, antes de escribir.

            // Envolver todo en una transacción para evitar pérdida de datos si falla el bulkCreate
            const t = await sequelize.transaction();
            try {
                // 1. Borrar solo cuotas pendientes (las pagadas ya fueron bloqueadas arriba)
                await LoanPayment.destroy({ where: { idVm: idVmActual }, transaction: t });

                // 2. Obtener el siguiente consecutivo P{N} global (fuera de este préstamo)
                const allExistingPayments = await LoanPayment.findAll({
                    attributes: ['externalId'],
                    transaction: t
                });
                const pPattern = /^P\s*(\d+)$/i;
                const pNumbers = allExistingPayments
                    .map(p => p.externalId)
                    .filter(id => id && pPattern.test(id))
                    .map(id => parseInt(id.match(pPattern)[1]))
                    .filter(n => !isNaN(n));
                let nextPNumber = pNumbers.length === 0 ? 1 : Math.max(...pNumbers) + 1;

                const monthNamesList = [
                    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
                ];
                const capitalPorCuota = valorPrestado / cuotas;
                const disbMes = fechaDate.getUTCMonth();
                const disbAnio = fechaDate.getUTCFullYear();
                const scheduleRows = [];
                let saldoInicialActual = valorPrestado;

                for (let i = 1; i <= cuotas; i++) {
                    const interesesCuota = parseFloat((saldoInicialActual * interesMensual).toFixed(2));
                    const valorCuotaVariable = parseFloat((capitalPorCuota + interesesCuota).toFixed(2));
                    const saldoFinal = parseFloat((saldoInicialActual - capitalPorCuota).toFixed(2));
                    const pagoMesIdx = (disbMes + i) % 12;
                    const pagoAnio = disbAnio + Math.floor((disbMes + i) / 12);
                    const fechaPagoMaxStr = fechaVencimiento(pagoAnio, pagoMesIdx, diaVencimientoDe(fechaPrestamo));
                    const mesPagoStr = monthNamesList[pagoMesIdx];

                    scheduleRows.push({
                        externalId: 'P' + (nextPNumber++),
                        clientId: loan.clientId,
                        mesDesembolso,
                        saldoInicial: parseFloat(saldoInicialActual.toFixed(2)),
                        cuotasPrestamo: cuotas,
                        interesMensual,
                        valorInteresesAmortizados: interesesCuota,
                        fechaPagoMax: fechaPagoMaxStr,
                        mesPago: mesPagoStr,
                        valorCuotaVariable,
                        estado: 'Pendiente',
                        valorCuotaPago: 0,
                        saldoFinal: Math.max(0, saldoFinal),
                        itemQuantity: i,
                        banco: req.body.banco || loan.banco || null,
                        numeroTransaccion: req.body.numeroTransaccion || loan.numeroTransaccion || null,
                        cuentaAhorros: req.body.cuentaAhorros || loan.cuentaAhorros || null,
                        observaciones: null,
                        idVm: idVmActual,
                        estadoPrestamo: req.body.estado || loan.estado || 'Pendiente'
                    });
                    saldoInicialActual = saldoFinal;
                }

                await LoanPayment.bulkCreate(scheduleRows, { transaction: t });
                await t.commit();
                console.log('✅ Plan de cuotas regenerado: ' + scheduleRows.length + ' cuotas para ' + idVmActual);
                return res.json({ loan, schedule: scheduleRows });
            } catch (innerErr) {
                await t.rollback();
                throw innerErr;
            }
        }

        res.json({ loan });

    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/disbursed-loans/:id', async (req, res) => {
    const sequelize = require('../config/database');
    const { Op } = require('sequelize');
    const t = await sequelize.transaction();

    // Mismo motivo que en el desembolso: revertir una transacción ya cerrada lanza, y ese
    // throw dentro del catch escaparía del handler dejando la petición sin respuesta.
    const cerrarTransaccionBorrado = async () => {
        if (t.finished) return;
        try { await t.rollback(); }
        catch (e) { console.warn('[disbursed-loans DELETE] no se pudo revertir la transacción:', e.message); }
    };

    try {
        const loan = await DisbursedLoan.findByPk(req.params.id, { transaction: t });
        if (!loan) {
            await cerrarTransaccionBorrado();
            return res.status(404).json({ error: 'Préstamo no encontrado' });
        }

        // ==== Si este préstamo fue creado como retanqueo, restaurar el préstamo anterior ====
        // POST /disbursed-loans, al refinanciar, cancela el préstamo vigente anterior y marca
        // sus cuotas pendientes como Pago (esPrepago=true, ver calcularInteresRetanqueo arriba).
        // Si el admin se equivocó al registrar el retanqueo y borra este préstamo nuevo, sin
        // esto el préstamo anterior queda "Cancelado" para siempre y sin el desembolso que lo
        // reemplazaba — el socio pierde su préstamo. Se detecta el vínculo por el marcador que
        // la refinanciación deja en observaciones ("...refinanciación <idVm> — ...") y se
        // revierte: préstamo anterior → Vigente, sus cuotas prepagadas → Pendiente (recalculadas
        // con la misma fórmula de capital fijo/interés decreciente usada al crearlas).
        let restauracion = null;
        if (loan.idVm) {
            // Un préstamo que a su vez YA fue retanqueado no se puede deshacer suelto:
            // restaurar a su antecesor lo dejaría Vigente al mismo tiempo que el sucesor,
            // y el socio quedaría con dos créditos vivos. Peor aún, el siguiente retanqueo
            // solo cancelaría uno de los dos (la búsqueda toma el de id más alto) y el otro
            // quedaría Vigente para siempre. La cadena se deshace del final al principio.
            const yaSuperado = await LoanPayment.findOne({
                where: {
                    idVm: loan.idVm,
                    esPrepago: true,
                    observaciones: { [Op.like]: '%refinanciación %' }
                },
                transaction: t
            });
            if (yaSuperado) {
                const quienLoSuperó = (String(yaSuperado.observaciones).match(/refinanciación\s+(\S+)\s+—/) || [])[1];
                await cerrarTransaccionBorrado();
                return res.status(409).json({
                    error: `No se puede eliminar ${loan.idVm}: fue refinanciado por ${quienLoSuperó || 'un préstamo posterior'}. ` +
                        `Elimina primero ${quienLoSuperó || 'el préstamo posterior'}; si no, el socio quedaría con dos préstamos vigentes a la vez.`
                });
            }

            const marcador = `refinanciación ${loan.idVm} —`;
            const cuotasPrepagadas = await LoanPayment.findAll({
                where: { esPrepago: true, observaciones: { [Op.like]: `%${marcador}%` } },
                transaction: t
            });

            if (cuotasPrepagadas.length > 0) {
                const idVmAnterior = cuotasPrepagadas[0].idVm;
                const prestamoAnterior = await DisbursedLoan.findOne({ where: { idVm: idVmAnterior }, transaction: t });

                if (prestamoAnterior) {
                    for (const cuota of cuotasPrepagadas) {
                        const saldoInicial = parseFloat(cuota.saldoInicial || 0);

                        // El capital de ESTA cuota, leído del propio cronograma. No se puede
                        // repartir valorPrestado entre DisbursedLoan.cuotas: ese campo puede
                        // no coincidir con las filas reales (préstamos migrados, retanqueos a
                        // medio cerrar) y entonces la reversión le rebaja la deuda al socio.
                        // Medido con el campo diciendo 8 sobre un cronograma de 6: el capital
                        // restaurado sumaba $4.500.000 de los $6.000.000 prestados.
                        //
                        // Sobrevive al retanqueo porque la cancelación calculó
                        // saldoFinal = saldoInicial − capital con el capital verdadero, y
                        // saldoInicial no lo tocó. Es el único rastro fiable que queda.
                        const capitalCuota = parseFloat((saldoInicial - parseFloat(cuota.saldoFinal || 0)).toFixed(2));

                        const interesMensualCuota = parseFloat(cuota.interesMensual || 0);
                        const interesesCuota = parseFloat((saldoInicial * interesMensualCuota).toFixed(2));
                        const valorCuotaOriginal = parseFloat((capitalCuota + interesesCuota).toFixed(2));

                        await cuota.update({
                            estado: 'Pendiente',
                            estadoPrestamo: 'Vigente',
                            valorInteresesAmortizados: interesesCuota,
                            valorCuotaVariable: valorCuotaOriginal,
                            valorCuotaPago: 0,
                            // saldoFinal NO se toca: ya trae el valor correcto y es de donde
                            // se acaba de leer el capital.
                            esPrepago: false,
                            observaciones: null
                        }, { transaction: t });
                    }

                    // Las cuotas que ya estaban Pago/Mora antes de la refinanciación solo
                    // recibieron estadoPrestamo=Cancelado (su estado real no se tocó) — revertir.
                    await LoanPayment.update(
                        { estadoPrestamo: 'Vigente' },
                        { where: { idVm: idVmAnterior, esPrepago: false }, transaction: t }
                    );

                    await prestamoAnterior.update({ estado: 'Vigente' }, { transaction: t });

                    restauracion = { idVmAnterior, cuotasRestauradas: cuotasPrepagadas.length };

                    logSecurityEvent('RETANQUEO_REVERTIDO', {
                        actorId: req.user?.id,
                        idVmEliminado: loan.idVm,
                        idVmRestaurado: idVmAnterior,
                        cuotasRestauradas: cuotasPrepagadas.length,
                        ip: getClientIp(req)
                    });
                    console.log(`↩️  Retanqueo revertido: ${loan.idVm} eliminado, ${idVmAnterior} vuelve a Vigente (${cuotasPrepagadas.length} cuota(s) a Pendiente).`);
                }
            }
        }

        // Un préstamo con cuotas ya cobradas no se borra: sus cuotas se destruyen con él y
        // el dinero recibido desaparece de todos los agregados sin dejar rastro. El borrado
        // existe para deshacer un registro equivocado, no para anular cobros — eso se hace
        // cuota por cuota, donde queda constancia de qué se anuló.
        //
        // Se excluyen las cuotas marcadas por una refinanciación (esPrepago): esas no son
        // dinero recibido sino el saldo que un retanqueo canceló contra el préstamo nuevo.
        if (loan.idVm) {
            const cobradas = await LoanPayment.findAll({
                where: { idVm: loan.idVm, estado: { [Op.in]: ['Pago', 'Mora'] }, esPrepago: { [Op.not]: true } },
                attributes: ['itemQuantity', 'valorCuotaPago'],
                transaction: t
            });
            if (cobradas.length > 0) {
                const total = cobradas.reduce((s, c) => s + parseFloat(c.valorCuotaPago || 0), 0);
                await cerrarTransaccionBorrado();
                return res.status(409).json({
                    error: `No se puede eliminar ${loan.idVm}: tiene ${cobradas.length} cuota(s) con pago registrado por $${Math.round(total).toLocaleString('es-CO')}. ` +
                        `Borrarlo haría desaparecer ese dinero de los informes. Anule primero esos pagos desde la lista de cuotas.`
                });
            }
        }

        // Eliminar cuotas asociadas en Estado de Préstamos antes de borrar el préstamo
        if (loan.idVm) {
            const deletedCount = await LoanPayment.destroy({ where: { idVm: loan.idVm }, transaction: t });
            console.log('🗑️  Eliminadas ' + deletedCount + ' cuotas de Estado de Préstamos para ' + loan.idVm);
        }

        await loan.destroy({ transaction: t });
        await t.commit();

        res.json({
            message: restauracion
                ? `Préstamo eliminado. Se restauró el préstamo anterior ${restauracion.idVmAnterior} a Vigente (${restauracion.cuotasRestauradas} cuota(s) revertida(s) a Pendiente).`
                : 'Préstamo y sus cuotas eliminados con éxito',
            restauracion
        });
    } catch (err) {
        await cerrarTransaccionBorrado();
        res.status(500).json({ error: err.message });
    }
});


// --- Estado Préstamos (Control de Pagos) ---

// GET /payments/list - Lista completa para tabla (ordenada por externalId / id ASC)
router.get('/payments/list', async (req, res) => {
    try {
        const { q, estado, estadoPrestamo, idVm, itemQuantity, clientId } = req.query;
        const { Op } = require('sequelize');
        let whereClause = {};

        // Filtro exacto por clientId
        if (clientId && clientId.trim()) {
            whereClause.clientId = clientId.trim();
        }

        // Filtro exacto por Id_VM (para buscar cuotas de un préstamo específico)
        if (idVm && idVm.trim()) {
            whereClause.idVm = idVm.trim();
        }

        // Filtro exacto por número de cuota
        if (itemQuantity !== undefined && itemQuantity !== '') {
            whereClause.itemQuantity = parseInt(itemQuantity);
        }

        // Filtro por estado de pago
        if (estado && estado.trim()) {
            whereClause.estado = estado.trim();
        }

        // Filtro por estado de préstamo
        if (estadoPrestamo && estadoPrestamo.trim()) {
            whereClause.estadoPrestamo = estadoPrestamo.trim();
        }

        // Búsqueda por texto (externalId, idVm, banco, mesPago, etc.)
        if (q && q.trim()) {
            const searchTerm = q.trim();
            whereClause = {
                ...whereClause,
                [Op.or]: [
                    { externalId: { [Op.like]: `%${searchTerm}%` } },
                    { idVm: { [Op.like]: `%${searchTerm}%` } },
                    { banco: { [Op.like]: `%${searchTerm}%` } },
                    { mesPago: { [Op.like]: `%${searchTerm}%` } },
                    { mesDesembolso: { [Op.like]: `%${searchTerm}%` } },
                    { estado: { [Op.like]: `%${searchTerm}%` } },
                    { estadoPrestamo: { [Op.like]: `%${searchTerm}%` } },
                    { numeroTransaccion: { [Op.like]: `%${searchTerm}%` } },
                ]
            };
        }

        const payments = await LoanPayment.findAll({
            where: whereClause,
            include: [
                {
                    model: Client,
                    attributes: ['id', 'customerId', 'name', 'surname1', 'surname2', 'cedula']
                },
                {
                    model: Soporte,
                    attributes: ['id', 'originalName', 'uploadedAt']
                },
                {
                    model: DisbursedLoan,
                    as: 'disbursedLoan',
                    attributes: ['fechaPrestamo', 'valorPrestado', 'estado']
                }
            ],
            order: [['id', 'ASC']],
            // Tope de seguridad: sin filtro (clientId/año/estado/etc.), esta consulta
            // no tenía límite y crecía sin techo con cada cuota nueva. Un límite
            // generoso evita un full scan ilimitado sin cambiar el comportamiento
            // actual para el volumen de datos de hoy; paginación real en SQL queda
            // como trabajo aparte (requiere mover los StatCards/filtros al backend).
            limit: 3000
        });

        // Aplanar datos del cliente + normalizar strings
        const normalizedData = payments.map(p => {
            const raw = p.toJSON();
            const normalized = {};
            for (const [key, value] of Object.entries(raw)) {
                if (key === 'Client') {
                    normalized.clientName = value
                        ? `${value.name || ''} ${value.surname1 || ''} ${value.surname2 || ''}`.trim().replace(/\s+/g, ' ')
                        : '';
                    normalized.clientSurname = value ? (value.surname1 || '') : '';
                    normalized.clientCedula = value ? (value.cedula || '') : '';
                    normalized.clientCustomerId = value ? (value.customerId || '') : '';
                    continue;
                }
                if (key === 'Soporte') {
                    normalized.soporte = value ? { id: value.id, name: value.originalName } : null;
                    continue;
                }
                if (key === 'disbursedLoan') {
                    normalized.fechaPrestamo = value ? value.fechaPrestamo : null;
                    normalized.valorPrestado = value ? value.valorPrestado : 0;
                    // estadoPrestamoVivo guarda el estado REAL y actual del préstamo padre —
                    // se aplica después del loop (ver abajo) para pisar la copia por-cuota,
                    // que puede quedar desincronizada (edición manual, datos legacy, etc.)
                    normalized.estadoPrestamoVivo = value ? value.estado : null;
                    continue;
                }
                if (typeof value === 'string') {
                    normalized[key] = value.trim();
                } else if (value === undefined) {
                    normalized[key] = null;
                } else {
                    normalized[key] = value;
                }
            }

            // fechaPagoMax stays as YYYY-MM-DD (frontend year filter uses substring(0,4))
            normalized.fechaPrestamo = formatDateToDMY(normalized.fechaPrestamo);

            // Estado Préstamo mostrado = el estado ACTUAL del DisbursedLoan, no la copia
            // guardada en la cuota (esa copia se desincroniza: ediciones manuales del
            // formulario "Registrar Pago", datos legacy de antes de que existiera esta
            // lógica, etc. — ver validación 2026-07-29: 41 cuotas de 5 préstamos Vigentes
            // mostraban "Pendiente"). Si la cuota no tiene préstamo padre (huérfana), se
            // deja el valor guardado tal cual.
            if (normalized.estadoPrestamoVivo) {
                normalized.estadoPrestamo = normalized.estadoPrestamoVivo.trim();
            }
            delete normalized.estadoPrestamoVivo;

            return normalized;
        });

        // Ordenar por Id_VM numérico DESC (SOL24 > SOL23 > ... > SOL1)
        // y por cuota (itemQuantity) ASC dentro de cada préstamo
        const solNum = (idVm) => parseInt((idVm || '').replace(/\D/g, '') || '0');
        normalizedData.sort((a, b) => {
            const diff = solNum(b.idVm) - solNum(a.idVm);
            if (diff !== 0) return diff;
            return (a.itemQuantity || 0) - (b.itemQuantity || 0);
        });

        res.json({ ok: true, data: normalizedData, total: normalizedData.length });
    } catch (err) {
        console.error('Error en /payments/list:', err);
        res.status(500).json({ ok: false, error: err.message, data: [], total: 0 });
    }
});

router.get('/payments', async (req, res) => {
    try {
        // Soporte incluido aquí (excluyendo el BLOB 'data') para que el frontend
        // sepa qué cuotas tienen comprobante adjunto en esta misma respuesta, sin
        // tener que preguntarle a /payments/:id/soporte/info una vez por cada fila.
        const payments = await LoanPayment.findAll({
            include: [
                { model: Client, attributes: { exclude: ['password'] } }, // A02: no exponer hashes bcrypt
                { model: Soporte, attributes: ['id', 'originalName', 'mimeType', 'uploadedAt'] },
                { model: DisbursedLoan, as: 'disbursedLoan', attributes: ['estado'] }
            ],
            order: [['fechaPagoMax', 'DESC']]
        });

        // Estado Préstamo mostrado = el estado ACTUAL del DisbursedLoan, no la copia
        // guardada en la cuota (misma corrección que /payments/list — ver el comentario
        // ahí sobre cuotas que quedaban desincronizadas del estado real del préstamo).
        const normalized = payments.map(p => {
            const raw = p.toJSON();
            if (raw.disbursedLoan?.estado) {
                raw.estadoPrestamo = raw.disbursedLoan.estado.trim();
            }
            delete raw.disbursedLoan;
            return raw;
        });
        res.json(normalized);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/payments', async (req, res) => {
    try {
        // 1. Generar consecutivo ID (P1, P2...) - Backend Source of Truth
        // Consultar el último ID numérico usado en externalId (Id_EP)
        const allPayments = await LoanPayment.findAll({
            attributes: ['externalId']
        });

        // Regex robusto para P{N} (case insensitive, espacios opcionales)
        const pPattern = /^P\s*(\d+)$/i;

        const pNumbers = allPayments
            .map(p => p.externalId)
            .filter(id => id && pPattern.test(id))
            .map(id => {
                const match = id.match(pPattern);
                return parseInt(match[1]);
            })
            .filter(n => !isNaN(n));

        let nextExternalId;
        if (pNumbers.length === 0) {
            nextExternalId = 'P1';
            console.log('🆕 Sin registros previos P -> Iniciando en P1');
        } else {
            const maxP = Math.max(...pNumbers);
            nextExternalId = `P${maxP + 1}`;
            console.log(`🔢 Consecutivo P encontrado: Max(P${maxP}) -> Nuevo: ${nextExternalId}`);
        }

        // 2. Validaciones básicas
        if (!req.body.clientId) return res.status(400).json({ error: 'El socio es obligatorio.' });
        if (!req.body.saldoInicial) return res.status(400).json({ error: 'El Saldo Inicial es obligatorio.' });
        if (req.body.interesMensual === undefined || req.body.interesMensual === null || req.body.interesMensual === '') {
            return res.status(400).json({ error: 'El interés mensual es obligatorio.' });
        }
        const interesMensualValidado = parseFloat(req.body.interesMensual);
        if (isNaN(interesMensualValidado) || interesMensualValidado <= 0) {
            return res.status(400).json({ error: 'El interés mensual debe ser mayor a 0.' });
        }

        // 3. Cálculos automáticos (si no vienen del frontend)
        // Intereses amortizados = saldoInicial * interesMensual
        const saldoInicial = parseFloat(req.body.saldoInicial);
        const interesMensual = interesMensualValidado;
        let valorInteresesAmortizados = req.body.valorInteresesAmortizados;

        if (!valorInteresesAmortizados && saldoInicial && interesMensual) {
            valorInteresesAmortizados = saldoInicial * interesMensual;
        }

        // A08: whitelist; externalId solo lo asigna el backend.
        const data = {
            ...pickFields(req.body, ALLOWED_LOAN_PAYMENT_FIELDS),
            externalId: nextExternalId,
            valorInteresesAmortizados: valorInteresesAmortizados,
            itemQuantity: req.body.itemQuantity || 0
        };

        // estadoPrestamo no lo decide el formulario "Registrar Pago" — se deriva del
        // estado real del préstamo (idVm). Antes era un <select> editable a mano y
        // podía quedar desincronizado del estado real (ver GET /payments/list).
        if (data.idVm) {
            const prestamoRef = await DisbursedLoan.findOne({ where: { idVm: data.idVm }, attributes: ['estado'] });
            if (prestamoRef) data.estadoPrestamo = (prestamoRef.estado || '').trim();
        }

        // Sin recargo por mora aquí: una cuota creada ya pagada no tiene un
        // vencimiento anterior contra el cual medir el atraso (fechaPagoMax es la
        // fecha que trae el formulario). El recargo se calcula en el PUT, cuando
        // una cuota del cronograma pasa a 'Pago'.
        const newPayment = await LoanPayment.create(data);

        // Un pago registrado directamente como 'Pago' y por encima de su cuota
        // lleva un abono a capital igual que si se hubiera editado después. Sin
        // esto, el excedente solo se aplicaba entrando por PUT.
        let abonoNuevo = null;
        if (newPayment.estado === 'Pago' && newPayment.idVm) {
            abonoNuevo = await aplicarAbonoExtraordinario(newPayment, req.body.politicaAbono, {
                origen: 'edicion', aplicadoPor: req.user && req.user.cedula,
                intencion: intencionDelPago(req.body),
            });
            await require('../services/revisionBase').cerrarPrestamoSiPagado(newPayment.idVm).catch(() => { });
        }
        validateAndFixLoanStatuses().catch(() => { });
        res.status(201).json({
            ...newPayment.toJSON(),
            ...(abonoNuevo ? { abonoExtraordinario: abonoNuevo } : {}),
        });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

/**
 * Recargo por mora de una cuota de préstamo ($1.500 por día, services/moraPrestamo.js).
 *
 * `prepararRecargoDeCuota` corre ANTES de guardar el pago: calcula el recargo con
 * el vencimiento real de la cuota y, de lo que el socio pagó, separa la parte que
 * paga el recargo, para que el motor de abonos no la tome como excedente y la
 * abone a capital. Devuelve null si la cuota se paga a tiempo.
 *
 * `guardarRecargoDeCuota` corre DESPUÉS, con la cuota ya guardada.
 */
function prepararRecargoDeCuota({ fechaPagoMax, fechaPago: fechaPedida, montoPagado, valorCuota }) {
    if (!fechaPagoMax) return null;
    const moraPrestamo = require('../services/moraPrestamo');
    // La fecha del pago es la que el administrador deja en el formulario (que
    // abre con la de hoy); sin ella, hoy en Bogotá. Nunca una fecha futura.
    const hoy = hoyISOFondo();
    const pedida = /^\d{4}-\d{2}-\d{2}/.test(String(fechaPedida || '')) ? String(fechaPedida).slice(0, 10) : hoy;
    const fechaPago = pedida > hoy ? hoy : pedida;
    const r = moraPrestamo.recargoCuota(fechaPagoMax, fechaPago);
    if (r.valor <= 0) return null;
    const reparto = moraPrestamo.repartirPagoConRecargo(montoPagado, valorCuota, r.valor);
    return {
        fechaPagoMax: String(fechaPagoMax).slice(0, 10), fechaPago,
        diasAtraso: r.dias, diasCobrados: r.diasCobrados, valor: r.valor,
        valorCobrado: reparto.recargoCobrado, pendiente: reparto.recargoPendiente,
        pagoCuota: reparto.pagoCuota,
    };
}

async function guardarRecargoDeCuota(payment, recargo, registradoPor) {
    if (!recargo || !payment) return null;
    const RecargoMoraCuota = require('../models/RecargoMoraCuota');
    const fila = {
        loanPaymentId: payment.id, clientId: payment.clientId, idVm: payment.idVm || null,
        fechaPagoMax: recargo.fechaPagoMax, fechaPago: recargo.fechaPago,
        diasAtraso: recargo.diasAtraso, diasCobrados: recargo.diasCobrados,
        valor: recargo.valor, valorCobrado: recargo.valorCobrado,
        registradoPor: registradoPor || null,
    };
    const existente = await RecargoMoraCuota.findOne({ where: { loanPaymentId: payment.id } });
    if (existente) await existente.update(fila);
    else await RecargoMoraCuota.create(fila);
    return {
        diasAtraso: recargo.diasAtraso, diasCobrados: recargo.diasCobrados,
        valor: recargo.valor, cobrado: recargo.valorCobrado, pendiente: recargo.pendiente,
    };
}

async function borrarRecargoDeCuota(loanPaymentId) {
    const RecargoMoraCuota = require('../models/RecargoMoraCuota');
    await RecargoMoraCuota.destroy({ where: { loanPaymentId } });
}

/**
 * Aplica a capital lo que el socio pagó por encima de su cuota y rehace el
 * cronograma.
 *
 * El cálculo vive en `services/abonoCapital.js`, que es el mismo motor que usa
 * el barrido automático: así una cuota da el mismo resultado se guarde desde la
 * pantalla o la encuentre el barrido, y hay un solo sitio donde arreglar la
 * aritmética.
 *
 * Devuelve siempre un resumen de lo ocurrido —incluso cuando decide no tocar
 * nada— para que la pantalla pueda explicárselo al administrador.
 */
async function aplicarAbonoExtraordinario(payment, politicaPedida, contexto = {}) {
    if (!payment || !payment.idVm) return null;
    const abonoCapital = require('../services/abonoCapital');

    // Un pago con dinero de más puede ser dos cosas distintas —pagar cuotas
    // completas o abonar a capital— y el servicio decide cuál, repartiendo primero
    // y abonando lo que sobre. El administrador puede decir cuál fue (`intencion`).
    let r;
    try {
        r = await abonoCapital.resolverPagoConExcedente({
            idVm: payment.idVm,
            politica: politicaPedida,
            intencion: contexto.intencion || null,
            origen: contexto.origen || 'edicion',
            aplicadoPor: contexto.aplicadoPor || 'sistema',
            // Una reversión anterior frena al barrido, no a quien está registrando
            // el pago ahora mismo: ver el PUT de la cuota.
            ...(contexto.respetarReversion === false ? { respetarReversion: false } : {}),
        });
    } catch (err) {
        // El PAGO ya está guardado: lo que falló es el recálculo. Devolver un 400
        // con el texto de la excepción le decía al administrador «Error al guardar»
        // sobre un pago que sí se guardó, y sin una palabra de qué hacer. El
        // recálculo no se pierde: queda a la vista como abono por aplicar y el
        // barrido de la noche lo aplica solo.
        console.error('[ABONOS] %s: el pago de la cuota %s quedó guardado, pero el recálculo falló:', payment.idVm, payment.externalId || payment.id, err.message);
        return {
            aplicado: false, fallo: true, excedente: 0,
            motivo: 'El pago quedó registrado, pero el sistema no pudo recalcular el cronograma en este momento. '
                + 'Pulsa «Aplicar ahora» en la lista de abonos de esta pantalla, o espera: se aplica solo en la revisión de esta noche.',
        };
    }

    const rep = r.reparto && r.reparto.aplicado ? r.reparto : null;
    const pagoAdelantado = rep ? {
        cuotasSaldadas: rep.resumen.cuotasSaldadas,
        cuotasCompletadas: rep.resumen.cuotasCompletadas,
        repartido: rep.resumen.repartido,
        sobrante: rep.resumen.sobrante,
        cancelaElCredito: rep.resumen.cancelaElCredito,
        sobranteADevolver: rep.resumen.sobranteADevolver,
        prestamoCerrado: Boolean(rep.prestamoCerrado),
        registroId: rep.registroId,
        cuotas: [...rep.anteriores, ...rep.saldadas].map((x) => ({ numero: x.numero, cuota: x.cuota, valor: x.valor })),
    } : null;

    const plan = r.abono;
    const aplicado = r.abonoAplicado;

    if (aplicado) {
        return {
            aplicado: true,
            // Lo que se abonó con ESTE pago. Lo que el socio lleva abonado en todo
            // el crédito viaja aparte: mezclarlos fue lo que hizo que un abono de
            // $288.887 se anunciara como de $510.220.
            excedente: plan.resumen.excedente,
            excedenteAcumulado: plan.resumen.excedenteAcumulado,
            politica: plan.politica,
            cuotasAntes: plan.resumen.cuotasAntes,
            cuotasDespues: plan.resumen.cuotasDespues,
            interesAntes: plan.resumen.interesAntes,
            interesDespues: plan.resumen.interesDespues,
            ahorroInteres: plan.resumen.ahorroInteres,
            interesReintegrado: plan.resumen.interesReintegrado,
            sobrante: plan.resumen.sobrante,
            cancelaElCredito: plan.cancelaElCredito,
            prestamoCerrado: Boolean(aplicado.prestamoCerrado),
            registroId: aplicado.registroId,
            ...(pagoAdelantado ? { pagoAdelantado } : {}),
        };
    }
    // Solo se repartió: no hubo abono, y eso no es un fallo. (Salvo que el abono del
    // resto haya fallado con el reparto ya hecho: eso se cuenta, sin borrar lo que sí se hizo.)
    if (pagoAdelantado) {
        return {
            aplicado: false, soloReparto: true, excedente: 0, prestamoCerrado: pagoAdelantado.prestamoCerrado, pagoAdelantado,
            ...(r.abonoFallo ? { fallo: true, motivo: 'El resto no se pudo abonar a capital en este momento: queda pendiente y se aplica en la revisión de esta noche, o con «Aplicar ahora» en la lista de abonos.' } : {}),
        };
    }

    // Sin abono pendiente no hay nada que contar: la pantalla no debe
    // mostrar un aviso cuando el socio pagó justo.
    if (plan.yaAlDia && !plan.excedente) return null;
    return {
        aplicado: false,
        excedente: plan.excedente || 0,
        fueraDePeriodo: Boolean(plan.fueraDePeriodo),
        motivo: plan.motivo,
        diagnostico: plan.diagnostico,
        hallazgo: (plan.diagnostico && plan.diagnostico.hallazgo) || null,
        aFavorDelSocio: plan.aFavorDelSocio || 0,
    };
}

// ─────────────────────────────────────────────
// MATRIZ DE CONTROL DE CUOTAS — préstamo × mes
// ─────────────────────────────────────────────
//
// La hermana de la matriz de ahorros, con una diferencia que cambia el diseño:
// en ahorros, una casilla vacía de un mes ya vencido es una falta del socio. En
// préstamos no tiene por qué serlo — puede ser, simplemente, que ese crédito no
// tenía cuota ese mes porque se desembolsó en julio o terminó en marzo. Pintarla
// de rojo acusaría al socio de no pagar algo que nunca debió.
//
// Por eso cada celda dice si HAY cuota (`n`) antes de decir si está pagada, y la
// fila es el PRÉSTAMO y no el socio: un socio con dos créditos tiene dos cuotas
// en el mismo mes, y sumarlas en una celda borraría el estado de cada una, que
// es justo lo que se viene a mirar.
// Igual que la matriz de ahorros: una sola función para la rejilla de control
// (todos los préstamos) y para la del socio (los suyos). `soloClientId` lo pone
// el gate a partir del token.
const matrizCuotas = async (req, res, soloClientId = null) => {
    try {
        const { Sequelize } = require('sequelize');

        const cuotas = await LoanPayment.findAll({
            where: soloClientId ? { clientId: soloClientId } : {},
            attributes: ['id', 'externalId', 'clientId', 'idVm', 'itemQuantity', 'fechaPagoMax',
                // mesPago es el dato con el que se desambigua una fecha invertida:
                // sin traerlo, mesDe() no tiene con qué corregirla.
                'mesPago', 'estado', 'valorCuotaVariable', 'valorCuotaPago',
                'valorInteresesAmortizados', 'saldoInicial', 'saldoFinal', 'esPrepago', 'estadoPrestamo'],
        });

        // ── En qué mes cae realmente una cuota ────────────────────────
        //
        // No se puede leer el mes de la posición 5-7 y ya. Las cuotas cargadas
        // por importación guardan la fecha como YYYY-DD-MM —día y mes al revés—,
        // y la pantalla de pagos lleva tiempo compensándolo con `displayFecha`.
        // Leerla a ciegas tiene dos efectos, y los dos se vieron en producción:
        // una cuota con día 15 daba "mes 15", quedaba fuera de rango y
        // desaparecía de la matriz sin dejar rastro; y las de día 9 caían todas
        // en septiembre, apilando media docena de cuotas en una sola casilla.
        //
        // `mesPago` guarda el nombre del mes y es el dato explícito: manda sobre
        // cualquier posición. Sin él se deduce por descarte —un componente mayor
        // que 12 solo puede ser el día— y, si tampoco así se puede, la cuota se
        // cuenta aparte en vez de perderse.
        const MESES_NOMBRE = {
            enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
            julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10,
            noviembre: 11, diciembre: 12,
        };
        const anioDe = (c) => parseInt(String(c.fechaPagoMax || '').slice(0, 4), 10);
        const mesDe = (c) => {
            const s = String(c.fechaPagoMax || '');
            if (s.length < 10) return NaN;
            // `mesPago` viene del histórico y no tiene una forma única: unas
            // filas guardan el nombre del mes y otras el número como texto.
            const declarado = String(c.mesPago || '').trim().toLowerCase();
            const porNombre = MESES_NOMBRE[declarado];
            if (porNombre) return porNombre;
            const porNumero = parseInt(declarado, 10);
            if (porNumero >= 1 && porNumero <= 12) return porNumero;
            const p1 = parseInt(s.slice(5, 7), 10);
            const p2 = parseInt(s.slice(8, 10), 10);
            if (p1 >= 1 && p1 <= 12) return p1;
            if (p2 >= 1 && p2 <= 12) return p2;
            return NaN;
        };

        const aniosDisponibles = new Set();
        for (const c of cuotas) {
            const a = anioDe(c);
            if (Number.isFinite(a) && a > 1990) aniosDisponibles.add(a);
        }
        const anios = [...aniosDisponibles].sort((a, b) => b - a);
        const anioActual = anioFondo();
        // `anio` admite un año, varios separados por coma («2026,2028») o «todos», igual que la matriz de ahorros:
        // con varios, cada casilla suma los años marcados. Hay cuotas agendadas hasta 2028, y el filtro de años de
        // la pantalla es de selección múltiple. `aniosPedidos` es null cuando se piden todos.
        const aniosPedidos = (() => {
            if (req.query.anio === 'todos') return null;
            const lista = String(req.query.anio ?? '').split(',').map((v) => parseInt(v, 10)).filter((n) => Number.isFinite(n) && n > 1990);
            if (lista.length) return new Set(lista);
            return new Set([(anios.includes(anioActual) ? anioActual : anios[0]) || anioActual]);
        })();
        // Compatibilidad: con exactamente un año, `anioPedido` es ese año, como siempre; con varios o con todos, null.
        const anioPedido = aniosPedidos && aniosPedidos.size === 1 ? [...aniosPedidos][0] : null;

        const prestamos = await DisbursedLoan.findAll({
            where: soloClientId ? { clientId: soloClientId } : {},
            attributes: ['idVm', 'clientId', 'valorPrestado', 'cuotas', 'interesMensual', 'estado', 'fechaPrestamo'],
        });
        const infoPrestamo = new Map(prestamos.map((p) => [p.idVm, p]));

        const clientes = await Client.findAll({
            where: soloClientId ? { id: soloClientId } : {},
            attributes: ['id', 'customerId', 'name', 'surname1', 'surname2', 'cedula', 'estatus'],
        });
        const infoCliente = new Map(clientes.map((c) => [c.id, c]));

        const vacio = () => Array.from({ length: 12 }, () => ({
            programado: 0, pagado: 0, n: 0, pagadas: 0, mora: 0, prepago: 0, excedente: 0, cuota: null,
        }));

        const filas = new Map();
        // Cuotas cuya fecha no permite decir en qué mes caen. Antes se
        // descartaban sin más y la casilla salía vacía, indistinguible de un mes
        // en el que el préstamo simplemente no tenía cuota.
        const sinUbicar = [];
        for (const c of cuotas) {
            if (!c.idVm) continue;
            if (!filas.has(c.idVm)) {
                const p = infoPrestamo.get(c.idVm);
                const cli = infoCliente.get(c.clientId);
                filas.set(c.idVm, {
                    idVm: c.idVm,
                    clientId: c.clientId,
                    socio: cli ? [cli.name, cli.surname1, cli.surname2].filter(Boolean).join(' ').trim() : '(sin socio)',
                    cedula: cli ? cli.cedula : null,
                    customerId: cli ? cli.customerId : null,
                    estatusSocio: cli ? cli.estatus : null,
                    valorPrestado: p ? parseFloat(p.valorPrestado) || 0 : 0,
                    cuotasPactadas: p ? parseInt(p.cuotas, 10) || 0 : 0,
                    interesMensual: p ? parseFloat(p.interesMensual) || 0 : 0,
                    estadoPrestamo: p ? p.estado : (c.estadoPrestamo || null),
                    meses: vacio(),
                    // Del crédito entero, no solo del año que se está mirando:
                    // es lo que permite leer una fila sin perder de vista el todo.
                    programadoTotal: 0, pagadoTotal: 0, cuotasTotal: 0, pagadasTotal: 0,
                    saldoVigente: 0, interesTotal: 0,
                });
            }
            const f = filas.get(c.idVm);
            const programado = parseFloat(c.valorCuotaVariable) || 0;
            const pagado = parseFloat(c.valorCuotaPago) || 0;
            const esPago = String(c.estado) === 'Pago';

            f.cuotasTotal += 1;
            f.programadoTotal += programado;
            f.interesTotal += parseFloat(c.valorInteresesAmortizados) || 0;
            if (esPago) { f.pagadoTotal += pagado; f.pagadasTotal += 1; }
            else f.saldoVigente += programado;

            const anio = anioDe(c);
            const mes = mesDe(c);
            // Lo ilegible se cuenta ANTES de filtrar por año. Una fila cuya
            // fecha no se puede leer no pertenece a ningún año, así que el
            // filtro la descartaba sin más: no aparecía en la rejilla y tampoco
            // en ninguna cuenta. Una casilla vacía por este motivo es
            // indistinguible de un mes en que el préstamo no tenía cuota, y esa
            // confusión es justo la que hay que evitar.
            const fechaIlegible = !Number.isFinite(anio) || !(mes >= 1 && mes <= 12);
            if (fechaIlegible) {
                sinUbicar.push({ idVm: c.idVm, socio: filas.get(c.idVm).socio, cuota: c.externalId, fecha: c.fechaPagoMax });
                continue;
            }
            if (aniosPedidos !== null && !aniosPedidos.has(anio)) continue;

            const celda = f.meses[mes - 1];
            celda.n += 1;
            celda.programado += programado;
            celda.pagado += pagado;
            if (esPago) celda.pagadas += 1;
            if (String(c.estado) === 'Mora') celda.mora += 1;
            if (c.esPrepago) celda.prepago += 1;
            if (esPago && pagado > programado + 1) celda.excedente += pagado - programado;
            // Se guarda la referencia de la cuota para poder abrir su detalle.
            if (!celda.cuota) celda.cuota = { id: c.id, externalId: c.externalId, itemQuantity: c.itemQuantity };
        }

        const salida = [...filas.values()].map((f) => ({
            ...f,
            meses: f.meses.map((c) => ({
                ...c,
                programado: parseFloat(c.programado.toFixed(2)),
                pagado: parseFloat(c.pagado.toFixed(2)),
                excedente: parseFloat(c.excedente.toFixed(2)),
            })),
            programadoAnio: parseFloat(f.meses.reduce((s2, c) => s2 + c.programado, 0).toFixed(2)),
            pagadoAnio: parseFloat(f.meses.reduce((s2, c) => s2 + c.pagado, 0).toFixed(2)),
            programadoTotal: parseFloat(f.programadoTotal.toFixed(2)),
            interesTotal: parseFloat(f.interesTotal.toFixed(2)),
            pagadoTotal: parseFloat(f.pagadoTotal.toFixed(2)),
            saldoVigente: parseFloat(f.saldoVigente.toFixed(2)),
        })).filter((f) => f.cuotasTotal > 0);

        const totalesMes = Array.from({ length: 12 }, (_, i) => ({
            mes: i + 1,
            programado: parseFloat(salida.reduce((s2, f) => s2 + f.meses[i].programado, 0).toFixed(2)),
            pagado: parseFloat(salida.reduce((s2, f) => s2 + f.meses[i].pagado, 0).toFixed(2)),
            cuotas: salida.reduce((s2, f) => s2 + f.meses[i].n, 0),
            pagadas: salida.reduce((s2, f) => s2 + f.meses[i].pagadas, 0),
        }));

        res.json({
            ok: true,
            anio: anioPedido,
            aniosSeleccionados: aniosPedidos ? [...aniosPedidos].sort((a, b) => a - b) : [],
            anios,
            // Hasta qué mes se puede exigir pago. Igual que en la matriz de
            // ahorros: una cuota que aún no ha vencido no está en descubierto.
            // Con varios años basta que uno ya haya terminado para exigir los doce meses; si todos son futuros, ninguno.
            mesLimite: (() => {
                if (aniosPedidos === null) return 12;
                const lista = [...aniosPedidos];
                if (lista.every((a) => a > anioActual)) return 0;
                if (lista.length === 1) return lista[0] === anioActual ? new Date().getMonth() + 1 : 12;
                return lista.some((a) => a < anioActual) ? 12 : new Date().getMonth() + 1;
            })(),
            data: salida,
            totalesMes,
            sinUbicar,
            totales: {
                programado: parseFloat(salida.reduce((s2, f) => s2 + f.programadoAnio, 0).toFixed(2)),
                pagado: parseFloat(salida.reduce((s2, f) => s2 + f.pagadoAnio, 0).toFixed(2)),
                carteraVigente: parseFloat(salida.reduce((s2, f) => s2 + f.saldoVigente, 0).toFixed(2)),
                prestados: parseFloat(salida.reduce((s2, f) => s2 + f.valorPrestado, 0).toFixed(2)),
                // El desglose que permite cuadrar la matriz: la suma de todas
                // las cuotas es el capital prestado más los intereses pactados.
                programadoTotal: parseFloat(salida.reduce((s2, f) => s2 + f.programadoTotal, 0).toFixed(2)),
                intereses: parseFloat(salida.reduce((s2, f) => s2 + f.interesTotal, 0).toFixed(2)),
                prestamos: salida.length,
                socios: new Set(salida.map((f) => f.clientId)).size,
            },
        });
    } catch (err) {
        console.error('Error al construir la matriz de cuotas:', err);
        res.status(500).json({ error: 'No se pudo construir la matriz de cuotas.' });
    }
};

router.get('/payments/matriz', (req, res) => matrizCuotas(req, res));

// ── Recargo por mora de las cuotas de préstamo ($1.500 por día) ──────────────
// La lista, con lo que cada socio todavía debe del recargo, y el registro de lo
// que paga después. El recargo se calcula solo cuando una cuota del cronograma
// pasa a pagada (PUT /payments/:id); aquí no se calcula nada nuevo.
router.get('/payments/recargos-mora', async (req, res) => {
    try {
        const RecargoMoraCuota = require('../models/RecargoMoraCuota');
        const where = {};
        if (req.query.clientId) where.clientId = parseInt(req.query.clientId, 10) || 0;
        const filas = await RecargoMoraCuota.findAll({ where, order: [['fechaPago', 'DESC'], ['id', 'DESC']] });
        const datos = filas.map((f) => {
            const valor = parseFloat(f.valor) || 0;
            const cobrado = parseFloat(f.valorCobrado) || 0;
            return { ...f.toJSON(), valor, valorCobrado: cobrado, pendiente: Math.max(0, valor - cobrado) };
        });
        res.json({
            recargos: datos,
            totales: {
                valor: datos.reduce((a, d) => a + d.valor, 0),
                cobrado: datos.reduce((a, d) => a + d.valorCobrado, 0),
                pendiente: datos.reduce((a, d) => a + d.pendiente, 0),
            },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/payments/recargos-mora/:id/cobro', async (req, res) => {
    try {
        const RecargoMoraCuota = require('../models/RecargoMoraCuota');
        const fila = await RecargoMoraCuota.findByPk(req.params.id);
        if (!fila) return res.status(404).json({ error: 'Recargo no encontrado' });
        const monto = Math.round(parseFloat(req.body && req.body.monto) || 0);
        const pendiente = Math.max(0, (parseFloat(fila.valor) || 0) - (parseFloat(fila.valorCobrado) || 0));
        if (monto <= 0) return res.status(400).json({ error: 'El valor pagado debe ser mayor a 0.' });
        if (monto > pendiente + 1) {
            return res.status(400).json({ error: `Este recargo solo tiene $${Math.round(pendiente).toLocaleString('es-CO')} pendientes.` });
        }
        await fila.update({ valorCobrado: (parseFloat(fila.valorCobrado) || 0) + Math.min(monto, pendiente) });
        res.json({ ...fila.toJSON(), pendiente: Math.max(0, (parseFloat(fila.valor) || 0) - (parseFloat(fila.valorCobrado) || 0)) });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});
router.get('/my/payments/matriz', verifyToken, requireFreshPassword, requireRole('user', 'admin'),
    (req, res) => matrizCuotas(req, res, req.user.id));

// ─────────────────────────────────────────────
// ABONOS EXTRAORDINARIOS A CAPITAL — revisión, aplicación y reversión
// ─────────────────────────────────────────────
//
// Que un socio pague por encima de su cuota queda registrado el día del pago,
// pero durante un tiempo el recálculo solo se disparaba si alguien volvía a
// guardar esa cuota desde la pantalla. Los pagos anteriores quedaron con su
// excedente sin aplicar: el socio había entregado capital y seguía pagando
// intereses sobre él. Estas rutas cierran ese hueco sobre la cartera existente.

/**
 * Qué pasaría al guardar este pago, sin guardarlo.
 *
 * El formulario lo pide mientras el administrador escribe el importe: así ve ANTES
 * de guardar si el pago cubre cuotas completas o es un abono, qué cuota baja y
 * cuánto, y —si el motor se va a negar— por qué. Lo calcula el mismo código que lo
 * aplicará, sobre las cuotas del préstamo con este pago anotado como lo deja el
 * formulario. No escribe nada.
 *
 * Con limitador: el formulario lo llama al teclear, y cada llamada lee las cuotas
 * del préstamo y simula tres veces.
 */
const previsualizarPagoLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas consultas seguidas. Espere unos minutos.' },
});
/**
 * Saldo a favor del socio: lo que pagó de más sobre toda su deuda y hay que devolverle (la cifra
 * es la que calculó el motor al aplicar el reajuste; ver services/saldoAFavor.js). Solo lectura.
 */
const saldoAFavorLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas consultas seguidas. Espere unos minutos.' },
});
router.get('/payments/saldo-a-favor', saldoAFavorLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        res.json(await require('../services/saldoAFavor').saldosAFavor());
    } catch (err) {
        console.error('Error al leer los saldos a favor:', err);
        res.status(500).json({ error: 'No se pudieron leer los saldos a favor.' });
    }
});

/** Marca como devuelto el saldo a favor vigente de un préstamo y lo abona al ahorro del socio (services/saldoAFavor.js). */
router.post('/payments/saldo-a-favor/devuelto', saldoAFavorLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const idVm = String((req.body && req.body.idVm) || '').trim();
        if (!idVm) return res.status(400).json({ error: 'Falta el préstamo.' });
        const registroId = req.body && req.body.registroId !== undefined ? req.body.registroId : null;
        const r = await require('../services/saldoAFavor').marcarDevuelto({ idVm, registroId, por: req.user.cedula || req.user.id });
        if (!r.ok) return res.status(409).json({ error: r.motivo });
        res.json(r);
    } catch (err) {
        console.error('Error al marcar el saldo como devuelto:', err);
        res.status(500).json({ error: 'No se pudo marcar el saldo como devuelto.' });
    }
});

/**
 * Anota a mano un saldo a favor que el motor no calculó (p. ej. un sobrepago en un préstamo ya
 * cerrado). Solo lo anota para la tarjeta: no cambia cuotas ni saldos, y no mueve dinero.
 */
router.post('/payments/saldo-a-favor/manual', saldoAFavorLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const { idVm, valor, motivo } = req.body || {};
        const r = await require('../services/saldoAFavor').registrarManual({ idVm, valor: parseFloat(valor), motivo, por: req.user.cedula || req.user.id });
        if (!r.ok) return res.status(400).json({ error: r.motivo });
        res.json(r);
    } catch (err) {
        console.error('Error al anotar el saldo a favor:', err);
        res.status(500).json({ error: 'No se pudo anotar el saldo a favor.' });
    }
});

router.post('/payments/previsualizar', previsualizarPagoLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const { idVm, cuotaId, valorCuotaPago, fechaPagoMax, politicaAbono } = req.body || {};
        const id = parseInt(cuotaId, 10);
        const pagado = parseFloat(valorCuotaPago);
        if (!idVm || !Number.isInteger(id) || !Number.isFinite(pagado) || pagado < 0) {
            return res.status(400).json({ error: 'Faltan el préstamo, la cuota o el valor pagado.' });
        }
        // El recargo por mora va primero, igual que al guardar (PUT /payments/:id):
        // la vista previa del abono se calcula con lo que queda para la cuota.
        const cuotaDb = await LoanPayment.findByPk(id, { attributes: ['fechaPagoMax', 'valorCuotaVariable', 'estado'] });
        const recargo = cuotaDb && cuotaDb.estado !== 'Pago'
            ? prepararRecargoDeCuota({ fechaPagoMax: cuotaDb.fechaPagoMax, fechaPago: fechaPagoMax, montoPagado: pagado, valorCuota: cuotaDb.valorCuotaVariable })
            : null;
        const abonoCapital = require('../services/abonoCapital');
        const r = await abonoCapital.previsualizarPago({
            idVm: String(idVm), cuotaId: id, valorCuotaPago: recargo ? recargo.pagoCuota : pagado,
            fechaPagoMax: /^\d{4}-\d{2}-\d{2}$/.test(String(fechaPagoMax || '')) ? fechaPagoMax : null,
            politica: politicaAbono,
        });
        if (!r.ok) return res.status(404).json({ error: r.motivo });
        res.json(recargo ? {
            ...r,
            recargoMora: {
                diasAtraso: recargo.diasAtraso, diasCobrados: recargo.diasCobrados,
                valor: recargo.valor, cobrado: recargo.valorCobrado, pendiente: recargo.pendiente,
            },
        } : r);
    } catch (err) {
        console.error('Error al previsualizar el pago:', err);
        res.status(500).json({ error: 'No se pudo calcular qué haría este pago.' });
    }
});

/** Qué abonos siguen sin aplicar. No escribe nada: es el previo de la aplicación. */
router.get('/payments/abonos', async (req, res) => {
    try {
        const abonoCapital = require('../services/abonoCapital');
        const anio = parseInt(req.query.anio, 10) || abonoCapital.anioBogota();
        const informe = await abonoCapital.barrer({ anio, aplicar: false });
        res.json({
            ok: true,
            anio,
            resumen: {
                prestamosConAbono: informe.pendientes.length,
                capitalPorAplicar: informe.pendientes.reduce((s, p) => s + (p.resumen.excedente || 0), 0),
                ahorroEnIntereses: informe.pendientes.reduce((s, p) => s + (p.resumen.ahorroInteres || 0), 0),
                interesPorReintegrar: informe.pendientes.reduce((s, p) => s + (p.resumen.interesReintegrado || 0), 0),
                alDia: informe.alDia,
                bloqueados: informe.bloqueados.length,
            },
            pendientes: informe.pendientes,
            bloqueados: informe.bloqueados,
            errores: informe.errores,
        });
    } catch (err) {
        console.error('Error al revisar abonos:', err);
        res.status(500).json({ error: 'No se pudo revisar los abonos pendientes.' });
    }
});

/** Aplica los abonos: todos los pendientes, o los de un préstamo concreto. */
router.post('/payments/abonos/aplicar', async (req, res) => {
    try {
        const abonoCapital = require('../services/abonoCapital');
        const { notifyAdmins, createNotification } = require('../services/NotificationService');
        const anio = parseInt(req.body.anio, 10) || abonoCapital.anioBogota();
        const quien = (req.user && req.user.cedula) || 'admin';

        if (req.body.idVm) {
            // Pedirlo para un préstamo concreto es una decisión explícita: puede
            // volver a aplicar un reajuste que antes se revirtió.
            const plan = await abonoCapital.planificarPrestamo({
                idVm: req.body.idVm, politica: req.body.politica, anio, respetarReversion: false,
                // «Abonar a capital de todos modos»: quien lo pide está diciendo que ese
                // pago SÍ fue un abono, aunque equivalga a cuotas completas.
                intencion: intencionDelPago(req.body),
            });
            if (!plan.aplicable) return res.status(400).json({ error: plan.motivo });
            const hecho = await abonoCapital.aplicarPlan(plan, { origen: 'manual', aplicadoPor: quien });
            await avisarAlSocio(createNotification, plan);
            return res.json({ ok: true, aplicados: [hecho] });
        }

        const informe = await abonoCapital.barrer({ anio, aplicar: true, origen: 'manual', aplicadoPor: quien });
        for (const plan of informe.aplicados) await avisarAlSocio(createNotification, plan);
        if (informe.aplicados.length > 0) {
            await notifyAdmins({
                type: 'abono_capital',
                title: 'Se aplicaron abonos a capital',
                message: `Se recalcularon ${informe.aplicados.length} préstamo(s) con pagos por encima de la cuota.`,
                link: '/admin/payments',
            });
        }
        res.json({ ok: true, ...informe });
    } catch (err) {
        console.error('Error al aplicar abonos:', err);
        res.status(500).json({ error: 'No se pudo aplicar los abonos.' });
    }
});

/**
 * Fija qué se hace con el excedente de un préstamo: bajar la cuota o acortar el
 * plazo. Queda guardado, así que el barrido automático lo respeta en los abonos
 * que vengan después en vez de volver al defecto del fondo.
 */
router.put('/payments/abonos/politica', async (req, res) => {
    try {
        const { idVm, politica } = req.body || {};
        if (!idVm) return res.status(400).json({ error: 'Falta el préstamo (idVm).' });
        const abonoCapital = require('../services/abonoCapital');
        const guardada = await abonoCapital.guardarPolitica(idVm, politica);
        if (!guardada) return res.status(400).json({ error: 'La política debe ser "reducir-cuota" o "reducir-plazo".' });
        // Se devuelve el plan recalculado para que la pantalla muestre en el acto
        // qué cambiaría con la política nueva, antes de confirmar nada.
        const plan = await abonoCapital.planificarPrestamo({ idVm, respetarReversion: false });
        res.json({ ok: true, idVm, politica: guardada, plan });
    } catch (err) {
        console.error('Error al fijar la política de abono:', err);
        res.status(500).json({ error: 'No se pudo guardar la política.' });
    }
});

/**
 * Reparte entre las cuotas siguientes un pago que cubría varias.
 *
 * Es lo contrario de aplicar el excedente a capital: aquí el socio no abonó
 * para deber menos, pagó por adelantado unas cuotas que ya existían y alguien
 * las anotó todas contra una sola. El GET muestra qué quedaría saldado sin
 * escribir nada; el POST lo confirma.
 */
router.get('/payments/abonos/reparto/:idVm', async (req, res) => {
    try {
        const abonoCapital = require('../services/abonoCapital');
        res.json({ ok: true, plan: await abonoCapital.planificarReparto({ idVm: req.params.idVm }) });
    } catch (err) {
        console.error('Error al planificar el reparto:', err);
        res.status(500).json({ error: 'No se pudo calcular el reparto.' });
    }
});

router.post('/payments/abonos/reparto', async (req, res) => {
    try {
        const abonoCapital = require('../services/abonoCapital');
        const { createNotification } = require('../services/NotificationService');
        const plan = await abonoCapital.planificarReparto({ idVm: req.body.idVm });
        if (!plan.aplicable) return res.status(400).json({ error: plan.motivo, requiereRevertir: plan.requiereRevertir, registroId: plan.registroId });

        // El reparto y, con lo que sobre, el abono a capital: es lo que quien pulsa
        // «Cubrir cuotas» espera. Dejar el resto «para el barrido de la noche» lo
        // dejaba con un excedente a la vista que nadie había mandado aplicar.
        const r = await abonoCapital.resolverPagoConExcedente({
            idVm: req.body.idVm, intencion: 'cubrir-cuotas', origen: 'manual', respetarReversion: false,
            aplicadoPor: (req.user && req.user.cedula) || 'admin',
        });
        const hecho = r.reparto;
        if (!hecho || !hecho.aplicado) return res.status(400).json({ error: 'No se pudo repartir el pago.' });

        if (plan.clientId) {
            const monto = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;
            const resto = r.abonoAplicado ? r.abonoAplicado.resumen.excedente : 0;
            await createNotification({
                clientId: plan.clientId,
                type: 'pago_adelantado',
                title: 'Se registraron tus cuotas pagadas por adelantado',
                message: `El pago que hiciste por encima de tu cuota cubre ${plan.resumen.cuotasSaldadas} cuota(s) más`
                    + `${plan.resumen.cancelaElCredito ? ' y tu crédito quedó cancelado' : ''}`
                    + `${resto > 0 ? `, y los ${monto(resto)} restantes abonan a capital` : ''}`
                    + `${plan.resumen.sobranteADevolver > 0 ? `. Sobran ${monto(plan.resumen.sobranteADevolver)} a tu favor: el fondo se comunicará contigo para devolvértelos` : ''}.`,
                link: '/dashboard/mis-creditos?tab=cuotas',
            }).catch((e) => console.warn('Aviso de reparto no enviado:', e.message));
        }
        res.json({
            ok: true, ...hecho,
            ...(r.abonoAplicado ? { abonoAplicado: { excedente: r.abonoAplicado.resumen.excedente, ahorroInteres: r.abonoAplicado.resumen.ahorroInteres } } : {}),
        });
    } catch (err) {
        console.error('Error al aplicar el reparto:', err);
        res.status(500).json({ error: 'No se pudo aplicar el reparto.' });
    }
});

/** Deshace un reajuste devolviendo cada cuota a como estaba antes. */
router.post('/payments/abonos/:id/revertir', async (req, res) => {
    try {
        const abonoCapital = require('../services/abonoCapital');
        const r = await abonoCapital.revertir(req.params.id, { revertidoPor: (req.user && req.user.cedula) || 'admin' });
        if (!r.ok) return res.status(400).json({ error: r.motivo });
        res.json({ ok: true, ...r });
    } catch (err) {
        console.error('Error al revertir un abono:', err);
        res.status(500).json({ error: 'No se pudo revertir el reajuste.' });
    }
});

/** Historial de reajustes aplicados, para auditoría. */
router.get('/payments/abonos/historial', async (req, res) => {
    try {
        const AbonoAplicado = require('../models/AbonoAplicado');
        const { cifrasDeRegistro } = require('../services/abonoCapital');
        const filas = await AbonoAplicado.findAll({ order: [['createdAt', 'DESC']], limit: 200 });
        // `excedente` es lo que aplicó ESE reajuste, que es lo que la lista
        // suma. Los registros antiguos guardaban el acumulado del crédito y el
        // total salía con el primer abono contado dos veces; el arranque los
        // corrige, y esto hace que la lista diga lo mismo aunque no haya corrido.
        const porPrestamo = new Map();
        for (const f of filas) porPrestamo.set(f.idVm, [...(porPrestamo.get(f.idVm) || []), f]);
        res.json({
            ok: true,
            data: filas.map((f) => {
                const cifras = cifrasDeRegistro(f, porPrestamo.get(f.idVm));
                return {
                    ...f.toJSON(),
                    excedente: cifras.propio,
                    excedenteAcumulado: cifras.acumulado,
                    resumen: JSON.parse(f.resumen || 'null'),
                    estadoAnterior: undefined,
                };
            }),
        });
    } catch (err) {
        console.error('Error al listar el historial de abonos:', err);
        res.status(500).json({ error: 'No se pudo leer el historial.' });
    }
});

/** Le cuenta al socio qué pasó con el dinero que pagó de más. */
async function avisarAlSocio(createNotification, plan) {
    if (!plan || !plan.clientId) return;
    try {
        const { mensajeParaElSocio } = require('../services/abonoCapital');
        await createNotification({
            clientId: plan.clientId,
            type: 'abono_capital',
            title: 'Se aplicó a capital lo que pagaste de más',
            // El mismo texto que usa el barrido automático: el socio no debe
            // recibir un mensaje distinto según por dónde entró el reajuste.
            message: mensajeParaElSocio(plan),
            link: '/dashboard/mis-creditos?tab=cuotas',
        });
    } catch (err) {
        // Que falle un aviso no debe deshacer un reajuste ya confirmado.
        console.warn('No se pudo notificar el abono al socio:', err.message);
    }
}

/** El reajuste por abono a capital que sigue en pie sobre esta cuota, si lo hay. */
async function reajusteVigenteDe(loanPaymentId) {
    const { Op } = require('sequelize');
    const AbonoAplicado = require('../models/AbonoAplicado');
    return AbonoAplicado.findOne({
        where: { loanPaymentId, revertidoEn: null, politica: { [Op.ne]: 'pago-adelantado' } },
        order: [['createdAt', 'DESC']],
    });
}

/**
 * Los reajustes que descansan sobre el pago de esta cuota, del más reciente al
 * más antiguo, y —si lo hay— el de OTRA cuota del mismo préstamo aplicado
 * después, que es el que impide deshacerlos.
 */
async function reajustesDeLaCuota(payment) {
    const { Op } = require('sequelize');
    const AbonoAplicado = require('../models/AbonoAplicado');
    const propios = await AbonoAplicado.findAll({
        where: { loanPaymentId: payment.id, revertidoEn: null, politica: { [Op.ne]: 'pago-adelantado' } },
        order: [['id', 'DESC']],
    });
    if (propios.length === 0) return { propios, ajeno: null };
    const ajeno = await AbonoAplicado.findOne({
        where: {
            idVm: propios[0].idVm,
            revertidoEn: null,
            id: { [Op.gt]: propios[propios.length - 1].id, [Op.notIn]: propios.map((r) => r.id) },
        },
        order: [['id', 'DESC']],
    });
    return { propios, ajeno };
}

router.put('/payments/:id', async (req, res) => {
    try {
        const payment = await LoanPayment.findByPk(req.params.id);
        if (!payment) return res.status(404).json({ error: 'Registro de pago no encontrado' });

        const estadoAnterior = payment.estado;

        // A08: whitelist; bloquea cambios a externalId.
        const updateData = pickFields(req.body, ALLOWED_LOAN_PAYMENT_FIELDS);

        // Una cuota cuyo excedente ya se aplicó a capital no puede dejar de
        // estar pagada ni bajar su importe así como así: el resto del
        // cronograma ya se rehízo contando con ese dinero. Desmarcarla dejaba
        // la cuota pendiente y las siguientes rebajadas — si luego se cobraba
        // por su valor normal, el fondo perdía el abono entero. Primero se
        // revierte el reajuste, que devuelve cada cuota a como estaba.
        //
        // Lo que NO hace falta es obligar a hacerlo en dos pantallas. Sin
        // `revertirAbono` el servidor se niega y dice por qué; con él, deshace
        // el reajuste y guarda el cambio en la misma operación. La bandera es
        // la confirmación de quien guarda: reescribir la deuda de un socio no
        // puede ser el efecto secundario callado de cambiar un desplegable.
        const dejaDeEstarPagada = estadoAnterior === 'Pago' && updateData.estado !== undefined && updateData.estado !== 'Pago';
        const bajaElPago = updateData.valorCuotaPago !== undefined
            && (parseFloat(updateData.valorCuotaPago) || 0) + 1 < (parseFloat(payment.valorCuotaPago) || 0);
        let aRevertir = [];
        let informesRetirados = [];
        if (dejaDeEstarPagada || bajaElPago) {
            const { propios, ajeno } = await reajustesDeLaCuota(payment);
            if (propios.length > 0 && ajeno) {
                // Los reajustes se deshacen en orden inverso, y el más reciente
                // es de otra cuota: deshacerlo aquí dejaría ESA cuota pagada
                // con su abono sin aplicar, sin que nadie lo haya pedido.
                const otra = ajeno.loanPaymentId
                    ? await LoanPayment.findByPk(ajeno.loanPaymentId, { attributes: ['externalId', 'itemQuantity'] })
                    : null;
                return res.status(409).json({
                    error: `El excedente de esta cuota ya se aplicó a capital (${payment.idVm}), y después se aplicó otro abono `
                        + `sobre el mismo préstamo${otra ? ` (cuota ${otra.externalId || otra.itemQuantity})` : ''}. `
                        + 'Los reajustes se deshacen del más reciente al más antiguo: revierte primero ese.',
                    registroId: ajeno.id,
                });
            }
            if (propios.length > 0 && req.body.revertirAbono !== true) {
                return res.status(409).json({
                    error: `El excedente de esta cuota ya se aplicó a capital (${payment.idVm}). `
                        + 'Revierte ese reajuste desde el historial de abonos antes de desmarcar el pago o bajar su valor.',
                    requiereRevertir: true,
                    registroId: propios[0].id,
                    excedenteCuota: Math.max(0, (parseFloat(payment.valorCuotaPago) || 0) - (parseFloat(payment.valorCuotaVariable) || 0)),
                });
            }
            aRevertir = propios;
        }

        // Recargo por mora: solo cuando la cuota PASA a pagada. El vencimiento se
        // lee de la base ANTES de guardar: el formulario de edición abre con la
        // fecha de hoy en fechaPagoMax (la fecha en que se registra el pago) y al
        // guardar la escribe encima del vencimiento.
        const pasaAPagada = estadoAnterior !== 'Pago' && updateData.estado === 'Pago';
        const recargo = pasaAPagada
            ? prepararRecargoDeCuota({
                fechaPagoMax: payment.fechaPagoMax,
                fechaPago: updateData.fechaPagoMax,
                montoPagado: updateData.valorCuotaPago !== undefined ? updateData.valorCuotaPago : payment.valorCuotaPago,
                valorCuota: updateData.valorCuotaVariable !== undefined ? updateData.valorCuotaVariable : payment.valorCuotaVariable,
            })
            : null;
        if (recargo && recargo.valorCobrado > 0) {
            updateData.valorCuotaPago = recargo.pagoCuota;
            // El formulario calculó el saldo final restando TODO lo pagado; el
            // recargo no amortiza capital, así que se calcula de nuevo sin él.
            if (updateData.saldoFinal !== undefined) {
                const base = (parseFloat(updateData.saldoInicial !== undefined ? updateData.saldoInicial : payment.saldoInicial) || 0)
                    + (parseFloat(updateData.valorInteresesAmortizados !== undefined ? updateData.valorInteresesAmortizados : payment.valorInteresesAmortizados) || 0);
                const sf = base - recargo.pagoCuota;
                updateData.saldoFinal = sf > 0 ? sf.toFixed(0) : '0';
            }
        }

        // Igual que en POST /payments: estadoPrestamo se deriva del préstamo real,
        // nunca del valor que traiga el formulario.
        const idVmRef = updateData.idVm || payment.idVm;
        if (idVmRef) {
            const prestamoRef = await DisbursedLoan.findOne({ where: { idVm: idVmRef }, attributes: ['estado'] });
            if (prestamoRef) updateData.estadoPrestamo = (prestamoRef.estado || '').trim();
        }

        if (aRevertir.length > 0) {
            const abonoCapital = require('../services/abonoCapital');
            const comoEstaba = payment.toJSON();
            const t = await require('../config/database').transaction({ type: 'IMMEDIATE' });
            try {
                for (const reajuste of aRevertir) {
                    const r = await abonoCapital.revertir(reajuste.id, {
                        revertidoPor: (req.user && req.user.cedula) || 'admin', transaction: t,
                    });
                    if (!r.ok) throw new Error(`No se pudo revertir el abono a capital: ${r.motivo}`);
                }
                // El formulario se abrió ANTES de revertir, así que trae las
                // cifras del cronograma reajustado. Lo que el administrador no
                // tocó se queda como lo dejó la reversión; solo se escribe lo
                // que cambió de verdad. Sin esto, guardar devolvía a la cuota
                // el saldo rebajado y la nota del abono que se acababa de quitar.
                for (const col of abonoCapital.COLUMNAS) {
                    if (updateData[col] === undefined) continue;
                    if (Math.abs((parseFloat(updateData[col]) || 0) - (parseFloat(comoEstaba[col]) || 0)) <= 1) delete updateData[col];
                }
                if (updateData.observaciones !== undefined) {
                    updateData.observaciones = abonoCapital.sinNotaDeAbono(updateData.observaciones);
                }
                await payment.reload({ transaction: t });
                await payment.update(updateData, { transaction: t });
                await t.commit();
            } catch (e) {
                await t.rollback();
                throw e;
            }
            // El informe que explicaba ese abono se retira YA, antes de mirar si
            // el abono se vuelve a aplicar: el nuevo informe sale con el mismo
            // nombre el mismo día, y retirarlo después se llevaría el nuevo.
            // El aviso al socio espera a saber cómo termina este guardado.
            for (const reajuste of aRevertir) {
                const d = await abonoCapital.despuesDeRevertir(reajuste.id, { notificar: false });
                informesRetirados = informesRetirados.concat(d.informesRetirados);
            }
        } else {
            await payment.update(updateData);
        }
        // Una cuota que deja de estar pagada ya no debe recargo; si se vuelve a
        // pagar, se calcula de nuevo con la fecha de ese pago.
        let recargoMora = null;
        if (dejaDeEstarPagada) await borrarRecargoDeCuota(payment.id);
        else if (recargo) recargoMora = await guardarRecargoDeCuota(payment, recargo, req.user && req.user.cedula);

        // (La revisión global de préstamos pagados va DESPUÉS del abono, más abajo: si
        // corría antes, sin esperar, podía cerrar el préstamo por su cuenta justo
        // cuando el reajuste dejaba sus cuotas pagadas, y el reajuste ya no sabía
        // que fue él quien lo cerró —con lo que revertirlo no lo reabría—.)

        // ── Abono extraordinario a capital ────────────────────────────
        // Si el socio pagó por encima de su cuota, el excedente no es un dinero
        // suelto: es capital que amortiza por adelantado y que debe rebajar los
        // intereses que aún no se han causado. Antes se guardaba en
        // `valorCuotaPago` y ahí moría — el saldo no bajaba, las cuotas
        // siguientes no cambiaban y el socio seguía pagando el mismo interés.
        let abono = null;
        if (payment.estado === 'Pago' && payment.idVm) {
            // Una reversión anterior frena al barrido nocturno, que no puede
            // deshacerle la decisión al administrador cada noche. No frena a
            // quien registra AHORA un pago por encima de esta cuota: ni cuando
            // la reversión la provocó este mismo guardado (bajar el valor de
            // un pago abonado), ni cuando la cuota vuelve a quedar pagada
            // después de haberla desmarcado para corregirla.
            const conExcedente = (parseFloat(payment.valorCuotaPago) || 0) - (parseFloat(payment.valorCuotaVariable) || 0) > 1;
            const pedidoExpreso = conExcedente && (aRevertir.length > 0 || estadoAnterior !== 'Pago');
            abono = await aplicarAbonoExtraordinario(payment, req.body.politicaAbono, {
                origen: 'edicion', aplicadoPor: req.user && req.user.cedula,
                intencion: intencionDelPago(req.body),
                ...(pedidoExpreso ? { respetarReversion: false } : {}),
            });
        }

        // La última cuota pagada cierra el préstamo AQUÍ, y no «en algún momento»:
        // la revisión de arriba corre sin esperar y antes del abono, y la pantalla
        // recarga justo después de guardar, así que podía leer el préstamo todavía
        // vigente aunque ya no debiera nada.
        if (payment.estado === 'Pago' && payment.idVm) {
            await require('../services/revisionBase').cerrarPrestamoSiPagado(payment.idVm).catch(() => { });
        }
        validateAndFixLoanStatuses().catch(() => { });

        // Al socio se le avisó que sus cuotas bajaban; si este guardado las
        // devuelve a como estaban, tiene que saberlo por el fondo y no al ver
        // una cuota más alta de la anunciada. Un solo aviso, que cuenta cómo
        // quedó: revertido sin más, o corregido y vuelto a aplicar.
        if (aRevertir.length > 0) {
            const abonoCapital = require('../services/abonoCapital');
            if (abono && abono.aplicado) {
                if (payment.clientId) {
                    const { createNotification } = require('../services/NotificationService');
                    const monto = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;
                    await createNotification({
                        clientId: payment.clientId,
                        type: 'abono_capital',
                        title: 'Se corrigió tu abono a capital',
                        message: `Se corrigió el pago de tu cuota${payment.externalId ? ` ${payment.externalId}` : ''} del crédito ${payment.idVm}. `
                            + `Con el valor corregido, lo que pagaste de más en esa cuota son ${monto(abono.excedente)}: `
                            + `abonaron a capital y te ahorran ${monto(abono.ahorroInteres)} en intereses.`
                            + (informesRetirados.length > 0 ? ' El informe anterior ya no está vigente.' : ''),
                        link: '/dashboard/mis-creditos?tab=cuotas',
                    });
                }
            } else {
                // El más reciente de los revertidos lleva el acumulado de todos.
                await abonoCapital.avisarReversion(aRevertir[0].id, {
                    informeRetirado: informesRetirados.length > 0, pagoIntacto: !bajaElPago,
                });
            }
        }

        // Notifica al socio solo cuando la cuota PASA a 'Pago' (no en cualquier otra
        // edición del registro, como corregir una fecha o un monto).
        if (estadoAnterior !== 'Pago' && payment.estado === 'Pago' && payment.clientId) {
            const { createNotification } = require('../services/NotificationService');
            const pesos = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;
            const notaRecargo = recargoMora
                ? ` Pagaste ${recargoMora.diasAtraso} día(s) después de la fecha máxima, con un recargo por mora de ${pesos(recargoMora.valor)}`
                    + (recargoMora.pendiente > 0 ? `: quedan ${pesos(recargoMora.pendiente)} por pagar.` : ', ya pagado.')
                : '';
            await createNotification({
                clientId: payment.clientId,
                type: 'payment_registered',
                title: 'Se registró el pago de tu cuota',
                message: (abono && abono.pagoAdelantado
                    // Pagó cuotas completas: no es un abono, y decirle que «abonó a capital»
                    // sería contarle otra cosa de la que hizo.
                    ? `Tu cuota ${payment.externalId || ''} quedó pagada y tu pago alcanzó para ${abono.pagoAdelantado.cuotasSaldadas} cuota(s) más`
                        + `${abono.pagoAdelantado.cancelaElCredito ? ': tu crédito quedó cancelado' : ''}`
                        + `${abono.aplicado ? `. Los $${Math.round(abono.excedente).toLocaleString('es-CO')} restantes abonaron a capital` : ''}.`
                    : abono && abono.aplicado
                    ? `Tu cuota ${payment.externalId || ''} quedó pagada. Los $${Math.round(abono.excedente).toLocaleString('es-CO')} que pagaste de más abonaron a capital y te ahorran $${Math.round(abono.ahorroInteres).toLocaleString('es-CO')} en intereses.`.trim()
                    : `Tu cuota ${payment.externalId || ''} de $${Math.round(Number(payment.valorCuotaPago || payment.valorCuotaVariable || 0)).toLocaleString('es-CO')} quedó registrada como pagada.`.trim())
                    + notaRecargo,
                link: '/dashboard/mis-creditos?tab=cuotas'
            });
        }

        // El resumen del abono viaja aparte del registro para que la pantalla
        // pueda explicar qué se recalculó — o por qué no se recalculó nada.
        res.json({
            ...payment.toJSON(),
            ...(abono ? { abonoExtraordinario: abono } : {}),
            ...(recargoMora ? { recargoMora } : {}),
            ...(aRevertir.length > 0
                ? { abonoRevertido: { idVm: payment.idVm, reajustes: aRevertir.length, informesRetirados } }
                : {}),
        });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/payments/:id', async (req, res) => {
    try {
        const payment = await LoanPayment.findByPk(req.params.id);
        if (!payment) return res.status(404).json({ error: 'Registro de pago no encontrado' });

        // Misma razón que al desmarcarla: el cronograma ya cuenta con su abono.
        const reajuste = await reajusteVigenteDe(payment.id);
        if (reajuste) {
            return res.status(409).json({
                error: `El excedente de esta cuota ya se aplicó a capital (${payment.idVm}). `
                    + 'Revierte ese reajuste desde el historial de abonos antes de eliminarla.',
                requiereRevertir: true,
                registroId: reajuste.id,
            });
        }

        // Eliminar soporte asociado si existe para evitar error de llave foránea
        await Soporte.destroy({ where: { paymentId: payment.id } });
        await borrarRecargoDeCuota(payment.id);

        await payment.destroy();
        res.json({ message: 'Registro eliminado con éxito' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// On-demand loan status validation endpoint
router.post('/validate-loan-statuses', async (req, res) => {
    try {
        const fixed = await validateAndFixLoanStatuses();
        res.json({ message: `Validación completa. ${fixed} préstamo(s) marcado(s) como Cancelado.`, fixed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Soportes para Estado de Préstamos ---

// 1. Subir/Reemplazar soporte (para pagos)
router.post('/payments/:id/soporte', upload.single('soporte'), verifyFileMagicBytes, async (req, res) => {
    try {
        const paymentId = req.params.id;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'No se envió ningún archivo' });
        }

        const payment = await LoanPayment.findByPk(paymentId);
        if (!payment) {
            return res.status(404).json({ error: 'Pago no encontrado' });
        }

        // Buscar si ya existe un soporte para este pago
        let soporte = await Soporte.findOne({ where: { paymentId } });

        if (soporte) {
            // Actualizar existente
            soporte.originalName = file.originalname;
            soporte.mimeType = file.mimetype;
            soporte.data = file.buffer;
            soporte.uploadedAt = new Date();
            await soporte.save();
        } else {
            // Crear nuevo
            soporte = await Soporte.create({
                paymentId,
                originalName: file.originalname,
                mimeType: file.mimetype,
                data: file.buffer
            });
        }

        res.json({ ok: true, message: 'Soporte subido exitosamente', soporteId: soporte.id });
    } catch (err) {
        console.error('Error al subir soporte de pago:', err);
        res.status(500).json({ error: err.message });
    }
});

// 2. Información del soporte (para pagos)
router.get('/payments/:id/soporte/info', async (req, res) => {
    try {
        const paymentId = req.params.id;
        const soporte = await Soporte.findOne({
            where: { paymentId },
            attributes: ['id', 'originalName', 'mimeType', 'uploadedAt'] // Excluimos 'data' para no saturar
        });

        if (!soporte) {
            return res.json({ exists: false });
        }

        res.json({
            exists: true,
            id: soporte.id,
            name: soporte.originalName,
            type: soporte.mimeType,
            date: soporte.uploadedAt
        });
    } catch (err) {
        console.error('Error al obtener info del soporte de pago:', err);
        res.status(500).json({ error: err.message });
    }
});

// 3. Descargar el soporte (para pagos)
router.get('/payments/:id/soporte', async (req, res) => {
    try {
        const paymentId = req.params.id;
        const soporte = await Soporte.findOne({ where: { paymentId } });

        if (!soporte) {
            return res.status(404).json({ error: 'Soporte no encontrado para este pago' });
        }

        res.set('Content-Type', soporte.mimeType);
        res.set('Content-Disposition', `attachment; filename="${sanitizeFilename(soporte.originalName)}"`);
        res.send(soporte.data);
    } catch (err) {
        console.error('Error al descargar soporte de pago:', err);
        res.status(500).json({ error: err.message });
    }
});

// 4. Eliminar el soporte (para pagos)
router.delete('/payments/:id/soporte', async (req, res) => {
    try {
        const paymentId = req.params.id;
        const deleted = await Soporte.destroy({ where: { paymentId } });

        if (deleted === 0) {
            return res.status(404).json({ error: 'Soporte no encontrado' });
        }

        res.json({ ok: true, message: 'Soporte eliminado correctamente' });
    } catch (err) {
        console.error('Error al eliminar soporte de pago:', err);
        res.status(500).json({ error: err.message });
    }
});
// GET /dashboard-stats
// Calcula métricas reales para el panel principal:
//   - carteraActiva: suma de valorPrestado de préstamos con estado='Vigente'
//   - carteraMora:   penalización acumulada de socios activos sin ahorro mensual
//
// Lógica de mora:
//   - Socios con estatus='Activo'
//   - Para cada mes desde enero del año actual hasta el mes actual:
//       · Si el socio NO tiene ahorro registrado en ese mes/año
//         se calcula: días desde el día 11 de ese mes hasta HOY * $1.000
//         (solo si hoy ya pasó el día 11 de ese mes)
// ── Diagnóstico: registros fechados un día por delante (bug de UTC) ──────────
//
// Hasta el arreglo de fechas, los formularios proponían "hoy" con
// toISOString(), que devuelve la fecha en UTC. Colombia va cinco horas por
// detrás, así que entre las 7:00 p.m. y la medianoche hora local el UTC ya era
// el día siguiente y lo registrado en esa franja quedó fechado mañana.
//
// Un registro se marca como afectado cuando se cumplen DOS cosas:
//   1. createdAt (que Sequelize guarda en UTC) cae entre las 00:00 y las 05:00
//      UTC — o sea, entre las 7 p.m. y la medianoche en Colombia del día antes.
//   2. Y su fecha de negocio coincide EXACTAMENTE con la fecha UTC de createdAt.
//
// La segunda condición es la que evita falsos positivos: si el admin escribió
// la fecha a mano, no coincide con el valor por defecto y no se cuenta. Solo
// salen los que aceptaron el default equivocado.
//
// Es de SOLO LECTURA. Corregir fechas de movimientos ya contabilizados es una
// decisión del comité, no algo que deba pasar de rebote por abrir un informe.
router.get('/diagnostico/fechas-utc', async (req, res) => {
    try {
        const sequelize = require('../config/database');

        // Solo columnas que salían de un <input type="date"> del formulario.
        // Se excluyen las calculadas por el sistema (vencimientos derivados del
        // cronograma), que nunca tomaron ese valor por defecto.
        const OBJETIVOS = [
            { tabla: 'Savings', etiqueta: 'Ahorros', columnas: ['date'] },
            { tabla: 'Loans', etiqueta: 'Solicitudes de préstamo', columnas: ['date'] },
            { tabla: 'DisbursedLoans', etiqueta: 'Préstamos desembolsados', columnas: ['fecha_prestamo', 'fecha_desembolso'] },
            { tabla: 'Clients', etiqueta: 'Socios', columnas: ['fechaIngreso', 'fechaBaja'] },
        ];

        const tablas = (await sequelize.query(
            "SELECT name FROM sqlite_master WHERE type='table'", { type: sequelize.QueryTypes.SELECT }
        )).map(r => r.name);

        const resultado = [];
        let totalAfectados = 0;
        let totalCambianMes = 0;

        for (const obj of OBJETIVOS) {
            if (!tablas.includes(obj.tabla)) continue;
            const cols = (await sequelize.query(`PRAGMA table_info("${obj.tabla}")`, { type: sequelize.QueryTypes.SELECT })).map(c => c.name);
            if (!cols.includes('createdAt')) continue;

            for (const col of obj.columnas) {
                if (!cols.includes(col)) continue;

                const filas = await sequelize.query(
                    `SELECT id,
                            "${col}" AS fechaGuardada,
                            date(createdAt, '-1 day') AS fechaCorrecta,
                            createdAt AS creadoUtc
                       FROM "${obj.tabla}"
                      WHERE createdAt IS NOT NULL AND "${col}" IS NOT NULL
                        AND time(createdAt) >= '00:00:00' AND time(createdAt) < '05:00:00'
                        AND date("${col}") = date(createdAt)
                      ORDER BY createdAt DESC`,
                    { type: sequelize.QueryTypes.SELECT }
                );

                const [{ n: total }] = await sequelize.query(
                    `SELECT COUNT(*) AS n FROM "${obj.tabla}" WHERE "${col}" IS NOT NULL`,
                    { type: sequelize.QueryTypes.SELECT }
                );

                // Los que además cambian de MES son los que pueden mover cuentas
                // de un período a otro: un ahorro del 31 contabilizado en el mes
                // siguiente deja de contar para el mes que le tocaba.
                const cambianMes = filas.filter(f =>
                    String(f.fechaGuardada).slice(0, 7) !== String(f.fechaCorrecta).slice(0, 7));

                totalAfectados += filas.length;
                totalCambianMes += cambianMes.length;

                resultado.push({
                    tabla: obj.tabla,
                    etiqueta: obj.etiqueta,
                    columna: col,
                    total,
                    afectados: filas.length,
                    cambianDeMes: cambianMes.length,
                    ejemplos: filas.slice(0, 20),
                });
            }
        }

        res.json({ totalAfectados, totalCambianMes, detalle: resultado, soloLectura: true });
    } catch (err) {
        console.error('Error en diagnóstico de fechas UTC:', err);
        res.status(500).json({ error: 'No se pudo ejecutar el diagnóstico.' });
    }
});

// ── Años del fondo ────────────────────────────────────────────────────────────
// Los años que existen (primer movimiento → última cuota programada) y el período por defecto del Panel Principal
// (año en curso → último año con una cuota sin pagar). Las reglas viven en services/aniosFondo.js.
async function leerAniosFondo() {
    const sequelize = require('../config/database');
    const { aniosDelFondo } = require('../services/aniosFondo');
    const SELECT = sequelize.QueryTypes.SELECT;
    // Los nombres de tabla y columna salen de los modelos (las columnas tienen nombre propio en la base:
    // `fechaPagoMax` es `fecha_pago_max`, `anioDesembolso` es `anio_desembolso`), nunca escritos a mano.
    const tabla = (M) => sequelize.getQueryInterface().quoteIdentifier(M.getTableName());
    const campo = (M, a) => sequelize.getQueryInterface().quoteIdentifier(M.rawAttributes[a].field || a);
    const fecha = campo(LoanPayment, 'fechaPagoMax');
    const estado = campo(LoanPayment, 'estado');
    const lista = async (sql) => (await sequelize.query(sql, { type: SELECT })).map((r) => Number(r.a)).filter(Number.isFinite);
    const [cuotas, desembolsos, ahorros, pendiente] = await Promise.all([
        lista(`SELECT DISTINCT CAST(substr(${fecha}, 1, 4) AS INTEGER) AS a FROM ${tabla(LoanPayment)} WHERE ${fecha} IS NOT NULL`),
        lista(`SELECT DISTINCT ${campo(DisbursedLoan, 'anioDesembolso')} AS a FROM ${tabla(DisbursedLoan)} WHERE ${campo(DisbursedLoan, 'anioDesembolso')} IS NOT NULL`),
        lista(`SELECT DISTINCT ${campo(Saving, 'year')} AS a FROM ${tabla(Saving)} WHERE ${campo(Saving, 'year')} IS NOT NULL`),
        lista(`SELECT MAX(CAST(substr(${fecha}, 1, 4) AS INTEGER)) AS a FROM ${tabla(LoanPayment)}
                WHERE ${fecha} IS NOT NULL AND (${estado} IS NULL OR ${estado} <> 'Pago')`),
    ]);
    return aniosDelFondo({
        aniosConDatos: [...cuotas, ...desembolsos, ...ahorros],
        ultimoAnioPendiente: pendiente[0] ?? null,
        anioActual: Number(hoyISOFondo().slice(0, 4)),
    });
}

router.get('/anios-fondo', async (req, res) => {
    try {
        res.json(await leerAniosFondo());
    } catch (err) {
        console.error('anios-fondo error:', err);
        res.status(500).json({ error: 'No se pudieron leer los años del fondo.' });
    }
});

/**
 * «Resumen de Socios» (Vladi, 15 dic 2026): lo que el administrador necesita para supervisar a TODOS los socios en
 * una pantalla: sus ahorros, sus préstamos y las cuotas de esos préstamos, con los años futuros incluidos. Las
 * cuentas las hace el cliente con las mismas reglas que el socio ve en su panel (client/src/utils/resumenSocios.js).
 *
 * Solo administradores, dos veces: la ruta no está en ninguna tabla de acceso (cae en el requireRole('admin') por
 * defecto) y además lo pide en su propia línea (tests/resumenSocios.test.js lo comprueba). Sin el tope de 3000 filas
 * de /payments/list: con cuotas hasta 2028 ese tope podía dejar fuera las últimas, justo las de los años futuros.
 * Solo los campos que hacen falta; nada de contraseñas, correos ni soportes. La fecha de cada cuota sale corregida de
 * día/mes invertidos (importación histórica), igual que en /my/payments.
 */
const supervisionSociosLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas consultas seguidas. Espere unos minutos.' },
});
router.get('/socios/supervision', supervisionSociosLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const aISO = (d) => (d instanceof Date && !Number.isNaN(d.getTime())
            ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
            : null);
        const [socios, ahorrosFondo, prestamos, cuotas] = await Promise.all([
            Client.findAll({
                attributes: ['id', 'customerId', 'cedula', 'name', 'surname1', 'surname2', 'estatus', 'fechaIngreso', 'fechaBaja'],
                raw: true,
            }),
            Saving.findAll({
                attributes: ['id', 'clientId', 'amount', 'valorAhorrado', 'valorAPenalizar', 'penalizacion', 'diasPenalizacion',
                    'status', 'type', 'mesAbonado', 'anioAbonado', 'year', 'month', 'monthInt', 'date'],
                raw: true,
            }),
            DisbursedLoan.findAll({
                attributes: ['id', 'clientId', 'idVm', 'estado', 'valorPrestado', 'monto', 'fechaPrestamo', 'interesMensual', 'cuotas'],
                raw: true,
            }),
            LoanPayment.findAll({
                attributes: ['id', 'clientId', 'idVm', 'estado', 'esPrepago', 'itemQuantity', 'saldoInicial', 'valorInteresesAmortizados',
                    'valorCuotaVariable', 'valorCuotaPago', 'fechaPagoMax', 'mesPago'],
                raw: true,
            }),
        ]);
        res.json({
            hoy: hoyISOFondo(),
            socios,
            ahorros: ahorrosFondo,
            prestamos,
            cuotas: cuotas.map((c) => ({ ...c, fechaPagoMax: aISO(safeParseDateAdmin(c.fechaPagoMax, c.mesPago)) || c.fechaPagoMax })),
        });
    } catch (err) {
        console.error('socios/supervision error:', err);
        res.status(500).json({ error: 'No se pudo armar el resumen de socios.' });
    }
});

// ── Detalle por socio de las tarjetas del Panel Principal ───────────────────────────────────────────────────────
// Vladi (31 dic 2026): al abrir una tarjeta, una ventana con lo que aporta cada socio y la suma total. Usa los MISMOS
// filtros y definiciones que /dashboard-stats (estatus, años, deduplicado de cuotas pagadas…) y el total se redondea
// una sola vez, así que cuadra con la tarjeta al peso. Lleva nombres y cédulas: solo admin (no está en ninguna
// tabla de acceso, así que cae en la puerta «solo admin» por defecto).
const detalleTarjetasLimiter = rateLimit({
    windowMs: 5 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas consultas seguidas. Espera unos minutos.' },
});
router.get('/dashboard-stats/detalle-socios', detalleTarjetasLimiter, async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const { armarDetalle, nombreDe } = require('../services/detalleTarjetas');
        const { leerAnios, condicionAnios } = require('../services/aniosFondo');
        const tarjeta = String(req.query.tarjeta || '');
        const { leerEstatus, condicionEstatus } = require('../services/filtroEstatus');
        const estatusPedidos = leerEstatus(req.query.status);
        const years = req.query.years;
        const hoy = ahoraFondo();
        const anioActual = hoy.getFullYear();
        const aniosFondo = years ? null : await leerAniosFondo();
        const parsedYears = leerAnios(years, aniosFondo ? aniosFondo.porDefecto : [anioActual, anioActual + 1]);
        const enAnios = condicionAnios(Op, parsedYears);

        const clientWhere = {};
        if (estatusPedidos.length) clientWhere.estatus = condicionEstatus(Op, estatusPedidos);
        const hayFiltro = Object.keys(clientWhere).length > 0;
        const attrsCliente = ['id', 'name', 'surname1', 'surname2', 'cedula', 'estatus'];
        const conCliente = { model: Client, where: hayFiltro ? clientWhere : undefined, required: hayFiltro, attributes: attrsCliente };
        const efectivo = hayFiltro ? clientWhere : { estatus: { [Op.like]: '%Activo%' } };
        const clienteEfectivo = { model: Client, where: efectivo, required: true, attributes: attrsCliente };
        const activo = { model: Client, where: { estatus: 'Activo' }, required: true, attributes: attrsCliente };
        const pagos = (rows, f) => rows.map((p) => ({ clientId: p.clientId, Client: p.Client, valor: f(p) }));
        const num = (v) => parseFloat(v || 0);
        // Lo repartido (distribución, penalización descontada, aporte anual) vive dentro de estas dos tarjetas pero ya cuenta
        // como ganancia: la ventana lo deja fuera, igual que la cifra de la tarjeta (`ahorrosMensualesSinUtilidades` /
        // `aportesSinUtilidades`), para que el total de la ventana siga siendo el de la tarjeta.
        const { tipoDeReparto, anioDeReparto } = require('../services/repartosRegistrados');
        const anioReparto = anioFondo(); // el mismo año que /dashboard-stats: solo el reparto del año en curso se resta
        const sinReparto = (rows, tarjetaDe) => rows.filter((m) => {
            const t = anioDeReparto(m) === anioReparto ? tipoDeReparto(m) : null;
            return tarjetaDe === 'aportes' ? t !== 'aporteAnual' : (t !== 'utilidad' && t !== 'penalizacion');
        });

        // Segundo nivel (Vladi, 31 dic 2026): Enter sobre un socio de «Ahorros Mensuales» / «Base Patrimonial» abre los
        // movimientos que forman su cifra. Mismas filas y mismo `amount` bruto que la tarjeta, así que la suma de la
        // ventana del socio es el valor de su fila en la ventana de arriba.
        const clientIdDetalle = req.query.clientId != null && req.query.clientId !== '' ? parseInt(req.query.clientId, 10) : null;
        if (clientIdDetalle != null) {
            if (!Number.isInteger(clientIdDetalle) || clientIdDetalle <= 0) return res.status(400).json({ ok: false, error: 'Socio no válido.' });
            if (tarjeta !== 'ahorros' && tarjeta !== 'aportes') return res.status(400).json({ ok: false, error: 'Esa tarjeta no tiene detalle de movimientos.' });
            const filtroTipo = tarjeta === 'aportes' ? 'Aporte Inicial' : NO_ES_APORTE_INICIAL();
            const movsTodos = await Saving.findAll({
                where: { type: filtroTipo, clientId: clientIdDetalle },
                attributes: ['id', 'externalId', 'date', 'mesAbonado', 'anioAbonado', 'year', 'status', 'origen', 'amount', 'valorAhorrado', 'banco', 'numeroTransaccion'],
                include: [clienteEfectivo],
                order: [['date', 'DESC'], ['id', 'DESC']],
            });
            const movs = sinReparto(movsTodos, tarjeta);
            if (!movs.length) {
                const existe = await Client.findByPk(clientIdDetalle, { attributes: attrsCliente });
                if (!existe) return res.status(404).json({ ok: false, error: 'Socio no encontrado.' });
                return res.json({ ok: true, tarjeta, clientId: clientIdDetalle, nombre: nombreDe(existe), cedula: existe.cedula || '', movimientos: [], total: 0, cantidad: 0 });
            }
            const movimientos = movs.map((m) => ({
                id: m.id, idVm: m.externalId || '', fecha: m.date, mes: m.mesAbonado || null, anio: m.anioAbonado || null,
                estado: m.status || '', valor: Math.round(num(m.amount)), banco: m.banco || '', transaccion: m.numeroTransaccion || '',
            }));
            const total = Math.round(movs.reduce((t, m) => t + num(m.amount), 0));
            return res.json({ ok: true, tarjeta, clientId: clientIdDetalle, nombre: nombreDe(movs[0].Client), cedula: movs[0].Client?.cedula || '', movimientos, total, cantidad: movimientos.length });
        }

        let r;
        switch (tarjeta) {
            case 'socios': {
                const cs = await Client.findAll({ where: hayFiltro ? clientWhere : undefined, attributes: attrsCliente });
                const socios = cs.map((c) => ({ clientId: c.id, nombre: nombreDe(c), cedula: c.cedula || '', estatus: c.estatus || '', valor: 1, n: 1 }))
                    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
                r = { tipo: 'cantidad', socios, total: socios.length, cantidad: socios.length };
                break;
            }
            case 'ahorros': {
                const rows = sinReparto(await Saving.findAll({ where: { type: NO_ES_APORTE_INICIAL() }, attributes: ['clientId', 'amount', 'status', 'origen', 'numeroTransaccion', 'anioAbonado', 'year', 'date'], include: [clienteEfectivo] }), 'ahorros');
                r = armarDetalle(pagos(rows, (x) => num(x.amount)));
                break;
            }
            case 'aportes': {
                const rows = sinReparto(await Saving.findAll({ where: { type: 'Aporte Inicial' }, attributes: ['clientId', 'amount', 'status', 'origen', 'numeroTransaccion', 'anioAbonado', 'year', 'date'], include: [clienteEfectivo] }), 'aportes');
                r = armarDetalle(pagos(rows, (x) => num(x.amount)));
                break;
            }
            case 'alDia': {
                const mes = hoy.getMonth() + 1;
                const abonos = await Saving.findAll({
                    where: { mesAbonado: mes, anioAbonado: anioActual, status: { [Op.like]: '%Abono%' } },
                    attributes: ['clientId', 'amount'], include: [activo],
                });
                const porSocio = new Map();
                for (const a of abonos) porSocio.set(a.clientId, (porSocio.get(a.clientId) || 0) + num(a.amount));
                const activos = await Client.findAll({ where: { estatus: 'Activo' }, attributes: attrsCliente });
                const socios = activos.map((c) => ({ clientId: c.id, nombre: nombreDe(c), cedula: c.cedula || '', estatus: porSocio.has(c.id) ? 'Al día' : 'Falta abonar', valor: Math.round(porSocio.get(c.id) || 0), n: porSocio.has(c.id) ? 1 : 0 }))
                    .sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'));
                const alDia = socios.filter((x) => x.n === 1).length;
                r = { tipo: 'alDia', socios, total: Math.round([...porSocio.values()].reduce((t, v) => t + v, 0)), cantidad: socios.length, alDia };
                break;
            }
            case 'entradas30d': {
                const [hy, hm, hd] = hoyISOFondo().split('-').map(Number);
                const today0 = new Date(hy, hm - 1, hd);
                const in30 = new Date(today0.getTime() + 30 * 24 * 60 * 60 * 1000);
                const rows = await LoanPayment.findAll({
                    where: { estado: 'Pendiente', fechaPagoMax: { [Op.gte]: today0.toISOString().split('T')[0], [Op.lte]: in30.toISOString().split('T')[0] } },
                    attributes: ['clientId', 'valorCuotaVariable'], include: [activo],
                });
                r = armarDetalle(pagos(rows, (x) => num(x.valorCuotaVariable)));
                break;
            }
            case 'desembolsado': {
                const rows = await DisbursedLoan.findAll({ where: { anioDesembolso: { [Op.in]: parsedYears } }, attributes: ['clientId', 'valorPrestado'], include: [conCliente] });
                r = armarDetalle(pagos(rows, (x) => num(x.valorPrestado)));
                break;
            }
            case 'cartera': {
                const rows = await LoanPayment.findAll({ where: { estado: 'Pendiente', fechaPagoMax: enAnios }, attributes: ['clientId', 'valorCuotaVariable'], include: [conCliente] });
                r = armarDetalle(pagos(rows, (x) => num(x.valorCuotaVariable)));
                break;
            }
            case 'carteraDia': {
                // Cartera al día = cuotas pendientes que aún no vencen (hoy cuenta como al día), mismo corte que /dashboard-stats.
                const rows = await LoanPayment.findAll({ where: { estado: 'Pendiente', fechaPagoMax: enAnios }, attributes: ['clientId', 'valorCuotaVariable', 'fechaPagoMax'], include: [conCliente] });
                const corte = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
                const alDia = rows.filter((p) => {
                    const t = p.fechaPagoMax instanceof Date ? p.fechaPagoMax.toISOString().split('T')[0] : String(p.fechaPagoMax || '').split('T')[0];
                    const [y, m, d] = t.split('-').map(Number);
                    const f = (y && m && d) ? new Date(y, m - 1, d) : null;
                    return !f || f >= corte;
                });
                r = armarDetalle(pagos(alDia, (x) => num(x.valorCuotaVariable)));
                break;
            }
            case 'recaudadas': {
                // Mismo deduplicado y mismo valor «realmente recibido» que totalCuotasPagadas.
                const rows = await LoanPayment.findAll({
                    where: { estado: 'Pago', fechaPagoMax: enAnios },
                    attributes: ['id', 'clientId', 'idVm', 'mesPago', 'fechaPagoMax', 'valorCuotaVariable', 'valorCuotaPago', 'esPrepago'], include: [conCliente],
                });
                const vistos = new Set();
                const filas = [];
                for (const p of rows) {
                    const k = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}|${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`;
                    if (vistos.has(k)) continue;
                    vistos.add(k);
                    const real = num(p.valorCuotaPago);
                    const valor = real > 0 ? real : num(p.valorCuotaVariable);
                    filas.push({ clientId: p.clientId, Client: p.Client, valor, n: (p.esPrepago && valor === 0) ? 0 : 1 });
                }
                r = armarDetalle(filas);
                break;
            }
            case 'interesesProyectados':
            case 'interesesCobrados':
            case 'interesesPendientes': {
                const base = { fechaPagoMax: enAnios };
                const cobradosWhere = { ...base, estado: 'Pago' };
                const sel = ['clientId', 'valorInteresesAmortizados'];
                const proy = tarjeta === 'interesesCobrados' ? [] : await LoanPayment.findAll({ where: base, attributes: sel, include: [conCliente] });
                const cob = tarjeta === 'interesesProyectados' ? [] : await LoanPayment.findAll({ where: cobradosWhere, attributes: sel, include: [conCliente] });
                const filas = tarjeta === 'interesesProyectados' ? pagos(proy, (x) => num(x.valorInteresesAmortizados))
                    : tarjeta === 'interesesCobrados' ? pagos(cob, (x) => num(x.valorInteresesAmortizados))
                        : [...pagos(proy, (x) => num(x.valorInteresesAmortizados)), ...pagos(cob, (x) => -num(x.valorInteresesAmortizados))];
                r = armarDetalle(filas);
                break;
            }
            default:
                return res.status(400).json({ ok: false, error: 'Esa tarjeta no tiene detalle por socio.' });
        }
        res.json({ ok: true, tarjeta, aniosUsados: parsedYears, ...r });
    } catch (err) {
        console.error('[detalle-socios]', err);
        res.status(500).json({ ok: false, error: 'No se pudo calcular el detalle.' });
    }
});

router.get('/dashboard-stats', async (req, res) => {
    try {
        const now = ahoraFondo(); // calendario de Colombia, no el del contenedor
        const currentYear = now.getFullYear();
        const nextYear = currentYear + 1;
        const currentMonth = now.getMonth() + 1; // 1-12
        const { Op, fn, col } = require('sequelize');
        const { status, years } = req.query;

        // Filtro de años (selección múltiple del Panel: "2026,2028"). Sin años, el período por defecto va del año
        // en curso al último con una cuota sin pagar (hoy hay cuotas hasta 2028), no solo este año y el próximo:
        // si no, la cartera que vence después quedaba fuera de las tarjetas sin decirlo.
        // Varios años son una UNIÓN: marcar 2026 y 2028 no mete 2027 (antes se tomaba del menor al mayor).
        const { leerAnios, condicionAnios } = require('../services/aniosFondo');
        const aniosFondo = years ? null : await leerAniosFondo();
        const parsedYears = leerAnios(years, aniosFondo ? aniosFondo.porDefecto : [currentYear, nextYear]);
        const enAniosElegidos = condicionAnios(Op, parsedYears);

        // Where clauses base
        const clientWhere = {};
        // `status` admite varios separados por coma; vacío o «Todos» = sin filtro (services/filtroEstatus.js).
        const { leerEstatus, condicionEstatus, cumpleEstatus } = require('../services/filtroEstatus');
        const estatusPedidos = leerEstatus(status);
        if (estatusPedidos.length) clientWhere.estatus = condicionEstatus(Op, estatusPedidos);

        // ── 0. TOTAL CLIENTS (Filtered by status if applicable) ────────────────
        let totalClientsCount = 0;
        let activeClientsCount = 0;
        let inactiveClientsCount = 0;

        if (estatusPedidos.length) {
            totalClientsCount = await Client.count({ where: clientWhere });
            const contar = async (texto) => (estatusPedidos.some((e) => e.toLowerCase().includes(texto.toLowerCase()))
                ? Client.count({ where: { [Op.and]: [clientWhere, { estatus: { [Op.like]: `%${texto}%` } }] } }) : 0);
            activeClientsCount = await contar('Activo');
            inactiveClientsCount = await contar('Desactivado');
        } else {
            totalClientsCount = await Client.count();
            activeClientsCount = await Client.count({ where: { estatus: { [Op.like]: '%Activo%' } } });
            inactiveClientsCount = await Client.count({ where: { estatus: { [Op.like]: '%Desactivado%' } } });
        }

        // ── 1. CARTERA ACTIVA: préstamos Vigentes (Filtered by client status) ──
        const vigentLoans = await DisbursedLoan.findAll({
            where: { estado: { [Op.like]: 'Vigente%' } },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0
            }]
        });
        const carteraActivaCount = vigentLoans.length;
        const totalVigentePrestado = vigentLoans.reduce(
            (sum, l) => sum + parseFloat(l.valorPrestado || 0), 0
        );

        // Cartera Activa = suma directa de valorCuotaVariable de cuotas con estado='Pendiente'
        // en el año actual. Esto refleja exactamente el saldo pendiente visible en la tabla de pagos.
        const carteraPayments = await LoanPayment.findAll({
            where: {
                estado: 'Pendiente',
                fechaPagoMax: enAniosElegidos
            },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0,
                attributes: []
            }],
            attributes: ['valorCuotaVariable', 'fechaPagoMax', 'mesPago']
        });

        // Separar cuotas al día (no vencidas) de cuotas vencidas dentro del rango de fechas.
        // Usando el mismo umbral que moraCarteraEP (hoy a las 00:00).
        const todayThresholdCartea = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const safeParseSimple = (dateVal) => {
            if (!dateVal) return null;
            let s = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal).split('T')[0];
            const [y, m, d] = s.split('-').map(Number);
            return (y && m && d) ? new Date(y, m - 1, d) : null;
        };

        let carteraDia = 0;
        let carteraDiaCount = 0;
        let carteraActiva = 0;
        for (const p of carteraPayments) {
            const val = parseFloat(p.valorCuotaVariable || 0);
            carteraActiva += val;
            const fMax = safeParseSimple(p.fechaPagoMax);
            if (!fMax || fMax >= todayThresholdCartea) {
                carteraDia += val;
                carteraDiaCount++;
            }
        }
        carteraActiva = Math.round(carteraActiva);
        carteraDia = Math.round(carteraDia);
        const pendingInstallmentsCount = carteraPayments.length;

        // ── 3. INTERESES (CURRENT YEAR): Sum of Valor Intereses amortizados ──
        // No se filtra por esPrepago: valorInteresesAmortizados ya es la fuente de verdad
        // (0 en cuotas 100% condonadas por refinanciación, el monto real cobrado por días
        // en la cuota que sí tiene interés proporcional causado — ver retanqueos). Filtrar
        // por esPrepago excluía también ese interés real, subestimando el ingreso del fondo.
        const totalIntereses = await LoanPayment.sum('valorInteresesAmortizados', {
            where: {
                fechaPagoMax: enAniosElegidos
            },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0
            }]
        }) || 0;

        // ── 4. TOTAL CUOTAS PAGADAS ──
        // Calcula el total de cuotas efectivamente pagadas en el año en curso:
        //   Condición: estado='Pago' AND fechaPagoMax en el año actual
        //   Suma: valorCuotaPago para cuotas esPrepago (interés condonado); valorCuotaVariable para el resto.
        //   Deduplicando por clave clientId|idVm|mesPago para evitar dobles conteos.
        const rawPagoRows = await LoanPayment.findAll({
            where: {
                estado: 'Pago',
                fechaPagoMax: enAniosElegidos
            },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0,
                attributes: []
            }],
            attributes: ['id', 'clientId', 'idVm', 'mesPago', 'fechaPagoMax', 'valorCuotaVariable', 'valorCuotaPago', 'esPrepago']
        });

        // Deduplicar por clave clientId|idVm|mesPago para contar una sola vez por cuota de préstamo por mes.
        // Para cuotas de refinanciación (esPrepago=true) se usa valorCuotaPago (solo capital, sin interés condonado).
        const seenKeys = new Set();
        let totalCuotasPagadas = 0;
        let recaudoCuotasCount = 0;
        for (const p of rawPagoRows) {
            const key = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}|${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            // Se cuenta lo REALMENTE recibido, no lo que la cuota decía. Antes,
            // en una cuota normal se sumaba `valorCuotaVariable`, así que si un
            // socio pagaba de más ese excedente no aparecía en el recaudo: el
            // fondo recibía un dinero que no figuraba en ninguna cifra. Se
            // conserva `valorCuotaVariable` como respaldo para las filas
            // históricas que no registraron el valor pagado.
            const pagadoReal = parseFloat(p.valorCuotaPago || 0);
            const valor = pagadoReal > 0 ? pagadoReal : parseFloat(p.valorCuotaVariable || 0);
            totalCuotasPagadas += valor;
            // Una cuota que un abono dejó sin nada que cobrar figura como 'Pago'
            // con valor cero: no es un pago recibido. Contarla inflaba "pagos
            // completados" — un abono que cancelaba un crédito de 12 cuotas
            // sumaba 12 pagos por un solo ingreso.
            if (!(p.esPrepago && valor === 0)) recaudoCuotasCount++;
        }
        totalCuotasPagadas = Math.round(totalCuotasPagadas);



        // ── 4.1 TOTAL HISTÓRICO DE CUOTAS PAGADAS (para Saldo en Banco) ──
        // Sin filtro de año ni de estadoPrestamo='Pendiente', incluye cuentas canceladas.
        // Para cuotas esPrepago usa valorCuotaPago (capital real cobrado, sin interés condonado).
        const rawAllPagoRows = await LoanPayment.findAll({
            where: { estado: 'Pago' },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0,
                attributes: []
            }],
            attributes: ['id', 'clientId', 'idVm', 'mesPago', 'fechaPagoMax', 'valorCuotaVariable', 'valorCuotaPago', 'valorInteresesAmortizados', 'esPrepago']
        });

        const seenAllKeys = new Set();
        let totalAllCuotasPagadas = 0;
        for (const p of rawAllPagoRows) {
            const key = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}|${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`;
            if (seenAllKeys.has(key)) continue;
            seenAllKeys.add(key);
            totalAllCuotasPagadas += p.esPrepago ? parseFloat(p.valorCuotaPago || 0) : parseFloat(p.valorCuotaVariable || 0);
        }
        totalAllCuotasPagadas = Math.round(totalAllCuotasPagadas);


        // ── 4.2 CAJA: préstamos entregados y cuotas recibidas DESDE QUE SE LLEVA LA CAJA (1 ene 2027) ──
        // La caja es un saldo a hoy, no una cifra del período. Se calculaba con los préstamos y cuotas de los años del
        // filtro, y el filtro por defecto empieza en el año en curso: el 1 de enero de 2027 habría dejado de restar todo
        // lo prestado en 2026 y la caja se habría inflado en decenas de millones. Cuenta desde ANIO_INICIO_CAJA (lo
        // anterior vino del Excel ya liquidado, ver «AUDITORÍA 2026-06-05» abajo) y no depende del filtro de años.
        const { ANIO_INICIO_CAJA } = require('../services/nuPorAnio');
        const conSocioCaja = [{ model: Client, where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined, required: Object.keys(clientWhere).length > 0, attributes: [] }];
        const prestamosCaja = await DisbursedLoan.sum('valorPrestado', { where: { anioDesembolso: { [Op.gte]: ANIO_INICIO_CAJA } }, include: conSocioCaja }) || 0;
        const vistasCaja = new Set();
        let cuotasCaja = 0;
        let interesesCaja = 0; // la parte de esas cuotas que es interés: lo demás es capital que volvió
        for (const p of rawAllPagoRows) {
            if (!(anioDeCuota(p) >= ANIO_INICIO_CAJA)) continue;
            const key = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}|${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`;
            if (vistasCaja.has(key)) continue;
            vistasCaja.add(key);
            const pagado = parseFloat(p.valorCuotaPago || 0);
            cuotasCaja += pagado > 0 ? pagado : parseFloat(p.valorCuotaVariable || 0);
            interesesCaja += parseFloat(p.valorInteresesAmortizados || 0) || 0;
        }
        // El recargo por mora de una cuota se guarda aparte de la cuota (RecargosMoraCuota): también es plata que entró.
        const idsCaja = Object.keys(clientWhere).length > 0 ? (await Client.findAll({ where: clientWhere, attributes: ['id'] })).map(c => c.id) : null;
        const recargosCaja = Number(await require('../models/RecargoMoraCuota').sum('valorCobrado', idsCaja ? { where: { clientId: { [Op.in]: idsCaja } } } : {})) || 0;

        // Intereses recaudados en el año actual (Estado: Pago). No se filtra por esPrepago
        // por la misma razón que totalIntereses arriba — valorInteresesAmortizados ya es 0
        // en lo condonado y el monto real en lo cobrado por días en un retanqueo.
        const totalInteresesPagados = await LoanPayment.sum('valorInteresesAmortizados', {
            where: {
                estado: 'Pago',
                fechaPagoMax: enAniosElegidos
            },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0
            }]
        }) || 0;

        // Defined here for use in all subsequent sums to match "Lista de Ahorro" behavior
        const effectiveClientWhere = Object.keys(clientWhere).length > 0
            ? clientWhere
            : { estatus: { [Op.like]: '%Activo%' } };

        // ── 4.5 TOTAL PRÉSTAMOS VIGENTES (cartera activa, NO para Saldo en Banco) ──
        const totalAllLoans = await DisbursedLoan.sum('valorPrestado', {
            where: { estado: { [Op.like]: '%Vigente%' } }
        }) || 0;

        // ── 4.6 CAPITAL DESEMBOLSADO HISTÓRICO (para Saldo en Banco) ──
        // Suma TODOS los préstamos sin importar estado ni año.
        // BUG anterior: se usaba totalAllLoans (solo Vigente), lo que excluía el capital
        // de préstamos ya liquidados. Como sus cuotas SÍ se contaban en totalAllCuotasPagadas,
        // ese capital se contabilizaba dos veces inflando Caja Disponible ~$5.800.000.
        // Corrección 2026-06-05: usar capital histórico total para que la resta sea completa.
        const totalCapitalHistorico = await DisbursedLoan.sum('valorPrestado') || 0;

        // ── 5. TOTAL APORTES INICIALES (solo socios activos) ──
        // Se filtran por effectiveClientWhere para sumar únicamente los aportes
        // de socios activos, excluyendo socios desactivados/retirados.
        const totalInitialContributions = await Saving.sum('amount', {
            where: { type: 'Aporte Inicial' },
            include: [{
                model: Client,
                where: effectiveClientWhere,
                required: true
            }]
        }) || 0;

        // ── 2. CARTERA MORA: socios sin ahorros mensuales ──────────────────────
        // When a specific status is selected → evaluate those clients.
        // When 'Todos' → default to 'Activo' clients (mora logic by definition applies to active).
        const moraWhere = estatusPedidos.length
            ? clientWhere
            : { estatus: { [Op.like]: '%Activo%' } };

        const clientsToEvaluate = await Client.findAll({ where: moraWhere });

        // Traer todos los ahorros del año actual de esos clientes (para mora)
        const activeClientIds = clientsToEvaluate.map(c => c.id);
        const savingsThisYear = await Saving.findAll({
            where: {
                clientId: { [Op.in]: activeClientIds },
                anioAbonado: currentYear,
                type: NO_ES_APORTE_INICIAL() // Don't count "Aporte Inicial" as covering for "Mensual" mora
            },
            attributes: ['clientId', 'mesAbonado', 'anioAbonado', 'type', 'date', 'valorAPenalizar', 'status', 'amount']
        });

        // ── 3. TOTAL SAVINGS: suma de amount (bruto, incluye penalizaciones cobradas)
        const totalSavingsResult = await Saving.sum('amount', {
            where: {
                type: NO_ES_APORTE_INICIAL()
            },
            include: [{
                model: Client,
                where: effectiveClientWhere,
                required: true
            }]
        }) || 0;

        // ── 3.5 DISTRIBUCIONES DE UTILIDADES ACREDITADAS AL AHORRO (asiento sin efectivo) ──
        // Repartir la utilidad la pasa de «utilidades por distribuir» al ahorro del socio, pero el dinero ya estaba en
        // la caja (entró como interés de cuotas, recargos o NU). Como `totalSavingsResult` suma todo `amount`, esas
        // líneas inflaban la caja con plata que nunca entró. Se miden aparte para sacarlas de la caja (no del
        // patrimonio de los socios, que sí sube). Ver services/ahorros.js:esDistribucionDeUtilidades.
        let distribucionesNoEfectivo = 0;
        try {
            const candidatas = await Saving.findAll({
                // Solo las que escribe «Repartir» (origen 'Repartir'): son las únicas que se sabe que son un asiento. Las
                // distribuciones históricas (importadas del Excel, años anteriores) se siguen contando como antes: la
                // caja de producción ya cuadraba con ellas y restarlas la bajó de golpe (30 dic 2026: $32.781.367 →
                // $30.678.464) sin que nadie hubiera tocado esa plata.
                where: { type: NO_ES_APORTE_INICIAL(), origen: require('../services/repartir').ORIGEN_REPARTIR, status: { [require('sequelize').Op.like]: '%istribuc%' } },
                attributes: ['status', 'amount'],
                include: [{ model: Client, attributes: [], where: effectiveClientWhere, required: true }],
                raw: true,
            });
            distribucionesNoEfectivo = candidatas
                .filter((r) => ahorros.esDistribucionDeUtilidades(r.status))
                .reduce((t, r) => t + (Number(r.amount) || 0), 0);
        } catch (err) {
            console.error('[DASHBOARD] No se pudieron medir las distribuciones acreditadas:', err.message);
        }

        // Lo mismo para los ajustes de ganancias (services/ajustesGanancias.js): el aporte anual que se toma de las
        // utilidades y la penalización que se descuenta de ellas son asientos entre la utilidad y el ahorro del socio,
        // sin que entre ni salga efectivo. El aporte (tipo «Aporte Inicial») sumaría a la caja por la vía de los aportes
        // y el descuento (negativo) la bajaría por la vía de los ahorros; se neutralizan los dos.
        let aporteAnualDeUtilidades = 0;
        let penalizacionDescontada = 0;
        let penalizacionNeta = 0; // con su signo: lo que esas filas movieron de verdad dentro de `totalSavingsResult`
        try {
            const ajustesGan = require('../services/ajustesGanancias');
            const filasAjuste = await Saving.findAll({
                where: { origen: { [require('sequelize').Op.in]: [ajustesGan.ORIGEN_AJUSTE, ajustesGan.ORIGEN_PENALIZACION] } },
                attributes: ['origen', 'amount'],
                include: [{ model: Client, attributes: [], where: effectiveClientWhere, required: true }],
                raw: true,
            });
            for (const f of filasAjuste) {
                const v = Number(f.amount) || 0;
                if (f.origen === ajustesGan.ORIGEN_AJUSTE) aporteAnualDeUtilidades += v;
                else { penalizacionDescontada += Math.abs(v); penalizacionNeta += v; }
            }
        } catch (err) {
            console.error('[DASHBOARD] No se pudieron medir los ajustes de ganancias:', err.message);
        }

        // Saldos a favor que se pasaron al ahorro: esa plata ya había entrado como cuota pagada de más, así que no es
        // efectivo nuevo y se resta de la caja (si no, cuenta dos veces).
        const saldosAFavorEnAhorro = Number(await Saving.sum('amount', {
            where: { status: ahorros.ESTADO_SALDO_A_FAVOR },
            include: [{ model: Client, where: effectiveClientWhere, required: true }],
        })) || 0;
        // Recargos por mora del ahorro cobrados desde ANIO_INICIO_CAJA: el socio los pagó dentro de su consignación, así que
        // `amount` (y el patrimonio) los trae, y además son ganancia del fondo. El cuadre del patrimonio los necesita aparte.
        const recargosAhorroCaja = Number(await Saving.sum('valorAPenalizar', {
            where: { type: NO_ES_APORTE_INICIAL(), anioAbonado: { [Op.gte]: ANIO_INICIO_CAJA } },
            include: [{ model: Client, where: effectiveClientWhere, required: true }],
        })) || 0;

        // ── 3.55 PATRIMONIO SIN LAS UTILIDADES YA REPARTIDAS ──
        // La utilidad que se reparte ya está registrada como ganancia del fondo; al repartirla entra al ahorro del socio y el
        // patrimonio la vuelve a sumar. Para mostrarlo sin duplicar (Vladi, 31 dic 2026) se mide aparte lo repartido del año
        // en curso (líneas de «Repartir», ajustes, aporte anual, penalización descontada y las distribuciones históricas
        // importadas, p. ej. 2025) y se resta. `totalAhorradoGeneral` no cambia: sigue siendo el ahorro real de los socios.
        let utilidadesRepartidasEnPatrimonio = 0;
        let repartoPorTipo = { utilidad: 0, aporteAnual: 0, penalizacion: 0 };
        try {
            const Op = require('sequelize').Op;
            const filasReparto = await Saving.findAll({
                where: {
                    [Op.or]: [
                        { origen: { [Op.in]: ['Repartir', 'PenalizacionReparto', 'AjusteGanancias'] } },
                        { status: { [Op.like]: '%istribuc%' } },
                        { status: { [Op.like]: '%escuento total anual%' } },
                        { status: { [Op.like]: 'Aporte Anual' } },
                    ],
                },
                attributes: ['clientId', 'amount', 'status', 'origen', 'numeroTransaccion', 'anioAbonado', 'year', 'date'],
                include: [{ model: Client, attributes: [], where: effectiveClientWhere, required: true }],
                raw: true,
            });
            // Solo el reparto del AÑO EN CURSO (Vladi, 31 dic 2026: «el reparto de 2026 es de $6.320.715»): es la ganancia que
            // este año ya registró; los repartos de años anteriores quedaron en el patrimonio y en la ganancia de su año.
            const repartosRegistrados = require('../services/repartosRegistrados');
            const delAnio = filasReparto.filter((f) => repartosRegistrados.anioDeReparto(f) === currentYear);
            const resumenReparto = repartosRegistrados.resumirRepartos(delAnio);
            utilidadesRepartidasEnPatrimonio = resumenReparto.total;
            repartoPorTipo = resumenReparto.porTipo;
        } catch (err) {
            console.error('[DASHBOARD] No se pudo medir lo repartido dentro del patrimonio:', err.message);
        }

        // ── 3.6 AHORRO POR AÑO (no acumulable) ──
        // Lo que los socios ahorraron cada año: ahorro mensual + aportes iniciales.
        // Cada año es independiente (NO acumulado).
        //
        // Se calcula con el MISMO criterio que la Matriz de Ahorros, que es la
        // pantalla de control y cuadra al peso con el acumulado de cada socio.
        // Antes no coincidían y la misma pantalla mostraba tres cifras distintas
        // para el mismo concepto: la tarjeta decía $11.000.000, la matriz
        // $10.850.000 y la línea de ahorro del comparador $10.500.000. Tres
        // números para una sola pregunta es peor que no dar ninguno.
        //
        // Las tres diferencias que había, y por qué se resuelven así:
        //
        //   · `amount` es el bruto recibido y `valorAhorrado` el neto acreditado
        //     al socio. Esta tarjeta se llama "Ahorro de los Socios", así que la
        //     cifra que le corresponde es la que el socio tiene ahorrado — la
        //     neta, la misma del Ranking y de la Matriz. La diferencia son las
        //     penalizaciones cobradas.
        //   · El filtro exigía status='Abono' EXACTO sobre un campo que viene del
        //     histórico en Excel y no tiene redacción única, así que cualquier
        //     variante de redacción quedaba fuera y el año salía corto. Ahora se
        //     excluye por concepto —devoluciones, distribuciones, descuentos—
        //     con el mismo criterio normalizado que usa el resto del módulo.
        //   · Agrupaba por `year` (cuándo entró el dinero) en vez de por el
        //     período acreditado. Un aporte de diciembre que cubre enero
        //     siguiente caía en el año equivocado. Se usa `anioAbonado` y se cae
        //     a `year` cuando falta, que es el caso de los "Aporte Inicial".
        //
        // Nota: incluye a TODOS los socios, activos y desactivados. Lo que ahorró
        // en su momento quien después se retiró sigue siendo ahorro que el fondo
        // recibió ese año, y descontarlo cambiaría la historia hacia atrás.
        // La cuenta vive en services/ahorroPorAnio.js, compartida con el Panel Ejecutivo: antes eran dos definiciones.
        const ahorroPorAnio = await ahorroPorAnioDelFondo();

        // Total neto real del fondo: suma de TODOS los movimientos (incluyendo
        // devoluciones negativas y descuentos) solo para socios Activos.
        const totalNetoActivosResult = await Saving.sum('amount', {
            include: [{
                model: Client,
                where: { estatus: 'Activo' },
                required: true
            }]
        }) || 0;
        const totalNetoActivos = Math.round(totalNetoActivosResult);

        const totalPenaltyDays = await Saving.sum('diasPenalizacion', {
            where: recargoDelAnio(currentYear),
            include: [{
                model: Client,
                where: effectiveClientWhere,
                required: true
            }]
        }) || 0;

        const recargoAhorros = await Saving.sum('valorAPenalizar', {
            where: recargoDelAnio(currentYear),
            include: [{
                model: Client,
                where: effectiveClientWhere,
                required: true
            }]
        }) || 0;

        // Recargo por mora de las cuotas de préstamo (Tercer informe 2026): lo ya
        // cobrado en el año, por fecha de pago. Es ingreso por recargos igual que la
        // mora del ahorro, así que entra en el mismo total; viaja también aparte.
        const recargosPrestamos = await (async () => {
            const RecargoMoraCuota = require('../models/RecargoMoraCuota');
            const ids = (await Client.findAll({ where: effectiveClientWhere, attributes: ['id'] })).map(c => c.id);
            if (ids.length === 0) return 0;
            return (await RecargoMoraCuota.sum('valorCobrado', {
                where: {
                    clientId: { [Op.in]: ids },
                    fechaPago: { [Op.between]: [`${currentYear}-01-01`, `${currentYear}-12-31`] },
                },
            })) || 0;
        })();
        const totalPenaltyValue = (parseFloat(recargoAhorros) || 0) + (parseFloat(recargosPrestamos) || 0);

        // ── Descuento Total Anual Penalizacion del año en curso ─────────────────
        // totalPenaltyValue (arriba) SIEMPRE excluye este mecanismo, porque
        // valorAPenalizar queda en 0 en esos registros — el monto real vive
        // negativo en `amount`. Es un evento único de fin de año (en 2025 se
        // aplicó el 30-nov, y representó el 100% de la mora de ese año; el
        // "totalPenaltyValue" de las cuotas mensuales fue $0 ese año). Si este
        // campo ya es > 0, el evento de este año ya ocurrió y debe sumarse al
        // total real "llevamos"; si sigue en 0, todavía no ha pasado y el
        // estimado de cierre debe anticiparlo usando el patrón del año anterior
        // (baselines.mora) en vez de asumir que nunca va a ocurrir.
        const _dbForDescuento = require('../config/database');
        const { QueryTypes: _QTDescuento } = require('sequelize');
        const descuentoAnualVigenteRow = await _dbForDescuento.query(
            `SELECT ROUND(SUM(ABS(s.amount))) total
             FROM Savings s JOIN Clients c ON c.id = s.clientId
             WHERE s.status = 'Descuento Total Anual Penalizacion'
               AND s.anioAbonado = :anio
               AND c.estatus = 'Activo'`,
            { type: _QTDescuento.SELECT, replacements: { anio: currentYear } }
        );
        const descuentoAnualVigente = Number(descuentoAnualVigenteRow[0]?.total) || 0;

        // --- 3.5 DETALLE PENALIDADES PAGADAS (Para el modal de Valor Penalizado) ---
        const penSavings = await Saving.findAll({
            where: { [Op.and]: [recargoDelAnio(currentYear), { valorAPenalizar: { [Op.gt]: 0 } }] },
            include: [{
                model: Client,
                attributes: ['name', 'surname1', 'cedula'],
                where: effectiveClientWhere,
                required: true
            }],
            attributes: ['id', 'diasPenalizacion', 'valorAPenalizar', 'date', 'month']
        });

        const detallePenalidad = penSavings.map(p => ({
            id: p.id,
            nombre: `${p.Client.name} ${p.Client.surname1 || ''}`.trim(),
            cedula: p.Client.cedula,
            dias: p.diasPenalizacion,
            valor: p.valorAPenalizar,
            fecha: p.date,
            mes: p.month
        }));

        // La penalización que «Repartir» descuenta de las utilidades también es un recargo por ahorro atrasado: aparece en
        // el detalle y en la tarjeta «Recargos por Mora». NO se suma a `totalPenaltyValue` (la ganancia ya la cuenta por
        // `descuentoAnualVigente`; sumarla ahí la duplicaría): la tarjeta lee `recargosMora`.
        let recargosRepartoAnio = 0;
        try {
            const ajustesGanDet = require('../services/ajustesGanancias');
            const filasPen = await Saving.findAll({
                where: { origen: ajustesGanDet.ORIGEN_PENALIZACION, anioAbonado: currentYear },
                include: [{ model: Client, attributes: ['name', 'surname1', 'cedula'], where: effectiveClientWhere, required: true }],
                attributes: ['id', 'diasPenalizacion', 'amount', 'date', 'month'],
            });
            for (const p of filasPen) {
                const valor = Math.abs(Number(p.amount) || 0);
                recargosRepartoAnio += valor;
                detallePenalidad.push({ id: p.id, nombre: `${p.Client.name} ${p.Client.surname1 || ''}`.trim(), cedula: p.Client.cedula,
                    dias: p.diasPenalizacion, valor, fecha: p.date, mes: p.month });
            }
        } catch (err) {
            console.error('[DASHBOARD] No se pudo leer la penalización del reparto:', err.message);
        }

        // ── 4. TOTAL PRÉSTAMOS (AÑOS SELECCIONADOS) ─────────────────────────────
        // Sum of all loans disbursed in the selected years
        const prestamosEsteAno = await DisbursedLoan.findAll({
            where: {
                anioDesembolso: { [Op.in]: parsedYears }
            },
            include: [{
                model: Client,
                where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
                required: Object.keys(clientWhere).length > 0
            }]
        });
        const totalPrestamos = prestamosEsteAno.reduce(
            (sum, l) => sum + parseFloat(l.valorPrestado || 0), 0
        );
        const totalPrestamosCount = prestamosEsteAno.length;

        // La mora del ahorro mensual: una sola definición (services/moraAhorroSocios.js), la misma que usa el
        // Reparto de Utilidades para saber cuánto descontarle a un socio de sus utilidades.
        const { carteraMora, sociosMora, detalleMora } = calcularMoraAhorros({
            clientes: clientsToEvaluate, ahorros: savingsThisYear, anio: currentYear, mes: currentMonth, ahora: now, hoyISO: hoyISOFondo(),
        });
        console.log(`[DEBUG MORA] Total: $${carteraMora}, Socios: ${sociosMora}`);

        // ── 2.5 CARTERA MORA EP (Préstamos): Replicated logic from PaymentsListPage ──
        const loanPaymentsPending = await LoanPayment.findAll({
            where: {
                estado: 'Pendiente'
            },
            include: [{
                model: Client,
                attributes: ['name', 'surname1', 'cedula', 'estatus']
            }]
        });

        // Cargar todos los registros PAGADOS para excluirlos del cálculo de mora.
        // Doble clave: (clientId+idVm+mesPago) Y (clientId+idVm+itemQuantity).
        // Esto evita falsos positivos cuando el mesPago del registro Pendiente
        // y el del registro Pago tienen formato distinto (ej. "Enero" vs "enero 2025").
        const loanPaymentsPaid = await LoanPayment.findAll({
            where: { estado: { [Op.in]: ['Pago', 'Abono'] } },
            attributes: ['clientId', 'idVm', 'mesPago', 'itemQuantity', 'fechaPagoMax']
        });
        const paidKeySet = new Set();
        loanPaymentsPaid.forEach(p => {
            const base = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}`;
            paidKeySet.add(`${base}|mes:${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`);
            if (p.itemQuantity != null) paidKeySet.add(`${base}|cuota:${p.itemQuantity}`);
        });

        let moraCarteraEP = 0;
        const detalleMoraEP = [];
        // La misma mora, pero sólo de lo que pide el filtro del Panel: cuotas cuyo vencimiento cae en los años
        // marcados y socios del estatus elegido. `moraCarteraEP` sigue siendo la de todo el fondo porque la leen
        // el Panel Ejecutivo y el reparto, que no tienen filtros; la tarjeta del Panel Principal lee esta.
        // `moraCarteraEPOtrosAnios` es la mora del mismo estatus que vence fuera de los años marcados, para que la
        // tarjeta pueda decir cuánto queda por fuera en vez de esconderlo.
        let moraCarteraEPFiltro = 0;
        let moraCarteraEPFiltroCount = 0;
        let moraCarteraEPOtrosAnios = 0;
        const aniosMarcados = new Set(parsedYears);
        const nowLocal = ahoraFondo();
        // Umbral de mora EP: Hoy a las 00:00:00. Si la fecha máxima de pago ya pasó (ayer o antes), es mora.
        const todayThreshold = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate());
        const monthsLower = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

        const safeParseDate = (dateVal, mesRef) => {
            if (!dateVal) return null;
            let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
            if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];

            const parts = dateStr.split('-');
            if (parts.length !== 3) return new Date(dateStr + 'T00:00:00');
            const [y, m, d] = parts.map(Number);

            if (mesRef) {
                const targetIdx = monthsLower.indexOf(mesRef.toLowerCase().trim()) + 1;
                if (targetIdx > 0) {
                    if (m === targetIdx) return new Date(y, m - 1, d); // YYYY-MM-DD
                    if (d === targetIdx) return new Date(y, d - 1, m); // Swapped YYYY-DD-MM
                }
            }
            return new Date(dateStr + 'T00:00:00');
        };

        loanPaymentsPending.forEach(p => {
            // ── EXCLUSIÓN: si ya existe un Pago/Abono para este cliente+préstamo ──
            // Verificamos por mesPago (texto) O por número de cuota (itemQuantity).
            // La doble clave evita falsos positivos cuando los formatos de mesPago difieren.
            const base = `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}`;
            const keyMes = `${base}|mes:${(p.mesPago || '').trim().toLowerCase()}|${anioDeCuota(p)}`;
            const keyCuota = `${base}|cuota:${p.itemQuantity}`;
            if (paidKeySet.has(keyMes) || (p.itemQuantity != null && paidKeySet.has(keyCuota))) return;

            const fechaMax = safeParseDate(p.fechaPagoMax, p.mesPago);
            // Si la fecha límite ya pasó respecto a hoy (00:00:00), es mora.
            if (fechaMax && fechaMax < todayThreshold) {
                const val = parseFloat(p.valorCuotaVariable || 0);
                moraCarteraEP += val;
                const estatusOk = cumpleEstatus(estatusPedidos, p.Client?.estatus);
                const enAnios = aniosMarcados.has(fechaMax.getFullYear());
                if (estatusOk && enAnios) { moraCarteraEPFiltro += val; moraCarteraEPFiltroCount++; }
                else if (estatusOk) moraCarteraEPOtrosAnios += val;
                detalleMoraEP.push({
                    nombre: `${p.Client.name} ${p.Client.surname1 || ''}`.trim(),
                    cedula: p.Client.cedula,
                    mes: p.mesPago || '—',
                    valor: val,
                    fecha: p.fechaPagoMax,
                    idVm: p.idVm,
                    anio: fechaMax.getFullYear(),
                    estatus: p.Client?.estatus || null,
                    enFiltro: estatusOk && enAnios
                });
            }
        });

        // ── 9. VENCIMIENTOS PRÓXIMOS 30 DÍAS ────────────────────────────────
        // `today0` se construye a partir del día de Colombia, no del de UTC: si no,
        // de noche la ventana arrancaba mañana y se perdían los vencimientos de hoy.
        const [hy, hm, hd] = hoyISOFondo().split('-').map(Number);
        const today0 = new Date(hy, hm - 1, hd);
        const in30 = new Date(today0.getTime() + 30 * 24 * 60 * 60 * 1000);
        const proximasRaw = await LoanPayment.findAll({
            where: {
                estado: 'Pendiente',
                fechaPagoMax: { [Op.gte]: today0.toISOString().split('T')[0], [Op.lte]: in30.toISOString().split('T')[0] }
            },
            attributes: ['valorCuotaVariable', 'fechaPagoMax', 'clientId'],
            include: [{ model: Client, where: { estatus: 'Activo' }, required: true, attributes: [] }]
        });
        const proximosVencimientos30d = {
            count: proximasRaw.length,
            monto: Math.round(proximasRaw.reduce((s, p) => s + parseFloat(p.valorCuotaVariable || 0), 0)),
            socios: new Set(proximasRaw.map(p => p.clientId)).size
        };

        // ── 10. SOCIOS AL DÍA CON AHORROS ESTE MES ─────────────────────────
        const mesActual = now.getMonth() + 1;
        const anioActual = now.getFullYear();
        const ahorrosMesActual = await Saving.findAll({
            where: { mesAbonado: mesActual, anioAbonado: anioActual, status: { [Op.like]: '%Abono%' } },
            attributes: ['clientId'],
            include: [{ model: Client, where: { estatus: 'Activo' }, required: true, attributes: [] }]
        });
        const sociosAlDiaMesSet = new Set(ahorrosMesActual.map(s => s.clientId));
        const sociosAlDiaMes = { count: sociosAlDiaMesSet.size, total: activeClientsCount };

        // ── 11. ACTIVIDAD RECIENTE (Top 3 Ahorros y Top 3 Pagos > 0) ──
        const [rawSavings, rawPayments] = await Promise.all([
            Saving.findAll({
                where: { amount: { [Op.gt]: 0 } },
                limit: 3,
                order: [['updatedAt', 'DESC']],
                include: [{ model: Client, attributes: ['name', 'surname1'] }]
            }),
            LoanPayment.findAll({
                where: { valorCuotaPago: { [Op.gt]: 0 } },
                limit: 3,
                order: [['updatedAt', 'DESC']],
                include: [{ model: Client, attributes: ['name', 'surname1'] }]
            })
        ]);

        const recentSavings = rawSavings.map(s => ({
            id: s.id,
            client: s.Client ? `${s.Client.name} ${s.Client.surname1 || ''}`.trim() : 'N/A',
            amount: s.amount,
            date: s.date
        }));

        const recentPayments = rawPayments.map(p => ({
            id: p.id,
            client: p.Client ? `${p.Client.name} ${p.Client.surname1 || ''}`.trim() : 'N/A',
            amount: p.valorCuotaPago,
            month: p.mesPago
        }));

        const AppSetting = require('../models/AppSetting');
        // El NU de ESTE año (empieza en 0 el 1 de enero), el cierre de los anteriores y lo que NU ha dejado en la cuenta.
        // Ver services/nuPorAnio.js.
        const nu = await require('../services/nuPorAnio').leerNU(currentYear);
        const rentabilidadCajaNU = nu.actual;
        // Última actualización manual del valor de este año (null si todavía no se ha escrito ninguno).
        const rentabilidadCajaNUActualizada = nu.actualizado;

        // ── Baselines dinámicos del año anterior (plan de mejora de gráficas) ──
        // Préstamos e intereses se calculan de la BD (verificado: coinciden con las
        // antiguas constantes del frontend). Patrimonio de cierre y meta anual son
        // decisiones/snapshots del comité: viven en AppSettings (editables vía
        // PUT /admin/settings/:key) con los valores 2025 como semilla por defecto.
        const _anioActual = currentYear;
        const _anioPrev = _anioActual - 1;
        const _sequelize = require('../config/database');
        const { QueryTypes: _QT } = require('sequelize');
        const [prestamosPrevRow, interesesPrevRow, metaSetting, patrimonioSetting, moraPrevRow, recargoPrestamosPrevRow, patrimonioCierreRow] = await Promise.all([
            _sequelize.query(
                `SELECT ROUND(SUM(COALESCE(valor_prestado, monto))) total, COUNT(*) cantidad
                 FROM DisbursedLoans WHERE anio_desembolso = :anio`,
                { type: _QT.SELECT, replacements: { anio: _anioPrev } }),
            _sequelize.query(
                `SELECT ROUND(SUM(valor_intereses_amortizados)) total
                 FROM LoanPayments WHERE estado IN ('Pago','Abono')
                   AND strftime('%Y', fecha_pago_max) = :anio`,
                { type: _QT.SELECT, replacements: { anio: String(_anioPrev) } }),
            AppSetting.findOne({ where: { key: 'metaGananciaAnual' } }),
            AppSetting.findOne({ where: { key: `patrimonioCierre${_anioPrev}` } }),
            // Mora sí tiene serie histórica real por año (a diferencia de NU, ver abajo).
            // Corrección: la primera versión sumaba solo valorAPenalizar agrupado por
            // `year` (fecha de la transacción) y daba $0 para 2025 — pero el recargo
            // anual real vive en registros con status='Descuento Total Anual
            // Penalizacion', donde valorAPenalizar queda en 0 y el valor real está en
            // `amount` (negativo). Además hay que agrupar por anioAbonado (período
            // acreditado), no por year: uno de los 8 descuentos de 2025 quedó con
            // year=2024 (aplicado el 29-dic-2024 para el período 2025). Verificado
            // contra la BD: esta query reproduce exactamente los $212.000 reales de
            // 2025. Sin filtro de cliente activo a propósito — es un hecho histórico
            // de lo que se cobró ese año, no debe reducirse porque el socio luego se
            // haya dado de baja.
            _sequelize.query(
                `SELECT ROUND(SUM(CASE WHEN status = 'Descuento Total Anual Penalizacion' THEN ABS(amount) ELSE valorAPenalizar END)) total
                 FROM Savings
                 WHERE ${SQL_ANIO_RECARGO} = :anio
                   AND (valorAPenalizar > 0 OR status = 'Descuento Total Anual Penalizacion')`,
                { type: _QT.SELECT, replacements: { anio: _anioPrev } }),
            // Penalización por mora de cuotas de préstamo cobrada ese año (rige desde
            // 2027): es mora del fondo igual que la del ahorro, así que entra al mismo total.
            _sequelize.query(
                `SELECT ROUND(SUM(valor_cobrado)) total FROM RecargosMoraCuota
                 WHERE strftime('%Y', fecha_pago) = :anio`,
                { type: _QT.SELECT, replacements: { anio: String(_anioPrev) } }),
            // Patrimonio con que cerró el año anterior, cuando el comité no lo fijó a mano: el ahorro real de los socios
            // activos con fecha hasta el 31 de diciembre. Antes quedaba en 0 y la pantalla caía en el cierre de 2025.
            _sequelize.query(
                `SELECT ROUND(SUM(s.amount)) total FROM Savings s JOIN Clients c ON c.id = s.clientId
                 WHERE c.estatus LIKE '%Activo%' AND COALESCE(s.date, s.year || '-12-31') <= :corte`,
                { type: _QT.SELECT, replacements: { corte: `${_anioPrev}-12-31` } }),
        ]);
        const baselines = {
            anio: _anioPrev,
            prestamos: Number(prestamosPrevRow[0]?.total) || 0,
            // Cantidad de créditos del año anterior. El frontend la tenía escrita a
            // mano ("13"), así que habría quedado congelada al cambiar de año.
            prestamosCount: Number(prestamosPrevRow[0]?.cantidad) || 0,
            intereses: Number(interesesPrevRow[0]?.total) || 0,
            ahorro: (ahorroPorAnio.find(a => Number(a.anio) === _anioPrev)?.total) || 0,
            patrimonio: patrimonioSetting ? Number(patrimonioSetting.value) : (_anioPrev === 2025 ? 36126201 : Number(patrimonioCierreRow[0]?.total) || 0),
            metaGanancia: metaSetting ? Number(metaSetting.value) : 2448052,
            mora: (Number(moraPrevRow[0]?.total) || 0) + (Number(recargoPrestamosPrevRow[0]?.total) || 0),
            nu: nu.deAnio(_anioPrev),
        };

        // Los agregados del fondo (patrimonio, cartera, mora total) son información
        // que todo socio tiene derecho a ver. Los desgloses persona por persona, no.
        const isAdminStatsReq = req.user?.role === 'admin';

        // ── Capital ponderado del año en curso ──────────────────────────────
        // Mismo servicio que el Reparto de Utilidades: una sola definición del
        // capital que trabajó, para una sola rentabilidad del fondo.
        let capitalPonderadoTotal = 0;
        try {
            const reparto = require('../services/reparto');
            const hoyBogota = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
            const periodoActual = reparto.construirPeriodo(Number(hoyBogota.slice(0, 4)), hoyBogota);
            const activos = await Client.findAll({ where: { estatus: 'Activo' }, attributes: ['id'] });
            const idsActivos = activos.map(c => c.id);
            const movsPonderar = await Saving.findAll({
                where: { clientId: { [Op.in]: idsActivos } },
                attributes: ['clientId', 'date', 'mesAbonado', 'anioAbonado', 'amount', 'valorAhorrado', 'status', 'origen', 'numeroTransaccion'],
            });
            const { esLineaDeRepartir } = require('../services/repartir');
            const porCliente = new Map(idsActivos.map(id => [id, []]));
            for (const m of movsPonderar) {
                const lista = porCliente.get(m.clientId);
                if (!lista) continue;
                // Igual que en el reparto: la línea del botón Repartir de este año no es capital de este año.
                if (esLineaDeRepartir(m, periodoActual.anio)) continue;
                lista.push({
                    valor: parseFloat(m.valorAhorrado > 0 ? m.valorAhorrado : m.amount) || 0,
                    date: m.date, mesAbonado: m.mesAbonado, anioAbonado: m.anioAbonado,
                    esConcepto: esMovimientoDeConcepto(m.status, m.amount),
                    esDistribucion: normalizarEstado(m.status).includes('istribuc') && parseFloat(m.amount) > 0,
                    esDevolucion: normalizarEstado(m.status).includes('evoluc'),
                });
            }
            for (const lista of porCliente.values()) {
                capitalPonderadoTotal += reparto.ponderarSocio(lista, periodoActual).capitalPonderado;
            }
            capitalPonderadoTotal = Math.round(capitalPonderadoTotal);
        } catch (err) {
            // Una cifra informativa no puede tumbar el panel entero: si falla, se
            // devuelve 0 y la pantalla cae al patrimonio, diciéndolo.
            console.error('[DASHBOARD] No se pudo calcular el capital ponderado:', err.message);
        }

        // Lo retenido del reparto de utilidades (fondo de reserva, gastos, tributarios…), la misma suma de las
        // tarjetas «una por destino»: todos los años registrados, solo lo vigente. Pedido de Vladi, 13 dic 2026:
        // «a la tarjeta de disponible total réstale lo del fondo reserva gastos tributarios». La pantalla lo resta
        // del disponible (utils/disponible.js); la caja (saldoEnBanco) queda como está. Son cifras del fondo, sin
        // nombres, como GET /my/retenciones-destino. Si falla, 0: el disponible queda como antes, sin tumbar el panel.
        let retenidoReparto = 0;
        try {
            const RetencionReparto = require('../models/RetencionReparto');
            const { totalizar, porDestino } = require('../services/retenciones');
            const filasRet = await RetencionReparto.findAll({ where: { vigente: true } });
            retenidoReparto = porDestino(totalizar(filasRet.map(filaRetencionJson)).porAnio).totalRetenido;
        } catch (err) {
            console.error('[DASHBOARD] No se pudo leer lo retenido del reparto:', err.message);
        }


        res.json({
            baselines,
            retenidoReparto,
            clientsCount: totalClientsCount,
            activeClientsCount,
            inactiveClientsCount,
            totalSavings: Math.round(totalSavingsResult),
            carteraActiva: Math.round(carteraActiva),
            carteraDia: Math.round(carteraDia),
            carteraDiaCount,
            carteraActivaCount,
            pendingInstallmentsCount,
            totalPrestamos: Math.round(totalPrestamos),
            totalPrestamosCount,
            totalIntereses: Math.round(totalIntereses),
            totalPrestamosMasIntereses: Math.round(totalPrestamos + totalIntereses),
            totalCuotasPagadas: Math.round(totalCuotasPagadas),
            recaudoCuotasCount,
            totalInteresesPagados,
            totalInitialContributions: Math.round(totalInitialContributions),
            totalAhorradoGeneral: Math.round(totalSavingsResult + totalInitialContributions),
            // Todo lo repartido que el patrimonio trae dentro (ya cuenta como ganancia) y el patrimonio sin eso. Ver 3.55.
            utilidadesRepartidasEnPatrimonio: Math.round(utilidadesRepartidasEnPatrimonio),
            patrimonioSinUtilidades: Math.round(totalSavingsResult + totalInitialContributions - utilidadesRepartidasEnPatrimonio),
            // Las dos tarjetas que componen el patrimonio, SIN lo repartido: la distribución y la penalización descontada son
            // líneas «Mensual» y el aporte anual es de tipo «Aporte Inicial», así que `totalSavings` y `totalInitialContributions`
            // las traen dentro. Estas dos cifras suman exactamente `patrimonioSinUtilidades` (31 dic 2026).
            ahorrosMensualesSinUtilidades: Math.round(totalSavingsResult - repartoPorTipo.utilidad - repartoPorTipo.penalizacion),
            aportesSinUtilidades: Math.round(totalInitialContributions - repartoPorTipo.aporteAnual),
            // ── El capital que de verdad trabajó ────────────────────────────────
            // El patrimonio es el dinero que los socios TIENEN; el capital
            // ponderado es el que el fondo TUVO PARA PRESTAR, contando los días
            // que cada peso estuvo dentro. Dividir la ganancia entre el
            // patrimonio subestima el rendimiento del fondo: el dinero que entró
            // en noviembre engorda el denominador sin haber podido generar casi
            // nada. Es la diferencia entre el retorno sobre el saldo final y el
            // retorno sobre el capital medio, y el segundo es el que un fondo
            // reporta.
            //
            // Se calcula con el MISMO services/reparto.js que usa el Reparto de
            // Utilidades, para que las dos pantallas no puedan mostrar
            // rentabilidades distintas del mismo fondo.
            capitalPonderadoTotal,
            totalNetoActivos,
            ahorroPorAnio,
            totalPenaltyDays: Math.round(totalPenaltyDays),
            totalPenaltyValue: Math.round(totalPenaltyValue),
            recargosPrestamos: Math.round(parseFloat(recargosPrestamos) || 0),
            descuentoAnualVigente: Math.round(descuentoAnualVigente),
            // Rendimiento NU: leído desde AppSettings (editable por admin desde el panel).
            rentabilidadCajaNU,
            rentabilidadCajaNUActualizada,
            // Todo lo que NU ha dejado en la cuenta (años cerrados + este): la ganancia vuelve a cero, el dinero no.
            rendimientoNUEnCuenta: Math.round(nu.acumulado),
            // ── Caja Disponible ──────────────────────────────────────────────────
            // Fórmula: Patrimonio − préstamos entregados + cuotas y recargos recibidos, desde ANIO_INICIO_CAJA (ver 4.2).
            // Es un saldo a hoy: ya NO depende de los años del filtro ni del año en curso.
            //
            // Patrimonio    = ahorros mensuales + aportes iniciales de socios activos (todos los años).
            //
            // AUDITORÍA 2026-06-05 (doble corrección):
            //   Bug 1 original: usaba totalAllLoans (solo Vigente) → excluía cancelados del período.
            //   Bug 2 corrección previa: usaba totalCapitalHistorico (todo tiempo) + totalAllCuotasPagadas
            //     (todo tiempo), incluyendo 16 préstamos migrados pre-2026 ("Cancelado", $35.55M)
            //     y sus cuotas históricas ($30.95M), resultado: $23.581.911 en vez de $22.374.996.
            //   Por eso la caja cuenta desde 2026 y no desde siempre: lo migrado se queda fuera.
            totalCapitalHistorico: Math.round(totalCapitalHistorico),
            totalAllCuotasPagadas: Math.round(totalAllCuotasPagadas),
            // Caja = lo que entró en efectivo − lo que salió. Las distribuciones de utilidades acreditadas al ahorro no
            // son efectivo (ver 3.5), y los saldos a favor pasados al ahorro ya entraron como cuota: se restan antes de sumar.
            saldoEnBanco: Math.round(
                (totalSavingsResult - distribucionesNoEfectivo - penalizacionNeta - saldosAFavorEnAhorro + totalInitialContributions - aporteAnualDeUtilidades - prestamosCaja) + cuotasCaja + recargosCaja
            ),
            // Con qué se explica la diferencia entre el dinero del fondo (caja + NU + prestado) y el ahorro de los socios.
            // Lo arma el cliente (utils/cuadreFondo.js), que es quien tiene el capital prestado de GET /fund/cartera.
            cuadre: {
                intereses: interesesCaja,
                recargosCuota: recargosCaja,
                recargosAhorro: recargosAhorroCaja,
                repartido: distribucionesNoEfectivo + penalizacionNeta + aporteAnualDeUtilidades,
            },
            distribucionesNoEfectivo: Math.round(distribucionesNoEfectivo),
            aporteAnualDeUtilidades: Math.round(aporteAnualDeUtilidades),
            penalizacionDescontada: Math.round(penalizacionDescontada),
            recargosMora: Math.round(totalPenaltyValue + recargosRepartoAnio),
            carteraMora,
            moraCarteraEP: Math.round(moraCarteraEP),
            moraCarteraEPFiltro: Math.round(moraCarteraEPFiltro),
            moraCarteraEPFiltroCount,
            moraCarteraEPOtrosAnios: Math.round(moraCarteraEPOtrosAnios),
            sociosMoraCount: sociosMora,
            // A01 (Broken Access Control): estos cinco campos contienen datos
            // INDIVIDUALES de otros socios — nombre, cédula, días de mora, montos
            // ahorrados y pagados. `/dashboard-stats` está en READ_ONLY_FOR_ALL
            // (cualquier socio autenticado puede llamarlo, porque el Panel Principal
            // se monta también en /dashboard/fondo), así que hasta ahora un socio
            // cualquiera podía leer con curl quién está en mora y con qué cédula.
            // En una cooperativa pequeña, donde todos se conocen, eso es una fuga
            // real. Ocultarlo en el frontend no bastaba: el dato igual viajaba.
            // Mismo criterio ya aplicado a `concentracion` en /executive-stats.
            detalleMora: isAdminStatsReq ? detalleMora : undefined,
            detalleMoraEP: isAdminStatsReq ? detalleMoraEP : undefined,
            detallePenalidad: isAdminStatsReq ? detallePenalidad : undefined,
            recentSavings: isAdminStatsReq ? recentSavings : undefined,
            recentPayments: isAdminStatsReq ? recentPayments : undefined,
            proximosVencimientos30d,
            sociosAlDiaMes,
            // Los años que se usaron de verdad (los pedidos, o el período por defecto si no se pidió ninguno).
            aniosAplicados: parsedYears,
            timestamp: new Date().toISOString()
        });

    } catch (err) {
        console.error('dashboard-stats error:', err);
        res.status(500).json({ error: err.message });
    }
});

const ImportService = require('../services/DataImportService');

// ─── Feature Flag: Excel Sync ────────────────────────────────────────────────
// Controlled by ENABLE_EXCEL_SYNC in server/.env
// Set to "true" to re-enable without code changes.
const EXCEL_SYNC_ENABLED = process.env.ENABLE_EXCEL_SYNC === 'true';

// GET /sync-status — lets the frontend know if Excel sync is available
router.get('/sync-status', (req, res) => {
    res.json({
        enabled: EXCEL_SYNC_ENABLED,
        isProduction: process.env.NODE_ENV === 'production',
        message: EXCEL_SYNC_ENABLED
            ? 'Sincronización Excel habilitada.'
            : 'Sincronización Excel deshabilitada. Los datos se gestionan directamente desde la base de datos.'
    });
});

// POST /sync-init — Excel import (disabled by default via feature flag)
router.post('/sync-init', async (req, res) => {
    if (!EXCEL_SYNC_ENABLED) {
        return res.status(410).json({
            ok: false,
            disabled: true,
            message: 'La sincronización desde Excel está desactivada (ENABLE_EXCEL_SYNC=false). Los datos se gestionan directamente desde la base de datos.',
            summary: []
        });
    }

    try {
        const dataDir = 'C:/Credifuturo';
        console.log('🔄 Starting Data Sync from:', dataDir);
        const report = await ImportService.importAll(dataDir);
        console.table(report.summary);
        res.json(report);
    } catch (err) {
        console.error('❌ Sync error:', err);
        res.status(500).json({
            ok: false,
            error: 'Error crítico en sincronización: ' + err.message,
            summary: []
        });
    }
});

// ─── POST /validate-db — Revisar y actualizar la base ─────────────────────────
// Lo llama el botón "Revisar y actualizar la base" del panel principal.
//
// Este endpoint solo contaba registros: no escribía nada, y por eso pulsar el
// botón no cambiaba ningún campo. Ahora ejecuta, en el momento, los recálculos
// que el sistema ya hacía por su cuenta de noche —estado de los préstamos, abonos
// a capital sin aplicar, foto del score— y devuelve qué cambió y qué quedó para
// decidir a mano. El detalle y los límites están en services/revisionBase.js.
//
// Conserva la ruta, que cae en el gate por defecto: solo admin.
router.post('/validate-db', async (req, res) => {
    try {
        const { revisarBase } = require('../services/revisionBase');
        const informe = await revisarBase({ quien: (req.user && req.user.cedula) || 'admin' });
        console.log(`[validate-db] ${informe.correcciones} corrección(es), ${informe.pendientes} pendiente(s) de decisión.`);
        res.json(informe);
    } catch (err) {
        console.error('❌ validate-db error:', err);
        res.status(500).json({ ok: false, error: 'No se pudo completar la revisión de la base.', summary: [], pasos: [] });
    }
});

// ─────────────────────────────────────────────
// BACKUP MASIVO: Genera y guarda todos los reportes Excel
// ─────────────────────────────────────────────
router.post('/backup/all', async (req, res) => {
    try {
        const BackupService = require('../services/BackupService');
        const result = await BackupService.generateAllBackups();
        console.log(`[Backup] Backup completado. ${result.files.length} archivos en ${result.folder}`);
        res.json({ ok: true, folder: result.folder, files: result.files, timestamp: result.timestamp });
    } catch (err) {
        console.error('❌ backup/all error:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// ─────────────────────────────────────────────
// BACKUP COMPLETO: Excel + copia del database.sqlite
// ─────────────────────────────────────────────
router.post('/backup/full', async (req, res) => {
    try {
        const BackupService = require('../services/BackupService');
        const fsSync = require('fs');
        const pathMod = require('path');

        // 1. Generar los 6 Excel en carpeta con timestamp
        const result = await BackupService.generateAllBackups();

        // 2. Copiar el database.sqlite al mismo folder de backup
        const dbSource = process.env.DATABASE_PATH ||
            pathMod.join(__dirname, '..', '..', 'database.sqlite');
        const dbDest = pathMod.join(result.folder, 'database.sqlite');

        let dbSizeBytes = 0;
        let dbCopied = false;
        if (fsSync.existsSync(dbSource)) {
            fsSync.copyFileSync(dbSource, dbDest);
            dbSizeBytes = fsSync.statSync(dbDest).size;
            dbCopied = true;
            result.files.push(dbDest);
        }

        console.log(`[BackupFull] Completado. ${result.files.length} archivos en ${result.folder} | BD: ${dbCopied ? `${Math.round(dbSizeBytes / 1024)} KB` : 'no encontrada'}`);
        res.json({
            ok: true,
            folder: result.folder,
            files: result.files,
            timestamp: result.timestamp,
            dbCopied,
            dbSizeKB: Math.round(dbSizeBytes / 1024)
        });
    } catch (err) {
        console.error('❌ backup/full error:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
});


// ─────────────────────────────────────────────
// HISTORIAL DE BACKUPS
// ─────────────────────────────────────────────
// Antes: ruta de Windows hardcodeada ('C:\\Credifuturo\\Backups'), rota en
// producción (Railway/Linux). Ahora usa la MISMA función que BackupService.js
// (ancla al volumen persistente vía DATABASE_PATH cuando existe).
const BACKUPS_DIR = require('../services/BackupService').getBackupBaseDir();
const fs = require('fs');
const path = require('path');

router.get('/backup-history', async (req, res) => {
    try {
        if (!fs.existsSync(BACKUPS_DIR)) {
            return res.json([]);
        }
        const entries = fs.readdirSync(BACKUPS_DIR, { withFileTypes: true });
        const folders = entries
            .filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}(_\d{6})?$/.test(e.name))
            .map(folder => {
                const folderPath = path.join(BACKUPS_DIR, folder.name);
                const files = fs.readdirSync(folderPath).filter(f => f.endsWith('.xlsx'));
                const totalSize = files.reduce((sum, f) => {
                    try { return sum + fs.statSync(path.join(folderPath, f)).size; } catch { return sum; }
                }, 0);
                const stat = fs.statSync(folderPath);
                // Extract date and time from folder name
                const datePart = folder.name.substring(0, 10); // YYYY-MM-DD
                const timePart = folder.name.length > 10 ? folder.name.substring(11) : null; // HHmmss
                let backupTime = stat.mtime;
                if (timePart && timePart.length === 6) {
                    const hh = timePart.substring(0, 2);
                    const mm = timePart.substring(2, 4);
                    const ss = timePart.substring(4, 6);
                    backupTime = new Date(`${datePart}T${hh}:${mm}:${ss}`);
                }
                return {
                    date: datePart,
                    folderName: folder.name,
                    filesCount: files.length,
                    files: files,
                    totalSizeKB: Math.round(totalSize / 1024),
                    createdAt: stat.birthtime,
                    modifiedAt: backupTime
                };
            })
            .sort((a, b) => b.folderName.localeCompare(a.folderName));
        res.json(folders);
    } catch (err) {
        console.error('Error al listar historial de backups:', err);
        res.status(500).json({ error: 'Error al listar historial de backups' });
    }
});

// GET /backup-history/:folderName/download — descarga un backup como ZIP.
// Antes no existía ninguna forma de bajar un backup generado en producción
// (solo se podían abrir directamente en el disco de un Windows local).
router.get('/backup-history/:folderName/download', async (req, res) => {
    try {
        const { folderName } = req.params;
        // Reusa el mismo patrón de validación que ya filtra el listado, evita
        // path traversal (folderName va directo a un path del filesystem).
        if (!/^\d{4}-\d{2}-\d{2}(_\d{6})?$/.test(folderName)) {
            return res.status(400).json({ error: 'Nombre de carpeta inválido' });
        }
        const folderPath = path.join(BACKUPS_DIR, folderName);
        if (!fs.existsSync(folderPath)) {
            return res.status(404).json({ error: 'Backup no encontrado' });
        }
        // archiver ≥ 8 solo se publica como módulo ES y cambió `archiver('zip')`
        // por la clase `ZipArchive`: se carga con import() dinámico.
        const { ZipArchive } = await import('archiver');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="backup_${folderName}.zip"`);
        const archive = new ZipArchive({ zlib: { level: 9 } });
        archive.on('error', (err) => { throw err; });
        archive.pipe(res);
        archive.directory(folderPath, false);
        await archive.finalize();
    } catch (err) {
        console.error('Error al descargar backup:', err);
        if (!res.headersSent) res.status(500).json({ error: 'Error al descargar el backup' });
    }
});

// ─────────────────────────────────────────────
// RESTAURAR BASE DE DATOS (solo fuera de producción)
// ─────────────────────────────────────────────
// Comodidad de desarrollo: sube un database.sqlite y reemplaza la BD local
// activa. Deliberadamente restringido a NODE_ENV !== 'production' — el
// gate real es esta variable de entorno (fijada en el despliegue), no un
// header de la petición como Host/hostname, que un cliente puede manipular.
// La restauración en Railway ya tiene su propio mecanismo dedicado y
// auditado: /api/setup/restore-db, gated por SETUP_KEY (ver server.js).
const restoreUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 * 1024 * 1024 } // 100 MB
});

router.post('/backup/restore', restoreUpload.single('database'), async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
        return res.status(403).json({ error: 'Restauración deshabilitada en producción. Usa /api/setup/restore-db.' });
    }
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No se envió ningún archivo.' });
        }
        if (!/\.(sqlite|db)$/i.test(req.file.originalname)) {
            return res.status(400).json({ error: 'El archivo debe tener extensión .sqlite o .db' });
        }

        const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '..', '..', 'database.sqlite');
        // Se escribe como .restore y se aplica al reiniciar (ver server.js), en
        // vez de sobrescribir en caliente: evita el error EBUSY de Windows por
        // el archivo bloqueado mientras Sequelize mantiene la conexión abierta.
        fs.writeFileSync(dbPath + '.restore', req.file.buffer);
        console.log(`[RESTORE] Archivo recibido (${Math.round(req.file.size / 1024)} KB) — pendiente de aplicar al reiniciar el servidor.`);

        res.json({ message: 'Base de datos subida. El servidor se reiniciará para aplicarla.' });

        setTimeout(() => {
            console.log('[RESTORE] Reiniciando servidor para aplicar la base de datos restaurada...');
            process.exit(0);
        }, 1500);
    } catch (err) {
        console.error('Error al restaurar backup:', err);
        if (!res.headersSent) res.status(500).json({ error: 'Error al restaurar la base de datos: ' + err.message });
    }
});

// ─────────────────────────────────────────────
// INFORMES Y AUDITORÍAS (Markdown)
// ─────────────────────────────────────────────
const INFORMES_DIR = 'C:\\Credifuturo\\Informes';

// Los ~230 documentos técnicos de INFORMES_DIR (auditorías de seguridad, planes de
// incidentes, migraciones de datos) viven solo en la máquina Windows del admin — esa
// carpeta no existe en Railway (producción), y no queremos que documentos internos
// se empaqueten en el build. Los informes que sí deben verse en producción (los
// compartidos con Junta) se guardan aparte, dentro del repo, para que viajen con
// cada despliegue.
const SHARED_INFORMES_DIR = path.join(__dirname, '..', 'shared-informes');

// La carpeta Informes/ tiene ~230 documentos técnicos pensados para el admin, no para
// consulta general de la Junta. Leonardo y Xiomara (Junta, no-admin) solo deben ver lo
// que se comparte explícitamente con ellos — hoy, solo este informe. Agregar aquí cada
// nuevo documento que se quiera compartir con Junta, y copiar el archivo también a
// SHARED_INFORMES_DIR para que esté disponible en producción.
const JUNTA_INFORMES_VISIBLES = new Set([
    'Interes_Proporcional_Retanqueos.pdf',
    'Abonos_Extraordinarios_a_Capital.pdf',
]);

// ── Informes de un socio concreto ───────────────────────────────────────────
//
// Los dos informes de arriba son institucionales: explican una regla del fondo y
// valen igual para todos. Lo que entra aquí es distinto — el detalle del crédito
// de UNA persona— y por eso necesita dos cosas que el modelo anterior no tenía:
//
//   · vivir donde no lo borre el próximo despliegue. `INFORMES_DIR` apunta a una
//     ruta de Windows que en Railway no existe, y `shared-informes/` viaja en la
//     imagen: un archivo escrito ahí en caliente desaparece al redesplegar. Se
//     anclan al volumen, junto a las copias de seguridad, por la misma razón que
//     el registro de accesos tuvo que dejar de vivir en un fichero suelto.
//   · saber de quién son. El registro va en AppSettings y se indexa por CÉDULA,
//     no por id: la cédula es la que el fondo usa para identificar a la persona
//     en todas partes, y así un informe sigue apuntando al socio correcto aunque
//     la base se restaure desde otra copia.
const {
    INFORMES_SOCIO_DIR, leerRegistroInformes, registrarInformeSocio,
} = require('../services/informeAbono');

function puedeVerInformeSocio(user, meta) {
    if (!meta) return false;
    if (user?.role === 'admin' || isJuntaMember(user)) return true;
    // Retirado: explicaba un abono que se revirtió. Sigue existiendo para quien
    // gobierna —es lo que el fondo le dijo al socio—, pero a él ya no se le
    // muestra un documento con cifras que dejaron de ser las suyas.
    if (meta.retiradoEl) return false;
    return String(meta.cedula || '') === String(user?.cedula || '');
}

function findInformePath(name) {
    const sharedPath = path.join(SHARED_INFORMES_DIR, name);
    if (fs.existsSync(sharedPath)) return sharedPath;
    const localPath = path.join(INFORMES_DIR, name);
    if (fs.existsSync(localPath)) return localPath;
    // Los generados por el sistema viven en el volumen, no en la imagen.
    const volumenPath = path.join(INFORMES_SOCIO_DIR, name);
    if (fs.existsSync(volumenPath)) return volumenPath;
    return null;
}

router.get('/informes', async (req, res) => {
    try {
        const esAdmin = req.user?.role === 'admin';
        const esJunta = isJuntaMember(req.user);
        const registro = await leerRegistroInformes();
        const vistos = new Set();
        const reports = [];

        // Un archivo es PERSONAL si está en el registro; si no, es institucional.
        // Se decide por el registro y no por dónde está guardado, porque el de
        // Gimena nació a mano y vive junto a los institucionales: la carpeta no
        // dice de quién es un documento, el registro sí.
        const agregar = (dir, f) => {
            if (vistos.has(f)) return;
            if (!(f.endsWith('.md') || f.endsWith('.txt') || f.endsWith('.pdf'))) return;
            const meta = registro[f];

            if (meta) {
                if (!puedeVerInformeSocio(req.user, meta)) return;
            } else {
                // Institucional: del gerente y de la Junta. Antes bastaba con
                // estar autenticado porque la ruta ya era exclusiva de la Junta;
                // al abrirla a todos los socios, esa condición tenía que subir
                // aquí — si no, cualquiera vería los documentos de gobierno.
                if (!(esAdmin || (esJunta && JUNTA_INFORMES_VISIBLES.has(f)))) return;
            }

            const stat = fs.statSync(path.join(dir, f));
            vistos.add(f);
            reports.push({
                name: f,
                createdAt: meta?.generadoEl ? new Date(meta.generadoEl) : stat.birthtime,
                updatedAt: stat.mtime,
                ...(meta ? {
                    personal: true, titulo: meta.titulo || null, socio: meta.socio || null,
                    cedula: meta.cedula || null, idVm: meta.idVm || null, resumen: meta.resumen || null,
                    // Quien gobierna lo sigue recibiendo; los menús de "lo mío"
                    // lo descartan con esta marca.
                    ...(meta.retiradoEl ? { retirado: true, motivoRetiro: meta.motivoRetiro || null } : {}),
                } : {}),
            });
        };

        for (const dir of [SHARED_INFORMES_DIR, INFORMES_DIR, INFORMES_SOCIO_DIR]) {
            if (!fs.existsSync(dir)) continue;
            for (const f of fs.readdirSync(dir)) agregar(dir, f);
        }

        reports.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        res.json(reports);
    } catch (err) {
        console.error('Error al listar informes:', err);
        res.status(500).json({ error: 'Error al listar informes' });
    }
});

router.get('/informes/:name', async (req, res) => {
    try {
        const { name } = req.params;
        if (name.includes('..') || name.includes('/') || name.includes('\\')) {
            return res.status(400).json({ error: 'Nombre de archivo inválido' });
        }
        // Mismo criterio que el listado: el registro decide de quién es.
        const meta = (await leerRegistroInformes())[name];
        const permitido = meta
            ? puedeVerInformeSocio(req.user, meta)
            : (req.user?.role === 'admin' || (isJuntaMember(req.user) && JUNTA_INFORMES_VISIBLES.has(name)));
        if (!permitido) {
            // Al dueño de un informe retirado se le dice por qué no abre: el
            // aviso que recibió en su día sigue enlazando aquí, y un "no tienes
            // acceso" sobre un documento que era suyo no explica nada.
            if (meta?.retiradoEl && String(meta.cedula || '') === String(req.user?.cedula || '')) {
                return res.status(410).json({
                    error: 'Este informe se retiró: el abono a capital que explicaba fue revertido y sus cifras ya no corresponden a tu crédito.',
                });
            }
            return res.status(403).json({ error: 'No tienes acceso a este informe.' });
        }
        const filePath = findInformePath(name);
        if (!filePath) {
            return res.status(404).json({ error: 'Informe no encontrado' });
        }
        // Los .pdf se sirven como binario (el visor los pide con responseType: 'blob'
        // desde el frontend, igual que la descarga de soportes); .md/.txt siguen el
        // contrato JSON existente que ya consume el visor de Markdown.
        if (name.endsWith('.pdf')) {
            res.set('Content-Type', 'application/pdf');
            res.set('Content-Disposition', `inline; filename="${name}"`);
            return res.send(fs.readFileSync(filePath));
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        res.json({ name, content });
    } catch (err) {
        console.error('Error al leer informe:', err);
        res.status(500).json({ error: 'Error al leer informe' });
    }
});

router.delete('/informes/:name', async (req, res) => {
    try {
        const { name } = req.params;
        if (name.includes('..') || name.includes('/') || name.includes('\\')) {
            return res.status(400).json({ error: 'Nombre de archivo inválido' });
        }
        const filePath = findInformePath(name);
        if (filePath) {
            fs.unlinkSync(filePath);
        }
        res.json({ success: true });
    } catch (err) {
        console.error('Error al eliminar informe:', err);
        res.status(500).json({ error: 'Error al eliminar informe' });
    }
});

// ─────────────────────────────────────────────
// REGISTROS DE ACCESO (AUDITORÍA) — A09
// Lee logs/security.log (eventos LOGIN_*, PASSWORD_*, alertas de fuerza
// bruta) y los enriquece con el nombre/código del socio para que el
// administrador pueda auditar el uso del portal. Nunca incluye contraseñas:
// el logger ya las redacta antes de escribir al archivo.
// ─────────────────────────────────────────────
const ACCESS_LOG_EVENTS = new Set([
    'LOGIN_SUCCESS',
    'LOGIN_FAIL_USER_NOT_FOUND',
    'LOGIN_FAIL_BAD_PASSWORD',
    'LOGIN_FAIL_DEACTIVATED',
    'ALERT_BRUTE_FORCE_SUSPECTED',
    'PASSWORD_CHANGED',
    'PASSWORD_CHANGE_FAIL_BAD_CURRENT',
    'PASSWORD_RESET_REQUESTED',
    'PASSWORD_RESET_BY_ADMIN',
]);

// Lee eventos de la tabla SecurityEvents y los devuelve en el mismo formato
// plano que tenían las líneas del archivo, para que el resto del endpoint no
// tenga que saber de dónde salieron.
async function leerEventos(tipos, limit) {
    const SecurityEvent = require('../models/SecurityEvent');
    const filas = await SecurityEvent.findAll({
        where: { event: { [require('sequelize').Op.in]: [...tipos] } },
        order: [['ts', 'DESC'], ['id', 'DESC']],
        limit,
    });
    return filas.map(f => {
        let extra = {};
        if (f.extra) { try { extra = JSON.parse(f.extra); } catch { /* fila antigua o truncada */ } }
        return {
            ts: new Date(f.ts).toISOString(),
            event: f.event,
            userId: f.userId ?? undefined,
            targetClientId: f.targetClientId ?? undefined,
            cedula: f.cedula ?? undefined,
            role: f.role ?? undefined,
            ip: f.ip ?? undefined,
            mustChangePassword: f.mustChangePassword ?? undefined,
            ...extra,
        };
    });
}

router.get('/logs/access', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);

        // Antes esto se leía de logs/security.log. Ese archivo vive en el disco
        // del contenedor, que en Railway se borra en cada despliegue: la
        // pantalla aparecía vacía o recortada al día siguiente de cada subida.
        // La tabla está en el volumen persistente, junto a la base.
        const entries = await leerEventos(ACCESS_LOG_EVENTS, limit);

        const ids = [...new Set(entries.map(e => e.userId || e.targetClientId).filter(Boolean))];
        const clients = ids.length
            ? await Client.findAll({
                where: { id: ids },
                attributes: ['id', 'name', 'apellido1', 'apellido2', 'customerId', 'cedula', 'role']
            })
            : [];
        const clientMap = new Map(clients.map(c => [c.id, c]));

        // Para la sesión de inicio más reciente de cada socio, estimamos
        // cuánto tiempo lleva conectado comparando con su última actividad
        // registrada (en memoria desde el último reinicio del servidor).
        const seenLoginUsers = new Set();
        const now = Date.now();

        const data = entries.map(({ ts, event, userId, targetClientId, cedula, role, ip, mustChangePassword, ...extra }) => {
            const id = userId || targetClientId || null;
            const c = id ? clientMap.get(id) : null;

            let sessionDurationMin = null;
            let online = false;
            if (event === 'LOGIN_SUCCESS' && id && !seenLoginUsers.has(id)) {
                seenLoginUsers.add(id);
                const last = getLastActivity(id);
                const loginMs = new Date(ts).getTime();
                if (last && last >= loginMs) {
                    sessionDurationMin = Math.round((last - loginMs) / 60000);
                    online = (now - last) < 3 * 60 * 1000;
                }
            }

            return {
                ts,
                event,
                userId: id,
                cedula: c?.cedula || cedula || null,
                nombre: c ? `${c.name} ${c.apellido1 || ''} ${c.apellido2 || ''}`.trim() : null,
                customerId: c?.customerId || null,
                role: c?.role || role || null,
                ip: ip || null,
                mustChangePassword: mustChangePassword ?? null,
                sessionDurationMin,
                online,
                extra
            };
        });

        res.json({ data });
    } catch (err) {
        console.error('logs/access error:', err);
        res.status(500).json({ error: 'Error al leer registros de acceso.' });
    }
});

// ─────────────────────────────────────────────
// EVENTOS DE ATAQUE AL SISTEMA — A07/A09
// Subconjunto de logs/security.log correspondiente a intentos de vulnerar
// el sistema (no auditoría de uso legítimo): logins fallidos, cambios de
// contraseña fallidos, alertas de fuerza bruta y bloqueos por rate-limit.
// Endpoint separado de /logs/access a propósito, para no mezclar
// "auditoría de acceso" con "eventos de ataque" en la misma lista.
// ─────────────────────────────────────────────
const ATTACK_LOG_EVENTS = new Set([
    'LOGIN_FAIL_USER_NOT_FOUND',
    'LOGIN_FAIL_BAD_PASSWORD',
    'LOGIN_FAIL_DEACTIVATED',
    'PASSWORD_CHANGE_FAIL_BAD_CURRENT',
    'ALERT_BRUTE_FORCE_SUSPECTED',
    'ALERT_RATE_LIMIT_LOGIN',
    'ALERT_RATE_LIMIT_RESET',
]);

const ATTACK_SEVERITY = {
    LOGIN_FAIL_USER_NOT_FOUND: 'media',
    LOGIN_FAIL_BAD_PASSWORD: 'media',
    LOGIN_FAIL_DEACTIVATED: 'baja',
    PASSWORD_CHANGE_FAIL_BAD_CURRENT: 'baja',
    ALERT_BRUTE_FORCE_SUSPECTED: 'alta',
    ALERT_RATE_LIMIT_LOGIN: 'alta',
    ALERT_RATE_LIMIT_RESET: 'media',
};

router.get('/logs/security-events', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);
        const entries = await leerEventos(ATTACK_LOG_EVENTS, limit);

        const ids = [...new Set(entries.map(e => e.userId).filter(Boolean))];
        const clients = ids.length
            ? await Client.findAll({
                where: { id: ids },
                attributes: ['id', 'name', 'apellido1', 'apellido2', 'customerId', 'cedula', 'role']
            })
            : [];
        const clientMap = new Map(clients.map(c => [c.id, c]));

        const data = entries.map(({ ts, event, userId, cedula, ip, ...extra }) => {
            const c = userId ? clientMap.get(userId) : null;
            return {
                ts,
                event,
                severity: ATTACK_SEVERITY[event] || 'media',
                userId: userId || null,
                cedula: c?.cedula || cedula || null,
                nombre: c ? `${c.name} ${c.apellido1 || ''} ${c.apellido2 || ''}`.trim() : null,
                customerId: c?.customerId || null,
                ip: ip || null,
                extra
            };
        });

        res.json({ data });
    } catch (err) {
        console.error('logs/security-events error:', err);
        res.status(500).json({ error: 'Error al leer eventos de seguridad.' });
    }
});

// ─────────────────────────────────────────────
// ENDPOINTS PARA SOCIOS (SOLO LECTURA)
// ─────────────────────────────────────────────

// GET /my/utilidades-estimadas — participación estimada del socio en la ganancia
// del fondo del AÑO ACTUAL. La referencia es la "Ganancia Total" del panel
// principal (misma composición y período por defecto que /dashboard-stats):
// intereses pagados + rendimiento Cta. NU (AppSettings) + recargos por mora.
// Base del reparto: ahorro mensual neto del año actual (por año ABONADO) de
// todos los socios activos. Sin ganancia o sin base, se responde null.
router.get('/my/utilidades-estimadas', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const AppSetting = require('../models/AppSetting');
        const currentYear = anioFondo();

        // ── Ganancia total del fondo (réplica del panel: sus mismos años por defecto en intereses) ──
        // Sin filtro esPrepago — mismo motivo que en /dashboard-stats: valorInteresesAmortizados
        // ya distingue lo condonado (0) de lo cobrado por días en un retanqueo (monto real).
        const interesesPagados = await LoanPayment.sum('valorInteresesAmortizados', {
            where: {
                estado: 'Pago',
                // El mismo período por defecto que /dashboard-stats (año en curso → último con cuotas sin pagar).
                fechaPagoMax: require('../services/aniosFondo').condicionAnios(Op, (await leerAniosFondo()).porDefecto)
            }
        }) || 0;
        const recargosMora = (parseFloat(await Saving.sum('valorAPenalizar', { where: recargoDelAnio(currentYear) })) || 0)
            // Más el recargo cobrado en cuotas de préstamo pagadas tarde (Tercer informe 2026).
            + (parseFloat(await require('../models/RecargoMoraCuota').sum('valorCobrado', {
                where: { fechaPago: { [Op.between]: [`${currentYear}-01-01`, `${currentYear}-12-31`] } },
            })) || 0);
        const rentabilidadNU = (await require('../services/nuPorAnio').leerNU(currentYear)).actual;
        const utilidades = Math.round(interesesPagados + rentabilidadNU + recargosMora);
        if (utilidades <= 0) return res.json({ ok: true, data: null });

        // ── Base del reparto: ahorro neto del año actual de socios activos ──
        const activos = await Client.findAll({ where: { estatus: 'Activo' }, attributes: ['id'] });
        const rows = await Saving.findAll({
            where: {
                type: NO_ES_APORTE_INICIAL(),
                clientId: { [Op.in]: activos.map(c => c.id) }
            },
            attributes: ['clientId', 'amount', 'valorAhorrado', 'anioAbonado', 'year']
        });
        const val = (s) => {
            const v = parseFloat(s.valorAhorrado);
            return v > 0 ? v : (parseFloat(s.amount) || 0);
        };
        let base = 0, propio = 0;
        for (const s of rows) {
            // Año abonado primero (período que cubre el pago); year como respaldo
            const yr = Number(s.anioAbonado || s.year);
            if (yr !== currentYear) continue;
            const x = val(s);
            base += x;
            if (s.clientId === req.user.id) propio += x;
        }
        if (base <= 0) return res.json({ ok: true, data: null });

        const participacion = propio / base;
        res.json({
            ok: true,
            data: {
                anio: currentYear,
                utilidades,
                componentes: {
                    intereses: Math.round(interesesPagados),
                    rentabilidadNU: Math.round(rentabilidadNU),
                    recargos: Math.round(recargosMora)
                },
                participacionPct: participacion * 100,
                valorEstimado: Math.round(participacion * utilidades)
            }
        });
    } catch (err) {
        console.error('my/utilidades-estimadas error:', err);
        res.status(500).json({ ok: false, error: 'Error al calcular la participación estimada.' });
    }
});

// GET /my/score-history — últimos 12 snapshots mensuales de los insumos del score.
// El cliente recalcula cada score con calcScore() (fuente única de la fórmula).
router.get('/my/score-history', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const ScoreSnapshot = require('../models/ScoreSnapshot');
        const rows = await ScoreSnapshot.findAll({
            where: { clientId: req.user.id },
            order: [['anio', 'DESC'], ['mes', 'DESC']],
            limit: 12
        });
        const data = rows.reverse().map(r => {
            let datos = {};
            try { datos = JSON.parse(r.datos); } catch { /* snapshot corrupto: se omite el detalle */ }
            return { anio: r.anio, mes: r.mes, datos };
        });
        res.json({ ok: true, data });
    } catch (err) {
        console.error('my/score-history error:', err);
        res.status(500).json({ ok: false, error: 'Error al leer el historial de score.' });
    }
});

router.get('/my/loan-capacity', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const analysis = await getLoanCapacityAnalysis(req.user.id);
        res.json(analysis);
    } catch (err) {
        console.error('my/loan-capacity error:', err);
        if (err.message === 'Socio no encontrado') {
            res.status(404).json({ error: err.message });
        } else {
            res.status(500).json({ error: err.message });
        }
    }
});

// Crear una solicitud de préstamo a partir de la simulación (socio)
router.post('/my/loan-requests', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const { Op } = require('sequelize');

        const existing = await LoanRequest.findOne({ where: { clientId: req.user.id, status: 'pending' } });
        if (existing) {
            return res.status(409).json({ error: 'Ya tienes una solicitud de préstamo pendiente de revisión.' });
        }

        const {
            amount, installments, monthlyRate,
            firstInstallment, lastInstallment, totalInterest, totalToPay, estimatedEndDate,
            scoreAtRequest, availableCapacityAtRequest, requiresVote,
            banco, cuentaAhorros, observaciones
        } = req.body;

        if (!amount || !installments || !monthlyRate) {
            return res.status(400).json({ error: 'Monto, plazo y tasa son obligatorios.' });
        }
        if (!banco || !cuentaAhorros) {
            return res.status(400).json({ error: 'Banco y número de cuenta de ahorros son obligatorios.' });
        }
        if (!observaciones || !observaciones.trim()) {
            return res.status(400).json({ error: 'Las observaciones son obligatorias.' });
        }

        const client = await Client.findByPk(req.user.id);
        if (!client) return res.status(404).json({ error: 'Socio no encontrado.' });

        const request = await LoanRequest.create({
            clientId: req.user.id,
            amount, installments, monthlyRate,
            firstInstallment, lastInstallment, totalInterest, totalToPay, estimatedEndDate,
            scoreAtRequest, availableCapacityAtRequest, requiresVote: !!requiresVote,
            banco, cuentaAhorros, observaciones: observaciones.trim()
        });

        const { sendLoanRequestNotification } = require('../services/EmailService');
        sendLoanRequestNotification(client, request).catch(err =>
            console.error('[EmailService] Error enviando notificación de solicitud de préstamo:', err.message)
        );

        // Notifica a los 3 miembros de la Junta Administrativa (gerente, subgerente,
        // tesorera) — cada uno debe votar por separado, ver PUT .../vote más abajo.
        const { notifyMany } = require('../services/NotificationService');
        const mensajeSolicitud = `${client.name} ${client.surname1 || ''} solicitó $${Math.round(Number(request.amount)).toLocaleString('es-CO')} a ${request.installments} cuota(s). Tu voto de la Junta está pendiente.`.trim();
        const admins = await Client.findAll({ where: { role: 'admin' }, attributes: ['id'] });
        const juntaNoAdmin = await Client.findAll({ where: { cedula: Array.from(JUNTA_CEDULAS) }, attributes: ['id'] });
        await notifyMany(admins.map(a => a.id), { type: 'loan_request_submitted', title: 'Nueva solicitud de préstamo', message: mensajeSolicitud, link: '/admin/loans/approvals' });
        await notifyMany(juntaNoAdmin.map(c => c.id), { type: 'loan_request_submitted', title: 'Nueva solicitud de préstamo', message: mensajeSolicitud, link: '/dashboard/junta-prestamos' });

        res.status(201).json({ ok: true, data: request });
    } catch (err) {
        console.error('my/loan-requests POST error:', err);
        res.status(500).json({ error: err.message });
    }
});

// Listar mis solicitudes de préstamo (socio)
router.get('/my/loan-requests', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const requests = await LoanRequest.findAll({
            where: { clientId: req.user.id },
            order: [['createdAt', 'DESC']]
        });
        res.json({ ok: true, data: requests });
    } catch (err) {
        console.error('my/loan-requests GET error:', err);
        res.status(500).json({ error: err.message });
    }
});

// ── Notificaciones en la app (campana) ──────────────────────────────────────

router.get('/my/notifications', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const Notification = require('../models/Notification');
        const notifications = await Notification.findAll({
            where: { clientId: req.user.id },
            order: [['createdAt', 'DESC']],
            limit: 30
        });
        const unreadCount = await Notification.count({ where: { clientId: req.user.id, isRead: false } });
        res.json({ ok: true, data: notifications, unreadCount });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/my/notifications/unread-count', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const Notification = require('../models/Notification');
        const unreadCount = await Notification.count({ where: { clientId: req.user.id, isRead: false } });
        res.json({ ok: true, unreadCount });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/my/notifications/:id/read', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const Notification = require('../models/Notification');
        const notification = await Notification.findOne({ where: { id: req.params.id, clientId: req.user.id } });
        if (!notification) return res.status(404).json({ error: 'Notificación no encontrada.' });
        if (!notification.isRead) await notification.update({ isRead: true, readAt: new Date() });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/my/notifications/read-all', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const Notification = require('../models/Notification');
        const [updated] = await Notification.update(
            { isRead: true, readAt: new Date() },
            { where: { clientId: req.user.id, isRead: false } }
        );
        res.json({ ok: true, updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/my/profile', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const client = await Client.findByPk(req.user.id, {
            attributes: { exclude: ['password'] }
        });
        if (!client) return res.status(404).json({ error: 'Socio no encontrado' });
        res.json(client);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/my/loans', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const loans = await DisbursedLoan.findAll({
            where: { clientId: req.user.id },
            include: [{ model: Client, attributes: ['customerId', 'name', 'surname1', 'surname2', 'cedula'] }],
            order: [['fechaPrestamo', 'DESC']],
            limit: 1000 // tope defensivo: acota el costo de la consulta ante un dato anómalo, sin afectar el uso real
        });

        const normalizedData = loans.map(l => {
            const raw = l.toJSON();
            const normalized = { ...raw };
            const c = raw.Client || raw.client;
            normalized.clientName = c ? `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim() : '';
            normalized.clientCedula = c ? c.cedula : '';
            normalized.clientCustomerId = c ? c.customerId : '';
            return normalized;
        });

        res.json({ ok: true, data: normalizedData, total: normalizedData.length });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

// ── Soporte de un movimiento en el extracto de «Mi cuenta» ───────────────
// El soporte (comprobante) lo sube la administración en Ahorros (savingId) o en
// Pagos (paymentId) y se guarda como BLOB en la tabla Soportes. Las rutas
// /savings/:id/soporte son de admin; el socio baja el suyo por aquí, con su
// sesión, y SOLO el de un movimiento que sea suyo.
const SOPORTE_SIN_ARCHIVO = ['id', 'originalName', 'mimeType', 'uploadedAt'];
const soporteResumen = (sop) => (sop ? { id: sop.id, name: sop.originalName || 'Soporte', mimeType: sop.mimeType || null } : null);

// Cada descarga lee un BLOB de hasta 10 MB: límite holgado para el uso real
// (un socio baja unos pocos) que acota un cliente en bucle o un token robado.
const soporteSocioLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas descargas seguidas. Espera unos minutos.' },
});

// Entrega el soporte de un movimiento PROPIO del socio. `Modelo` es Saving (ahorros y
// aportes iniciales, columna savingId) o LoanPayment (cuotas de préstamo, columna
// paymentId). El movimiento se busca por id Y por el socio del token: si es de otro
// socio la respuesta es la misma que si no existiera (404), así no se confirma que exista.
// Vale también para el admin, pero solo con SUS movimientos: es su propia cuenta de socio.
const enviarSoporteDelSocio = (Modelo, columna) => async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ ok: false, error: 'Soporte no encontrado' });
        const mov = await Modelo.findOne({ where: { id, clientId: req.user.id }, attributes: ['id'] });
        if (!mov) return res.status(404).json({ ok: false, error: 'Soporte no encontrado' });
        const soporte = await Soporte.findOne({ where: { [columna]: mov.id } });
        if (!soporte) return res.status(404).json({ ok: false, error: 'Este movimiento no tiene soporte' });
        res.setHeader('Content-Type', soporte.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(soporte.originalName)}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.send(soporte.data);
    } catch (err) {
        console.error('Error al descargar soporte del socio:', err);
        res.status(500).json({ ok: false, error: 'No se pudo descargar el soporte' });
    }
};

// GET /my/savings/:id/soporte — soporte de un ahorro o aporte inicial propio (extracto de «Mi cuenta»).
router.get('/my/savings/:id/soporte', soporteSocioLimiter, verifyToken, requireFreshPassword, requireRole('user', 'admin'),
    enviarSoporteDelSocio(Saving, 'savingId'));

// GET /my/payments/:id/soporte — soporte de una cuota de préstamo propia («Mis Créditos»).
router.get('/my/payments/:id/soporte', soporteSocioLimiter, verifyToken, requireFreshPassword, requireRole('user', 'admin'),
    enviarSoporteDelSocio(LoanPayment, 'paymentId'));

router.get('/my/savings', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const { Op } = require('sequelize');
        const savings = await Saving.findAll({
            where: { clientId: req.user.id, type: NO_ES_APORTE_INICIAL() },
            include: [
                { model: Client, attributes: ['customerId', 'name', 'surname1', 'surname2', 'cedula'] },
                // Solo los datos del soporte, nunca el binario: el extracto de «Mi cuenta» muestra
                // si cada movimiento tiene soporte y lo baja aparte con GET /my/savings/:id/soporte.
                { model: Soporte, attributes: SOPORTE_SIN_ARCHIVO, required: false },
            ],
            order: [['date', 'DESC']],
            limit: 1000 // tope defensivo: acota el costo de la consulta ante un dato anómalo, sin afectar el uso real
        });

        const normalizedData = savings.map(s => {
            const raw = s.toJSON();
            const normalized = { ...raw };
            const c = raw.Client || raw.client;
            normalized.clientName = c ? `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim() : '';
            normalized.clientCedula = c ? c.cedula : '';
            normalized.clientCustomerId = c ? c.customerId : '';
            normalized.soporte = soporteResumen(raw.Soporte || raw.soporte);
            delete normalized.Soporte;
            return normalized;
        });

        res.json({ ok: true, data: normalizedData, total: normalizedData.length });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.get('/my/initial-contributions', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const contributions = await Saving.findAll({
            where: { clientId: req.user.id, type: 'Aporte Inicial' },
            include: [
                { model: Client, attributes: ['customerId', 'name', 'surname1', 'surname2', 'cedula'] },
                { model: Soporte, attributes: SOPORTE_SIN_ARCHIVO, required: false },
            ],
            order: [['date', 'DESC']],
            limit: 1000 // tope defensivo: acota el costo de la consulta ante un dato anómalo, sin afectar el uso real
        });

        const normalizedData = contributions.map(s => {
            const raw = s.toJSON();
            const normalized = { ...raw };
            const c = raw.Client || raw.client;
            normalized.clientName = c ? `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim() : '';
            normalized.clientCedula = c ? c.cedula : '';
            normalized.clientCustomerId = c ? c.customerId : '';
            normalized.soporte = soporteResumen(raw.Soporte || raw.soporte);
            delete normalized.Soporte;
            return normalized;
        });

        res.json({ ok: true, data: normalizedData, total: normalizedData.length });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.get('/my/payments', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const payments = await LoanPayment.findAll({
            where: { clientId: req.user.id },
            include: [
                { model: Client, attributes: ['customerId', 'name', 'surname1', 'surname2', 'cedula'] },
                // Solo los datos del soporte (sin el binario); «Mis Créditos» lo baja con GET /my/payments/:id/soporte.
                { model: Soporte, attributes: SOPORTE_SIN_ARCHIVO, required: false },
            ],
            limit: 1000 // tope defensivo: acota el costo de la consulta ante un dato anómalo, sin afectar el uso real
        });

        // ── Corrección día/mes invertido en fechaPagoMax ────────────────────
        // Import histórico: ~81/163 cuotas del fondo tienen fechaPagoMax con
        // día y mes intercambiados respecto a mesPago (ej. mesPago="Agosto"
        // pero fechaPagoMax="2026-09-08" en vez de "2026-08-09"). Ya existe
        // esta misma corrección para moraCarteraEP/carteraDia (ver
        // getLoanCapacityAnalysis y /dashboard-stats) pero nunca se aplicaba
        // a la fecha cruda que este endpoint devuelve — por eso "próxima
        // cuota" en Mi Panel podía mostrar el mes equivocado aunque la cuota
        // identificada como "próxima" fuera la correcta.
        const monthsLower = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
        const safeParseDate = (dateVal, mesRef) => {
            if (!dateVal) return null;
            let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
            if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];
            const parts = dateStr.split('-');
            if (parts.length !== 3) return new Date(dateStr + 'T00:00:00');
            const [y, m, d] = parts.map(Number);
            if (mesRef) {
                const targetIdx = monthsLower.indexOf(mesRef.toLowerCase().trim()) + 1;
                if (targetIdx > 0) {
                    if (m === targetIdx) return new Date(y, m - 1, d);
                    if (d === targetIdx) return new Date(y, d - 1, m); // día/mes invertidos
                }
            }
            return new Date(dateStr + 'T00:00:00');
        };
        const toISODate = (d) => {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        };

        const normalizedData = payments.map(p => {
            const raw = p.toJSON();
            const normalized = { ...raw };
            const c = raw.Client || raw.client;
            normalized.clientName = c ? `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim() : '';
            normalized.clientCedula = c ? c.cedula : '';
            normalized.clientCustomerId = c ? c.customerId : '';

            const fechaCorregida = safeParseDate(raw.fechaPagoMax, raw.mesPago);
            if (fechaCorregida) {
                normalized.fechaPagoMax = toISODate(fechaCorregida);
            }
            normalized.fechaPago = normalized.fechaPagoMax; // Ensure frontend gets fechaPago
            normalized.soporte = soporteResumen(raw.Soporte || raw.soporte);
            delete normalized.Soporte;

            return normalized;
        });

        // Reordenar por la fecha YA corregida (el orden crudo de la BD podía
        // quedar mal si el intercambio día/mes alteraba el orden relativo).
        normalizedData.sort((a, b) => new Date(b.fechaPagoMax || 0) - new Date(a.fechaPagoMax || 0));

        res.json({ ok: true, data: normalizedData, total: normalizedData.length });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.get('/my/balance', verifyToken, requireFreshPassword, requireRole('user', 'admin'), async (req, res) => {
    try {
        const clientId = req.user.id;
        const totalSavings = await Saving.sum('amount', { where: { clientId } }) || 0;

        // Misma definición que la ficha del admin: capital pendiente de los préstamos vigentes.
        // Antes aquí se sumaban las cuotas pendientes (capital + intereses futuros), otra cifra con el mismo nombre.
        const deuda = await deudaDelSocio(clientId);
        const balance = totalSavings;

        res.json({
            balance: parseFloat(balance).toFixed(2),
            debt: parseFloat(deuda.total).toFixed(2),
            debtCapital: parseFloat(deuda.capital).toFixed(2),
            debtIntereses: parseFloat(deuda.intereses).toFixed(2),
            totalSavings: parseFloat(totalSavings).toFixed(2),
            prestamosVigentes: deuda.prestamos
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Panel Ejecutivo (beta): agregados financieros del fondo ───────────────
// Indicadores del plan de mejora del Panel Principal: concentración de cartera,
// eficiencia de recaudo YTD, calendario de vencimientos, penetración de crédito
// y series por año (baselines dinámicos — reemplazan las constantes 2025 del código).
router.get('/executive-stats', async (req, res) => {
    try {
        const sequelize = require('../config/database');
        const { QueryTypes } = require('sequelize');
        const q = (sql) => sequelize.query(sql, { type: QueryTypes.SELECT });

        const [
            carteraRows, recaudoYtdRows, topDeudores, vencimientos,
            penetracionRows, ahorroAnio, colocacionAnio, interesesAnio, flujo30Rows, tasasPrestamo
        ] = await Promise.all([
            // Cartera pendiente: vigente vs vencida (PAR).
            //
            // Se traen las cuotas y se clasifican en JS, no con date() en SQL. Tres
            // motivos, y los tres inflaban la cifra que el Centro de Alertas publica
            // como "cartera vencida — revisar cuotas en mora EP":
            //
            //  1. LA FECHA. Las cuotas importadas guardan fechaPagoMax como
            //     YYYY-DD-MM —día y mes al revés—, y cuando ambas posiciones son
            //     <= 12 SQLite la acepta sin protestar y la lee cambiada. Una cuota
            //     que vence el 5 de noviembre, guardada como '2026-05-11', se lee
            //     como 11 de mayo: ya pasada. `mesPago` es el dato explícito que
            //     desambigua, y es lo que ya usan la matriz de cuotas y el cálculo
            //     de mora EP; este SQL era el único sitio que lo ignoraba.
            //  2. EL PRÉSTAMO QUE YA NO ESTÁ. La base de producción es anterior a
            //     la FK LoanPayments→DisbursedLoans, así que arrastra cuotas cuyo
            //     préstamo se borró (de ahí la pantalla de préstamos huérfanos).
            //     Nadie va a cobrar una cuota de un crédito que no existe.
            //  3. LA CUOTA YA PAGADA. Una fila puede seguir en 'Pendiente' con
            //     valorCuotaPago > 0. El cálculo de mora EP ya la descarta.
            //
            // Es la misma definición que bloquea un desembolso por mora. Que la
            // alerta contara distinto que la regla que frena el dinero es
            // exactamente la clase de discrepancia que este panel existe para no
            // tener: una alarma que nadie puede cuadrar deja de mirarse.
            q(`SELECT p.id, p.clientId clientId, p.fecha_pago_max fechaPagoMax, p.mes_pago mesPago,
                      p.valor_cuota_variable valor, p.valor_cuota_pago pagado,
                      p.id_vm idVm, (SELECT COUNT(*) FROM DisbursedLoans d WHERE d.id_vm = p.id_vm) tienePrestamo
               FROM LoanPayments p WHERE p.estado='Pendiente'`),
            // Recaudo del año: cuotas con vencimiento ya cumplido este año, por estado.
            //
            // En lo pagado se suma lo REALMENTE recibido, igual que
            // `totalCuotasPagadas` en /dashboard-stats. Sumando el valor de la
            // cuota, el excedente que un socio abonaba a capital entraba en el
            // recaudo del Panel Principal y no en el de este: dos paneles con dos
            // cifras para el mismo dinero. Y se dejan fuera las cuotas que un
            // abono anuló (valor cero), que no son pagos y subían la eficiencia.
            q(`SELECT estado, COUNT(*) n,
                      ROUND(SUM(CASE WHEN estado IN ('Pago','Abono') AND valor_cuota_pago > 0
                                     THEN valor_cuota_pago ELSE valor_cuota_variable END)) valor
               FROM LoanPayments
               WHERE strftime('%Y', fecha_pago_max) = '${hoyISOFondo().slice(0, 4)}'
                 AND date(fecha_pago_max) <= date('${hoyISOFondo()}')
                 AND NOT (COALESCE(es_prepago, 0) = 1 AND COALESCE(valor_cuota_variable, 0) = 0
                          AND COALESCE(valor_cuota_pago, 0) = 0)
               GROUP BY estado`),
            // Concentración: saldo pendiente por deudor (orden descendente).
            // nombre replica exactamente la construcción de clientName en /payments/list
            // (name + apellido1 + apellido2) para que el drill-down por socio pueda
            // armar el mismo "socioKey" y hacer match exacto al navegar con filtros.
            q(`SELECT lp.clientId, c.cedula,
                      TRIM(c.name || ' ' || COALESCE(c.apellido1,'') || ' ' || COALESCE(c.apellido2,'')) nombre,
                      ROUND(SUM(lp.valor_cuota_variable)) saldo
               FROM LoanPayments lp JOIN Clients c ON c.id = lp.clientId
               WHERE lp.estado='Pendiente'
               GROUP BY lp.clientId ORDER BY saldo DESC`),
            // Calendario de vencimientos: cuotas pendientes por mes (próximos 6 meses)
            q(`SELECT strftime('%Y-%m', fecha_pago_max) mes, COUNT(*) cuotas,
                      ROUND(SUM(valor_cuota_variable)) valor
               FROM LoanPayments
               WHERE estado='Pendiente'
                 AND date(fecha_pago_max) >= date('${hoyISOFondo()}','start of month')
                 AND date(fecha_pago_max) < date('${hoyISOFondo()}','start of month','+6 month')
               GROUP BY 1 ORDER BY 1`),
            // Penetración de crédito
            q(`SELECT (SELECT COUNT(DISTINCT clientId) FROM LoanPayments WHERE estado='Pendiente') conCredito,
                      (SELECT COUNT(*) FROM Clients WHERE estatus='Activo' AND role IN ('user','admin')) activos`),
            // Ahorro por año: la MISMA cuenta que el Panel Principal (services/ahorroPorAnio.js). Antes sumaba `amount`
            // con los negativos dentro y sin los aportes, así que una devolución le restaba ahorro a un año ahorrado.
            ahorroPorAnioDelFondo(),
            // Colocación de créditos por año
            q(`SELECT anio_desembolso anio, COUNT(*) creditos,
                      ROUND(SUM(COALESCE(valor_prestado, monto))) total
               FROM DisbursedLoans GROUP BY anio_desembolso ORDER BY anio`),
            // Intereses por año de vencimiento y estado (cobrados vs agendados)
            q(`SELECT strftime('%Y', fecha_pago_max) anio, estado,
                      ROUND(SUM(valor_intereses_amortizados)) intereses
               FROM LoanPayments WHERE estado IN ('Pago','Abono','Pendiente')
               GROUP BY 1, 2 ORDER BY 1`),
            // Flujo esperado próximos 30 días
            q(`SELECT COUNT(*) cuotas, ROUND(SUM(valor_cuota_variable)) valor
               FROM LoanPayments WHERE estado='Pendiente'
                 AND date(fecha_pago_max) BETWEEN date('${hoyISOFondo()}') AND date('${hoyISOFondo()}','+30 day')`),
            // Tasa mensual de cada préstamo, para la tasa promedio ponderada por lo que se debe (diferencial vs NU).
            q(`SELECT id_vm idVm, interes_mensual tasa FROM DisbursedLoans WHERE interes_mensual > 0`),
        ]);

        // Clasificación de la cartera con el criterio real de mora (ver la consulta).
        const hoyCartera = diaEnBogota(new Date());
        const vigente = { cuotas: 0, valor: 0 };
        const vencida = { cuotas: 0, valor: 0 };
        // Lo que se descarta y por qué: sin esto, la corrección sería otra cifra
        // sin explicación, que es el problema que se está arreglando.
        const descartes = { huerfanas: { n: 0, valor: 0 }, yaPagadas: { n: 0, valor: 0 }, fechaCorregida: { n: 0, valor: 0 } };
        // Saldo de cada socio con los mismos descartes: la concentración se mide sobre esta base y no sobre
        // la suma bruta de la consulta de deudores, que incluía huérfanas y cuotas ya pagadas.
        const saldoPorSocio = new Map();
        // Lo que se debe de cada préstamo (tasa promedio) y la antigüedad de lo vencido (provisión sugerida).
        const saldoPorPrestamo = new Map();
        const antiguedad = indicadoresCartera.antiguedadVacia();

        for (const c of carteraRows) {
            const valor = Number(c.valor) || 0;
            if (!c.tienePrestamo) { descartes.huerfanas.n++; descartes.huerfanas.valor += valor; continue; }
            if (Number(c.pagado) > 0) { descartes.yaPagadas.n++; descartes.yaPagadas.valor += valor; continue; }

            const cruda = c.fechaPagoMax ? new Date(`${String(c.fechaPagoMax).slice(0, 10)}T00:00:00`) : null;
            const buena = safeParseDateAdmin(c.fechaPagoMax, c.mesPago) || cruda;
            if (cruda && buena && cruda.getTime() !== buena.getTime()) {
                descartes.fechaCorregida.n++; descartes.fechaCorregida.valor += valor;
            }
            const destino = (buena && buena < hoyCartera) ? vencida : vigente;
            destino.cuotas++; destino.valor += valor;
            const socio = String(c.clientId);
            saldoPorSocio.set(socio, (saldoPorSocio.get(socio) || 0) + valor);
            const prestamo = String(c.idVm || '').trim();
            if (prestamo) saldoPorPrestamo.set(prestamo, (saldoPorPrestamo.get(prestamo) || 0) + valor);
            if (destino === vencida) {
                indicadoresCartera.sumarAntiguedad(antiguedad, indicadoresCartera.diasVencida(buena, hoyCartera), valor);
            }
        }
        vigente.valor = Math.round(vigente.valor);
        vencida.valor = Math.round(vencida.valor);
        const carteraTotal = vigente.valor + vencida.valor;

        const pagadasYtd = recaudoYtdRows
            .filter(r => r.estado === 'Pago' || r.estado === 'Abono')
            .reduce((s, r) => ({ n: s.n + (r.n || 0), valor: s.valor + (r.valor || 0) }), { n: 0, valor: 0 });
        const vencidasSinPago = recaudoYtdRows.find(r => r.estado === 'Pendiente') || { n: 0, valor: 0 };
        const cuotasExigidas = pagadasYtd.n + (vencidasSinPago.n || 0);

        // A01 (Broken Access Control): esta ruta es de lectura para CUALQUIER socio
        // autenticado (READ_ONLY_FOR_ALL) porque el Panel Ejecutivo ahora se muestra
        // también en /dashboard/fondo (Nuestro Fondo). El top3/top3Pct se calcula aquí para
        // todos, pero el detalle "quién debe cuánto" (nombre + cédula + saldo de cada
        // deudor) SOLO se incluye si quien pide es admin — filtrar esto solo en el
        // frontend no basta, cualquier socio podría llamar este endpoint directo y leer
        // los datos de otros socios en la respuesta JSON aunque la UI no los muestre.
        const isAdminReq = req.user?.role === 'admin';
        const deudores = rehacerConcentracion(topDeudores, saldoPorSocio);
        const { suma: top3, pct: top3Pct } = pesoMayores(deudores, carteraTotal, 3);
        const antiguedadCartera = indicadoresCartera.cerrarAntiguedad(antiguedad);
        const tasaPrestamo = indicadoresCartera.tasaPonderada(saldoPorPrestamo, tasasPrestamo);
        // Penetración: socios con saldo real (sin cuotas huérfanas ni ya pagadas), la misma base que la cartera.
        // Antes contaba a cualquiera con una fila en 'Pendiente', aunque fuera de un préstamo que ya no existe.
        const penetracionBase = penetracionRows[0] || { conCredito: 0, activos: 0 };
        const penetracion = { conCredito: deudores.length, activos: penetracionBase.activos || 0 };

        res.json({
            generadoEl: new Date().toISOString(),
            cartera: {
                total: carteraTotal,
                vigente: vigente.valor || 0,
                vencida: vencida.valor || 0,
                cuotasPendientes: (vigente.cuotas || 0) + (vencida.cuotas || 0),
                parPct: carteraTotal > 0 ? +(((vencida.valor || 0) / carteraTotal) * 100).toFixed(1) : 0,
                // Antigüedad de lo vencido por tramos y la reserva sugerida (más vieja la deuda, más se reserva).
                antiguedad: antiguedadCartera,
                provisionSugerida: indicadoresCartera.provisionSugerida(antiguedadCartera),
                // Lo que quedó fuera del conteo y por qué. Una cifra que baja sin
                // explicación es tan difícil de defender como una que estaba mal:
                // con esto, la diferencia contra el dato anterior se puede cuadrar
                // fila por fila en vez de discutirse.
                descartes: {
                    huerfanas: { cuotas: descartes.huerfanas.n, valor: Math.round(descartes.huerfanas.valor) },
                    yaPagadas: { cuotas: descartes.yaPagadas.n, valor: Math.round(descartes.yaPagadas.valor) },
                    fechaCorregida: { cuotas: descartes.fechaCorregida.n, valor: Math.round(descartes.fechaCorregida.valor) },
                },
            },
            recaudoYtd: {
                pagadas: pagadasYtd.n,
                exigidas: cuotasExigidas,
                valorRecaudado: pagadasYtd.valor,
                eficienciaPct: cuotasExigidas > 0 ? +((pagadasYtd.n / cuotasExigidas) * 100).toFixed(1) : null,
            },
            top3,
            top3Pct,
            concentracion: isAdminReq ? deudores : undefined,
            vencimientos,
            flujo30dias: flujo30Rows[0] || { cuotas: 0, valor: 0 },
            penetracion,
            tasaPrestamo,
            series: {
                ahorroPorAnio: ahorroAnio,
                colocacionPorAnio: colocacionAnio,
                interesesPorAnio: interesesAnio,
            },
        });
    } catch (err) {
        console.error('executive-stats error:', err);
        res.status(500).json({ error: 'Error generando indicadores ejecutivos' });
    }
});

// ── Comparación entre años: serie MENSUAL por año ─────────────────────────
// Existe para corregir una comparación estructuralmente engañosa del Panel
// Principal: contrastaba el acumulado PARCIAL del año en curso contra el total
// COMPLETO (12 meses) del año anterior, así que el fondo aparecía "por debajo"
// aunque fuera mejor — un artefacto del calendario, no un resultado real.
//
// Con la serie mensual el frontend puede comparar al MISMO corte del calendario
// (ene–<mes actual> de cada año), que es la única comparación honesta, y además
// permite elegir interactivamente qué años contrastar.
//
// Nota sobre el rendimiento de la cuenta NU: no tiene serie mensual posible —
// el admin edita un único saldo acumulado, sin histórico. Se expone solo el
// cierre por año (AppSetting rentabilidadCajaNUCierre{año}) y se marca como
// `sinSerieMensual` para que la UI no finja una precisión que no existe.
// Cartera viva del fondo para el Panel Principal: capital en la calle y recaudo esperado mes a mes. SOLO admin
// (no está en ninguna tabla de acceso, así que cae en el requireRole('admin') por defecto). Las definiciones
// viven en services/carteraFondo.js; aquí solo se leen las filas y se resuelve el mes de cada cuota con
// safeParseDateAdmin, porque las importadas traen `fechaPagoMax` como YYYY-DD-MM.
router.get('/fund/cartera', async (req, res) => {
    try {
        const { ESTADOS_VIGENTES } = require('../services/deuda');
        const { recaudoPorMes, recaudoPorAnio, capitalEnLaCalle } = require('../services/carteraFondo');
        const { Op } = require('sequelize');
        const vivos = await DisbursedLoan.findAll({ where: { estado: { [Op.in]: ESTADOS_VIGENTES } }, raw: true });
        const ids = vivos.map(p => String(p.idVm ?? '').trim()).filter(Boolean);
        const filas = ids.length ? await LoanPayment.findAll({ where: { idVm: { [Op.in]: ids } }, raw: true }) : [];
        const porPrestamo = new Map(ids.map(id => [id, []]));
        for (const f of filas) { const k = String(f.idVm ?? '').trim(); if (porPrestamo.has(k)) porPrestamo.get(k).push(f); }

        const capital = capitalEnLaCalle(vivos.map(p => ({ valorPrestado: parseFloat(p.valorPrestado || p.monto || 0), cuotas: porPrestamo.get(String(p.idVm ?? '').trim()) || [] })));

        const sinPagar = [];
        for (const f of filas) {
            if (!porPrestamo.has(String(f.idVm ?? '').trim())) continue;
            if (String(f.estado ?? '').trim().toLowerCase() === 'pago' || f.esPrepago === true || f.esPrepago === 1) continue;
            const fecha = safeParseDateAdmin(f.fechaPagoMax, f.mesPago);
            const valor = Math.max(0, (parseFloat(f.valorCuotaVariable) || 0) - (parseFloat(f.valorCuotaPago) || 0));
            sinPagar.push({
                anio: fecha && !isNaN(fecha) ? fecha.getFullYear() : NaN,
                mes: fecha && !isNaN(fecha) ? fecha.getMonth() + 1 : NaN,
                valor,
                interes: parseFloat(f.valorInteresesAmortizados) || 0,
            });
        }
        res.json({ hoy: hoyISOFondo(), capitalEnLaCalle: capital, recaudo: recaudoPorMes(sinPagar, hoyISOFondo(), 6), recaudoPorAnio: recaudoPorAnio(sinPagar, hoyISOFondo()) });
    } catch (e) {
        console.error('[fund/cartera]', e);
        res.status(500).json({ error: 'No se pudo calcular la cartera del fondo' });
    }
});

router.get('/year-comparison', async (req, res) => {
    try {
        const sequelize = require('../config/database');
        const { QueryTypes, Op } = require('sequelize');
        const AppSetting = require('../models/AppSetting');
        const q = (sql) => sequelize.query(sql, { type: QueryTypes.SELECT });

        const hoy = ahoraFondo();
        const anioActual = hoy.getFullYear();
        const mesCorte = hoy.getMonth() + 1;
        const diaCorte = hoy.getDate();
        const inicioAnio = new Date(anioActual, 0, 1);
        const diaDelAnio = Math.max(1, Math.round((hoy - inicioAnio) / 86400000) + 1);
        const diasDelAnio = ((anioActual % 4 === 0 && anioActual % 100 !== 0) || anioActual % 400 === 0) ? 366 : 365;

        // Corte con precisión de DÍA para los intereses (LoanPayments.fecha_pago_max es
        // una fecha real). Mora y ahorro se acreditan por período mes/año (mesAbonado /
        // anioAbonado), sin día, así que su corte es por mes completo — simétrico en
        // ambos años, que es lo que importa para que la comparación sea justa.
        const corteMD = `${String(mesCorte).padStart(2, '0')}-${String(diaCorte).padStart(2, '0')}`;

        const [interesesMes, moraMes, ahorroMes, colocacionMes, interesesYtdRows, nuSettings, interesesAgendadosRows] = await Promise.all([
            // Intereses efectivamente cobrados, por año y mes de vencimiento.
            q(`SELECT CAST(strftime('%Y', fecha_pago_max) AS INTEGER) anio,
                      CAST(strftime('%m', fecha_pago_max) AS INTEGER) mes,
                      ROUND(SUM(valor_intereses_amortizados)) total
               FROM LoanPayments
               WHERE estado IN ('Pago','Abono') AND fecha_pago_max IS NOT NULL
               GROUP BY 1, 2 ORDER BY 1, 2`),
            // Mora: mismo criterio que baselines.mora en /dashboard-stats — el recargo
            // anual vive en registros 'Descuento Total Anual Penalizacion' (valorAPenalizar
            // en 0 y el monto real en `amount`, negativo); el resto son recargos mensuales.
            // Se agrupa por período ACREDITADO (anioAbonado/mesAbonado), no por fecha de
            // transacción, porque un descuento de 2025 puede registrarse en dic-2024.
            // El mes cae a `monthInt` cuando la fila no trae mesAbonado: el descuento de penalización que escribe «Repartir»
            // (origen PenalizacionReparto) no cubre ninguna cuota y va sin mes abonado; con CAST(NULL) quedaba fuera del
            // acumulado y la tarjeta «Cobros por Pagos Tardíos» no se movía (30 dic 2026).
            // Lo cobrado desde 2027 va al año y mes de la fecha de pago (services/recargoAhorro.js).
            q(`SELECT ${SQL_ANIO_RECARGO} anio,
                      ${SQL_MES_RECARGO} mes,
                      ROUND(SUM(CASE WHEN status = 'Descuento Total Anual Penalizacion'
                                     THEN ABS(amount) ELSE valorAPenalizar END)) total
               FROM Savings
               WHERE anioAbonado IS NOT NULL AND anioAbonado != ''
                 AND (valorAPenalizar > 0 OR status = 'Descuento Total Anual Penalizacion')
               GROUP BY 1, 2 ORDER BY 1, 2`),
            // Ahorro NETO acreditado por período (valorAhorrado = neto de penalización).
            q(`SELECT CAST(anioAbonado AS INTEGER) anio,
                      CAST(mesAbonado AS INTEGER) mes,
                      ROUND(SUM(valorAhorrado)) total
               FROM Savings
               WHERE anioAbonado IS NOT NULL AND anioAbonado != ''
                 AND status != 'Descuento Total Anual Penalizacion'
               GROUP BY 1, 2 ORDER BY 1, 2`),
            // Colocación de créditos por año y mes de desembolso.
            q(`SELECT CAST(anio_desembolso AS INTEGER) anio,
                      CAST(strftime('%m', fecha_prestamo) AS INTEGER) mes,
                      ROUND(SUM(COALESCE(valor_prestado, monto))) total
               FROM DisbursedLoans
               WHERE anio_desembolso IS NOT NULL AND fecha_prestamo IS NOT NULL
               GROUP BY 1, 2 ORDER BY 1, 2`),
            // Intereses ene → corte exacto (mismo día del calendario) por año.
            q(`SELECT CAST(strftime('%Y', fecha_pago_max) AS INTEGER) anio,
                      ROUND(SUM(valor_intereses_amortizados)) total
               FROM LoanPayments
               WHERE estado IN ('Pago','Abono') AND fecha_pago_max IS NOT NULL
                 AND strftime('%m-%d', fecha_pago_max) <= '${corteMD}'
               GROUP BY 1 ORDER BY 1`),
            AppSetting.findAll({ where: { key: { [Op.like]: 'rentabilidadCajaNU%' } } }),
            // Intereses AGENDADOS: los de cuotas todavía sin pagar, por año de vencimiento. Solo de préstamos vivos
            // (una cuota sin préstamo o de uno ya cancelado no se va a cobrar) y sin las cuotas ya cobradas.
            q(`SELECT CAST(strftime('%Y', lp.fecha_pago_max) AS INTEGER) anio,
                      ROUND(SUM(lp.valor_intereses_amortizados)) total
               FROM LoanPayments lp
               WHERE lp.estado NOT IN ('Pago','Abono') AND lp.fecha_pago_max IS NOT NULL
                 AND lp.id_vm IN (SELECT id_vm FROM DisbursedLoans WHERE estado IN ('Vigente','Activo','Desembolsado'))
               GROUP BY 1 ORDER BY 1`),
        ]);

        const FUENTES = { intereses: interesesMes, mora: moraMes, ahorro: ahorroMes, colocacion: colocacionMes };

        // Universo de años con algún dato real (se descartan años absurdos por si
        // hay fechas corruptas en la importación legacy).
        const aniosSet = new Set();
        Object.values(FUENTES).forEach(rows => rows.forEach(r => {
            const a = Number(r.anio);
            if (Number.isFinite(a) && a >= 2000 && a <= anioActual + 1) aniosSet.add(a);
        }));
        aniosSet.add(anioActual);
        const anios = [...aniosSet].sort((a, b) => a - b);

        // NU por año: solo cierre anual (sin serie mensual). La misma regla que /dashboard-stats (services/nuPorAnio.js).
        const nuFondo = require('../services/nuPorAnio').resolverNU(nuSettings, anioActual);
        const nuDeAnio = nuFondo.deAnio;

        const series = anios.map(anio => {
            const meses = Array.from({ length: 12 }, (_, i) => {
                const mes = i + 1;
                const val = (rows) => {
                    const row = rows.find(r => Number(r.anio) === anio && Number(r.mes) === mes);
                    return Number(row?.total) || 0;
                };
                return {
                    mes,
                    intereses: val(interesesMes),
                    mora: val(moraMes),
                    ahorro: val(ahorroMes),
                    colocacion: val(colocacionMes),
                };
            });

            const sumar = (campo, hastaMes) => meses
                .filter(m => m.mes <= hastaMes)
                .reduce((s, m) => s + m[campo], 0);

            // ytdAlCorte: enero → mes de corte de HOY, para cada año. Es la comparación
            // manzana-con-manzana. totalAnio: los 12 meses (solo tiene sentido pleno
            // en años ya cerrados).
            const totalAnio = {
                intereses: sumar('intereses', 12),
                mora: sumar('mora', 12),
                ahorro: sumar('ahorro', 12),
                colocacion: sumar('colocacion', 12),
                nu: nuDeAnio(anio),
            };
            // Interés que YA está cobrado pero vence más adelante en el año.
            //
            // El corte por día usa la fecha de VENCIMIENTO, que es la única que
            // guarda LoanPayment: no hay fecha de pago real. Así que una cuota
            // que el socio pagó por adelantado, con vencimiento posterior a hoy,
            // queda fuera del acumulado aunque el dinero ya entró — y el gráfico
            // acaba mostrando menos de lo que la tabla "lo que llevamos" dice.
            // Es el mismo desfase que ya se corrigió en la tabla; aquí se expone
            // aparte para que el gráfico pueda cerrar la misma cifra.
            const cobradoAnio = sumar('intereses', 12);
            const cobradoFueraDeCorte = Math.max(0, cobradoAnio
                - (Number(interesesYtdRows.find(r => Number(r.anio) === anio)?.total) || 0));

            const ytdAlCorte = {
                // Intereses: corte al día exacto (la fecha de la cuota lo permite).
                intereses: Number(interesesYtdRows.find(r => Number(r.anio) === anio)?.total) || 0,
                // Mora / ahorro / colocación: corte por mes completo — es la única
                // granularidad que tiene el período acreditado, e igual en ambos años.
                mora: sumar('mora', mesCorte),
                ahorro: sumar('ahorro', mesCorte),
                colocacion: sumar('colocacion', mesCorte),
            };

            return {
                anio,
                esAnioEnCurso: anio === anioActual,
                meses,
                totalAnio: { ...totalAnio, ganancia: totalAnio.intereses + totalAnio.mora + totalAnio.nu },
                ytdAlCorte,
                // Todo el interés cobrado del año, sin cortar por vencimiento, y
                // la parte que el corte deja fuera. Con esto el acumulado del
                // gráfico puede cuadrar con la tabla en vez de contradecirla.
                interesesCobrados: { total: cobradoAnio, fueraDeCorte: cobradoFueraDeCorte },
            };
        });

        res.json({
            corte: {
                anioActual,
                mes: mesCorte,
                dia: diaCorte,
                diaDelAnio,
                diasDelAnio,
                // Fracción del año transcurrida: el divisor honesto para saber si el
                // fondo va adelante o atrás del ritmo del año anterior.
                fraccionAnio: +(diaDelAnio / diasDelAnio).toFixed(4),
            },
            anios,
            series,
            nu: { sinSerieMensual: true, porAnio: Object.fromEntries(anios.map(a => [a, nuDeAnio(a)])) },
            // Lo que YA existe del año siguiente, para las tarjetas de «Resultados del Año». No es un resultado: es lo
            // que está registrado o agendado. Intereses = cobrados por adelantado + cuotas que vencen ese año; el
            // ahorro lo calcula el cliente con la misma serie que usa su tarjeta; el NU solo si el admin ya guardó un
            // cierre para ese año (null = no hay dato, no cero).
            //
            // `siguientesAnios` es lo mismo para CADA año futuro hasta el último con cuotas agendadas (hoy hay cuotas
            // hasta 2028): la tabla «Fuente de ingreso» y las tarjetas lo muestran año por año. `siguienteAnio` es su
            // primer elemento y se conserva para quien lo lea.
            ...(() => {
                const registrado = (anio) => {
                    const suma = (rows) => rows.filter((r) => Number(r.anio) === anio).reduce((t, r) => t + (Number(r.total) || 0), 0);
                    const cobrado = suma(interesesMes);
                    const agendado = suma(interesesAgendadosRows);
                    return {
                        anio,
                        colocacion: suma(colocacionMes),
                        intereses: { cobrado, agendado, total: cobrado + agendado },
                        nu: nuFondo.tieneCierre(anio) ? nuFondo.deAnio(anio) : null,
                    };
                };
                // Hasta dónde mirar: el último año con algo registrado o agendado (años absurdos fuera, igual que arriba).
                const futuros = [interesesMes, interesesAgendadosRows, colocacionMes]
                    .flatMap((rows) => rows.map((r) => Number(r.anio)))
                    .filter((a) => Number.isFinite(a) && a > anioActual && a < anioActual + 50);
                const ultimo = Math.max(anioActual + 1, ...futuros);
                const siguientesAnios = [];
                for (let a = anioActual + 1; a <= ultimo; a++) siguientesAnios.push(registrado(a));
                return { siguienteAnio: siguientesAnios[0], siguientesAnios };
            })(),
        });
    } catch (err) {
        console.error('year-comparison error:', err);
        res.status(500).json({ error: 'Error generando la comparación entre años' });
    }
});

// ── Evolución de Ahorros (beta): serie mensual con negativos visibles ─────
// Regla de gobernanza de gráficas: las devoluciones (meses negativos) se
// muestran, no se filtran. Serie por mes acreditado (mesAbonado/anioAbonado),
// a nivel fondo o por socio (?clientId=). Neto = valorAhorrado; bruto = amount.
// Lo que el fondo mueve entre «utilidades por distribuir» y el ahorro del socio (reparto, penalización descontada, ajuste)
// NO es plata que el socio consignó ni retiró: contarlo como «abono» o «retiro» infla diciembre con la utilidad del año,
// que ya era de los socios. Se separa en su propia columna (`utilidades`); `neto` y `bruto` lo siguen incluyendo porque
// el patrimonio sí lo suma. Cubre las líneas de «Repartir»/ajustes y las distribuciones históricas importadas.
const SQL_ES_UTILIDAD = `(COALESCE(origen,'') IN ('Repartir','PenalizacionReparto','AjusteGanancias') OR (LOWER(COALESCE(status,'')) LIKE '%distribuc%' AND LOWER(COALESCE(status,'')) NOT LIKE '%devoluc%') OR LOWER(COALESCE(status,'')) LIKE '%descuento total anual%')`;

// El año del reparto: la marca REPARTO-/AJUSTE-/PENALIZACION-<año> y, en lo importado, el período que acredita.
const SQL_ANIO_REPARTO = `(CASE WHEN numeroTransaccion GLOB 'REPARTO-[0-9]*' OR numeroTransaccion GLOB 'AJUSTE-[0-9]*' OR numeroTransaccion GLOB 'PENALIZACION-[0-9]*' THEN SUBSTR(numeroTransaccion, -4) ELSE CAST(anioAbonado AS TEXT) END)`;

router.get('/savings-evolution', async (req, res) => {
    try {
        const sequelize = require('../config/database');
        const { QueryTypes } = require('sequelize');
        // `clientId` admite uno o varios socios separados por coma («3,7,12»): con varios, la serie es la SUMA de los
        // marcados (filtro de selección múltiple). Sin él, el agregado del fondo.
        const clientIds = [...new Set(String(req.query.clientId ?? '').split(',').map((v) => parseInt(v, 10)).filter((n) => Number.isFinite(n) && n > 0))];
        const clientId = clientIds.length === 1 ? clientIds[0] : null;

        // A01 — Control de acceso roto (IDOR). Esta ruta está en READ_ONLY_FOR_ALL
        // porque su forma AGREGADA (sin ?clientId) alimenta el Panel Ejecutivo, que
        // cualquier socio puede ver. Pero con ?clientId devolvía el historial de
        // ahorro mes a mes de CUALQUIER socio a CUALQUIER socio autenticado: el
        // desplegable de SavingsEvolutionPage se limita al propio usuario en el
        // cliente, y ese filtro se saltaba con un curl o desde las devtools.
        // Iterando clientId=1..N se reconstruía el fondo entero, persona por persona.
        // Verificado: el socio id=15 leía la serie completa de los socios 17 y 18.
        //   - sin clientId  -> agregado del fondo, sin datos de nadie en particular
        //   - con clientId  -> solo el admin, o el propio socio sobre sí mismo
        // Con varios ids vale lo mismo, id por id: basta uno ajeno para negar la consulta entera.
        if (clientIds.length && req.user?.role !== 'admin' && clientIds.some((id) => id !== req.user?.id)) {
            return res.status(403).json({ error: 'Solo puedes consultar tu propia evolución de ahorros.' });
        }

        const filtro = clientIds.length ? 'AND clientId IN (:clientIds)' : '';
        const replacements = clientIds.length ? { clientIds } : {};

        const [serieMensual, aportesRow] = await Promise.all([
            sequelize.query(`
                SELECT anioAbonado anio, CAST(mesAbonado AS INTEGER) mes,
                       ROUND(SUM(CASE WHEN amount >= 0 AND NOT (${SQL_ES_UTILIDAD}) THEN amount ELSE 0 END)) abonos,
                       ROUND(SUM(CASE WHEN amount < 0 AND NOT (${SQL_ES_UTILIDAD}) THEN amount ELSE 0 END) - SUM(COALESCE(valorAPenalizar, 0))) retiros,
                       ROUND(SUM(CASE WHEN ${SQL_ES_UTILIDAD} THEN amount ELSE 0 END)) utilidades,
                       ROUND(SUM(CASE WHEN ${SQL_ES_UTILIDAD} AND ${SQL_ANIO_REPARTO} = '${anioFondo()}' THEN amount ELSE 0 END)) utilidadesAnio,
                       ROUND(SUM(COALESCE(valorAhorrado, amount))) neto,
                       ROUND(SUM(amount)) bruto
                FROM Savings
                WHERE type='Mensual' AND anioAbonado != '' AND mesAbonado != '' ${filtro}
                GROUP BY 1, 2 ORDER BY 1, 2`,
                { type: QueryTypes.SELECT, replacements }),
            sequelize.query(`
                SELECT ROUND(SUM(amount)) total, COUNT(*) registros
                FROM Savings WHERE type='Aporte Inicial' ${filtro}`,
                { type: QueryTypes.SELECT, replacements }),
        ]);

        // El patrimonio (ahorros + aportes de socios activos) según el día en que entró la plata: la misma cifra de la tarjeta
        // «Patrimonio de socios», pero en el tiempo. La serie mensual de arriba es solo ahorro y por período acreditado, así
        // que compararla contra el patrimonio completo daba un crecimiento que no era (+307,9 % el 2 ene 2027).
        let patrimonio = null;
        if (!clientIds.length) {
            const FECHA = `COALESCE(NULLIF(SUBSTR(s.date, 1, 10), ''), s.anioAbonado || '-' || SUBSTR('0' || CAST(s.mesAbonado AS INTEGER), -2) || '-01')`;
            const S = (sql) => sql.replace(/\b(origen|status|numeroTransaccion|anioAbonado)\b/g, 's.$1');
            const hoy = hoyISOFondo();
            const haceUnAnio = `${Number(hoy.slice(0, 4)) - 1}${hoy.slice(4)}`;
            const filas = await sequelize.query(`
                SELECT SUBSTR(${FECHA}, 1, 7) mes, SUM(s.amount) total,
                       SUM(CASE WHEN ${FECHA} <= :haceUnAnio THEN s.amount ELSE 0 END) hasta
                FROM Savings s JOIN Clients c ON c.id = s.clientId
                WHERE c.estatus LIKE '%Activo%'
                  AND NOT (${S(SQL_ES_UTILIDAD)} AND ${S(SQL_ANIO_REPARTO)} = '${anioFondo()}')
                GROUP BY 1 ORDER BY 1`, { type: QueryTypes.SELECT, replacements: { haceUnAnio } });
            patrimonio = {
                porMes: filas.map((f) => ({ mes: f.mes, total: Number(f.total) || 0 })),
                haceUnAnio: Math.round(filas.reduce((t, f) => t + (Number(f.hasta) || 0), 0)),
            };
        }

        res.json({
            clientId,
            clientIds,
            serieMensual,
            patrimonio,
            aportes: aportesRow[0] || { total: 0, registros: 0 },
        });
    } catch (err) {
        console.error('savings-evolution error:', err);
        res.status(500).json({ error: 'Error generando la serie de evolución' });
    }
});

// ── Gestión de contraseñas (admin) ────────────────────────────────────────

// Resetear contraseña de un socio (admin)
// A07: si el admin no envía contraseña, se genera una temporal aleatoria.
// Si la envía, debe cumplir la política. La temporal se devuelve UNA SOLA VEZ.
router.post('/clients/:id/reset-password', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const client = await Client.findByPk(req.params.id);
        if (!client) return res.status(404).json({ error: 'Socio no encontrado.' });

        const provided = req.body.tempPassword && String(req.body.tempPassword).trim();
        let tempPassword;
        if (provided) {
            const policyError = validatePassword(provided);
            if (policyError) return res.status(400).json({ error: policyError });
            tempPassword = provided;
        } else {
            // Antes era el string fijo 'Coop2025' para TODOS los socios — un secreto
            // compartido y adivinable que cualquiera podía probar durante la ventana
            // entre el reset y el próximo ingreso real del socio. Ahora es aleatoria
            // por reset, igual que ya se hacía en el auto-seed del admin.
            tempPassword = generateTempPassword();
        }
        const hashed = await bcrypt.hash(tempPassword, 10);
        await client.update({ password: hashed, mustChangePassword: true });

        // Marcar solicitudes pendientes de este socio como resueltas
        const PasswordResetRequest = require('../models/PasswordResetRequest');
        await PasswordResetRequest.update({ status: 'resolved' }, { where: { clientId: client.id, status: 'pending' } });

        logSecurityEvent('PASSWORD_RESET_BY_ADMIN', {
            actorId: req.user?.id,
            targetClientId: client.id,
            ip: getClientIp(req)
        });

        // No se incluye la contraseña temporal en el mensaje: ya viaja una sola vez
        // en esta respuesta HTTP, no debe quedar guardada en texto plano en Notifications.
        const { createNotification } = require('../services/NotificationService');
        await createNotification({
            clientId: client.id,
            type: 'password_reset_resolved',
            title: 'Tu contraseña fue restablecida',
            message: 'El administrador restableció tu contraseña. Usa la nueva contraseña temporal que te compartieron para ingresar; se te pedirá cambiarla.',
            link: null
        });

        res.json({ ok: true, message: `Contraseña restablecida. El socio deberá cambiarla en su próximo ingreso.`, tempPassword });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Listar solicitudes de recuperación de contraseña (admin)
router.get('/password-reset-requests', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const PasswordResetRequest = require('../models/PasswordResetRequest');
        const { status } = req.query;
        const whereClause = status ? { status } : { status: 'pending' };
        const requests = await PasswordResetRequest.findAll({
            where: whereClause,
            order: [['createdAt', 'DESC']]
        });
        res.json({ ok: true, data: requests, total: requests.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Resolver manualmente una solicitud (admin)
router.put('/password-reset-requests/:id/resolve', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const PasswordResetRequest = require('../models/PasswordResetRequest');
        const request = await PasswordResetRequest.findByPk(req.params.id);
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        await request.update({ status: 'resolved' });

        if (request.clientId) {
            const { createNotification } = require('../services/NotificationService');
            await createNotification({
                clientId: request.clientId,
                type: 'password_reset_resolved',
                title: 'Tu contraseña fue restablecida',
                message: 'El administrador atendió tu solicitud de recuperación. Usa la nueva contraseña temporal que te compartieron para ingresar; se te pedirá cambiarla.',
                link: null
            });
        }

        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Rechazar una solicitud (admin)
router.put('/password-reset-requests/:id/reject', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const PasswordResetRequest = require('../models/PasswordResetRequest');
        const request = await PasswordResetRequest.findByPk(req.params.id);
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        await request.update({ status: 'rejected' });

        if (request.clientId) {
            const { createNotification } = require('../services/NotificationService');
            await createNotification({
                clientId: request.clientId,
                type: 'password_reset_rejected',
                title: 'Novedades sobre tu solicitud de contraseña',
                message: 'Tu solicitud de recuperación de contraseña no fue procesada. Contacta al administrador si sigues sin poder ingresar.',
                link: null
            });
        }

        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Solicitudes de préstamo (módulo de aprobaciones del gerente) ────────────

// Listar solicitudes de préstamo (Junta Administrativa: gerente, subgerente, tesorera).
// status: 'pending' (default), 'all', un valor, o varios separados por coma (ej.
// 'approved,rejected,disbursed' para el historial). Incluye BoardVotes para que cada
// miembro vea el estado de los 3 votos, no solo el suyo.
router.get('/loan-requests', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const LoanBoardVote = require('../models/LoanBoardVote');
        const DisbursedLoan = require('../models/DisbursedLoan');
        const { Op } = require('sequelize');
        const { status } = req.query;

        let whereClause;
        if (!status) whereClause = { status: 'pending' };
        else if (status === 'all') whereClause = {};
        else if (status.includes(',')) whereClause = { status: { [Op.in]: status.split(',').map(s => s.trim()).filter(Boolean) } };
        else whereClause = { status };

        const requests = await LoanRequest.findAll({
            where: whereClause,
            include: [
                { model: Client, as: 'Client', attributes: ['id', 'name', 'surname1', 'surname2', 'cedula', 'email', 'customerId'] },
                { model: Client, as: 'Reviewer', attributes: ['id', 'name', 'surname1'] },
                { model: DisbursedLoan, as: 'DisbursedLoan', attributes: ['id', 'idVm', 'estado'] },
                { model: LoanBoardVote, as: 'BoardVotes', include: [{ model: Client, as: 'Voter', attributes: ['id', 'name', 'surname1', 'cargo'] }] }
            ],
            order: [['createdAt', 'DESC']]
        });
        // Cada solicitud viaja con su cronograma proyectado: la Junta vota sobre unas
        // cuotas concretas, no sobre un monto y un plazo sueltos. Se calcula, no se
        // guarda, para que no pueda quedar desfasado de lo que el desembolso generará.
        const { proyectarCronograma } = require('../services/amortizacion');
        const conCronograma = requests.map(r => ({
            ...r.toJSON(),
            cronograma: proyectarCronograma({
                capital: r.amount, cuotas: r.installments, tasaMensual: r.monthlyRate
            })
        }));

        res.json({ ok: true, data: conCronograma, total: conCronograma.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Cuotas del préstamo de una solicitud (Historial de Aprobación de préstamos, pedido de Vladi del 15 dic 2026: «cuando
// se seleccione el nombre del socio debes mostrar el detalle de las cuotas del préstamo»).
//   · Desembolsada y con préstamo enlazado → las cuotas REALES (LoanPayment del idVm), en el orden del cronograma.
//   · Aprobada sin desembolsar, rechazada, o desembolsada sin préstamo enlazado → el cronograma PROYECTADO, con la misma
//     ley que aplicará el desembolso (services/amortizacion.proyectarCronograma), marcado `fuente: 'proyectado'`.
// Solo lectura. Junta y gerente (JUNTA_ROUTES). Cada clic en un socio del Historial la llama, así que lleva un límite
// holgado propio (CodeQL: js/missing-rate-limiting): no estorba a quien revisa y acota un cliente en bucle.
const cuotasSolicitudLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Demasiadas consultas seguidas. Espera unos minutos.' },
});

router.get('/loan-requests/:id/cuotas', cuotasSolicitudLimiter, verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const { proyectarCronograma, ordenarCuotas } = require('../services/amortizacion');
        const solicitud = await LoanRequest.findByPk(req.params.id, {
            include: [{ model: DisbursedLoan, as: 'DisbursedLoan', attributes: ['id', 'idVm', 'estado'] }],
        });
        if (!solicitud) return res.status(404).json({ ok: false, error: 'Solicitud no encontrada.' });

        const idVm = solicitud.DisbursedLoan?.idVm ? String(solicitud.DisbursedLoan.idVm).trim() : '';
        if (idVm) {
            const cuotas = await LoanPayment.findAll({
                where: { idVm },
                attributes: ['id', 'externalId', 'idVm', 'itemQuantity', 'fechaPagoMax', 'mesPago', 'saldoInicial',
                    'valorInteresesAmortizados', 'valorCuotaVariable', 'estado', 'valorCuotaPago', 'saldoFinal', 'esPrepago'],
            });
            if (cuotas.length) {
                return res.json({
                    ok: true, fuente: 'real', idVm, estadoPrestamo: solicitud.DisbursedLoan.estado || null,
                    cuotas: ordenarCuotas(cuotas.map(c => c.toJSON())),
                });
            }
        }
        const cronograma = proyectarCronograma({ capital: solicitud.amount, cuotas: solicitud.installments, tasaMensual: solicitud.monthlyRate });
        res.json({
            ok: true, fuente: 'proyectado', idVm: idVm || null, estadoPrestamo: solicitud.DisbursedLoan?.estado || null,
            motivo: idVm ? 'El préstamo está enlazado pero aún no tiene cuotas registradas.' : 'La solicitud no tiene un préstamo desembolsado.',
            cronograma,
        });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

// Detalle de una solicitud de préstamo (Junta Administrativa)
router.get('/loan-requests/:id', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const LoanBoardVote = require('../models/LoanBoardVote');
        const request = await LoanRequest.findByPk(req.params.id, {
            include: [
                { model: Client, as: 'Client', attributes: ['id', 'name', 'surname1', 'surname2', 'cedula', 'email', 'customerId'] },
                { model: LoanBoardVote, as: 'BoardVotes', include: [{ model: Client, as: 'Voter', attributes: ['id', 'name', 'surname1', 'cargo'] }] }
            ]
        });
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        const { proyectarCronograma } = require('../services/amortizacion');
        res.json({ ok: true, data: {
            ...request.toJSON(),
            cronograma: proyectarCronograma({
                capital: request.amount, cuotas: request.installments, tasaMensual: request.monthlyRate
            })
        } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Corregir una solicitud de préstamo (Junta Administrativa y gerente).
//
// Existe porque el socio la llena desde su panel y a veces llega con un dato errado —
// un cero de más en el monto, el plazo cambiado, la cuenta equivocada. Hasta ahora la
// única salida era rechazarla y pedirle que la volviera a enviar.
//
// Dos reglas gobiernan qué se puede tocar y cuándo:
//
//   1. SOLO MIENTRAS ESTÉ PENDIENTE. Una solicitud aprobada o rechazada es una decisión
//      ya tomada sobre unas condiciones concretas; editarla después dejaría la decisión
//      apuntando a otras. Para eso está registrar un desembolso nuevo.
//
//   2. SI CAMBIAN LAS CONDICIONES ECONÓMICAS, LOS VOTOS SE BORRAN. Quien votó lo hizo
//      sobre un monto, un plazo y una tasa; cambiarlos por debajo convertiría su voto en
//      un aval de algo que nunca vio. Corregir el banco o las observaciones no toca los
//      votos, porque no cambian lo que se está aprobando.
// Corregir es una operación de bajo volumen: se arregla un dato y ya. Un límite holgado
// no estorba a nadie y acota lo que puede hacer un token robado o un cliente en bucle,
// porque cada corrección que cambie las condiciones BORRA los votos de la Junta — una
// ráfaga contra esta ruta dejaría una solicitud imposible de aprobar.
const corregirSolicitudLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas correcciones seguidas. Espere unos minutos.' },
});

router.put('/loan-requests/:id', corregirSolicitudLimiter, verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const LoanBoardVote = require('../models/LoanBoardVote');
        const { proyectarCronograma } = require('../services/amortizacion');

        const request = await LoanRequest.findByPk(req.params.id);
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });

        if (request.status !== 'pending') {
            return res.status(409).json({
                error: `Esta solicitud ya está ${request.status === 'approved' ? 'aprobada' : request.status === 'rejected' ? 'rechazada' : 'desembolsada'}: sus condiciones son las que se decidieron y no se pueden cambiar. Si hay que corregir algo, registre el desembolso con los datos correctos.`
            });
        }

        const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
        const nuevoMonto = req.body.amount !== undefined ? num(req.body.amount) : num(request.amount);
        const nuevasCuotas = req.body.installments !== undefined ? parseInt(req.body.installments, 10) : parseInt(request.installments, 10);
        const nuevaTasa = req.body.monthlyRate !== undefined ? num(req.body.monthlyRate) : num(request.monthlyRate);

        if (!(nuevoMonto > 0)) return res.status(400).json({ error: 'El monto debe ser mayor a 0.' });
        if (!(nuevasCuotas > 0)) return res.status(400).json({ error: 'El número de cuotas debe ser mayor a 0.' });
        if (!(nuevaTasa >= 0) || nuevaTasa > 10) {
            return res.status(400).json({ error: 'La tasa mensual debe estar entre 0 y 10 (en porcentaje, ej. 1.4).' });
        }

        const condicionesCambian =
            nuevoMonto !== num(request.amount) ||
            nuevasCuotas !== parseInt(request.installments, 10) ||
            nuevaTasa !== num(request.monthlyRate);

        // La proyección que vio el socio la mandó su simulador; si aquí se cambian las
        // condiciones hay que recalcularla, o la solicitud mostraría unas cuotas que no
        // corresponden a su propio monto.
        const proy = proyectarCronograma({ capital: nuevoMonto, cuotas: nuevasCuotas, tasaMensual: nuevaTasa });

        const cambios = {
            amount: nuevoMonto,
            installments: nuevasCuotas,
            monthlyRate: nuevaTasa,
            firstInstallment: proy.primeraCuota,
            lastInstallment: proy.ultimaCuota,
            totalInterest: proy.totalInteres,
            totalToPay: proy.totalAPagar,
        };
        for (const campo of ['banco', 'cuentaAhorros', 'observaciones']) {
            if (req.body[campo] !== undefined) cambios[campo] = req.body[campo];
        }

        // El registro de auditoría guarda las condiciones económicas y qué OTROS campos
        // se tocaron, no su contenido. El banco, la cuenta y las observaciones son texto
        // que escribió el socio, y el registro de seguridad no es sitio para volcar texto
        // libre de nadie: el valor nuevo queda en la propia solicitud, que es donde se
        // consulta. Aquí interesa qué cambió y quién lo cambió.
        const camposTocados = ['banco', 'cuentaAhorros', 'observaciones']
            .filter(c => req.body[c] !== undefined && String(req.body[c]) !== String(request[c] ?? ''));
        const antes = {
            amount: num(request.amount),
            installments: parseInt(request.installments, 10),
            monthlyRate: num(request.monthlyRate),
        };

        await request.update(cambios);

        let votosBorrados = 0;
        if (condicionesCambian) {
            votosBorrados = await LoanBoardVote.destroy({ where: { loanRequestId: request.id } });
        }

        logSecurityEvent('LOAN_REQUEST_EDITED', {
            actorId: req.user?.id,
            loanRequestId: request.id,
            condicionesCambian,
            votosBorrados,
            antes,
            despues: { amount: nuevoMonto, installments: nuevasCuotas, monthlyRate: nuevaTasa },
            camposTocados,
            ip: getClientIp(req)
        });

        const actualizada = await LoanRequest.findByPk(request.id, {
            include: [
                { model: Client, as: 'Client', attributes: ['id', 'name', 'surname1', 'surname2', 'cedula', 'email', 'customerId'] },
                { model: LoanBoardVote, as: 'BoardVotes', include: [{ model: Client, as: 'Voter', attributes: ['id', 'name', 'surname1', 'cargo'] }] }
            ]
        });

        res.json({
            ok: true,
            data: { ...actualizada.toJSON(), cronograma: proy },
            condicionesCambian,
            votosBorrados
        });
    } catch (err) {
        console.error('loan-requests PUT error:', err);
        res.status(500).json({ error: err.message });
    }
});

// Miembros de la Junta Administrativa (para que el frontend pueda mostrar las 3
// filas de votación incluso antes de que alguien haya votado).
router.get('/junta/members', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const ids = await getJuntaClientIds();
        const members = await Client.findAll({
            where: { id: ids },
            attributes: ['id', 'name', 'surname1', 'surname2', 'cargo', 'role']
        });
        res.json({ ok: true, data: members });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Votar una solicitud de préstamo (cada miembro de la Junta Administrativa: gerente,
// subgerente, tesorera). El estado final de la solicitud (approved/rejected) solo se
// calcula cuando los 3 miembros han votado — mientras falte alguno, la solicitud sigue
// 'pending' aunque ya existan votos registrados (se espera a los 3 antes de decidir).
router.put('/loan-requests/:id/vote', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const LoanBoardVote = require('../models/LoanBoardVote');
        const { decision, note } = req.body;
        if (!['approved', 'rejected'].includes(decision)) {
            return res.status(400).json({ error: 'decision debe ser "approved" o "rejected".' });
        }

        const request = await LoanRequest.findByPk(req.params.id, { include: [{ model: Client, as: 'Client' }] });
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        if (request.status !== 'pending') {
            return res.status(400).json({ error: 'Esta solicitud ya tiene una decisión final de la Junta; no se puede votar de nuevo.' });
        }

        // Cada miembro tiene un solo voto por solicitud; puede cambiarlo mientras siga pendiente.
        const [vote, created] = await LoanBoardVote.findOrCreate({
            where: { loanRequestId: request.id, voterClientId: req.user.id },
            defaults: { decision, note: note?.trim() || null }
        });
        if (!created) await vote.update({ decision, note: note?.trim() || null });

        const juntaIds = await getJuntaClientIds();
        const votosActuales = await LoanBoardVote.findAll({
            where: { loanRequestId: request.id },
            include: [{ model: Client, as: 'Voter', attributes: ['id', 'name', 'surname1', 'cargo'] }]
        });
        const faltan = juntaIds.filter(id => !votosActuales.some(v => v.voterClientId === id));

        if (faltan.length === 0) {
            const todosAprobaron = votosActuales.every(v => v.decision === 'approved');
            const nuevoEstado = todosAprobaron ? 'approved' : 'rejected';
            await request.update({ status: nuevoEstado, reviewedAt: new Date() });

            const { createNotification, notifyMany } = require('../services/NotificationService');
            if (todosAprobaron) {
                const { sendLoanApprovalNotification } = require('../services/EmailService');
                sendLoanApprovalNotification(request.Client, request).catch(err =>
                    console.error('[EmailService] Error enviando notificación de aprobación de préstamo:', err.message)
                );
                await createNotification({
                    clientId: request.clientId,
                    type: 'loan_request_approved',
                    title: 'Tu préstamo fue aprobado',
                    message: `La Junta Administrativa aprobó tu solicitud de $${Math.round(Number(request.amount)).toLocaleString('es-CO')} a ${request.installments} cuota(s).`,
                    link: '/dashboard/solicitud-prestamo'
                });
            } else {
                const { sendLoanRejectionNotification } = require('../services/EmailService');
                sendLoanRejectionNotification(request.Client, request).catch(err =>
                    console.error('[EmailService] Error enviando notificación de rechazo de préstamo:', err.message)
                );
                await createNotification({
                    clientId: request.clientId,
                    type: 'loan_request_rejected',
                    title: 'Novedades sobre tu solicitud de préstamo',
                    message: 'Tu solicitud de préstamo no fue aprobada por la Junta Administrativa por ahora.',
                    link: '/dashboard/solicitud-prestamo'
                });
            }
            // Aviso de control a los 3 miembros: la decisión ya quedó en firme.
            const tituloFinal = `Decisión final: préstamo ${todosAprobaron ? 'aprobado' : 'rechazado'}`;
            const mensajeFinal = `${request.Client?.name || 'El socio'} ${request.Client?.surname1 || ''}: solicitud de $${Math.round(Number(request.amount)).toLocaleString('es-CO')} quedó ${todosAprobaron ? 'aprobada' : 'rechazada'} tras el voto de los 3 miembros de la Junta.`.trim();
            const admins = await Client.findAll({ where: { role: 'admin' }, attributes: ['id'] });
            const juntaNoAdmin = await Client.findAll({ where: { cedula: Array.from(JUNTA_CEDULAS) }, attributes: ['id'] });
            await notifyMany(admins.map(a => a.id), { type: 'loan_request_decided', title: tituloFinal, message: mensajeFinal, link: '/admin/loans/approvals' });
            await notifyMany(juntaNoAdmin.map(c => c.id), { type: 'loan_request_decided', title: tituloFinal, message: mensajeFinal, link: '/dashboard/junta-prestamos' });
        }

        const requestActualizada = await LoanRequest.findByPk(request.id, { include: [{ model: Client, as: 'Client' }] });
        res.json({ ok: true, data: requestActualizada, votes: votosActuales });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// El gerente aprueba por sí solo, sin esperar los votos de la Junta. Es la misma decisión
// que ya podía tomar al desembolsar sobre el cupo ("Aprobar como Gerente"), pero desde
// Aprobación de Préstamos: la solicitud queda `approved`, pasa al Historial y sigue el flujo
// normal (Desembolsar → mark-disbursed). Los votos que la Junta ya emitió NO se borran —
// quedan como registro —, y el voto del gerente se guarda como aprobado con una nota que
// dice que fue una aprobación directa, para que nadie la confunda con una decisión unánime.
const aprobarGerenteLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas aprobaciones seguidas. Espere unos minutos.' },
});
router.put('/loan-requests/:id/aprobar-gerente', aprobarGerenteLimiter, verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const LoanBoardVote = require('../models/LoanBoardVote');
        const request = await LoanRequest.findByPk(req.params.id, { include: [{ model: Client, as: 'Client' }] });
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        if (request.status !== 'pending') {
            return res.status(409).json({ error: 'Esta solicitud ya tiene una decisión final; no se puede aprobar de nuevo.' });
        }

        const nota = String(req.body?.note || '').trim().slice(0, 500);
        const notaVoto = `Aprobación directa del gerente, sin esperar a la Junta.${nota ? ' ' + nota : ''}`;
        const [voto, creado] = await LoanBoardVote.findOrCreate({
            where: { loanRequestId: request.id, voterClientId: req.user.id },
            defaults: { decision: 'approved', note: notaVoto }
        });
        if (!creado) await voto.update({ decision: 'approved', note: notaVoto });

        const votos = await LoanBoardVote.findAll({ where: { loanRequestId: request.id } });
        const juntaIds = await getJuntaClientIds();
        const sinVotar = juntaIds.filter(id => !votos.some(v => v.voterClientId === id)).length;
        const rechazos = votos.filter(v => v.decision === 'rejected').length;

        await request.update({ status: 'approved', reviewedAt: new Date() });

        logSecurityEvent('GERENTE_APRUEBA_SOLICITUD_SIN_JUNTA', {
            actorId: req.user.id, loanRequestId: request.id, clientId: request.clientId,
            amount: Number(request.amount), sinVotar, rechazos, ip: getClientIp(req)
        });

        // Avisos: son best-effort, la decisión ya quedó guardada.
        try {
            const { createNotification, notifyMany } = require('../services/NotificationService');
            const { sendLoanApprovalNotification } = require('../services/EmailService');
            sendLoanApprovalNotification(request.Client, request).catch(err =>
                console.error('[EmailService] Error enviando notificación de aprobación de préstamo:', err.message));
            const monto = `$${Math.round(Number(request.amount)).toLocaleString('es-CO')}`;
            await createNotification({
                clientId: request.clientId, type: 'loan_request_approved', title: 'Tu préstamo fue aprobado',
                message: `El gerente aprobó tu solicitud de ${monto} a ${request.installments} cuota(s).`,
                link: '/dashboard/solicitud-prestamo'
            });
            const titulo = 'Decisión final: préstamo aprobado por el gerente';
            const mensaje = `${request.Client?.name || 'El socio'} ${request.Client?.surname1 || ''}: solicitud de ${monto} aprobada directamente por el gerente (${sinVotar} voto(s) de la Junta sin emitir${rechazos ? `, ${rechazos} en contra` : ''}).`.trim();
            const juntaNoAdmin = await Client.findAll({ where: { cedula: Array.from(JUNTA_CEDULAS) }, attributes: ['id'] });
            await notifyMany(juntaNoAdmin.map(c => c.id), { type: 'loan_request_decided', title: titulo, message: mensaje, link: '/dashboard/junta-prestamos' });
        } catch (e) {
            console.warn('[aprobar-gerente] avisos no enviados:', e.message);
        }

        const actualizada = await LoanRequest.findByPk(request.id, { include: [{ model: Client, as: 'Client' }] });
        res.json({ ok: true, data: actualizada, sinVotar, rechazos });
    } catch (err) {
        console.error('loan-requests aprobar-gerente error:', err);
        res.status(500).json({ error: 'No se pudo registrar la aprobación.' });
    }
});

// Vincular una solicitud aprobada con el desembolso ya creado (cierre del flujo aprobar → desembolsar)
router.put('/loan-requests/:id/mark-disbursed', verifyToken, requireRole('admin'), async (req, res) => {
    try {
        const LoanRequest = require('../models/LoanRequest');
        const { disbursedLoanId } = req.body;
        if (!disbursedLoanId) return res.status(400).json({ error: 'disbursedLoanId es requerido.' });

        const request = await LoanRequest.findByPk(req.params.id);
        if (!request) return res.status(404).json({ error: 'Solicitud no encontrada.' });
        if (request.status !== 'approved') {
            return res.status(400).json({ error: 'Solo se pueden vincular solicitudes ya aprobadas.' });
        }

        const disbursedLoan = await DisbursedLoan.findByPk(disbursedLoanId);
        if (!disbursedLoan) return res.status(404).json({ error: 'El préstamo desembolsado no existe.' });
        if (disbursedLoan.clientId !== request.clientId) {
            return res.status(400).json({ error: 'El préstamo desembolsado pertenece a otro socio distinto al de la solicitud.' });
        }

        await request.update({ status: 'disbursed', disbursedLoanId });
        res.json({ ok: true, data: request });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Configuración global (AppSettings) ──────────────────────────────────────

// GET /settings/:key — lee una configuración global (disponible para todos autenticados si está en READ_ONLY_PREFIXES)
router.get('/settings/:key', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const AppSetting = require('../models/AppSetting');
        const { key } = req.params;
        const setting = await AppSetting.findOne({ where: { key } });
        res.json({ ok: true, key, value: setting ? setting.value : null });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PUT /settings/:key — actualiza o crea una configuración global (solo admin)
router.put('/settings/:key', verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const AppSetting = require('../models/AppSetting');
        const { key } = req.params;
        // `let` porque la retención y los descuentos se normalizan antes de
        // guardarse: lo que queda en la base es siempre la misma forma, venga
        // como venga del formulario o de la API.
        let { value } = req.body;
        if (value === undefined || value === null) {
            return res.status(400).json({ error: 'El campo value es requerido.' });
        }

        // Los parámetros del reparto mueven dinero real de un socio a otro, así
        // que se validan aquí y no solo en el formulario: un factor de 50 llegado
        // por API dejaría a quien conservó saldo con casi toda la utilidad y al
        // resto sin nada, sin que nada lo hubiera impedido.
        // La retención y los descuentos mueven dinero entre los socios y el fondo,
        // así que sus topes viven aquí y no solo en el formulario.
        if (key === 'reparto.retencion') {
            let r;
            try { r = typeof value === 'string' ? JSON.parse(value) : value; } catch { r = null; }
            const v = Number(r?.valor);
            if (!r || !['porcentaje', 'valor'].includes(r.tipo) || !Number.isFinite(v) || v < 0) {
                return res.status(400).json({ error: 'La reserva del fondo debe indicar tipo (porcentaje o valor) y un monto no negativo.' });
            }
            if (r.tipo === 'porcentaje' && v > 100) {
                return res.status(400).json({ error: 'Una reserva en porcentaje no puede pasar del 100%.' });
            }
            if (String(r.destino || '').length > 200) {
                return res.status(400).json({ error: 'El texto de para qué es la reserva no puede pasar de 200 caracteres.' });
            }
            // El alcance decide si sale de la bolsa o se le cobra a cada socio.
            // Se acepta ausente y cae en 'general', que es como se comportaba
            // antes de que existiera: lo ya guardado sigue repartiendo igual.
            const alcance = r.alcance === 'porSocio' ? 'porSocio' : 'general';
            if (r.alcance !== undefined && !['general', 'porSocio'].includes(r.alcance)) {
                return res.status(400).json({ error: 'El alcance de la reserva debe ser general o porSocio.' });
            }
            // Se normaliza antes de guardar: así lo que se lee es siempre lo mismo.
            // `anio`: la regla rige solo en el año en que se guarda (services/retenciones.js, reservaDelAnio).
            value = JSON.stringify({ tipo: r.tipo, valor: v, alcance, destino: String(r.destino || '').trim(), anio: anioFondo() });
        }
        if (key === 'reparto.descuentos') {
            let d;
            try { d = typeof value === 'string' ? JSON.parse(value) : value; } catch { d = null; }
            if (!d || typeof d !== 'object' || Array.isArray(d)) {
                return res.status(400).json({ error: 'Los descuentos deben venir como un objeto por socio.' });
            }
            const limpio = {};
            for (const [id, dto] of Object.entries(d)) {
                const v = Number(dto?.valor);
                if (!/^\d+$/.test(String(id))) {
                    return res.status(400).json({ error: 'Cada descuento debe ir contra un socio válido.' });
                }
                if (!['porcentaje', 'valor'].includes(dto?.tipo) || !Number.isFinite(v) || v < 0) {
                    return res.status(400).json({ error: 'Cada descuento debe indicar tipo (porcentaje o valor) y un monto no negativo.' });
                }
                if (dto.tipo === 'porcentaje' && v > 100) {
                    return res.status(400).json({ error: 'Un descuento en porcentaje no puede pasar del 100%.' });
                }
                if (v > 0) limpio[id] = { tipo: dto.tipo, valor: v, motivo: String(dto.motivo || '').trim().slice(0, 200) };
            }
            value = JSON.stringify(limpio);
        }
        if (key === 'reparto.factorPermanencia') {
            const f = Number(value);
            if (!Number.isFinite(f) || f < 1 || f > 3) {
                return res.status(400).json({ error: 'El factor de permanencia debe estar entre 1 (sin premio) y 3.' });
            }
        }
        // El primer NU del año nuevo taparía el acumulado del anterior: antes se guarda como cierre de su año.
        if (key === 'rentabilidadCajaNU') await require('../services/nuPorAnio').cerrarAnioAnterior();
        const [setting] = await AppSetting.upsert({ key, value: String(value) });

        // Avisa al grupo que hoy puede ver el Ranking de Ahorro (beta) que la
        // ganancia a distribuir del año quedó definida/actualizada por el comité.
        // Se limita a ese grupo — no a todos los socios activos — porque es el
        // único lugar de la app que refleja este valor específico: /dashboard/cuenta
        // muestra una "utilidad estimada" propia, calculada con una fórmula
        // completamente distinta e independiente (ver /my/utilidades-estimadas),
        // así que notificar a todos apuntaría a la mayoría a un número que no
        // corresponde a este cambio, o a una página bloqueada para ellos todavía.
        if (key === 'utilidadesADistribuir') {
            const { Op } = require('sequelize');
            const { notifyMany } = require('../services/NotificationService');
            const destinatarios = await Client.findAll({
                where: { estatus: 'Activo', [Op.or]: [{ role: 'admin' }, { cedula: Array.from(BETA_CEDULAS) }] },
                attributes: ['id']
            });
            const idsSinActor = destinatarios.map(c => c.id).filter(id => id !== req.user.id);
            await notifyMany(idsSinActor, {
                type: 'utilidades_definidas',
                title: 'Ganancia a distribuir definida',
                message: `El comité definió $${Math.round(Number(value)).toLocaleString('es-CO')} como la ganancia a distribuir de este año.`,
                link: '/dashboard/ranking-ahorro'
            });
        }

        res.json({ ok: true, key, value: setting.value });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// MÓDULO: BUZÓN DE PROPUESTAS
// ─────────────────────────────────────────────────────────────────────────────
const Propuesta = require('../models/Propuesta');
const VotoPropuesta = require('../models/VotoPropuesta');

// Sincronizar tablas si no existen
(async () => {
    try {
        await Propuesta.sync({ alter: false });
        await VotoPropuesta.sync({ alter: false });
    } catch (e) {
        // Si ya existen, no hace nada
        try {
            await Propuesta.sync({ force: false });
            await VotoPropuesta.sync({ force: false });
        } catch (e2) { /* silencio */ }
    }
})();

// ── Qué propuestas ve el socio, y por qué el buzón arranca vacío ────────────
//
// El buzón se abre a todos los socios con una propuesta ya escrita dentro, del
// administrador, que la asamblea todavía no ha visto. Estrenar la función
// mostrándola sería publicarla por accidente: el socio entra por primera vez y
// se encuentra una propuesta que nadie le anunció, sin saber si ya se votó.
//
// Así que el buzón arranca vacío. `propuestas.ocultas` guarda los ids que no se
// publican; se siembra UNA vez al arrancar con lo que ya existía, de modo que
// todo lo anterior a la apertura queda fuera y todo lo que un socio escriba a
// partir de ahora se ve enseguida — que es justo lo que se espera de un buzón.
//
// Es una lista de ids y no una fecha de corte porque lo que se pidió es poder
// enviar ESA propuesta después: el administrador la publica cuando quiera con
// PUT /propuestas/:id/publicar, y el mismo botón la puede volver a ocultar. Una
// fecha de corte no permitiría sacar una sola.
//
// El admin siempre las ve todas, marcadas con `oculta`, porque si no tendría
// que acordarse de que existen para poder publicarlas.
const CLAVE_OCULTAS = 'propuestas.ocultas';

async function leerPropuestasOcultas() {
    try {
        const AppSetting = require('../models/AppSetting');
        const fila = await AppSetting.findOne({ where: { key: CLAVE_OCULTAS } });
        const lista = fila?.value ? JSON.parse(fila.value) : [];
        return new Set(Array.isArray(lista) ? lista.map(Number) : []);
    } catch { return new Set(); }
}

async function guardarPropuestasOcultas(conjunto) {
    const AppSetting = require('../models/AppSetting');
    await AppSetting.upsert({ key: CLAVE_OCULTAS, value: JSON.stringify([...conjunto].sort((a, b) => a - b)) });
}

// La siembra corre una sola vez: si la clave ya existe no se toca, porque
// volver a sembrarla ocultaría de golpe todo lo que los socios hayan escrito.
async function sembrarPropuestasOcultas() {
    const AppSetting = require('../models/AppSetting');
    const yaExiste = await AppSetting.findOne({ where: { key: CLAVE_OCULTAS } });
    if (yaExiste) return { sembrada: false };
    const previas = await Propuesta.findAll({ attributes: ['id'] });
    await guardarPropuestasOcultas(new Set(previas.map(p => p.id)));
    return { sembrada: true, ocultas: previas.length };
}

// GET /propuestas — listar todas las propuestas (admin: todas; user: solo activas)
router.get('/propuestas', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const { estado, categoria, orden = 'votos' } = req.query;
        const where = {};
        if (estado) where.estado = estado;
        if (categoria) where.categoria = categoria;

        const orderMap = {
            votos: [['votos', 'DESC'], ['createdAt', 'DESC']],
            reciente: [['createdAt', 'DESC']],
            antiguo: [['createdAt', 'ASC']],
        };

        const propuestas = await Propuesta.findAll({
            where,
            order: orderMap[orden] || orderMap.votos,
        });

        // Para el usuario solicitante, marcar si ya votó
        const clientId = req.user?.clientId || req.user?.id;
        let misVotos = new Set();
        if (clientId) {
            const votos = await VotoPropuesta.findAll({ where: { clientId } });
            votos.forEach(v => misVotos.add(v.propuestaId));
        }

        const ocultas = await leerPropuestasOcultas();
        const esAdmin = req.user?.role === 'admin';

        const data = propuestas
            // El socio no las ve; el admin sí, marcadas, para poder publicarlas.
            .filter(p => esAdmin || !ocultas.has(p.id))
            .map(p => ({
                ...p.toJSON(),
                yaVote: misVotos.has(p.id),
                oculta: ocultas.has(p.id),
            }));

        res.json({ ok: true, data, ocultas: esAdmin ? ocultas.size : undefined });
    } catch (err) {
        console.error('Error GET /propuestas:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// POST /propuestas — crear nueva propuesta (cualquier usuario autenticado)
router.post('/propuestas', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const { titulo, descripcion, categoria = 'Otro', anonima = false } = req.body;
        if (!titulo || titulo.length < 5) return res.status(400).json({ ok: false, error: 'El título debe tener al menos 5 caracteres.' });
        if (!descripcion || descripcion.length < 10) return res.status(400).json({ ok: false, error: 'La descripción debe tener al menos 10 caracteres.' });

        const isAdmin = req.user?.role === 'admin';
        // Solo asignamos clientId si NO es admin (para evitar Foreign Key error)
        const finalClientId = isAdmin ? null : (req.user?.clientId || req.user?.id || null);
        
        let autorNombre = isAdmin ? 'Comité Administrativo' : 'Anónimo';

        if (!anonima && finalClientId) {
            try {
                const c = await Client.findByPk(finalClientId, { attributes: ['name', 'surname1'] });
                if (c) autorNombre = `${c.name} ${c.surname1 || ''}`.trim();
            } catch { /* fallback */ }
        } else if (!anonima && req.user?.name && !isAdmin) {
            autorNombre = `${req.user.name} ${req.user.surname1 || ''}`.trim();
        }

        const propuesta = await Propuesta.create({
            titulo: titulo.trim(),
            descripcion: descripcion.trim(),
            categoria,
            clientId: anonima ? null : finalClientId,
            autorNombre: anonima ? 'Anónimo' : autorNombre,
            estado: isAdmin ? 'aprobada' : 'pendiente', // Si lo hace admin, entra aprobada
            votos: isAdmin ? 1 : 0, // Admin arranca con 1 voto
            anonima
        });

        // Avisa al resto del grupo beta (mismo grupo que puede ver/crear propuestas
        // hoy) que hay una propuesta nueva para revisar o votar. No se notifica al
        // propio autor.
        const { Op } = require('sequelize');
        const { notifyMany } = require('../services/NotificationService');
        const destinatarios = await Client.findAll({
            where: { [Op.or]: [{ role: 'admin' }, { cedula: Array.from(BETA_CEDULAS) }] },
            attributes: ['id']
        });
        const idsSinAutor = destinatarios.map(c => c.id).filter(id => id !== req.user.id);
        await notifyMany(idsSinAutor, {
            type: 'propuesta_nueva',
            title: 'Nueva propuesta en el Buzón',
            message: `${propuesta.autorNombre} publicó "${propuesta.titulo}".`,
            link: '/dashboard/propuestas'
        });

        res.json({ ok: true, data: propuesta });
    } catch (err) {
        console.error('Error POST /propuestas:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// PUT /propuestas/:id — editar el texto de una propuesta ya creada.
// El autor puede editar la suya solo mientras siga 'pendiente' (antes de que el
// comité empiece a revisarla); el admin puede editar cualquiera en cualquier estado.
// Las propuestas anónimas (clientId null) solo las puede editar el admin, porque el
// servidor no tiene forma de verificar quién fue el autor original.
router.put('/propuestas/:id', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const propuesta = await Propuesta.findByPk(req.params.id);
        if (!propuesta) return res.status(404).json({ ok: false, error: 'Propuesta no encontrada.' });

        const isAdmin = req.user?.role === 'admin';
        const clientId = req.user?.clientId || req.user?.id;
        const esAutor = propuesta.clientId != null && propuesta.clientId === clientId;

        if (!isAdmin) {
            if (!esAutor) return res.status(403).json({ ok: false, error: 'No puedes editar una propuesta que no es tuya.' });
            if (propuesta.estado !== 'pendiente') return res.status(403).json({ ok: false, error: 'Ya no puedes editar esta propuesta: el comité ya la está revisando.' });
        }

        const { titulo, descripcion, categoria } = req.body;
        if (!titulo || titulo.trim().length < 5) return res.status(400).json({ ok: false, error: 'El título debe tener al menos 5 caracteres.' });
        if (!descripcion || descripcion.trim().length < 10) return res.status(400).json({ ok: false, error: 'La descripción debe tener al menos 10 caracteres.' });

        const categoriasValidas = ['Ahorro', 'Préstamos', 'Eventos', 'Tecnología', 'Otro'];
        if (categoria && !categoriasValidas.includes(categoria)) {
            return res.status(400).json({ ok: false, error: 'Categoría inválida.' });
        }

        await propuesta.update({
            titulo: titulo.trim(),
            descripcion: descripcion.trim(),
            ...(categoria ? { categoria } : {}),
        });

        res.json({ ok: true, data: propuesta });
    } catch (err) {
        console.error('Error PUT /propuestas/:id:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// PUT /propuestas/:id/voto — toggle voto (1 voto por socio por propuesta)
router.put('/propuestas/:id/voto', verifyToken, requireFreshPassword, async (req, res) => {
    try {
        const propuesta = await Propuesta.findByPk(req.params.id);
        if (!propuesta) return res.status(404).json({ ok: false, error: 'Propuesta no encontrada.' });

        const clientId = req.user?.clientId || req.user?.id;
        if (!clientId) return res.status(401).json({ ok: false, error: 'No identificado.' });

        const votoExistente = await VotoPropuesta.findOne({ where: { propuestaId: propuesta.id, clientId } });

        if (votoExistente) {
            // Quitar voto
            await votoExistente.destroy();
            await propuesta.update({ votos: Math.max(0, (propuesta.votos || 0) - 1) });
            return res.json({ ok: true, votos: propuesta.votos - 1, yaVote: false });
        } else {
            // Agregar voto
            await VotoPropuesta.create({ propuestaId: propuesta.id, clientId });
            await propuesta.update({ votos: (propuesta.votos || 0) + 1 });
            return res.json({ ok: true, votos: propuesta.votos + 1, yaVote: true });
        }
    } catch (err) {
        console.error('Error PUT /propuestas/:id/voto:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// PUT /propuestas/:id/estado — cambiar estado + respuesta (solo admin)
// PUT /propuestas/:id/publicar — mostrarla a los socios (o volver a ocultarla).
// Es la otra mitad de "el buzón arranca vacío": lo que se aparta al abrir tiene
// que poder enviarse después, y desde la pantalla, sin tocar la base.
router.put('/propuestas/:id/publicar', verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const id = Number(req.params.id);
        const propuesta = await Propuesta.findByPk(id);
        if (!propuesta) return res.status(404).json({ ok: false, error: 'Propuesta no encontrada.' });

        const ocultas = await leerPropuestasOcultas();
        // Sin cuerpo, publica; con { oculta: true }, la vuelve a apartar.
        const ocultar = req.body?.oculta === true;
        if (ocultar) ocultas.add(id); else ocultas.delete(id);
        await guardarPropuestasOcultas(ocultas);

        res.json({ ok: true, id, oculta: ocultar });
    } catch (err) {
        console.error('Error en /propuestas/:id/publicar:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

router.put('/propuestas/:id/estado', verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const propuesta = await Propuesta.findByPk(req.params.id);
        if (!propuesta) return res.status(404).json({ ok: false, error: 'Propuesta no encontrada.' });

        const { estado, respuestaAdmin } = req.body;
        const estadosValidos = ['pendiente', 'en_revision', 'aprobada', 'rechazada'];
        if (estado && !estadosValidos.includes(estado)) {
            return res.status(400).json({ ok: false, error: 'Estado inválido.' });
        }

        await propuesta.update({
            ...(estado ? { estado } : {}),
            ...(respuestaAdmin !== undefined ? { respuestaAdmin } : {}),
        });

        // Avisa al autor (si no es anónima) de cambios de estado o respuestas del
        // comité — el frontend llama esta ruta una vez por cada tipo de cambio, así
        // que como mucho se dispara una de las dos notificaciones por llamada.
        if (propuesta.clientId != null) {
            const { createNotification } = require('../services/NotificationService');
            if (estado) {
                const estadoLabels = { pendiente: 'pendiente', en_revision: 'en revisión', aprobada: 'aprobada', rechazada: 'rechazada' };
                await createNotification({
                    clientId: propuesta.clientId,
                    type: 'propuesta_estado_cambiado',
                    title: 'Novedades en tu propuesta',
                    message: `Tu propuesta "${propuesta.titulo}" quedó ${estadoLabels[estado] || estado}.`,
                    link: '/dashboard/propuestas'
                });
            }
            if (respuestaAdmin) {
                await createNotification({
                    clientId: propuesta.clientId,
                    type: 'propuesta_respondida',
                    title: 'El comité respondió tu propuesta',
                    message: `"${propuesta.titulo}": ${respuestaAdmin}`,
                    link: '/dashboard/propuestas'
                });
            }
        }

        res.json({ ok: true, data: propuesta });
    } catch (err) {
        console.error('Error PUT /propuestas/:id/estado:', err.message);
        res.status(500).json({ ok: false, error: err.message });
    }
});

// DELETE /propuestas/:id — eliminar propuesta (solo admin)
router.delete('/propuestas/:id', verifyToken, requireFreshPassword, requireRole('admin'), async (req, res) => {
    try {
        const propuesta = await Propuesta.findByPk(req.params.id);
        if (!propuesta) return res.status(404).json({ ok: false, error: 'Propuesta no encontrada.' });
        await VotoPropuesta.destroy({ where: { propuestaId: propuesta.id } });
        await propuesta.destroy();
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

module.exports = router;
// Reutilizada por el cron de snapshots de score en server.js
module.exports.getLoanCapacityAnalysis = getLoanCapacityAnalysis;
module.exports.JUNTA_CEDULAS = JUNTA_CEDULAS;
// La usa services/recordatoriosMora.js para leer la fecha máxima de cada cuota con la misma corrección día/mes.
module.exports.safeParseDateAdmin = safeParseDateAdmin;
// La usa server.js al arrancar, después de listen(): ver "El Buzón de
// Propuestas arranca vacío" allí.
module.exports.sembrarPropuestasOcultas = sembrarPropuestasOcultas;
