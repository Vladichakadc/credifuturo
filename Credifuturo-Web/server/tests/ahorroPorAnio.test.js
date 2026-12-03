const test = require('node:test');
const assert = require('node:assert');
const { ahorroPorAnioDeFilas, esConceptoAhorro } = require('../services/ahorroPorAnio');

const fila = (over) => ({ year: 2026, anioAbonado: 2026, type: 'Mensual', status: 'Abono', amount: 1000, valorAhorrado: 1000, ...over });

test('suma lo consignado por año, con los aportes iniciales aparte', () => {
    const r = ahorroPorAnioDeFilas([fila({}), fila({ amount: 500, valorAhorrado: 500 }), fila({ type: 'Aporte Inicial', status: 'Aporte Inicial', amount: 4000, valorAhorrado: 4000 })]);
    assert.deepStrictEqual(r, [{ anio: 2026, mensual: 1500, aportes: 4000, total: 5500 }]);
});

test('una devolución NO resta ahorro a un año en que el socio sí ahorró (ni «Devolución Ahorros Anuales»)', () => {
    const base = [fila({ amount: 6000, valorAhorrado: 6000 }), fila({ type: 'Aporte Inicial', status: 'Aporte Inicial', amount: 4000, valorAhorrado: 4000 })];
    const antes = ahorroPorAnioDeFilas(base);
    const con = ahorroPorAnioDeFilas([...base,
        fila({ status: 'Devolución Ahorros Anuales', amount: -2500, valorAhorrado: -2500 }),
        fila({ status: 'Devolucion Total Intereses Ahorros Mensuales', amount: -1000, valorAhorrado: -1000 })]);
    assert.deepStrictEqual(con, antes);
    assert.strictEqual(con[0].total, 10000);
});

test('una devolución con importe positivo y una distribución tampoco cuentan como ahorro', () => {
    const r = ahorroPorAnioDeFilas([fila({ amount: 3000, valorAhorrado: 3000 }), fila({ status: 'Devolución Ahorros Anuales', amount: 500, valorAhorrado: 500 }), fila({ status: 'Distribucion Intereses Ahorros Mensuales', amount: 800, valorAhorrado: 800 })]);
    assert.strictEqual(r[0].total, 3000);
});

test('usa el neto acreditado y cae al bruto cuando falta', () => {
    const r = ahorroPorAnioDeFilas([fila({ amount: 1000, valorAhorrado: 900 }), fila({ amount: 700, valorAhorrado: 0 })]);
    assert.strictEqual(r[0].total, 1600);
});

test('agrupa por el período acreditado, con year de respaldo, y ordena por año', () => {
    const r = ahorroPorAnioDeFilas([fila({ anioAbonado: 2027, year: 2026 }), fila({ anioAbonado: '', year: 2025 }), fila({ anioAbonado: null, year: null })]);
    assert.deepStrictEqual(r.map(x => x.anio), [2025, 2027]);
});

test('qué estados son de concepto', () => {
    assert.ok(esConceptoAhorro('Devolución Ahorros Anuales') && esConceptoAhorro('Descuento Total Anual Penalizacion') && esConceptoAhorro('Distribucion Intereses Ahorros Mensuales'));
    assert.ok(!esConceptoAhorro('Abono') && !esConceptoAhorro('Aporte Inicial'));
});
