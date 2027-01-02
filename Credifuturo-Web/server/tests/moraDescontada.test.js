/**
 * La mora del ahorro que ya se descontó de las utilidades no se cobra otra vez al pagar la cuota (AM583, 2 ene 2027).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const servidor = require('../services/moraAhorro');
const { corregida, CASO } = require('../services/correccionMoraDescontada');

const util = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', f)).href);
const PEN = { clientId: 77, externalId: 'PEN09', origen: 'PenalizacionReparto', status: 'Descuento Total Anual Penalizacion', type: 'Mensual',
    month: 'Diciembre', mesAbonado: 12, anioAbonado: 2026, year: 2026, date: '2026-12-30', amount: -20000, diasPenalizacion: 20 };
const NOVIEMBRE = { clientId: 77, externalId: 'AM500', status: 'Abono', type: 'Mensual', month: 'Noviembre', anioAbonado: 2026, year: 2026, date: '2026-11-05', amount: 100000 };
const pagar = async (date, savings, mas = {}) => (await util('savingsCalculations.js')).calcularAhorro({
    date, month: 'Diciembre', anioAbonado: '2026', amount: 100000, clientId: 77, isEditing: false, externalId: 'AM583', savings, ...mas });

test('el caso real: solo se cobran 3 días, $4.000, y se ahorran $96.000', async () => {
    const hasta = servidor.moraDescontadaHasta([PEN], { clientId: 77, anio: 2026 });
    assert.equal(hasta, '2026-12-30');
    assert.deepEqual(servidor.moraPorCobrar({ dias: 23, fechaPago: '2027-01-02', descontadaHasta: hasta }), { dias: 3, valor: 4000, diasYaCobrados: 20 });
    const r = await pagar('2027-01-02', [NOVIEMBRE, PEN]);
    assert.equal(r.pagoAdicionalInfo, null, 'la línea de la penalización no es el ahorro de diciembre');
    assert.deepEqual([r.penalizacion, r.diasPenalizacion, r.valorAPenalizar, r.valorAhorrado], ['SI', 3, 4000, 96000]);
    assert.deepEqual(r.moraDescontadaInfo, { dias: 20, hasta: '2026-12-30' });
});

test('al editar la fila da lo mismo que al registrarla', async () => {
    const r = await pagar('2027-01-02', [NOVIEMBRE, PEN], { isEditing: true });
    assert.deepEqual([r.diasPenalizacion, r.valorAPenalizar], [3, 4000]);
});

test('sin descuento previo se cobran todos los días, contados desde el día 10 del mes de la cuota', async () => {
    const r = await pagar('2027-01-02', [NOVIEMBRE]);
    assert.deepEqual([r.diasPenalizacion, r.valorAPenalizar], [23, 21 * 1000 + 2 * 1500]);
    assert.equal(r.moraDescontadaInfo, null);
});

test('el descuento de otro socio o de otro año no perdona nada', () => {
    assert.equal(servidor.moraDescontadaHasta([PEN], { clientId: 78, anio: 2026 }), null);
    assert.equal(servidor.moraDescontadaHasta([PEN], { clientId: 77, anio: 2027 }), null);
    assert.equal(servidor.moraDescontadaHasta([{ ...PEN, origen: 'N/A' }], { clientId: 77, anio: 2026 }), null);
});

test('bordes: descuento anterior al vencimiento, el mismo día y posterior al pago', () => {
    const f = (dias, fechaPago, descontadaHasta) => servidor.moraPorCobrar({ dias, fechaPago, descontadaHasta }).dias;
    assert.equal(f(5, '2026-12-15', '2026-12-05'), 5, 'un descuento de antes del día 10 no cubre la mora de diciembre');
    assert.equal(f(20, '2026-12-30', '2026-12-30'), 0);
    assert.equal(f(5, '2026-12-15', '2026-12-30'), 0);
    assert.equal(f(0, '2026-12-05', null), 0);
});

test('cliente y servidor dan lo mismo', async () => {
    const cliente = await util('moraAhorro.js');
    assert.equal(cliente.ORIGEN_MORA_DESCONTADA, servidor.ORIGEN_MORA_DESCONTADA);
    for (const descontadaHasta of [null, '2026-12-05', '2026-12-30', '2027-01-05']) for (const [dias, fechaPago] of [[0, '2026-12-08'], [5, '2026-12-15'], [23, '2027-01-02'], [60, '2027-02-08']]) {
        assert.deepEqual(cliente.moraPorCobrar({ dias, fechaPago, descontadaHasta }), servidor.moraPorCobrar({ dias, fechaPago, descontadaHasta }));
    }
});

test('la corrección de AM583 solo actúa si la fila está exactamente como se vio', () => {
    const fila = { ...CASO, clientId: 77 };
    assert.deepEqual(corregida(fila, [PEN]), { diasPenalizacion: 3, valorAPenalizar: 4000, valorAhorrado: 96000 });
    assert.equal(corregida({ ...fila, valorAPenalizar: 4000, diasPenalizacion: 3 }, [PEN]), null, 'ya corregida');
    assert.equal(corregida({ ...fila, amount: 120000 }, [PEN]), null, 'alguien la editó');
    assert.equal(corregida(fila, []), null, 'sin el descuento previo no se perdona nada');
    assert.equal(corregida(null, []), null);
});
