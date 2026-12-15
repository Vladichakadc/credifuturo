/**
 * «Año Pago» manual en Nuevo ahorro: el año de la CUOTA lo escribe el administrador, porque un
 * socio puede pagar en diciembre de 2026 la cuota de enero de 2027.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin base de datos: reglas puras del servidor y del cliente.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { anioCuotaDelCuerpo } = require('../services/ahorros');

const cargarCliente = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'savingsCalculations.js')).href);

test('servidor: el año de la cuota viene del cuerpo, y si falta se usa el de la fecha', () => {
    assert.equal(anioCuotaDelCuerpo({ year: 2027 }), 2027);
    assert.equal(anioCuotaDelCuerpo({ year: '2027' }), 2027);
    assert.equal(anioCuotaDelCuerpo({ year: ' 2026 ' }), 2026);
    assert.equal(anioCuotaDelCuerpo({}), null, 'sin año: el servidor usa el de la fecha');
    assert.equal(anioCuotaDelCuerpo({ year: '' }), null);
    assert.equal(anioCuotaDelCuerpo({ year: null }), null);
    assert.equal(anioCuotaDelCuerpo(undefined), null);
});

test('servidor: rechaza un año que no sea de 4 cifras entre 2000 y 2100', () => {
    for (const malo of ['27', '20270', 'abc', '1999', '2101', '2027.5', -2027]) {
        assert.equal(anioCuotaDelCuerpo({ year: malo }), false, `«${malo}» debe rechazarse`);
    }
    assert.equal(anioCuotaDelCuerpo({ year: 2000 }), 2000);
    assert.equal(anioCuotaDelCuerpo({ year: 2100 }), 2100);
});

test('cliente y servidor aceptan y rechazan los mismos años', async () => {
    const { anioCuotaValido } = await cargarCliente();
    for (const v of ['2027', 2026, ' 2026 ', '27', '1999', '2101', 'abc', '']) {
        const servidor = anioCuotaDelCuerpo({ year: v });
        const cliente = anioCuotaValido(v);
        assert.equal(cliente, servidor === false || servidor === null ? null : servidor, `desacuerdo con «${v}»`);
    }
});

test('anioDeLaCuota: usa anioAbonado y, en filas viejas sin él, el year', async () => {
    const { anioDeLaCuota } = await cargarCliente();
    assert.equal(anioDeLaCuota({ year: 2026, anioAbonado: 2027 }), 2027);
    assert.equal(anioDeLaCuota({ year: 2026, anioAbonado: null }), 2026);
    assert.equal(anioDeLaCuota({ year: 2026, anioAbonado: 0 }), 2026);
    assert.equal(anioDeLaCuota({}), null);
});

const enero2026 = { clientId: 7, externalId: 'AM1', month: 'Enero', year: 2026, anioAbonado: 2026, type: 'Mensual', status: 'Abono' };

test('pagar en diciembre de 2026 la cuota de enero de 2027 es pago adelantado, sin penalización', async () => {
    const { calcularAhorro } = await cargarCliente();
    const r = calcularAhorro({
        date: '2026-12-20', month: 'Enero', anioAbonado: '2027', amount: 100000,
        clientId: 7, isEditing: false, externalId: 'AM2', savings: [enero2026],
    });
    assert.equal(r.anioFecha, 2026);
    assert.equal(r.anioCuota, 2027);
    assert.equal(r.penalizacion, 'NO', 'el día 20 no penaliza porque la cuota es adelantada');
    assert.equal(r.valorAPenalizar, 0);
    assert.equal(r.valorAhorrado, 100000);
    assert.equal(r.pagoAdicionalInfo, null, 'enero de 2026 no cubre enero de 2027');
});

test('enero de 2027 ya registrado: otro abono de enero de 2027 es pago adicional', async () => {
    const { calcularAhorro } = await cargarCliente();
    const enero2027 = { ...enero2026, externalId: 'AM3', year: 2027, anioAbonado: 2027, date: '2026-12-20' };
    const r = calcularAhorro({
        date: '2027-01-15', month: 'Enero', anioAbonado: '2027', amount: 50000,
        clientId: 7, isEditing: false, externalId: 'AM4', savings: [enero2026, enero2027],
    });
    assert.deepEqual(r.pagoAdicionalInfo, { existingId: 'AM3' });
    assert.equal(r.penalizacion, 'NO');
});

test('sin año escrito, la cuota es del año de la fecha (como antes)', async () => {
    const { calcularAhorro } = await cargarCliente();
    const r = calcularAhorro({
        date: '2026-03-05', month: 'Marzo', anioAbonado: '', amount: 100000,
        clientId: 7, isEditing: false, externalId: 'AM5', savings: [enero2026],
    });
    assert.equal(r.anioCuota, 2026);
    assert.equal(r.anioFecha, 2026);
});
