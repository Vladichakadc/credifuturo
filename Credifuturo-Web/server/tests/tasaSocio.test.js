const test = require('node:test');
const assert = require('node:assert');
const t = require('../services/tasaSocio');

test('qué estados cuentan como retiro de ahorros', () => {
    assert.ok(t.esRetiroDeAhorros('Devolución Ahorros Anuales'));
    assert.ok(t.esRetiroDeAhorros('Devolucion Total Intereses Ahorros Mensuales '));
    assert.ok(!t.esRetiroDeAhorros('Distribucion Intereses Ahorros Mensuales'), 'un reparto acredita');
    assert.ok(!t.esRetiroDeAhorros('Descuento Total Anual Penalizacion'), 'es una multa');
    assert.ok(!t.esRetiroDeAhorros('Abono'));
    assert.ok(!t.esRetiroDeAhorros('Devolucion'), 'la devolución a secas no se sabe de qué es');
});

test('el año sale de date y, si falta, de year', () => {
    assert.strictEqual(t.anioDeFila({ date: '2026-03-04', year: 1999 }), 2026);
    assert.strictEqual(t.anioDeFila({ date: null, year: '2025' }), 2025);
    assert.strictEqual(t.anioDeFila({}), null);
});

test('retiro → 1,6 %; sin retiro → 1,4 %; ambos estados cuentan', () => {
    const f = (status, date) => ({ status, date });
    assert.strictEqual(t.tasaCorrespondiente([f('Abono', '2026-01-10')], 2026), 0.014);
    assert.strictEqual(t.tasaCorrespondiente([f('Devolución Ahorros Anuales', '2026-02-01')], 2026), 0.016);
    assert.strictEqual(t.tasaCorrespondiente([f('Devolucion Total Intereses Ahorros Mensuales', '2026-02-01')], 2026), 0.016);
});

test('la ventana es el año en curso y el anterior; un retiro más viejo ya no cuenta', () => {
    const r = (d) => [{ status: 'Devolución Ahorros Anuales', date: d }];
    assert.strictEqual(t.tasaCorrespondiente(r('2025-12-31'), 2026), 0.016);
    assert.strictEqual(t.tasaCorrespondiente(r('2024-12-31'), 2026), 0.014, 'dos años atrás: vuelve al 1,4');
    assert.strictEqual(t.tasaCorrespondiente(r('2025-06-01'), 2027), 0.014);
    assert.strictEqual(t.tasaCorrespondiente(r('2027-01-01'), 2026), 0.014, 'una fecha futura no cuenta todavía');
    assert.strictEqual(t.tasaCorrespondiente([], 2026), 0.014);
});

test('una tasa fijada a mano no se pisa; la que puso el mecanismo sí se actualiza', () => {
    assert.ok(t.puedeCambiar(null, undefined));
    assert.ok(t.puedeCambiar(0.014, undefined), 'sin anotación y en la política: se adopta');
    assert.ok(!t.puedeCambiar(0.015, undefined), '1,5 % es decisión humana');
    assert.ok(t.puedeCambiar(0.016, 0.016), 'sigue siendo la automática');
    assert.ok(!t.puedeCambiar(0.016, 0.014), 'alguien la subió a mano sobre la automática');
    assert.ok(!t.puedeCambiar(0.014, 0.016));
});
