const test = require('node:test');
const assert = require('node:assert');
const { filasPorCorregir } = require('../services/correccionSignoPenalizacion');

const fila = (o) => ({ id: 1, externalId: 'PEN09', clientId: 7, origen: 'PenalizacionReparto', status: 'Descuento Total Anual Penalizacion', amount: -20000, ...o });

test('una penalización de Repartir en positivo se pasa a negativo (caso PEN09)', () => {
    const r = filasPorCorregir([fila({ amount: 20000 })]);
    assert.deepStrictEqual(r.map((x) => [x.id, x.antes, x.despues]), [[1, 20000, -20000]]);
});
test('una ya negativa no se toca (idempotente)', () => {
    assert.strictEqual(filasPorCorregir([fila({})]).length, 0);
});
test('no toca las penalizaciones históricas ni otros estados', () => {
    assert.strictEqual(filasPorCorregir([fila({ origen: 'Anual', amount: 5000 })]).length, 0);
    assert.strictEqual(filasPorCorregir([fila({ status: 'Abono', amount: 5000 })]).length, 0);
    assert.strictEqual(filasPorCorregir(null).length, 0);
});
