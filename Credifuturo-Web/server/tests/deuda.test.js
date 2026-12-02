const test = require('node:test');
const assert = require('node:assert');
const { capitalPendiente } = require('../services/deuda');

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
