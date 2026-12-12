/**
 * Mora del ahorro mensual: $1.000 por día hasta el 31 de diciembre de 2026 y
 * $1.500 por día desde VIGENCIA_MORA_1500 (el 1 de enero de 2027) (Tercer informe 2026). Cada día de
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
    [5, '2026-12-15', 5000, 'en diciembre de 2026 sigue la tarifa anterior'],
    [5, '2026-12-31', 5000, 'el último día con la tarifa anterior'],
    [1, '2027-01-01', 1500, 'el primer día con la tarifa nueva: 1 de enero de 2027'],
    [10, '2027-01-20', 10 * 1500, 'un ahorro de enero de 2027 pagado el 20: los 10 días a $1.500'],
    [5, '2027-03-15', 7500, 'después de la vigencia: tarifa nueva'],
    [12, '2027-01-02', 10 * 1000 + 2 * 1500, 'atraso que cruza el año: se reparte por día'],
    [26, '2027-01-05', 21 * 1000 + 5 * 1500, 'un ahorro de diciembre de 2026 pagado el 5 de enero'],
];

test('cada día de atraso se cobra con la tarifa de ese día', () => {
    for (const [dias, fecha, esperado, que] of CASOS) {
        assert.equal(servidor.valorMoraAhorro(dias, fecha), esperado, que);
    }
});

test('una fecha Date se lee por sus componentes locales, igual que el texto', () => {
    assert.equal(servidor.valorMoraAhorro(10, new Date(2027, 0, 5)), servidor.valorMoraAhorro(10, '2027-01-05'));
    assert.equal(servidor.valorMoraAhorro(3, new Date(2027, 0, 1, 23, 59)), 2 * 1000 + 1500);
});

test('días negativos, vacíos o con decimales no inventan mora', () => {
    assert.equal(servidor.valorMoraAhorro(-3, '2027-01-01'), 0);
    assert.equal(servidor.valorMoraAhorro(undefined, '2027-01-01'), 0);
    assert.equal(servidor.valorMoraAhorro(2.9, '2027-01-15'), 3000);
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
