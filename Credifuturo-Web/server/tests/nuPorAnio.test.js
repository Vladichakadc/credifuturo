const test = require('node:test');
const assert = require('node:assert');
const { resolverNU } = require('../services/nuPorAnio');
const fila = (key, value, updatedAt) => ({ key, value: String(value), updatedAt });

test('el NU escrito en 2026 es el cierre de 2026 y 2027 empieza en cero, con el dinero en la cuenta', () => {
    const r = resolverNU([fila('rentabilidadCajaNU', 2049026, '2026-12-20T15:00:00Z')], 2027);
    assert.deepStrictEqual([r.actual, r.deAnio(2026), r.deAnio(2025), r.acumulado], [0, 2049026, 1029139, 2049026]);
    assert.deepStrictEqual(r.porCerrar, { anio: 2026, valor: 2049026 });
});
test('a las 8 p. m. del 31 de diciembre en Colombia sigue siendo de 2026', () => {
    assert.strictEqual(resolverNU([fila('rentabilidadCajaNU', 100, '2027-01-01T01:00:00Z')], 2026).actual, 100);
    assert.strictEqual(resolverNU([fila('rentabilidadCajaNU', 100, '2027-01-01T01:00:00Z')], 2027).deAnio(2026), 100);
});
test('un cierre guardado a mano manda, y el acumulado suma cierre y año en curso', () => {
    const r = resolverNU([fila('rentabilidadCajaNU', 50, '2027-02-01T15:00:00Z'), fila('rentabilidadCajaNUCierre2026', 900, '2027-01-02T15:00:00Z')], 2027);
    assert.deepStrictEqual([r.actual, r.deAnio(2026), r.acumulado, r.porCerrar], [50, 900, 950, null]);
});
