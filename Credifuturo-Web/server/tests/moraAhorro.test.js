/**
 * Mora del ahorro mensual: $1.000 por día hasta el 10 de diciembre de 2026 y
 * $1.500 por día desde VIGENCIA_MORA_1500 (el día 11 de diciembre) (Tercer informe 2026). Cada día de
 * atraso se cobra con la tarifa de ese día, y cliente y servidor deben dar lo mismo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const servidor = require('../services/moraAhorro');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'moraAhorro.js');
const cargarCliente = () => import(pathToFileURL(RUTA).href);

const CASOS = [
    // [días, fecha de pago, esperado, qué cubre]
    [0, '2027-01-15', 0, 'sin atraso no hay mora'],
    [5, '2026-11-15', 5000, 'antes de la vigencia: tarifa anterior'],
    [5, '2026-12-10', 5000, 'el último día con la tarifa anterior'],
    [1, '2026-12-11', 1500, 'el primer día con la tarifa nueva: el día 11'],
    [10, '2026-12-20', 10 * 1500, 'un ahorro de diciembre pagado el 20: los 10 días a $1.500'],
    [5, '2027-01-15', 7500, 'después de la vigencia: tarifa nueva'],
    [12, '2026-12-12', 10 * 1000 + 2 * 1500, 'atraso que cruza la vigencia: se reparte por día'],
    [40, '2026-12-20', 30 * 1000 + 10 * 1500, 'un ahorro de noviembre pagado el 20 de diciembre'],
];

test('cada día de atraso se cobra con la tarifa de ese día', () => {
    for (const [dias, fecha, esperado, que] of CASOS) {
        assert.equal(servidor.valorMoraAhorro(dias, fecha), esperado, que);
    }
});

test('una fecha Date se lee por sus componentes locales, igual que el texto', () => {
    assert.equal(servidor.valorMoraAhorro(10, new Date(2026, 11, 20)), servidor.valorMoraAhorro(10, '2026-12-20'));
    assert.equal(servidor.valorMoraAhorro(3, new Date(2026, 11, 11, 23, 59)), 2 * 1000 + 1500);
});

test('días negativos, vacíos o con decimales no inventan mora', () => {
    assert.equal(servidor.valorMoraAhorro(-3, '2027-01-01'), 0);
    assert.equal(servidor.valorMoraAhorro(undefined, '2027-01-01'), 0);
    assert.equal(servidor.valorMoraAhorro(2.9, '2027-01-01'), 3000);
});

test('cliente y servidor usan la misma regla y la misma fecha de vigencia', async () => {
    const cliente = await cargarCliente();
    assert.equal(cliente.VIGENCIA_MORA_1500, servidor.VIGENCIA_MORA_1500);
    assert.equal(cliente.MORA_DIARIA, servidor.MORA_DIARIA);
    assert.equal(cliente.MORA_DIARIA_ANTERIOR, servidor.MORA_DIARIA_ANTERIOR);
    for (const [dias, fecha] of CASOS) {
        assert.equal(cliente.valorMoraAhorro(dias, fecha), servidor.valorMoraAhorro(dias, fecha), `${dias} días al ${fecha}`);
    }
});
