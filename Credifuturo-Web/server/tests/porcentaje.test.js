/**
 * Pruebas de client/src/utils/porcentaje.js (el campo «Observaciones» de la Lista de
 * Ahorros, mostrado como porcentaje cuando es un número).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo que más importa es lo que NO se convierte: es texto libre, y un texto con un
 * número dentro no puede transformarse en un porcentaje inventado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const cargar = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'porcentaje.js')).href);

test('una fracción se muestra como porcentaje', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje('0.014'), '1,4%');
    assert.equal(comoPorcentaje('0,014'), '1,4%', 'la coma decimal también');
    assert.equal(comoPorcentaje(0.0125), '1,25%', 'un número, no solo un texto');
    assert.equal(comoPorcentaje('0'), '0%');
    assert.equal(comoPorcentaje('0.5'), '50%');
});

test('un número mayor que 1 ya es un porcentaje y se muestra tal cual', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje('1.4'), '1,4%');
    assert.equal(comoPorcentaje('12'), '12%');
    assert.equal(comoPorcentaje('2,5'), '2,5%');
});

test('el 1 exacto se lee como fracción, igual que en el resto del sistema', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje('1'), '100%');
});

test('sin ceros de relleno y con un máximo de dos decimales', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje('0.01'), '1%', 'no 1,00%');
    assert.equal(comoPorcentaje('0.012345'), '1,23%');
});

test('lo que no es exactamente un número NO se convierte', async () => {
    const { comoPorcentaje } = await cargar();
    for (const texto of ['Pagó con retraso', '1.5 meses', '0,014 mensual', '10% pactado', '12-03', '1.000.000', '5.000', '50.000', '1,400', '', '   ', '--', 'abc1', '1e3']) {
        assert.equal(comoPorcentaje(texto), null, `«${texto}» debe quedar como está`);
    }
});

test('vacíos y no textos devuelven null', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje(null), null);
    assert.equal(comoPorcentaje(undefined), null);
    assert.equal(comoPorcentaje({}), null);
});

test('los negativos mantienen el signo', async () => {
    const { comoPorcentaje } = await cargar();
    assert.equal(comoPorcentaje('-0.02'), '-2%');
});
