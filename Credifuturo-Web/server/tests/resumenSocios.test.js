/**
 * Pruebas de «Resumen de Socios» (client/src/utils/resumenSocios.js) y de que el módulo sea solo de administradores.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: cada fila sale de las mismas reglas que ya ve el socio (neto y período de la cuota del ahorro, estado
 * del ahorro de «Mi cuenta», deuda de «Mis Créditos»); un año futuro cuenta lo adelantado y lo que falta por cobrar;
 * las tarjetas suman las filas de la tabla; y ni la ruta del servidor ni la pantalla quedan abiertas a un socio.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'resumenSocios.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-15';

const socio = (o) => ({ id: 1, customerId: '1', cedula: '100', name: 'Ana', surname1: 'Pérez', estatus: 'Activo', fechaIngreso: '2025-12-01', ...o });
const ahorro = (anio, mes, o = {}) => ({
    clientId: 1, amount: 100000, valorAhorrado: 100000, valorAPenalizar: 0, status: 'Abono', type: 'Mensual',
    anioAbonado: anio, mesAbonado: mes, date: `${anio}-${String(mes).padStart(2, '0')}-05`, ...o,
});
const todoElAnio = (anio, hasta = 12, o = {}) => Array.from({ length: hasta }, (_, i) => ahorro(anio, i + 1, o));

test('filaSocio: saldo de toda la historia, ahorro del período por año de la CUOTA, meses adelantados', async () => {
    const { filaSocio } = await cargar();
    const ahorros = [
        { clientId: 1, amount: 500000, valorAhorrado: 500000, type: 'Aporte Inicial', status: 'Aporte Inicial', year: 2025, date: '2025-12-01' },
        ...todoElAnio(2026),
        // Pagada en diciembre de 2026, es la cuota de enero y febrero de 2027.
        ahorro(2027, 1, { date: '2026-12-10' }),
        ahorro(2027, 2, { date: '2026-12-10' }),
    ];
    const f = filaSocio(socio(), { ahorros }, { anios: [2027], hoy: HOY });
    assert.equal(f.saldo, 500000 + 14 * 100000);
    assert.equal(f.aportes, 500000);
    assert.equal(f.ahorroPeriodo, 200000, 'solo lo de las cuotas de 2027');
    assert.equal(f.estadoAhorro, 'al_dia');
    assert.equal(f.mesesAdelantados, 2);
    assert.deepEqual(f.mesesPorAnio[2027], { pagados: 2, vencidos: 0, aplican: 12 });
});

test('filaSocio: los meses vencidos sin abono se cuentan como en «Mi cuenta»', async () => {
    const { filaSocio } = await cargar();
    const ahorros = todoElAnio(2026, 9); // pagó enero a septiembre
    const f = filaSocio(socio(), { ahorros }, { anios: [2026], hoy: HOY });
    assert.equal(f.estadoAhorro, 'pendiente');
    assert.deepEqual(f.mesesVencidosLista, [10, 11, 12], 'diciembre ya venció (hoy es 15)');
    assert.deepEqual(f.mesesPorAnio[2026], { pagados: 9, vencidos: 3, aplican: 12 });
});

test('filaSocio: antes del día 10 el mes en curso está por pagar, no vencido', async () => {
    const { filaSocio } = await cargar();
    const f = filaSocio(socio(), { ahorros: todoElAnio(2026, 11) }, { anios: [2026], hoy: '2026-12-05' });
    assert.equal(f.estadoAhorro, 'por_pagar');
    assert.equal(f.mesesVencidos, 0);
    assert.equal(f.mesPorVencer, 12);
});

test('filaSocio: penalización y ahorro del período usan el neto, nunca el bruto', async () => {
    const { filaSocio } = await cargar();
    const ahorros = [ahorro(2026, 3, { amount: 100000, valorAhorrado: 94000, valorAPenalizar: 6000 })];
    const f = filaSocio(socio(), { ahorros }, { anios: [2026], hoy: HOY });
    assert.equal(f.ahorroPeriodo, 94000);
    assert.equal(f.penalidad, 6000);
});

const prestamo = (o) => ({ clientId: 1, idVm: 'P1', estado: 'Vigente', valorPrestado: 1200000, fechaPrestamo: '2026-06-01', ...o });
const cuota = (n, fecha, o = {}) => ({
    id: n, clientId: 1, idVm: 'P1', itemQuantity: n, estado: 'Pendiente', fechaPagoMax: fecha,
    saldoInicial: 1200000 - (n - 1) * 50000, valorCuotaVariable: 60000, valorInteresesAmortizados: 10000, valorCuotaPago: 0, ...o,
});

test('filaSocio: deuda igual a «Mis Créditos», cuotas vencidas y lo por cobrar en años futuros', async () => {
    const { filaSocio } = await cargar();
    const { resumenCreditos } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'misCreditos.js')).href);
    const cuotas = [
        cuota(1, '2026-11-10', { estado: 'Pago', valorCuotaPago: 60000 }),
        cuota(2, '2026-12-10'),                         // vencida
        cuota(3, '2027-01-10'),
        cuota(4, '2027-06-10', { valorCuotaPago: 20000 }), // abonada en parte
        cuota(5, '2028-01-10'),
    ];
    const prestamos = [prestamo()];
    const f = filaSocio(socio(), { prestamos, cuotas }, { anios: [2027, 2028], hoy: HOY });
    assert.equal(f.deuda, resumenCreditos(prestamos, cuotas, HOY).deuda.total);
    assert.equal(f.prestamosVivos, 1);
    assert.equal(f.cuotasVencidas, 1);
    assert.equal(f.montoVencido, 60000);
    assert.deepEqual(f.porCobrarPorAnio, { 2026: 60000, 2027: 100000, 2028: 60000 });
    assert.equal(f.porCobrarPeriodo, 160000, 'solo 2027 y 2028');
});

test('filaSocio: un préstamo cancelado no deja nada por cobrar', async () => {
    const { filaSocio } = await cargar();
    const f = filaSocio(socio(), { prestamos: [prestamo({ estado: 'Cancelado' })], cuotas: [cuota(1, '2027-01-10')] }, { hoy: HOY });
    assert.equal(f.prestamosVivos, 0);
    assert.equal(f.deuda, 0);
    assert.deepEqual(f.porCobrarPorAnio, {});
});

test('filasSocios reparte las filas por socio; filtros y tarjetas salen de las mismas filas', async () => {
    const { filasSocios, filtrarSocios, totalesSupervision, ordenarParaSupervisar } = await cargar();
    const datos = {
        socios: [socio(), socio({ id: 2, name: 'Bruno', cedula: '200' }), socio({ id: 3, name: 'Carla', estatus: 'Desactivado' })],
        ahorros: [...todoElAnio(2026), ...todoElAnio(2026, 9).map((a) => ({ ...a, clientId: '2' }))],
        prestamos: [prestamo({ clientId: 2 })],
        cuotas: [cuota(1, '2026-12-10', { clientId: 2 }), cuota(2, '2027-01-10', { clientId: 2 })],
    };
    const filas = filasSocios(datos, { anios: [2026, 2027], hoy: HOY });
    assert.equal(filas.length, 3);
    const [ana, bruno] = filas;
    assert.equal(ana.saldo, 1200000);
    assert.equal(bruno.saldo, 900000, 'clientId como texto cuenta igual');
    assert.equal(bruno.mesesVencidos, 3);

    const activos = filtrarSocios(filas, { estatus: ['Activo'] });
    assert.deepEqual(activos.map((f) => f.id), [1, 2]);
    assert.deepEqual(filtrarSocios(filas, { credito: ['con_vencidas'] }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarSocios(filas, { credito: ['sin_prestamo'], estatus: ['Activo'] }).map((f) => f.id), [1]);
    assert.deepEqual(filtrarSocios(filas, { ahorro: ['pendiente', 'al_dia'] }).map((f) => f.id), [1, 2], 'varios marcados = unión');
    assert.deepEqual(filtrarSocios(filas, { busqueda: 'perez bru' }).map((f) => f.id), [], 'la búsqueda es una sola frase');
    assert.deepEqual(filtrarSocios(filas, { busqueda: 'BRUNO' }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarSocios(filas, {}).length, 3, 'sin filtros no se vacía');

    assert.deepEqual(ordenarParaSupervisar(activos).map((f) => f.id), [2, 1], 'primero quien tiene algo que atender');

    const t = totalesSupervision(activos, [2026, 2027]);
    assert.equal(t.socios, 2);
    assert.equal(t.saldo, activos.reduce((s, f) => s + f.saldo, 0));
    assert.equal(t.conVencidos, 1);
    assert.equal(t.mesesVencidos, 3);
    assert.equal(t.conCuotasVencidas, 1);
    assert.deepEqual(t.porCobrarPorAnio, { 2026: 60000, 2027: 60000 });
    assert.equal(t.porCobrarPeriodo, 120000);
});

test('seriePorAnio: incluye los años futuros del fondo y solo los socios filtrados', async () => {
    const { seriePorAnio } = await cargar();
    const datos = {
        ahorros: [ahorro(2026, 5), ahorro(2027, 1, { date: '2026-12-10' }), ahorro(2026, 5, { clientId: 2 })],
        prestamos: [prestamo()],
        cuotas: [cuota(1, '2027-03-10'), cuota(2, '2028-03-10'), cuota(3, '2028-04-10', { estado: 'Pago' })],
    };
    const serie = seriePorAnio(datos, [2028, 2026, 2027], new Set(['1']));
    assert.deepEqual(serie, [
        { anio: 2026, ahorro: 100000, porCobrar: 0 },
        { anio: 2027, ahorro: 100000, porCobrar: 60000 },
        { anio: 2028, ahorro: 0, porCobrar: 60000 },
    ]);
});

// ── Solo administradores ─────────────────────────────────────────────────────────────────────────────────────────

const ADMIN_JS = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
const RUTA_SERVIDOR = '/socios/supervision';

test('la ruta del servidor no está en ninguna tabla que la abra a socios o a la Junta', () => {
    const bloque = (inicio) => {
        const i = ADMIN_JS.indexOf(inicio);
        assert.ok(i >= 0, `no encontré ${inicio}`);
        return ADMIN_JS.slice(i, ADMIN_JS.indexOf('];', i) + 2);
    };
    const lineaReadOnly = ADMIN_JS.split('\n').find((l) => l.startsWith('const READ_ONLY_FOR_ALL'));
    for (const texto of [lineaReadOnly, bloque('const READ_ONLY_PREFIXES'), bloque('const SOCIO_ROUTES'), bloque('const JUNTA_ROUTES')]) {
        assert.ok(!texto.includes('/socios'), `una tabla de acceso abre ${RUTA_SERVIDOR}`);
    }
    const decl = ADMIN_JS.split('\n').find((l) => l.includes(`router.get('${RUTA_SERVIDOR}'`));
    assert.ok(decl, 'la ruta existe');
    assert.match(decl, /requireRole\('admin'\)/, 'y pide rol de administrador en su propia línea');
});

test('la pantalla vive bajo /admin (ProtectedRoute role="admin") y no en el panel del socio', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'App.jsx'), 'utf8');
    const iAdmin = app.indexOf('<ProtectedRoute role="admin">');
    const iDashboard = app.indexOf('path="/dashboard"');
    const iRuta = app.indexOf('path="resumen-socios"');
    assert.ok(iAdmin >= 0 && iDashboard >= 0 && iRuta >= 0);
    assert.ok(iAdmin < iRuta && iRuta < iDashboard, 'la ruta está dentro del árbol /admin');
    assert.equal(app.split('path="resumen-socios"').length, 2, 'una sola ruta');

    const menu = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'layouts', 'DashboardLayout.jsx'), 'utf8');
    const entrada = menu.split('\n').filter((l) => l.includes("'/admin/resumen-socios'"));
    assert.equal(entrada.length, 1, 'una entrada propia en el menú');
    assert.ok(!menu.includes("label: 'Resumen Total Socio', path: '/admin/savings/summary"), 'ya no cuelga de Ahorros y Aportes');
});

test('el Visor de cuenta salió del menú y su dirección lleva al Resumen Total Socio', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'App.jsx'), 'utf8');
    const menu = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'layouts', 'DashboardLayout.jsx'), 'utf8');
    assert.ok(!/path:\s*'\/admin\/account-detail'/.test(menu), 'sin entrada del Visor en el menú');
    assert.ok(!app.includes('AccountDetailPage'), 'la página del Visor ya no se importa');
    assert.match(app, /path="account-detail" element=\{<Navigate to="\/admin\/resumen-socios" replace \/>\}/);
});
