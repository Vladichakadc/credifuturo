/**
 * Pruebas de «Ganancias del fondo año a año» (client/src/utils/gananciasAnuales.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: cada año suma las mismas tres fuentes, el año base sale siempre, los demás siguen el filtro de años, y
 * lo agendado de años futuros nunca se compara como si fuera un resultado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'gananciasAnuales.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const BASE = { anio: 2025, intereses: 1_206_913, nu: 1_029_139, mora: 0 };
const ACTUAL = { anio: 2026, intereses: 2_000_000, nu: 600_000, mora: 150_000 };
const SIGUIENTES = [
    { anio: 2028, intereses: { total: 90_000 }, nu: null },
    { anio: 2027, intereses: { total: 800_000 }, nu: null },
    { anio: 2026, intereses: { total: 999 }, nu: null }, // el año en curso nunca se pisa con lo agendado
];

test('gananciasPorAnio: base, año en curso y siguientes, en orden y con sus totales', async () => {
    const { gananciasPorAnio } = await cargar();
    const { filas, baseFueraDelFiltro } = gananciasPorAnio({ base: BASE, actual: ACTUAL, siguientes: SIGUIENTES });
    assert.deepEqual(filas.map((f) => [f.anio, f.tipo]), [[2025, 'cerrado'], [2026, 'enCurso'], [2027, 'agendado'], [2028, 'agendado']]);
    assert.equal(filas[0].total, 2_236_052);
    assert.equal(filas[1].total, 2_750_000);
    assert.equal(filas[0].variacion, null);
    assert.ok(Math.abs(filas[1].variacion - ((2_750_000 / 2_236_052 - 1) * 100)) < 1e-9);
    assert.equal(filas[1].previo, 2025);
    // Lo agendado no se compara: daría una caída falsa.
    assert.equal(filas[2].variacion, null);
    assert.equal(filas[2].total, 800_000);
    assert.equal(baseFueraDelFiltro, false);
});

test('gananciasPorAnio: sigue el filtro de años y deja siempre el año base', async () => {
    const { gananciasPorAnio } = await cargar();
    const r = gananciasPorAnio({ base: BASE, actual: ACTUAL, siguientes: SIGUIENTES, aniosSeleccionados: [2026, 2027] });
    assert.deepEqual(r.filas.map((f) => f.anio), [2025, 2026, 2027]);
    assert.equal(r.baseFueraDelFiltro, true);
    const solo2027 = gananciasPorAnio({ base: BASE, actual: ACTUAL, siguientes: SIGUIENTES, aniosSeleccionados: [2027] });
    assert.deepEqual(solo2027.filas.map((f) => f.anio), [2025, 2027]);
    assert.equal(solo2027.filas[1].variacion, null);
});

test('gananciasPorAnio: las fuentes apagadas no suman al total ni a la variación', async () => {
    const { gananciasPorAnio } = await cargar();
    const { filas } = gananciasPorAnio({ base: BASE, actual: ACTUAL, fuentes: ['intereses'] });
    assert.equal(filas[0].total, 1_206_913);
    assert.equal(filas[1].total, 2_000_000);
    assert.equal(filas[0].nu, 1_029_139); // el dato sigue ahí, solo no suma
    assert.ok(Math.abs(filas[1].variacion - ((2_000_000 / 1_206_913 - 1) * 100)) < 1e-9);
});

test('gananciasPorAnio: sin cifra del año en curso, o un año futuro vacío, no inventa barras', async () => {
    const { gananciasPorAnio } = await cargar();
    const r = gananciasPorAnio({ base: BASE, actual: null, siguientes: [{ anio: 2027, intereses: { total: 0 }, nu: null }] });
    assert.deepEqual(r.filas.map((f) => f.anio), [2025]);
    assert.deepEqual(gananciasPorAnio({ base: { anio: undefined } }).filas, []);
});
