const test = require('node:test');
const assert = require('node:assert');
const { recaudoPorMes, capitalEnLaCalle } = require('../services/carteraFondo');

const c = (anio, mes, valor, interes = 0) => ({ anio, mes, valor, interes });

test('reparte por mes de vencimiento y parte capital e intereses', () => {
    const r = recaudoPorMes([c(2026, 12, 400000, 40000), c(2026, 12, 300000, 30000), c(2027, 1, 500000, 20000)], '2026-12-07', 6);
    assert.deepStrictEqual(r.meses.map((m) => `${m.anio}-${m.mes}`), ['2026-12', '2027-1', '2027-2', '2027-3', '2027-4', '2027-5']);
    assert.strictEqual(r.meses[0].total, 700000);
    assert.strictEqual(r.meses[0].interes, 70000);
    assert.strictEqual(r.meses[0].capital, 630000);
    assert.strictEqual(r.meses[1].total, 500000);
    assert.strictEqual(r.meses[0].n, 2);
});

test('lo vencido va aparte y no infla el primer mes', () => {
    const r = recaudoPorMes([c(2026, 10, 100000, 10000), c(2026, 11, 200000, 0), c(2026, 12, 300000, 0)], '2026-12-07', 6);
    assert.strictEqual(r.vencido.total, 300000);
    assert.strictEqual(r.vencido.n, 2);
    assert.strictEqual(r.meses[0].total, 300000);
});

test('lo que cae más allá del horizonte no desaparece', () => {
    const r = recaudoPorMes([c(2027, 6, 100000), c(2028, 1, 50000)], '2026-12-07', 6);
    assert.strictEqual(r.masAdelante.total, 150000);
    const suma = r.meses.reduce((t, m) => t + m.total, 0) + r.vencido.total + r.masAdelante.total;
    assert.strictEqual(suma, 150000);
});

test('una cuota con mes ilegible se cuenta aparte, no se inventa', () => {
    const r = recaudoPorMes([c(2026, 13, 100000), { anio: NaN, mes: 1, valor: 5 }, c(2026, 12, 70000)], '2026-12-07', 6);
    assert.strictEqual(r.sinUbicar, 2);
    assert.strictEqual(r.meses[0].total, 70000);
});

test('el interés nunca supera el valor de la cuota ni es negativo', () => {
    const r = recaudoPorMes([c(2026, 12, 100000, 900000), c(2026, 12, 100000, -5)], '2026-12-07', 1);
    assert.strictEqual(r.meses[0].interes, 100000);
    assert.strictEqual(r.meses[0].capital, 100000);
});

test('el horizonte cruza el año', () => {
    const r = recaudoPorMes([], '2026-11-30', 4);
    assert.deepStrictEqual(r.meses.map((m) => [m.anio, m.mes]), [[2026, 11], [2026, 12], [2027, 1], [2027, 2]]);
});

test('capital en la calle suma el capital pendiente y marca los estimados', () => {
    const q = (n, estado, saldoInicial) => ({ id: n, itemQuantity: n, estado, saldoInicial });
    const r = capitalEnLaCalle([
        { valorPrestado: 6000000, cuotas: [q(1, 'Pago', 6000000), q(2, 'Pendiente', 4000000)] },
        { valorPrestado: 1000000, cuotas: [] },
        { valorPrestado: 2000000, cuotas: [q(1, 'Pago', 2000000)] },
    ]);
    assert.strictEqual(r.capital, 5000000);
    assert.strictEqual(r.estimados, 1);
    assert.strictEqual(r.prestamos, 3);
});
