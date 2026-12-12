const test = require('node:test');
const assert = require('node:assert');
const { Op } = require('sequelize');
const { aniosDelFondo, leerAnios, tramosDeAnios, condicionAnios } = require('../services/aniosFondo');

test('las opciones van del primer movimiento a la última cuota programada, sin huecos', () => {
    const r = aniosDelFondo({ aniosConDatos: [2023, 2025, 2028, 2026], ultimoAnioPendiente: 2028, anioActual: 2026 });
    assert.deepStrictEqual(r.anios, [2023, 2024, 2025, 2026, 2027, 2028]);
});

test('el período por defecto va del año en curso al último con cuotas sin pagar (cuotas hasta 2028)', () => {
    const r = aniosDelFondo({ aniosConDatos: [2024, 2025, 2026, 2027, 2028], ultimoAnioPendiente: 2028, anioActual: 2026 });
    assert.deepStrictEqual(r.porDefecto, [2026, 2027, 2028]);
});

test('sin cuotas pendientes después de este año, el período por defecto es solo este año', () => {
    assert.deepStrictEqual(aniosDelFondo({ aniosConDatos: [2025, 2026], ultimoAnioPendiente: 2026, anioActual: 2026 }).porDefecto, [2026]);
    assert.deepStrictEqual(aniosDelFondo({ aniosConDatos: [2025], ultimoAnioPendiente: null, anioActual: 2026 }).porDefecto, [2026]);
});

test('el año en curso siempre está entre las opciones, y los años absurdos se descartan', () => {
    const r = aniosDelFondo({ aniosConDatos: [0, 1899, 2025, 3020, NaN], ultimoAnioPendiente: null, anioActual: 2026 });
    assert.deepStrictEqual(r.anios, [2025, 2026]);
});

test('leerAnios: lista ordenada y sin repetir; vacío o basura → por defecto', () => {
    assert.deepStrictEqual(leerAnios('2028,2026,2026', [2026]), [2026, 2028]);
    assert.deepStrictEqual(leerAnios('', [2027, 2026]), [2026, 2027]);
    assert.deepStrictEqual(leerAnios('abc,9', [2026]), [2026]);
    assert.deepStrictEqual(leerAnios(undefined, [2026, 2027, 2028]), [2026, 2027, 2028]);
});

test('tramos: años seguidos se juntan, un hueco abre otro tramo', () => {
    assert.deepStrictEqual(tramosDeAnios([2028, 2024, 2026, 2027]), [[2024, 2024], [2026, 2028]]);
    assert.deepStrictEqual(tramosDeAnios([]), []);
});

test('condición: varios años son una UNIÓN, marcar 2026 y 2028 no mete 2027', () => {
    const uno = condicionAnios(Op, [2026, 2027, 2028]);
    assert.deepStrictEqual(uno[Op.between], ['2026-01-01', '2028-12-31']);
    const dos = condicionAnios(Op, [2026, 2028]);
    assert.strictEqual(dos[Op.or].length, 2);
    assert.deepStrictEqual(dos[Op.or][0][Op.between], ['2026-01-01', '2026-12-31']);
    assert.deepStrictEqual(dos[Op.or][1][Op.between], ['2028-01-01', '2028-12-31']);
});
