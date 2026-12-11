/**
 * Pruebas de client/src/utils/pesos.js, el único formato de dinero de la app
 * («$1.234.568»: punto de miles, sin decimales, redondeado al peso).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * La última prueba recorre el cliente y falla si vuelve a aparecer un formato
 * de pesos hecho a mano (toLocaleString pegado a un «$», o Intl con style
 * currency), que es como se coló antes «$1.234.567,53» en algunas tablas.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SRC = path.join(__dirname, '..', '..', 'client', 'src');
const cargar = () => import(pathToFileURL(path.join(SRC, 'utils', 'pesos.js')).href);

test('pesos: signo pegado, punto de miles y sin decimales', async () => {
    const { pesos } = await cargar();
    assert.equal(pesos(5000), '$5.000');
    assert.equal(pesos(0), '$0');
    assert.equal(pesos(999), '$999');
    assert.equal(pesos(1000), '$1.000', 'cuatro cifras también llevan punto');
    assert.equal(pesos(1234567), '$1.234.567');
    assert.equal(pesos(1234567890), '$1.234.567.890');
    assert.equal(pesos('24267.53'), '$24.268', 'acepta la cifra como texto, como llega de la base');
});

test('pesos: redondea al peso más cercano', async () => {
    const { pesos } = await cargar();
    assert.equal(pesos(12345.678), '$12.346');
    assert.equal(pesos(12345.49), '$12.345');
    assert.equal(pesos(2.5), '$3', 'el medio peso sube');
    assert.equal(pesos(1234.4999999999), '$1.235', 'el ruido de coma flotante no baja el peso');
    assert.equal(pesos(0.4), '$0');
    assert.equal(pesos(-0.4), '$0', 'no muestra «-$0»');
});

test('pesos: negativos con el signo delante del $', async () => {
    const { pesos } = await cargar();
    assert.equal(pesos(-2500), '-$2.500');
    assert.equal(pesos(-2.5), '-$3', 'el medio peso se aleja del cero también en negativo');
    assert.equal(pesos(-1234567.4), '-$1.234.567');
});

test('pesos: sin valor se ve $0; pesosOGuion muestra un guion', async () => {
    const { pesos, pesosOGuion } = await cargar();
    for (const v of [null, undefined, '', 'abc', NaN, Infinity]) {
        assert.equal(pesos(v), '$0', `pesos(${String(v)})`);
    }
    assert.equal(pesosOGuion(null), '—');
    assert.equal(pesosOGuion(undefined), '—');
    assert.equal(pesosOGuion(''), '—');
    assert.equal(pesosOGuion(NaN, '-'), '-');
    assert.equal(pesosOGuion(0), '$0', 'el cero es un valor, no un vacío');
    assert.equal(pesosOGuion('1500.6'), '$1.501');
});

test('miles: la cifra con punto de miles, sin el $', async () => {
    const { miles } = await cargar();
    assert.equal(miles(1234567.8), '1.234.568');
    assert.equal(miles(-2500), '-2.500');
    assert.equal(miles(''), '0');
});

test('redondearPeso: devuelve un número, no un texto', async () => {
    const { redondearPeso } = await cargar();
    assert.equal(redondearPeso(10.5), 11);
    assert.equal(redondearPeso(-10.5), -11);
    assert.equal(redondearPeso('abc'), 0);
    assert.ok(Object.is(redondearPeso(-0.2), 0), 'sin -0');
});

test('leerPesos: acepta lo que se muestra y la cifra sola', async () => {
    const { leerPesos } = await cargar();
    assert.equal(leerPesos('$1.234.568'), 1234568);
    assert.equal(leerPesos('1234568'), 1234568);
    assert.equal(leerPesos('$ 1.500'), 1500);
    assert.equal(leerPesos('1.500,75'), 1500, 'los centavos después de la coma se descartan');
    assert.equal(leerPesos('-$2.500'), -2500);
    assert.equal(leerPesos(''), '');
    assert.equal(leerPesos('$'), '', 'sin cifras no hay valor');
    assert.equal(leerPesos(null), '');
    assert.equal(leerPesos(2500.6), 2501);
});

test('leerPesos y pesos hacen el viaje de ida y vuelta', async () => {
    const { leerPesos, pesos } = await cargar();
    for (const n of [0, 7, 1000, 45678, 1234567, 98765432]) {
        assert.equal(leerPesos(pesos(n)), n);
    }
});

test('el formato de Excel muestra pesos enteros', async () => {
    const { FORMATO_PESOS_EXCEL } = await cargar();
    assert.equal(FORMATO_PESOS_EXCEL, '"$"#,##0');
});

const archivosCliente = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return archivosCliente(p);
    return /\.(jsx?|tsx?)$/.test(e.name) ? [p] : [];
});

test('el cliente no vuelve a formatear pesos a mano', () => {
    const reglas = [
        { re: /\$\$\{[^}]*toLocaleString/, que: '`$${x.toLocaleString()}` (usa pesos(x))' },
        // Un porcentaje («1,4 %») sí puede usar toLocaleString: lleva el % detrás.
        { re: /\$\{[^}]*toLocaleString\(['"]es-CO['"][^)]*\)\}(?!\s*%)/, que: 'toLocaleString en una cifra de dinero (usa pesos o miles)' },
        { re: /style:\s*['"]currency['"]/, que: "Intl con style: 'currency' (muestra decimales y un espacio)" },
    ];
    const hallazgos = [];
    for (const archivo of archivosCliente(SRC)) {
        if (archivo.endsWith(path.join('utils', 'pesos.js'))) continue;
        fs.readFileSync(archivo, 'utf8').split('\n').forEach((linea, i) => {
            for (const { re, que } of reglas) {
                if (re.test(linea)) hallazgos.push(`${path.relative(SRC, archivo)}:${i + 1} ${que}`);
            }
        });
    }
    assert.deepEqual(hallazgos, []);
});
