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
    esDevolucionAhorrosAnuales, ESTADO_DEVOLUCION_ANUAL, mismoEstado, netoDe, saldoAhorro, siguienteIdVm,
    ESTADO_SALDO_A_FAVOR, esAbonoSaldoAFavor, esDistribucionDeUtilidades,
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

// ── esDevolucionAhorrosAnuales ──────────────────────────────────────────────
test('reconoce «Devolución Ahorros Anuales» en sus redacciones', () => {
    assert.equal(ESTADO_DEVOLUCION_ANUAL, 'Devolución Ahorros Anuales');
    for (const t of ['Devolución Ahorros Anuales', 'Devolucion Ahorros Anuales', 'DEVOLUCION AHORROS ANUALES',
        '  devolucion   ahorros   anuales  ']) {
        assert.ok(esDevolucionAhorrosAnuales(t), t);
    }
});

test('NO confunde con los estados que llevan intereses, ni con ningún otro', () => {
    // Los dos primeros son los que llevan las ganancias del socio: por eso este estado tiene nombre propio.
    for (const t of ['Devolucion Total Intereses Ahorros Mensuales', 'Distribucion Intereses Ahorros Mensuales',
        'Devolucion', 'Abono', 'Activo', 'Desactivado', 'Descuento Total Anual Penalizacion',
        'Ahorros Anuales', 'Devolucion Anual', '', null, undefined]) {
        assert.ok(!esDevolucionAhorrosAnuales(t), String(t));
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

test('el cliente y el servidor reconocen el mismo estado «Devolución Ahorros Anuales»', async () => {
    const cliente = await cargarCliente();
    assert.equal(cliente.ESTADO_DEVOLUCION_ANUAL, ESTADO_DEVOLUCION_ANUAL, 'el nombre es el mismo en los dos lados');
    const muestras = [
        'Devolución Ahorros Anuales', 'Devolucion Ahorros Anuales', 'DEVOLUCION AHORROS ANUALES', '  devolucion   ahorros   anuales  ',
        'Abono', 'Devolucion Total Intereses Ahorros Mensuales', 'Distribucion Intereses Ahorros Mensuales',
        'Descuento Total Anual Penalizacion', 'Devolucion', 'Ahorros Anuales', '', null, undefined,
    ];
    for (const m of muestras) {
        assert.equal(cliente.esDevolucionAhorrosAnuales(m), esDevolucionAhorrosAnuales(m), `desacuerdo con «${m}»`);
    }
});

test('el formulario ofrece el estado nuevo aunque todavía no exista ninguna fila con él', async () => {
    const cliente = await cargarCliente();
    assert.deepEqual(cliente.ESTADOS_DE_CONCEPTO, [ESTADO_DEVOLUCION_ANUAL]);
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
test('con los estados reales, solo «Devolución Ahorros Anuales» descuenta del ahorro', async () => {
    const cliente = await cargarCliente();
    const reales = {
        'Abono': false,
        'Activo': false,
        'Desactivado': false,
        'Descuento Total Anual Penalizacion': false,
        'Devolucion': false,
        'Devolucion Total Intereses Ahorros Mensuales': false,
        // Lleva las ganancias del socio: acredita. NO descuenta ni se limita al ahorro.
        'Distribucion Intereses Ahorros Mensuales': false,
        'Devolución Ahorros Anuales': true,
    };
    for (const [estado, descuenta] of Object.entries(reales)) {
        assert.equal(esDevolucionAhorrosAnuales(estado), descuenta, `servidor: «${estado}»`);
        assert.equal(cliente.esDevolucionAhorrosAnuales(estado), descuenta, `cliente: «${estado}»`);
    }
});

test('cada estado continúa su propia serie sin chocar con las demás', () => {
    // Los abonos y las devoluciones hechas desde el formulario comparten AM; los demás, su prefijo.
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

test('el estado nuevo, sin filas, arranca su propia serie DA (no la de los abonos)', () => {
    const filas = [fila(1, 'AM10', 'Abono'), fila(2, 'DV4', 'Devolucion Total Intereses Ahorros Mensuales')];
    const r = siguienteIdVm(filas, 'Devolución Ahorros Anuales');
    assert.equal(r.externalId, 'DA1');
    assert.equal(r.prefijo, 'DA');
    assert.equal(r.origen, 'respaldo');
    // Y en cuanto tiene filas, la continúa como cualquier otro.
    assert.equal(siguienteIdVm([...filas, fila(3, 'DA1', 'Devolución Ahorros Anuales')], 'Devolución Ahorros Anuales').externalId, 'DA2');
    // Una fila guardada sin tilde o en otra redacción cuenta como el mismo estado.
    assert.equal(siguienteIdVm([...filas, fila(3, 'DA1', 'Devolucion Ahorros Anuales')], 'Devolución Ahorros Anuales').externalId, 'DA2');
});

test('la regla de permanencia del reparto reconoce «Devolución Ahorros Anuales» como retiro; la distribución, no', () => {
    // Misma expresión que usa routes/admin.js para marcar `esDevolucion` y `esDistribucion`.
    const { normalizarEstado } = require('../services/ahorros');
    const esDevolucion = (status) => normalizarEstado(status).includes('evoluc');
    const esDistribucion = (status, neto) => normalizarEstado(status).includes('istribuc') && neto > 0;
    assert.ok(esDevolucion('Devolución Ahorros Anuales'), 'el socio retiró sus ahorros: rompe la permanencia');
    assert.ok(esDevolucion('Devolucion Total Intereses Ahorros Mensuales'));
    assert.ok(!esDevolucion('Distribucion Intereses Ahorros Mensuales'), 'un reparto no es un retiro');
    assert.ok(esDistribucion('Distribucion Intereses Ahorros Mensuales', 800), 'sigue siendo una acreditación');
    assert.ok(!esDistribucion('Devolución Ahorros Anuales', -5000));
});

// ── Saldo a favor pasado al ahorro ─────────────────────────────────────────
test('el saldo a favor pasado al ahorro tiene su propia serie «SF» y suma al ahorro', () => {
    const filas = [fila(1, 'AM338', 'Abono'), fila(2, 'DA1', ESTADO_DEVOLUCION_ANUAL)];
    assert.equal(siguienteIdVm(filas, ESTADO_SALDO_A_FAVOR).externalId, 'SF1');
    assert.equal(siguienteIdVm([...filas, fila(3, 'SF1', ESTADO_SALDO_A_FAVOR)], ESTADO_SALDO_A_FAVOR).externalId, 'SF2');
    assert.equal(saldoAhorro([fila(1, 'AM1', 'Abono', { amount: 100000, valorAhorrado: 100000 }),
        fila(2, 'SF1', ESTADO_SALDO_A_FAVOR, { amount: 200, valorAhorrado: 200 })]), 100200);
    assert.ok(esAbonoSaldoAFavor(ESTADO_SALDO_A_FAVOR) && esAbonoSaldoAFavor('abono  saldo a FAVOR'));
    assert.ok(!esAbonoSaldoAFavor('Abono') && !esDevolucionAhorrosAnuales(ESTADO_SALDO_A_FAVOR));
});

test('el cliente y el servidor reconocen el mismo estado «Abono Saldo a Favor»', async () => {
    const cliente = await cargarCliente();
    assert.equal(cliente.ESTADO_SALDO_A_FAVOR, ESTADO_SALDO_A_FAVOR);
    for (const m of [ESTADO_SALDO_A_FAVOR, 'abono saldo a favor', 'Abono', 'Devolución Ahorros Anuales', null]) {
        assert.equal(cliente.esAbonoSaldoAFavor(m), esAbonoSaldoAFavor(m), `desacuerdo con «${m}»`);
    }
});

test('un saldo a favor en el mismo mes no cuenta como «ya pagó este mes» (no perdona la mora)', async () => {
    const cliente = await cargarCliente();
    const savings = [{ clientId: 1, year: 2026, month: 'Diciembre', type: 'Mensual', status: ESTADO_SALDO_A_FAVOR, externalId: 'SF1' }];
    const r = cliente.calcularAhorro({ date: '2026-12-15', month: 'Diciembre', anioAbonado: 2026, amount: 100000, clientId: 1, isEditing: false, externalId: 'AM9', savings });
    assert.equal(r.pagoAdicionalInfo, null);
    assert.equal(r.penalizacion, 'SI');
});

test('esDistribucionDeUtilidades: solo la distribución es un asiento sin efectivo', () => {
    assert.ok(esDistribucionDeUtilidades('Distribucion Intereses Ahorros Mensuales'));
    assert.ok(esDistribucionDeUtilidades('Distribución  Intereses Ahorros Mensuales'));
    // Lo que SÍ mueve efectivo o es otra cosa, no.
    assert.ok(!esDistribucionDeUtilidades('Devolucion Total Intereses Ahorros Mensuales'));
    assert.ok(!esDistribucionDeUtilidades(ESTADO_DEVOLUCION_ANUAL));
    assert.ok(!esDistribucionDeUtilidades('Abono'));
    assert.ok(!esDistribucionDeUtilidades(ESTADO_SALDO_A_FAVOR));
    assert.ok(!esDistribucionDeUtilidades(null));
});
