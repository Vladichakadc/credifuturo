const test = require('node:test');
const assert = require('node:assert/strict');
const { rehacerConcentracion, pesoMayores } = require('../services/concentracionCartera');

test('usa el saldo ya depurado y reordena', () => {
    const deudores = [
        { clientId: 1, nombre: 'A', saldo: 900 }, // inflado por cuotas huérfanas
        { clientId: 2, nombre: 'B', saldo: 500 },
        { clientId: 3, nombre: 'C', saldo: 300 },
    ];
    const saldo = new Map([['1', 200], ['2', 500], ['3', 300]]);
    const r = rehacerConcentracion(deudores, saldo);
    assert.deepEqual(r.map(d => d.clientId), [2, 3, 1]);
    assert.equal(r[2].saldo, 200);
    assert.equal(r[0].nombre, 'B');
});

test('quita al socio cuya deuda era solo de cuotas descartadas', () => {
    const r = rehacerConcentracion([{ clientId: 7, saldo: 400 }], new Map());
    assert.equal(r.length, 0);
});

test('el peso de los 3 mayores nunca pasa de la cartera', () => {
    const r = rehacerConcentracion(
        [{ clientId: 1 }, { clientId: 2 }, { clientId: 3 }, { clientId: 4 }],
        new Map([['1', 100], ['2', 100], ['3', 100], ['4', 100]]),
    );
    assert.deepEqual(pesoMayores(r, 400), { suma: 300, pct: 75 });
    assert.deepEqual(pesoMayores([], 0), { suma: 0, pct: 0 });
});
