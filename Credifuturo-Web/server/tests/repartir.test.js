const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/repartir');

test('el año se puede actualizar hasta que termina el 31 de diciembre', () => {
    assert.strictEqual(r.anioAbierto(2026, '2026-12-13'), true);
    assert.strictEqual(r.anioAbierto(2026, '2026-12-30'), true);
    assert.strictEqual(r.anioAbierto(2026, '2026-12-31'), true);
    assert.strictEqual(r.anioAbierto(2026, '2027-01-01'), false);
    assert.strictEqual(r.anioAbierto(2026, '2027-01-02'), false);
    assert.strictEqual(r.anioAbierto(2027, '2027-01-02'), true);
});

test('la primera vez crea una línea por socio con utilidad, y ninguna en cero', () => {
    const plan = r.planDeRepartir({
        anio: 2026, hoy: '2026-12-13',
        filas: [{ id: 1, utilidad: 150000.4 }, { id: 2, utilidad: 0 }, { id: 3, utilidad: 80000 }],
        existentes: [],
    });
    assert.strictEqual(plan.abierto, true);
    assert.deepStrictEqual(plan.crear, [{ clientId: 1, monto: 150000 }, { clientId: 3, monto: 80000 }]);
    assert.strictEqual(plan.actualizar.length, 0);
    assert.strictEqual(plan.total, 230000);
});

test('oprimir otra vez actualiza la misma línea, no crea otra', () => {
    const plan = r.planDeRepartir({
        anio: 2026, hoy: '2026-12-20',
        filas: [{ id: 1, utilidad: 160000 }, { id: 3, utilidad: 80000 }, { id: 4, utilidad: 5000 }],
        existentes: [
            { id: 10, clientId: 1, amount: '150000.00', date: '2026-12-13' },
            { id: 11, clientId: 3, amount: '80000.00', date: '2026-12-20' },
        ],
    });
    assert.deepStrictEqual(plan.actualizar, [{ id: 10, clientId: 1, antes: 150000, monto: 160000 }]);
    assert.deepStrictEqual(plan.sinCambio, [{ id: 11, clientId: 3, monto: 80000 }]);
    assert.deepStrictEqual(plan.crear, [{ clientId: 4, monto: 5000 }]);
});

test('una línea cuya utilidad bajó a cero queda en cero, no se borra', () => {
    const plan = r.planDeRepartir({
        anio: 2026, hoy: '2026-12-20',
        filas: [{ id: 1, utilidad: 0 }],
        existentes: [{ id: 10, clientId: 1, amount: 150000, date: '2026-12-13' }],
    });
    assert.deepStrictEqual(plan.actualizar, [{ id: 10, clientId: 1, antes: 150000, monto: 0 }]);
});

test('no toca la línea de un socio que ya no está en el reparto', () => {
    const plan = r.planDeRepartir({
        anio: 2026, hoy: '2026-12-20',
        filas: [{ id: 1, utilidad: 100 }],
        existentes: [{ id: 10, clientId: 9, amount: 7000, date: '2026-12-13' }],
    });
    assert.deepStrictEqual(plan.sinTocar, [{ id: 10, clientId: 9, monto: 7000 }]);
});

test('con el año cerrado no hace nada', () => {
    const plan = r.planDeRepartir({ anio: 2026, hoy: '2027-01-01', filas: [{ id: 1, utilidad: 100 }], existentes: [] });
    assert.strictEqual(plan.abierto, false);
    assert.strictEqual(plan.crear.length + plan.actualizar.length, 0);
});

test('reconoce su propia línea solo para su año', () => {
    const linea = r.datosDeLinea({ clientId: 1, monto: 5000, anio: 2026, hoy: '2026-12-13', externalId: 'DI9' });
    assert.strictEqual(linea.status, 'Distribucion Intereses Ahorros Mensuales');
    assert.strictEqual(linea.amount, 5000);
    assert.strictEqual(linea.valorAhorrado, 5000);
    assert.strictEqual(linea.month, 'Diciembre');
    assert.strictEqual(r.esLineaDeRepartir(linea, 2026), true);
    assert.strictEqual(r.esLineaDeRepartir(linea, 2027), false);
    assert.strictEqual(r.esLineaDeRepartir({ origen: 'N/A', numeroTransaccion: 'REPARTO-2026' }, 2026), false);
});
