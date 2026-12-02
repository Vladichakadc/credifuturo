const test = require('node:test');
const assert = require('node:assert');
const { capitalPendiente, pendienteDePrestamo } = require('../services/deuda');

const q = (n, estado, saldoInicial, extra = {}) => ({ id: n, itemQuantity: n, estado, saldoInicial, ...extra });

test('la deuda es el saldo con que arranca la primera cuota sin pagar', () => {
    const cuotas = [q(1, 'Pago', 6000000), q(2, 'Pago', 5000000), q(3, 'Pendiente', 4000000), q(4, 'Pendiente', 3000000)];
    assert.strictEqual(capitalPendiente(cuotas), 4000000);
});

test('no depende del orden en que lleguen las filas', () => {
    const cuotas = [q(4, 'Pendiente', 3000000), q(1, 'Pago', 6000000), q(3, 'Pendiente', 4000000), q(2, 'Pago', 5000000)];
    assert.strictEqual(capitalPendiente(cuotas), 4000000);
});

test('un préstamo sin ninguna cuota pagada debe todo lo prestado', () => {
    assert.strictEqual(capitalPendiente([q(1, 'Pendiente', 1000000), q(2, 'Pendiente', 800000)]), 1000000);
});

test('un préstamo con todas las cuotas pagadas no debe nada', () => {
    assert.strictEqual(capitalPendiente([q(1, 'Pago', 1000000), q(2, 'Pago', 500000)]), 0);
});

test('una cuota prepagada (neteada en un retanqueo) cuenta como cubierta', () => {
    assert.strictEqual(capitalPendiente([q(1, 'Pago', 900000, { esPrepago: true }), q(2, 'Pendiente', 600000)]), 600000);
});

test('el estado se lee sin importar mayúsculas ni espacios', () => {
    assert.strictEqual(capitalPendiente([q(1, ' PAGO ', 900000), q(2, 'pendiente', 450000)]), 450000);
});

test('sin cuotas no se puede saber: devuelve null, no cero', () => {
    assert.strictEqual(capitalPendiente([]), null);
    assert.strictEqual(capitalPendiente(null), null);
});

test('un saldo ilegible o negativo no inventa deuda', () => {
    assert.strictEqual(capitalPendiente([q(1, 'Pendiente', null)]), 0);
    assert.strictEqual(capitalPendiente([q(1, 'Pendiente', -5)]), 0);
});

const qi = (n, estado, saldoInicial, interes, extra = {}) => ({ id: n, itemQuantity: n, estado, saldoInicial, valorInteresesAmortizados: interes, valorCuotaPago: 0, ...extra });

test('lo pendiente incluye los intereses de las cuotas que faltan', () => {
    const cuotas = [qi(1, 'Pago', 1000000, 14000), qi(2, 'Pendiente', 750000, 10500), qi(3, 'Pendiente', 500000, 7000), qi(4, 'Pendiente', 250000, 3500)];
    const d = pendienteDePrestamo(cuotas);
    assert.strictEqual(d.capital, 750000);
    assert.strictEqual(d.intereses, 21000, 'los 14.000 de la cuota ya pagada no cuentan');
    assert.strictEqual(d.total, 771000);
});

test('lo ya abonado a una cuota pendiente se resta: ese dinero el fondo ya lo tiene', () => {
    const cuotas = [qi(1, 'Pendiente', 500000, 7000, { valorCuotaPago: 100000 }), qi(2, 'Pendiente', 250000, 3500)];
    assert.strictEqual(pendienteDePrestamo(cuotas).total, 500000 + 10500 - 100000);
});

test('un abono mayor que lo pendiente no deja deuda negativa', () => {
    assert.strictEqual(pendienteDePrestamo([qi(1, 'Pendiente', 1000, 10, { valorCuotaPago: 5000 })]).total, 0);
});

test('un retanqueo deja la cuota cancelada en cero de intereses: no suma', () => {
    const cuotas = [qi(1, 'Pago', 900000, 12000, { esPrepago: true }), qi(2, 'Pendiente', 600000, 0)];
    assert.deepStrictEqual(pendienteDePrestamo(cuotas), { capital: 600000, intereses: 0, abonado: 0, total: 600000 });
});

test('sin cuotas no se puede saber', () => {
    assert.strictEqual(pendienteDePrestamo([]), null);
});
