const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../services/moraPrestamo');

test('rige desde el 1 de enero de 2027', () => {
    assert.equal(m.VIGENCIA_MORA_PRESTAMO, '2027-01-01');
    assert.equal(m.RECARGO_DIARIO_PRESTAMO, 1500);
});

test('pagar el mismo día del vencimiento no cuesta nada', () => {
    assert.deepEqual(m.recargoCuota('2027-01-15', '2027-01-15'), { dias: 0, diasCobrados: 0, valor: 0 });
    assert.deepEqual(m.recargoCuota('2027-01-15', '2027-01-10'), { dias: 0, diasCobrados: 0, valor: 0 });
});

test('el día siguiente al vencimiento ya es un día de mora', () => {
    assert.deepEqual(m.recargoCuota('2027-01-15', '2027-01-16'), { dias: 1, diasCobrados: 1, valor: 1500 });
});

test('una cuota que vence el 15 y se paga el 20 son 5 días: $7.500', () => {
    assert.deepEqual(m.recargoCuota('2027-01-15', '2027-01-20'), { dias: 5, diasCobrados: 5, valor: 7500 });
});

test('en 2026 no hay recargo, aunque la cuota se pague tarde', () => {
    assert.deepEqual(m.recargoCuota('2026-12-10', '2026-12-20'), { dias: 10, diasCobrados: 0, valor: 0 });
    assert.equal(m.recargoCuota('2026-11-01', '2026-12-31').valor, 0);
});

test('un atraso que pasa de 2026 a 2027 solo cobra los días de 2027', () => {
    // Vence el 31 de diciembre, se paga el 3 de enero: 3 días de atraso, los 3 en 2027.
    assert.deepEqual(m.recargoCuota('2026-12-31', '2027-01-03'), { dias: 3, diasCobrados: 3, valor: 4500 });
    // Vence el 20 de diciembre, se paga el 2 de enero: 13 días de atraso, solo el 1 y el 2 se cobran.
    assert.deepEqual(m.recargoCuota('2026-12-20', '2027-01-02'), { dias: 13, diasCobrados: 2, valor: 3000 });
});

test('acepta fechas con hora', () => {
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

test('el formulario de Pagos calcula la misma penalización que el servidor', async () => {
    const path = require('node:path');
    const { pathToFileURL } = require('node:url');
    const cliente = await import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'moraPrestamo.js')).href);
    assert.equal(cliente.VIGENCIA_MORA_PRESTAMO, m.VIGENCIA_MORA_PRESTAMO);
    const casos = [
        ['2027-01-15', '2027-01-15'], ['2027-01-15', '2027-01-16'], ['2027-01-15', '2027-01-20'],
        ['2026-12-10', '2026-12-20'], ['2026-12-31', '2027-01-03'], ['2026-12-20', '2027-01-02'],
        ['2027-02-28', '2027-03-31'], ['2027-01-15', '2027-01-10'], ['', '2027-01-10'],
    ];
    for (const [vence, pago] of casos) {
        assert.deepEqual(cliente.recargoCuota(vence, pago), m.recargoCuota(vence, pago), `${vence} → ${pago}`);
    }
    for (const [monto, cuota, r] of [[100000, 100000, 7500], [103000, 100000, 7500], [150000, 100000, 7500], [60000, 100000, 7500]]) {
        assert.deepEqual(cliente.repartirPagoConRecargo(monto, cuota, r), m.repartirPagoConRecargo(monto, cuota, r));
    }
});
