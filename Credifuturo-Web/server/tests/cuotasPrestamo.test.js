/**
 * Pruebas del detalle de cuotas del Historial de Aprobación de préstamos (client/src/utils/cuotasPrestamo.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'cuotasPrestamo.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const cuota = (o) => ({ itemQuantity: 1, fechaPagoMax: '2026-10-05', mesPago: 'Octubre', valorCuotaVariable: 110000,
    valorInteresesAmortizados: 10000, valorCuotaPago: 0, saldoFinal: 200000, estado: 'Pendiente', esPrepago: false, ...o });

test('estadoDeCuota: prepago cuenta como pagado; estados desconocidos quedan pendientes', async () => {
    const { estadoDeCuota } = await cargar();
    assert.equal(estadoDeCuota({ estado: 'Pago' }), 'Pago');
    assert.equal(estadoDeCuota({ estado: 'Pendiente', esPrepago: true }), 'Pago');
    assert.equal(estadoDeCuota({ estado: ' mora ' }), 'Mora');
    assert.equal(estadoDeCuota({ estado: 'Abono' }), 'Abono');
    assert.equal(estadoDeCuota({ estado: '' }), 'Pendiente');
});

test('filasDeCuotas (real): capital = cuota − interés, etiqueta por mes y vencida según hoy', async () => {
    const { filasDeCuotas } = await cargar();
    const filas = filasDeCuotas({ fuente: 'real', cuotas: [
        cuota({ itemQuantity: 1, estado: 'Pago', valorCuotaPago: 110000 }),
        cuota({ itemQuantity: 2, fechaPagoMax: '2026-11-05', mesPago: 'Noviembre' }),
        cuota({ itemQuantity: 3, fechaPagoMax: '2026-12-20', mesPago: 'Diciembre' }),
    ] }, '2026-12-15');
    assert.deepEqual(filas.map((f) => f.etiqueta), ['Oct 26', 'Nov 26', 'Dic 26']);
    assert.equal(filas[0].capital, 100000);
    assert.equal(filas[0].pagada, true);
    assert.equal(filas[1].vencida, true, 'noviembre sin pagar ya venció');
    assert.equal(filas[2].vencida, false, 'diciembre 20 aún no vence');
});

test('filasDeCuotas (proyectado): usa el cronograma y nada queda vencido', async () => {
    const { filasDeCuotas } = await cargar();
    const filas = filasDeCuotas({ fuente: 'proyectado', cronograma: { filas: [
        { n: 1, capital: 50000, interes: 2000, cuota: 52000, saldoFinal: 50000 },
        { n: 2, capital: 50000, interes: 1000, cuota: 51000, saldoFinal: 0 },
    ] } }, '2030-01-01');
    assert.equal(filas.length, 2);
    assert.ok(filas.every((f) => f.estado === 'Proyectada' && !f.vencida && !f.pagada));
    assert.equal(filas[1].valor, 51000);
});

test('resumenDeCuotas: pagadas, mora, pendientes y próxima cuota', async () => {
    const { filasDeCuotas, resumenDeCuotas } = await cargar();
    const r = resumenDeCuotas(filasDeCuotas({ fuente: 'real', cuotas: [
        cuota({ itemQuantity: 1, estado: 'Pago', valorCuotaPago: 110000 }),
        cuota({ itemQuantity: 2, estado: 'Mora', valorCuotaVariable: 108000, valorInteresesAmortizados: 8000 }),
        cuota({ itemQuantity: 3, fechaPagoMax: '2027-01-05', valorCuotaVariable: 105000, valorInteresesAmortizados: 5000 }),
    ] }, '2026-12-15'));
    assert.equal(r.total, 3);
    assert.equal(r.pagadas, 1);
    assert.equal(r.enMora, 1);
    assert.equal(r.vencidas, 1);
    assert.equal(r.pagado, 110000);
    assert.equal(r.capitalPendiente, 200000);
    assert.equal(r.interesPendiente, 13000);
    assert.equal(r.proxima.n, 2);
    assert.ok(Math.abs(r.avance - 1 / 3) < 1e-9);
    assert.equal(resumenDeCuotas([]).proxima, null);
});
