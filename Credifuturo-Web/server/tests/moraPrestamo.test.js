/**
 * Recargo por mora de las cuotas de préstamo: $1.500 por día desde el día
 * siguiente a la fecha máxima de pago, solo por los días desde la vigencia.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../services/moraPrestamo');

test('pagar el mismo día del vencimiento no cuesta nada', () => {
    assert.deepEqual(m.recargoCuota('2026-12-15', '2026-12-15'), { dias: 0, diasCobrados: 0, valor: 0 });
    assert.deepEqual(m.recargoCuota('2026-12-15', '2026-12-10'), { dias: 0, diasCobrados: 0, valor: 0 });
});

test('el día siguiente al vencimiento ya es un día de mora', () => {
    assert.deepEqual(m.recargoCuota('2026-12-15', '2026-12-16'), { dias: 1, diasCobrados: 1, valor: 1500 });
});

test('una cuota que vence el 15 y se paga el 20 son 5 días: $7.500', () => {
    assert.deepEqual(m.recargoCuota('2026-12-15', '2026-12-20'), { dias: 5, diasCobrados: 5, valor: 7500 });
});

test('el atraso de antes de la vigencia no se cobra hacia atrás', () => {
    // Vence el 1 de diciembre, se paga el 12: 11 días de atraso, solo el 11 y el 12 se cobran.
    assert.deepEqual(m.recargoCuota('2026-12-01', '2026-12-12'), { dias: 11, diasCobrados: 2, valor: 3000 });
    // Pagada antes de la vigencia: sin recargo aunque llegara tarde.
    assert.equal(m.recargoCuota('2026-11-01', '2026-12-10').valor, 0);
});

test('acepta fechas con hora y objetos Date', () => {
    assert.equal(m.recargoCuota('2027-01-05T00:00:00.000Z', '2027-01-07').valor, 3000);
});

test('del pago, primero la cuota; lo que sobra paga el recargo', () => {
    assert.deepEqual(m.repartirPagoConRecargo(100000, 100000, 7500), { pagoCuota: 100000, recargoCobrado: 0, recargoPendiente: 7500 });
    assert.deepEqual(m.repartirPagoConRecargo(107500, 100000, 7500), { pagoCuota: 100000, recargoCobrado: 7500, recargoPendiente: 0 });
    assert.deepEqual(m.repartirPagoConRecargo(103000, 100000, 7500), { pagoCuota: 100000, recargoCobrado: 3000, recargoPendiente: 4500 });
    // Lo que pase del recargo sigue siendo excedente para el motor de abonos.
    assert.deepEqual(m.repartirPagoConRecargo(150000, 100000, 7500), { pagoCuota: 142500, recargoCobrado: 7500, recargoPendiente: 0 });
    // Un pago parcial no alcanza ni la cuota: el recargo queda todo pendiente.
    assert.deepEqual(m.repartirPagoConRecargo(60000, 100000, 7500), { pagoCuota: 60000, recargoCobrado: 0, recargoPendiente: 7500 });
});
