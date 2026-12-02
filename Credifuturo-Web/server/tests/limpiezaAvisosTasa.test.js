const test = require('node:test');
const assert = require('node:assert');
const { planificarLimpieza, tasaDelAviso, esAvisoAutomatico } = require('../services/limpiezaAvisosTasa');

let id = 0;
const aviso = (clientId, mensaje, minuto, tipo = 'tasa_actualizada') => ({ id: ++id, clientId, type: tipo, message: mensaje, createdAt: new Date(Date.UTC(2026, 11, 2, 19, minuto)).toISOString() });
const SUBE_V1 = 'Registraste el retiro de tus ahorros: tu tasa para préstamos nuevos pasa a 1,6 % mensual. Tus préstamos actuales no cambian.';
const BAJA_V1 = 'Tu tasa para préstamos nuevos vuelve a 1,4 % mensual. Tus préstamos actuales no cambian.';
const SUBE_V2 = 'Tu tasa para préstamos nuevos pasa a 1,6 % mensual. Tus préstamos actuales no cambian.';
const ES_14 = 'Tu tasa para préstamos nuevos es 1,4 % mensual. Tus préstamos actuales no cambian.';

test('se lee la tasa de las dos redacciones', () => {
    assert.strictEqual(tasaDelAviso({ message: SUBE_V1 }), 1.6);
    assert.strictEqual(tasaDelAviso({ message: BAJA_V1 }), 1.4);
    assert.strictEqual(tasaDelAviso({ message: ES_14 }), 1.4);
    assert.strictEqual(tasaDelAviso({ message: 'sin cifra' }), null);
});

test('solo los avisos automáticos; el del comité no se toca', () => {
    assert.ok(esAvisoAutomatico(aviso(1, SUBE_V1, 0)));
    assert.ok(!esAvisoAutomatico(aviso(1, 'El comité definió tu nueva tasa mensual: 1.60%.', 0)));
    assert.ok(!esAvisoAutomatico(aviso(1, SUBE_V1, 0, 'otro_tipo')));
});

test('Juan Carlos: sube a 1,6 y vuelve a 1,4 → sin cambio real → se borran los dos', () => {
    const a = aviso(5, SUBE_V1, 1), b = aviso(5, ES_14, 30);
    const r = planificarLimpieza([a, b]);
    assert.deepStrictEqual(r.borrar.sort(), [a.id, b.id].sort());
    assert.deepStrictEqual(r.conservar, []);
});

test('socio nuevo: bajó a 1,4 por error y volvió a 1,6 → sin cambio real → se borran los dos', () => {
    const a = aviso(7, BAJA_V1, 1), b = aviso(7, SUBE_V2, 30);
    assert.strictEqual(planificarLimpieza([a, b]).borrar.length, 2);
});

test('un cambio real con rodeos conserva solo el último', () => {
    const a = aviso(8, SUBE_V1, 1), b = aviso(8, ES_14, 20), c = aviso(8, SUBE_V2, 40);   // 1,4 → 1,6 → 1,4 → 1,6: terminó distinto
    const r = planificarLimpieza([a, b, c]);
    assert.deepStrictEqual(r.conservar, [c.id]);
    assert.deepStrictEqual(r.borrar.sort(), [a.id, b.id].sort());
});

test('un aviso solo se conserva (es lo que pasó)', () => {
    const a = aviso(9, BAJA_V1, 1);
    assert.deepStrictEqual(planificarLimpieza([a]), { borrar: [], conservar: [a.id] });
});

test('cada socio se juzga aparte', () => {
    const a1 = aviso(1, SUBE_V1, 1), a2 = aviso(1, ES_14, 30), b1 = aviso(2, BAJA_V1, 5);
    const r = planificarLimpieza([a1, b1, a2]);
    assert.ok(r.borrar.includes(a1.id) && r.borrar.includes(a2.id) && r.conservar.includes(b1.id));
});

test('si no se puede leer la tasa, no se borra nada', () => {
    const a = aviso(3, 'Tu tasa para préstamos nuevos cambió.', 1), b = aviso(3, ES_14, 5);
    assert.deepStrictEqual(planificarLimpieza([a, b]).borrar, []);
});
