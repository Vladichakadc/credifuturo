/**
 * Los repartos ya registrados en los ahorros (services/repartosRegistrados.js): de qué tipo y de qué año es cada línea,
 * incluidas las distribuciones históricas importadas (2025), y que lo que se resta del patrimonio es todo lo repartido.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { tipoDeReparto, anioDeReparto, resumirRepartos, repartoDelAnioPorSocio } = require('../services/repartosRegistrados');

const filas = [
    { clientId: 1, amount: 100, status: 'Distribucion Intereses Ahorros Mensuales', origen: 'Repartir', numeroTransaccion: 'REPARTO-2026' },
    { clientId: 1, amount: 50, status: 'Aporte Anual', origen: 'AjusteGanancias', numeroTransaccion: 'AJUSTE-2026' },
    { clientId: 1, amount: -10, status: 'Descuento Total Anual Penalizacion', origen: 'PenalizacionReparto', numeroTransaccion: 'PENALIZACION-2026' },
    { clientId: 2, amount: 70, status: 'Distribución Intereses', anioAbonado: '2025' },
    { clientId: 2, amount: 500, status: 'Abono' },
    { clientId: 2, amount: -9, status: 'Devolucion Total Intereses Ahorros Mensuales', anioAbonado: '2025' },
];

test('clasifica cada línea y deja fuera abonos y devoluciones', () => {
    assert.deepEqual(filas.map(tipoDeReparto), ['utilidad', 'aporteAnual', 'penalizacion', 'utilidad', null, null]);
});

test('el año sale de la marca del reparto o, en lo importado, del período', () => {
    assert.equal(anioDeReparto(filas[0]), 2026);
    assert.equal(anioDeReparto(filas[3]), 2025);
});

test('resumen por año (2025 incluido) y total restable del patrimonio', () => {
    const r = resumirRepartos(filas);
    assert.equal(r.total, 210);
    assert.deepEqual(r.porAnio.map((a) => [a.anio, a.neto]), [[2026, 140], [2025, 70]]);
});

test('detalle por socio de un año', () => {
    const d = repartoDelAnioPorSocio(filas, 2026, new Map([[1, 'Ana']]));
    assert.deepEqual(d, [{ clientId: 1, nombre: 'Ana', utilidad: 100, aporteAnual: 50, penalizacion: -10, neto: 140 }]);
});

test('un aporte anual pagado con dinero del socio no es reparto (no se resta del patrimonio)', () => {
    const pagado = { clientId: 1, amount: 100000, status: 'Aporte Anual', origen: '9763', numeroTransaccion: '52F88', year: 2027 };
    assert.equal(tipoDeReparto(pagado), null);
    assert.equal(tipoDeReparto({ ...pagado, origen: 'AjusteGanancias', numeroTransaccion: 'AJUSTE-2026' }), 'aporteAnual');
    assert.equal(resumirRepartos([pagado]).total, 0);
});
