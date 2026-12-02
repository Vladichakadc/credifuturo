/**
 * Pruebas de services/ahorros.js: el Id_VM que continúa la serie de cada estado, el saldo de
 * ahorro de un socio y el reconocimiento del estado «Distribución de intereses».
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin base de datos: son reglas puras.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    esEstadoDistribucion, mismoEstado, netoDe, saldoAhorro, siguienteIdVm,
} = require('../services/ahorros');

const fila = (id, externalId, status, extra = {}) => ({ id, externalId, status, ...extra });

// ── siguienteIdVm ───────────────────────────────────────────────────────────
test('continúa la serie del último registro guardado del estado elegido', () => {
    const filas = [
        fila(1, 'AM338', 'Abono'), fila(2, 'DV1', 'Devolucion Total Intereses Ahorros Mensuales'),
        fila(3, 'AM339', 'Abono'), fila(4, 'DV2', 'Devolucion Total Intereses Ahorros Mensuales'),
    ];
    assert.equal(siguienteIdVm(filas, 'Devolucion Total Intereses Ahorros Mensuales').externalId, 'DV3');
    assert.equal(siguienteIdVm(filas, 'Abono').externalId, 'AM340');
});

test('el «último» es el último GUARDADO (mayor id de base), no el de mayor número', () => {
    // El AM500 se guardó antes que el AM400: lo último que se guardó es el AM400.
    const filas = [fila(1, 'AM500', 'Abono'), fila(2, 'AM400', 'Abono')];
    assert.equal(siguienteIdVm(filas, 'Abono').externalId, 'AM401');
});

test('conserva el relleno de ceros', () => {
    const filas = [fila(1, 'AI001', 'Aporte Inicial'), fila(2, 'AI009', 'Aporte Inicial')];
    assert.equal(siguienteIdVm(filas, 'Aporte Inicial').externalId, 'AI010');
    assert.equal(siguienteIdVm([fila(1, 'AI099', 'Aporte Inicial')], 'Aporte Inicial').externalId, 'AI100');
    assert.equal(siguienteIdVm([fila(1, 'DV7', 'X')], 'X').externalId, 'DV8', 'sin ceros, sin relleno');
});

test('salta los números ocupados por OTRO estado que comparte prefijo (externalId es único)', () => {
    // Las devoluciones creadas desde el formulario salían de la serie AM, igual que los abonos.
    const filas = [
        fila(1, 'AM10', 'Devolucion'), fila(2, 'AM11', 'Abono'), fila(3, 'AM12', 'Abono'),
    ];
    const r = siguienteIdVm(filas, 'Devolucion');
    assert.equal(r.externalId, 'AM13', 'AM11 y AM12 ya existen: nunca se repite un Id_VM');
    assert.equal(r.anterior, 'AM10');
});

test('un estado nuevo, sin filas, cae a la serie AM', () => {
    const filas = [fila(1, 'AM338', 'Abono'), fila(2, 'AM339', 'Abono'), fila(3, 'AI5', 'Aporte Inicial')];
    const r = siguienteIdVm(filas, 'Estado Nunca Usado');
    assert.equal(r.externalId, 'AM340');
    assert.equal(r.origen, 'respaldo');
    assert.equal(siguienteIdVm([], 'Abono').externalId, 'AM1', 'tabla vacía');
});

test('ignora filas del estado sin un Id_VM legible', () => {
    const filas = [fila(1, 'AM5', 'Abono'), fila(2, null, 'Abono'), fila(3, 'sin-formato', 'Abono'), fila(4, '', 'Abono')];
    assert.equal(siguienteIdVm(filas, 'Abono').externalId, 'AM6');
});

test('el estado se compara sin tildes, sin mayúsculas y sin espacios sobrantes', () => {
    const filas = [fila(1, 'DI3', 'Distribución de intereses Ahorros mensuales  ')];
    assert.equal(siguienteIdVm(filas, 'distribucion de intereses ahorros mensuales').externalId, 'DI4');
    assert.ok(mismoEstado('Abono ', 'abono'));
    assert.ok(!mismoEstado('Abono', 'Abonos'));
});

// ── esEstadoDistribucion ────────────────────────────────────────────────────
test('reconoce el estado «Distribución de intereses» en sus redacciones', () => {
    for (const s of ['Distribucion de intereses Ahorros mensuales', 'Distribución de Intereses Ahorros Mensuales',
        'DISTRIBUCION INTERESES AHORROS MENSUALES', ' distribucion total intereses ahorros mensuales ']) {
        assert.ok(esEstadoDistribucion(s), s);
    }
});

test('NO confunde otros estados con la distribución', () => {
    for (const s of ['Abono', 'Devolucion Total Intereses Ahorros Mensuales', 'Descuento Total Anual Penalizacion',
        'Distribucion de utilidades', 'Intereses', '', null, undefined]) {
        assert.ok(!esEstadoDistribucion(s), String(s));
    }
});

// ── saldoAhorro ─────────────────────────────────────────────────────────────
test('el ahorro es la suma del neto de todas las filas; un movimiento negativo resta', () => {
    const filas = [
        { id: 1, amount: 4000, valorAhorrado: 4000 },
        { id: 2, amount: 6000, valorAhorrado: 5000 },      // pagó con recargo: cuenta el neto
        { id: 3, amount: -1500, valorAhorrado: -1500 },    // devolución
    ];
    assert.equal(saldoAhorro(filas), 7500);
});

test('una fila sin neto cuenta por su importe (devoluciones guardadas sin valorAhorrado)', () => {
    assert.equal(netoDe({ amount: -2000, valorAhorrado: null }), -2000);
    assert.equal(netoDe({ amount: -2000, valorAhorrado: 0 }), -2000);
    assert.equal(netoDe({ amount: 3000, valorAhorrado: 2500 }), 2500);
});

test('excluirId deja fuera la fila que se está editando', () => {
    const filas = [{ id: 1, amount: 10000, valorAhorrado: 10000 }, { id: 2, amount: -5000, valorAhorrado: -5000 }];
    assert.equal(saldoAhorro(filas), 5000);
    assert.equal(saldoAhorro(filas, { excluirId: 2 }), 10000, 'saldo antes de aplicar ese descuento');
    assert.equal(saldoAhorro(filas, { excluirId: '2' }), 10000, 'el id puede llegar como texto');
});

test('el ejemplo del encargo: 10.000 de ahorro menos 5.000 deja 5.000', () => {
    const antes = saldoAhorro([{ id: 1, amount: 10000, valorAhorrado: 10000 }]);
    const despues = saldoAhorro([{ id: 1, amount: 10000, valorAhorrado: 10000 }, { id: 2, amount: -5000, valorAhorrado: -5000 }]);
    assert.equal(antes, 10000);
    assert.equal(despues, 5000);
});

// ── El cliente y el servidor deben entender lo mismo ───────────────────────
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const cargarCliente = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'savingsCalculations.js')).href);

test('el cliente y el servidor reconocen el mismo estado «Distribución de intereses»', async () => {
    const cliente = await cargarCliente();
    const muestras = [
        'Distribucion de intereses Ahorros mensuales', 'Distribución de Intereses Ahorros Mensuales', 'DISTRIBUCION INTERESES',
        'Abono', 'Devolucion Total Intereses Ahorros Mensuales', 'Descuento Total Anual Penalizacion', 'Distribucion de utilidades',
        'Intereses', '', null, undefined, '  distribucion   total   intereses  ',
    ];
    for (const m of muestras) {
        assert.equal(cliente.esEstadoDistribucion(m), esEstadoDistribucion(m), `desacuerdo con «${m}»`);
    }
});

test('calcularDescuento: ahorro actual − valor = ahorro final (el ejemplo del encargo)', async () => {
    const { calcularDescuento } = await cargarCliente();
    const r = calcularDescuento(10000, '5000');
    assert.deepEqual(r, { saldo: 10000, descuento: 5000, saldoFinal: 5000, excede: false });
});

test('calcularDescuento: marca cuando el valor supera el ahorro, y el borde exacto no excede', async () => {
    const { calcularDescuento } = await cargarCliente();
    assert.equal(calcularDescuento(10000, 10001).excede, true);
    assert.equal(calcularDescuento(10000, 10001).saldoFinal, -1);
    assert.equal(calcularDescuento(10000, 10000).excede, false);
    assert.equal(calcularDescuento(10000, 10000).saldoFinal, 0);
});

test('calcularDescuento: sin saldo todavía no inventa un final; sin valor no descuenta nada', async () => {
    const { calcularDescuento } = await cargarCliente();
    assert.deepEqual(calcularDescuento(null, 500), { saldo: null, descuento: 500, saldoFinal: null, excede: false });
    assert.equal(calcularDescuento(10000, '').descuento, 0);
    assert.equal(calcularDescuento(10000, 'abc').saldoFinal, 10000);
    assert.equal(calcularDescuento(10000, -5).descuento, 0, 'el valor negativo no descuenta');
});

test('calcularDescuento: los centavos no arrastran error de coma flotante', async () => {
    const { calcularDescuento } = await cargarCliente();
    assert.equal(calcularDescuento(10000.1, 5000.05).saldoFinal, 5000.05);
});

// ── Los nombres EXACTOS de la lista desplegable de Estado (confirmados por el gerente) ──
test('con los siete estados reales, solo «Distribucion Intereses Ahorros Mensuales» descuenta', async () => {
    const cliente = await cargarCliente();
    const reales = {
        'Abono': false,
        'Activo': false,
        'Desactivado': false,
        'Descuento Total Anual Penalizacion': false,
        'Devolucion': false,
        'Devolucion Total Intereses Ahorros Mensuales': false,
        'Distribucion Intereses Ahorros Mensuales': true,
    };
    for (const [estado, descuenta] of Object.entries(reales)) {
        assert.equal(esEstadoDistribucion(estado), descuenta, `servidor: «${estado}»`);
        assert.equal(cliente.esEstadoDistribucion(estado), descuenta, `cliente: «${estado}»`);
    }
});

test('cada uno de los siete estados continúa su propia serie sin chocar con las demás', () => {
    // Cada estado con su prefijo; los abonos y las devoluciones hechas desde el formulario comparten AM.
    const filas = [
        fila(1, 'AM10', 'Abono'), fila(2, 'AM11', 'Devolucion'), fila(3, 'AM12', 'Abono'),
        fila(4, 'DV4', 'Devolucion Total Intereses Ahorros Mensuales'),
        fila(5, 'DI7', 'Distribucion Intereses Ahorros Mensuales'),
        fila(6, 'DT2', 'Descuento Total Anual Penalizacion'),
    ];
    assert.equal(siguienteIdVm(filas, 'Devolucion Total Intereses Ahorros Mensuales').externalId, 'DV5');
    assert.equal(siguienteIdVm(filas, 'Distribucion Intereses Ahorros Mensuales').externalId, 'DI8');
    assert.equal(siguienteIdVm(filas, 'Descuento Total Anual Penalizacion').externalId, 'DT3');
    assert.equal(siguienteIdVm(filas, 'Abono').externalId, 'AM13');
    assert.equal(siguienteIdVm(filas, 'Devolucion').externalId, 'AM13', 'AM12 ya es de un Abono: salta al libre');
});
