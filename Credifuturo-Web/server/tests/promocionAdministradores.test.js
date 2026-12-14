const test = require('node:test');
const assert = require('node:assert');
const { planificarPromocion } = require('../services/promocionAdministradores');

const cuenta = (id, cedula, role = 'user', estatus = 'Activo') => ({ id, cedula, role, estatus });

test('sube a las dos cuentas activas con rol de socio', () => {
    const p = planificarPromocion(['11', '22'], [cuenta(1, '11'), cuenta(2, '22')]);
    assert.deepStrictEqual(p.subir.map((c) => c.id), [1, 2]);
    assert.strictEqual(p.faltan.length + p.noAptas.length + p.yaAdmin.length, 0);
});

test('una cuenta que ya es admin se deja como está', () => {
    const p = planificarPromocion(['11', '22'], [cuenta(1, '11', 'admin'), cuenta(2, '22')]);
    assert.deepStrictEqual(p.subir.map((c) => c.id), [2]);
    assert.deepStrictEqual(p.yaAdmin.map((c) => c.id), [1]);
});

test('una cédula que no está o una cuenta desactivada se reporta, no se sube', () => {
    const p = planificarPromocion(['11', '22', '33'], [cuenta(1, '11'), cuenta(2, '22', 'user', 'Desactivado')]);
    assert.deepStrictEqual(p.faltan, ['33']);
    assert.deepStrictEqual(p.noAptas.map((c) => c.id), [2]);
});

test('compara la cédula como texto', () => {
    const p = planificarPromocion([11], [cuenta(1, '11')]);
    assert.deepStrictEqual(p.subir.map((c) => c.id), [1]);
});
