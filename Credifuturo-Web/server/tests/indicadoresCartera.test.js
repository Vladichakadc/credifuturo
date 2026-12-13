const test = require('node:test');
const assert = require('node:assert/strict');
const ic = require('../services/indicadoresCartera');

test('días vencida cuenta solo lo ya vencido', () => {
    const hoy = new Date(2026, 11, 13);
    assert.equal(ic.diasVencida(new Date(2026, 11, 3), hoy), 10);
    assert.equal(ic.diasVencida(new Date(2026, 11, 20), hoy), 0);
    assert.equal(ic.diasVencida(null, hoy), 0);
});

test('cada cuota cae en su tramo y la provisión crece con la antigüedad', () => {
    const acc = ic.antiguedadVacia();
    ic.sumarAntiguedad(acc, 10, 100);   // hasta 30: 0%
    ic.sumarAntiguedad(acc, 45, 100);   // 31-90: 10%
    ic.sumarAntiguedad(acc, 120, 100);  // 91-180: 50%
    ic.sumarAntiguedad(acc, 400, 100);  // más de 180: 100%
    ic.sumarAntiguedad(acc, 0, 999);    // no vencida: no cuenta
    const a = ic.cerrarAntiguedad(acc);
    assert.equal(a.hasta30.valor, 100);
    assert.deepEqual(a.mas90, { cuotas: 2, valor: 200 });
    assert.equal(ic.provisionSugerida(a), 160);
    assert.equal(ic.provisionSugerida(ic.cerrarAntiguedad(ic.antiguedadVacia())), 0);
});

test('la tasa promedio pondera por saldo y pasa a efectiva anual', () => {
    const saldo = new Map([['A', 300], ['B', 100], ['C', 50]]);
    const r = ic.tasaPonderada(saldo, [{ idVm: 'A', tasa: 0.01 }, { idVm: 'B', tasa: 0.02 }]);
    assert.equal(r.prestamos, 2);
    assert.equal(r.mensualPct, 1.25);
    assert.equal(r.efectivaAnualPct, +((Math.pow(1.0125, 12) - 1) * 100).toFixed(1));
    assert.equal(ic.tasaPonderada(new Map(), []), null);
});
