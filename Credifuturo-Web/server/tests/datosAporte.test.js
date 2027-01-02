/**
 * Pruebas del formato de cada campo de «Ingreso de Aportes Iniciales».
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Las reglas viven dos veces: client/src/utils/datosAporte.js (formulario) y
 * services/datosAporte.js (servidor). Aquí se prueba que ambas copias dicen lo
 * mismo, y que los aportes reales del fondo (Excel de aportes) pasan.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const servidor = require('../services/datosAporte');
const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'datosAporte.js');
const cliente = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-15';

const valido = {
    clientId: 13,
    status: 'Activo',
    date: '2025-12-05',
    year: '2026',
    amount: '100000',
    itemQuantity: '1',
    banco: 'Nubank',
    numeroTransaccion: '4396',
    origen: '',
};

test('el formulario y el servidor exportan las mismas reglas', async () => {
    const c = await cliente();
    assert.deepEqual(Object.keys(c).sort(), Object.keys(servidor).sort());
    for (const k of Object.keys(servidor)) {
        if (typeof servidor[k] !== 'function') assert.deepEqual(c[k], servidor[k], k);
    }
});

test('el formulario y el servidor dan lo mismo en cada caso', async () => {
    const c = await cliente();
    const casos = [
        valido,
        { ...valido, amount: '0', date: '2027-01-01', year: '2030' },
        { ...valido, numeroTransaccion: '52 F88', origen: '0508' },
        { ...valido, origen: '12-34', numeroTransaccion: 'abc#1' },
        { clientId: '', status: 'Inactivo', date: '', year: '', amount: '', itemQuantity: '0' },
    ];
    for (const caso of casos) {
        assert.deepEqual(c.validarAporte(caso, { hoy: HOY }), servidor.validarAporte(caso, { hoy: HOY }));
        assert.deepEqual(c.normalizarAporte(caso), servidor.normalizarAporte(caso));
    }
});

test('un aporte bien escrito no tiene errores', () => {
    assert.deepEqual(servidor.validarAporte(valido, { hoy: HOY }), {});
});

test('aportes reales del fondo pasan (fundadores 2024, anuales 2026, socios nuevos)', () => {
    const reales = [
        { ...valido, clientId: 1, date: '2024-12-20', year: 2024, amount: 500000, numeroTransaccion: 'e826b904', origen: '9763' },
        { ...valido, clientId: 18, date: '2024-12-27', year: 2024, amount: 500000, numeroTransaccion: '000000001', origen: '0508' },
        { ...valido, clientId: 3, date: '2024-12-19', year: 2024, amount: 500000, numeroTransaccion: '173463423019386', origen: '2014' },
        { ...valido, clientId: 21, date: '2025-12-11', year: 2026, amount: 600000, banco: 'GNB Sudameris', numeroTransaccion: '1285' },
        { ...valido, clientId: 17, date: '2026-01-14', year: 2026, amount: 100000, numeroTransaccion: '13611', origen: '8083' },
        { ...valido, clientId: 14, date: '2024-12-28', year: 2024, amount: 500000, banco: '', numeroTransaccion: '', origen: '' },
    ];
    for (const r of reales) assert.deepEqual(servidor.validarAporte(r, { hoy: HOY }), {}, r.numeroTransaccion);
});

test('socio, estado y fecha obligatorios', () => {
    const e = servidor.validarAporte({ clientId: '', status: 'Inactivo', date: '' }, { hoy: HOY });
    assert.ok(e.clientId);
    assert.ok(e.status);
    assert.ok(e.date);
});

test('fecha: real, desde la constitución del fondo y no futura', () => {
    const { validarAporte } = servidor;
    assert.match(validarAporte({ ...valido, date: '2026-02-30' }, { hoy: HOY }).date, /no es una fecha válida/);
    assert.match(validarAporte({ ...valido, date: '2024-11-30', year: 2024 }, { hoy: HOY }).date, /constitución/);
    assert.match(validarAporte({ ...valido, date: '2026-12-16', year: 2027 }, { hoy: HOY }).date, /futura/);
    assert.equal(validarAporte({ ...valido, date: HOY, year: 2026 }, { hoy: HOY }).date, undefined);
});

test('año del aporte: el de la fecha o el siguiente', () => {
    const { validarAporte, aniosDelAporte, anioSugerido } = servidor;
    assert.deepEqual(aniosDelAporte('2025-12-05'), [2025, 2026]);
    assert.deepEqual(aniosDelAporte('no'), []);
    assert.equal(anioSugerido('2025-12-05'), 2026);
    assert.equal(anioSugerido('2026-01-14'), 2026);
    assert.match(validarAporte({ ...valido, year: '2024' }, { hoy: HOY }).year, /2025 o del 2026/);
    assert.ok(validarAporte({ ...valido, year: '26' }, { hoy: HOY }).year);
});

test('valor: mayor a cero, en pesos enteros y que quepa en la columna', () => {
    const { validarAporte, VALOR_MAX } = servidor;
    assert.match(validarAporte({ ...valido, amount: '' }, { hoy: HOY }).amount, /Escribe el valor/);
    assert.match(validarAporte({ ...valido, amount: 0 }, { hoy: HOY }).amount, /mayor a \$0/);
    assert.match(validarAporte({ ...valido, amount: -5 }, { hoy: HOY }).amount, /mayor a \$0/);
    assert.match(validarAporte({ ...valido, amount: 1000.5 }, { hoy: HOY }).amount, /pesos enteros/);
    assert.match(validarAporte({ ...valido, amount: VALOR_MAX + 1 }, { hoy: HOY }).amount, /demasiado alto/);
    assert.match(validarAporte({ ...valido, amount: 'abc' }, { hoy: HOY }).amount, /no es un número/);
});

test('cantidad: entero de 1 a 99', () => {
    const { validarAporte } = servidor;
    assert.ok(validarAporte({ ...valido, itemQuantity: '0' }, { hoy: HOY }).itemQuantity);
    assert.ok(validarAporte({ ...valido, itemQuantity: '1.5' }, { hoy: HOY }).itemQuantity);
    assert.ok(validarAporte({ ...valido, itemQuantity: '100' }, { hoy: HOY }).itemQuantity);
    assert.equal(validarAporte({ ...valido, itemQuantity: 2 }, { hoy: HOY }).itemQuantity, undefined);
});

test('# transacción y cuenta de origen: se limpian y se validan', () => {
    const { limpiarTransaccion, limpiarCuenta, validarAporte, normalizarAporte } = servidor;
    assert.equal(limpiarTransaccion(' 1734 6342 3019 '), '173463423019');
    assert.equal(limpiarTransaccion('N/A'), '');
    assert.equal(limpiarCuenta(' 0508 '), '0508');
    assert.equal(limpiarCuenta('12.34-56'), '123456');
    assert.equal(normalizarAporte({ origen: 'N/A' }).origen, '');
    assert.match(validarAporte({ ...valido, numeroTransaccion: 'abc#1' }, { hoy: HOY }).numeroTransaccion, /letras, números y guiones/);
    assert.match(validarAporte({ ...valido, origen: 'cta 12' }, { hoy: HOY }).origen, /solo números/);
    assert.match(validarAporte({ ...valido, origen: '1'.repeat(21) }, { hoy: HOY }).origen, /20 dígitos/);
});

test('edición parcial: solo se validan los campos que llegan', () => {
    const { validarAporte } = servidor;
    assert.deepEqual(validarAporte({ status: 'Desactivado' }, { hoy: HOY, parcial: true }), {});
    assert.ok(validarAporte({ amount: 0 }, { hoy: HOY, parcial: true }).amount);
});

test('aporte anual y aporte de ingreso: valores y a quién le toca cada uno', async () => {
    for (const m of [servidor, await cliente()]) {
        assert.deepEqual([2025, 2026, 2027, 2028].map(m.valorDeIngreso), [500000, 600000, 700000, 800000]);
        assert.equal(m.valorDelAporte('anual', 2027), 100000);
        assert.equal(m.valorDelAporte('ingreso', 2027), 700000);
        assert.equal(m.limiteAporteAnual(2027), '2027-01-10');
        const s = (o) => m.conceptoSugerido({ anio: 2027, ...o });
        assert.equal(s({ tieneAportePrevio: true, fechaIngreso: '2027-01-02' }), 'anual');
        assert.equal(s({ fechaIngreso: '2024-12-01' }), 'anual');
        assert.equal(s({ fechaIngreso: '2026-12-20' }), 'ingreso');
        assert.equal(s({ fechaIngreso: '2027-03-01' }), 'ingreso');
        assert.equal(s({ anio: 2025, tieneAportePrevio: true }), 'ingreso');
        assert.deepEqual(m.validarAporte({ status: 'Aporte Anual' }, { parcial: true }), {});
    }
});
