/**
 * Pruebas de «Tus ganancias del fondo año a año» en Mi Panel (client/src/utils/misGananciasAnuales.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: cada barra es lo del socio (lo recibido manda sobre lo estimado), el desglose por fuente sigue la mezcla
 * del fondo de ese año y suma exactamente lo del socio, y apagar una fuente recalcula totales y variaciones.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'misGananciasAnuales.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const MEZCLA_2025 = { intereses: 1_206_913, nu: 1_029_139, mora: 0 };
const MEZCLA_2026 = { intereses: 2_000_000, nu: 600_000, mora: 150_000 };
const cerca = (a, b) => Math.abs(a - b) < 1e-6;

test('misGananciasPorAnio: lo recibido en 2025 y lo estimado de 2026, en orden', async () => {
    const { misGananciasPorAnio } = await cargar();
    const filas = misGananciasPorAnio({
        recibidos: [{ anio: 2025, total: 120_000 }],
        estimado: { anio: 2026, valor: 150_000 },
        mezclas: { 2025: MEZCLA_2025, 2026: MEZCLA_2026 },
    });
    assert.deepEqual(filas.map((f) => [f.anio, f.tipo]), [[2025, 'recibido'], [2026, 'estimado']]);
    assert.ok(cerca(filas[0].total, 120_000));
    assert.ok(cerca(filas[1].total, 150_000));
    assert.equal(filas[0].variacion, null);
    assert.equal(filas[1].previo, 2025);
    assert.equal(filas[1].variacion, null, 'un año que no ha cerrado no se compara con doce meses');
});

test('misGananciasPorAnio: el desglose sigue la mezcla del fondo y suma lo del socio', async () => {
    const { misGananciasPorAnio } = await cargar();
    const [f] = misGananciasPorAnio({ recibidos: [{ anio: 2025, total: 100_000 }], mezclas: { 2025: MEZCLA_2025 } });
    const totalFondo = MEZCLA_2025.intereses + MEZCLA_2025.nu;
    assert.ok(cerca(f.intereses, (100_000 * MEZCLA_2025.intereses) / totalFondo));
    assert.ok(cerca(f.nu, (100_000 * MEZCLA_2025.nu) / totalFondo));
    assert.equal(f.mora, 0);
    assert.equal(f.sinDesglose, 0);
    assert.ok(cerca(f.intereses + f.nu + f.mora, 100_000));
});

test('misGananciasPorAnio: un año sin mezcla del fondo va en un solo tramo', async () => {
    const { misGananciasPorAnio, SIN_DESGLOSE } = await cargar();
    const [f] = misGananciasPorAnio({ recibidos: [{ anio: 2024, total: 50_000 }], mezclas: {} });
    assert.equal(f[SIN_DESGLOSE], 50_000);
    assert.equal(f.intereses + f.nu + f.mora, 0);
    assert.equal(f.total, 50_000);
});

test('misGananciasPorAnio: si ya se acreditó la distribución del año, manda la cifra real', async () => {
    const { misGananciasPorAnio } = await cargar();
    const filas = misGananciasPorAnio({
        recibidos: [{ anio: 2026, total: 140_000 }],
        estimado: { anio: 2026, valor: 999_999 },
        mezclas: { 2026: MEZCLA_2026 },
    });
    assert.equal(filas.length, 1);
    assert.equal(filas[0].tipo, 'recibido');
    assert.ok(cerca(filas[0].total, 140_000));
});

test('misGananciasPorAnio: apagar una fuente recalcula totales y variación', async () => {
    const { misGananciasPorAnio } = await cargar();
    const filas = misGananciasPorAnio({
        recibidos: [{ anio: 2025, total: 100_000 }, { anio: 2026, total: 110_000 }],
        mezclas: { 2025: MEZCLA_2025, 2026: MEZCLA_2026 },
        activas: ['intereses'],
    });
    const t25 = (100_000 * MEZCLA_2025.intereses) / (MEZCLA_2025.intereses + MEZCLA_2025.nu);
    const t26 = (110_000 * MEZCLA_2026.intereses) / (MEZCLA_2026.intereses + MEZCLA_2026.nu + MEZCLA_2026.mora);
    assert.ok(cerca(filas[0].total, t25));
    assert.ok(cerca(filas[1].total, t26));
    assert.ok(cerca(filas[1].variacion, ((t26 - t25) / t25) * 100));
});

test('misGananciasPorAnio: sin datos no hay filas, y lo vacío o negativo se ignora', async () => {
    const { misGananciasPorAnio } = await cargar();
    assert.deepEqual(misGananciasPorAnio(), []);
    assert.deepEqual(misGananciasPorAnio({ recibidos: [{ anio: 2025, total: 0 }, { anio: 'x', total: 10 }], estimado: { anio: 2026, valor: -5 } }), []);
});

test('repartirPorFuente: sin mezcla devuelve null', async () => {
    const { repartirPorFuente } = await cargar();
    assert.equal(repartirPorFuente(100, null), null);
    assert.equal(repartirPorFuente(100, { intereses: 0, nu: 0, mora: 0 }), null);
});
