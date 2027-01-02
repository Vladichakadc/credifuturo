/**
 * Pruebas del detalle de señales del veredicto del fondo
 * (client/src/utils/fondoIndicadores.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: el veredicto cuenta exactamente las señales que su detalle marca
 * en verde, para que la ventana de cada señal nunca contradiga el semáforo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'fondoIndicadores.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const statsBase = (extra = {}) => ({
    totalAhorradoGeneral: 1000, saldoEnBanco: 700,
    rentabilidadCajaNU: 0,
    carteraDia: 300,
    moraCarteraEP: 20,
    ahorroPorAnio: [{ anio: 2025, total: 1000, mensual: 1000 }, { anio: 2026, total: 900, mensual: 900 }],
    baselines: { anio: 2025, patrimonio: 1000, metaGanancia: 0 },
    ...extra,
});

test('el detalle trae las cinco señales en el orden del veredicto', async () => {
    const { computeFondoIndicadores } = await cargar();
    const ind = computeFondoIndicadores({ stats: statsBase(), execStats: null, yearCmp: null });
    assert.deepEqual(ind.senalesDetalle.map(s => s.clave), ['ahorro', 'mora', 'liquidez', 'patrimonio', 'meta']);
    assert.equal(ind.senalesDetalle.filter(s => s.ok).length, ind.puntaje);
});

test('cada señal lleva su cifra actual y su referencia', async () => {
    const { computeFondoIndicadores } = await cargar();
    const ind = computeFondoIndicadores({ stats: statsBase(), execStats: null, yearCmp: null });
    const por = Object.fromEntries(ind.senalesDetalle.map(s => [s.clave, s]));
    assert.equal(por.ahorro.actual, 900);
    assert.equal(por.ahorro.referencia, 1000);
    assert.equal(por.mora.actual, 6.25);   // cartera en riesgo: 20 / (300 + 20)
    assert.equal(por.liquidez.actual, 70); // 700 / 1000
    assert.equal(por.liquidez.referencia, 20);
    assert.equal(por.liquidez.referenciaMax, 40);
    assert.equal(por.patrimonio.actual, 1000);
    assert.equal(por.meta.actual, null);   // sin meta del comité
    assert.equal(por.meta.ok, true);
    for (const s of ind.senalesDetalle) {
        assert.ok(['pesos', 'pct'].includes(s.tipo));
        assert.ok(s.regla.length > 0);
    }
});

test('una señal en rojo baja el puntaje y su detalle lo dice', async () => {
    const { computeFondoIndicadores } = await cargar();
    const ind = computeFondoIndicadores({
        stats: statsBase({ moraCarteraEP: 100, saldoEnBanco: 100, carteraDia: 900 }),
        execStats: null, yearCmp: null,
    });
    const por = Object.fromEntries(ind.senalesDetalle.map(s => [s.clave, s]));
    assert.equal(por.mora.ok, false);      // 100 / 1000 = 10%
    assert.equal(por.liquidez.ok, false);  // 10%, por debajo de la banda
    assert.equal(ind.puntaje, 3);
    assert.equal(ind.veredicto.nivel, 'revisar');
});

test('la mora del veredicto se mide sobre la cartera y no sobre el capital', async () => {
    const { computeFondoIndicadores } = await cargar();
    // Mucha caja: sobre el capital la mora se vería baja (40 / 1000 = 4%), sobre la cartera es 40 / 340.
    const ind = computeFondoIndicadores({
        stats: statsBase({ saldoEnBanco: 660, carteraDia: 300, moraCarteraEP: 40 }),
        execStats: null, yearCmp: null,
    });
    assert.ok(Math.abs(ind.parPct - (40 / 340) * 100) < 1e-9);
    assert.equal(ind.senalesDetalle.find(s => s.clave === 'mora').ok, false);
});

test('la liquidez está en verde solo dentro de la banda del 20% al 40%', async () => {
    const { computeFondoIndicadores } = await cargar();
    const con = (banco, cartera) => computeFondoIndicadores({
        stats: statsBase({ saldoEnBanco: banco, carteraDia: cartera, moraCarteraEP: 0 }),
        execStats: null, yearCmp: null,
    });
    assert.equal(con(300, 700).liquidezNivel, 'sana');
    assert.equal(con(300, 700).liquidezEnBanda, true);
    assert.equal(con(100, 900).liquidezNivel, 'baja');
    assert.equal(con(600, 400).liquidezNivel, 'alta');
    assert.equal(con(600, 400).senalesDetalle.find(s => s.clave === 'liquidez').ok, false);
});

test('la tasa de los préstamos viene del servidor y sin rendimiento de caja no hay diferencial', async () => {
    const { computeFondoIndicadores } = await cargar();
    const ind = computeFondoIndicadores({
        stats: statsBase({ rentabilidadCajaNU: 0 }),
        execStats: { tasaPrestamo: { mensualPct: 1.5, efectivaAnualPct: 19.6, prestamos: 4 } },
        yearCmp: null,
    });
    assert.equal(ind.tasaPrestamoAnual, 19.6);
    assert.equal(ind.rendimientoCajaAnual, null);
    assert.equal(ind.diferencialPuntos, null);
});

test('en el primer mes el ahorro y la meta no ponen el fondo en alerta; después se miden contra lo que toca a hoy', async () => {
    const { computeFondoIndicadores } = await cargar();
    const con = (fraccionAnio, ahorro) => Object.fromEntries(computeFondoIndicadores({
        stats: statsBase({ ahorroPorAnio: [{ anio: 2026, total: 1200, mensual: 1200 }, { anio: 2027, total: ahorro, mensual: ahorro }], baselines: { anio: 2026, patrimonio: 1000, metaGanancia: 1000 } }),
        execStats: null, yearCmp: { corte: { anioActual: 2027, mes: 1, dia: 1, fraccionAnio }, series: [] },
    }).senalesDetalle.map((s) => [s.clave, s]));
    assert.equal(con(0.0027, 0).ahorro.ok, true);
    assert.equal(con(0.0027, 0).meta.ok, true);
    assert.equal(con(0.5, 600).ahorro.ok, true);   // la mitad del año, la mitad del ahorro
    assert.equal(con(0.5, 300).ahorro.ok, false);
    assert.equal(con(0.5, 600).meta.ok, false);    // media meta sin ganancia
});
