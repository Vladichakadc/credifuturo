/**
 * Pruebas de las tarjetas «Cómo va el año del fondo» de la vista de
 * administración del Reparto de Utilidades (client/src/utils/repartoFondo.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: ninguna tarjeta inventa una cifra. La proyección es el escenario
 * conservador de fundProjection (el «estimado al cierre» de los paneles), las
 * tres fuentes suman exactamente la ganancia de la cabecera (gananciaRealYtd), y
 * el comparativo y el riesgo son los de fondoIndicadores, sin recalcular.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const cargar = (f) => import(pathToFileURL(path.join(UTILS, f)).href);

const ANIO = new Date().getFullYear();
const EXEC = {
    series: {
        interesesPorAnio: [
            { anio: ANIO, estado: 'Pago', intereses: 3_000_000 },
            { anio: ANIO, estado: 'Abono', intereses: 500_000 },
            { anio: ANIO, estado: 'Pendiente', intereses: 1_000_000 },
            { anio: ANIO + 1, estado: 'Pendiente', intereses: 9_999_999 },
        ],
        colocacionPorAnio: [{ anio: ANIO, total: 20_000_000 }],
    },
    recaudoYtd: { eficienciaPct: 90 },
};
const STATS = {
    rentabilidadCajaNU: 800_000,
    totalPenaltyValue: 200_000,
    descuentoAnualVigente: 100_000,
    totalInteresesPagados: 3_100_000,
    moraCarteraEP: 450_000,
    sociosMoraCount: 2,
};

// Un `ind` como el que devuelve computeFondoIndicadores, con la proyección real.
async function indCon(extra = {}) {
    const { computeFundProjection } = await cargar('fundProjection.js');
    const proyeccion = computeFundProjection({ exec: EXEC, stats: STATS, anioActual: ANIO });
    return {
        proyeccion,
        gananciaYtd: proyeccion.gananciaRealYtd,
        baselineAnio: ANIO - 1,
        gananciaAnioPrev: 4_000_000,
        crecimientoVsRitmo: 12.5,
        diferenciaVsRitmo: 300_000,
        comparacionPrematura: false,
        cumplimientoMeta: null,
        riskIndex: 2.4,
        ...extra,
    };
}

test('las tres fuentes suman exactamente la ganancia de la cabecera', async () => {
    const { tarjetasDelFondo } = await cargar('repartoFondo.js');
    const ind = await indCon();
    const t = tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 50_000_000 });
    assert.equal(t.fuentes.total, ind.proyeccion.gananciaRealYtd);
    // Intereses solo del año en curso (el año siguiente no se cuela) y mora con el descuento anual.
    assert.deepEqual(t.fuentes.filas.map(f => f.valor), [3_500_000, 800_000, 300_000]);
    const sumaPartes = t.fuentes.filas.reduce((s, f) => s + f.parte, 0);
    assert.ok(Math.abs(sumaPartes - 1) < 1e-9);
    assert.equal(t.fuentes.aproximado, false);
});

test('la proyección es el escenario conservador de los paneles y su rentabilidad', async () => {
    const { tarjetasDelFondo } = await cargar('repartoFondo.js');
    const ind = await indCon();
    const t = tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 50_000_000 });
    assert.equal(t.proyeccion.prudente, ind.proyeccion.total.conservador);
    assert.equal(t.proyeccion.optimista, ind.proyeccion.total.optimista);
    assert.equal(t.proyeccion.rentabilidad, ind.proyeccion.total.conservador / 50_000_000);
    // Recaudo observado 90% → el prudente supone 75%, y nunca menos de 50%.
    assert.equal(t.proyeccion.recaudoPrudentePct, 75);
    const bajo = await indCon({ proyeccion: { ...ind.proyeccion, recaudoBasePct: 55 } });
    assert.equal(tarjetasDelFondo({ ind: bajo, stats: STATS, capitalPonderado: 1 }).proyeccion.recaudoPrudentePct, 50);
    // Sin capital que haya trabajado no hay rentabilidad, no un cero.
    assert.equal(tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 0 }).proyeccion.rentabilidad, null);
});

test('sin Panel Ejecutivo: sin proyección y fuentes aproximadas desde dashboard-stats', async () => {
    const { tarjetasDelFondo } = await cargar('repartoFondo.js');
    const ind = await indCon({ proyeccion: null });
    const t = tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 50_000_000 });
    assert.equal(t.proyeccion, null);
    assert.equal(t.fuentes.aproximado, true);
    assert.deepEqual(t.fuentes.filas.map(f => f.valor), [3_100_000, 800_000, 200_000]);
    assert.equal(t.riesgo.interesesPorCobrar, null);
    assert.equal(t.comparativo.cierreVsPrev, null);
});

test('el comparativo usa el ritmo del año anterior tal como lo da fondoIndicadores', async () => {
    const { tarjetasDelFondo } = await cargar('repartoFondo.js');
    const ind = await indCon();
    const t = tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 50_000_000 });
    assert.equal(t.comparativo.variacion, 12.5);
    assert.equal(t.comparativo.diferencia, 300_000);
    assert.equal(t.comparativo.anioPrev, ANIO - 1);
    assert.equal(t.comparativo.sinDatos, false);
    assert.equal(t.comparativo.cierreVsPrev, (ind.proyeccion.total.conservador / 4_000_000) * 100 - 100);
    const sinPrev = tarjetasDelFondo({ ind: await indCon({ gananciaAnioPrev: 0 }), stats: STATS, capitalPonderado: 1 });
    assert.equal(sinPrev.comparativo.sinDatos, true);
    assert.equal(sinPrev.comparativo.cierreVsPrev, null);
    const pronto = tarjetasDelFondo({ ind: await indCon({ comparacionPrematura: true }), stats: STATS, capitalPonderado: 1 });
    assert.equal(pronto.comparativo.prematura, true);
});

test('el riesgo usa la mora de cuotas y los umbrales del Panel Principal', async () => {
    const { tarjetasDelFondo, nivelRiesgo } = await cargar('repartoFondo.js');
    const ind = await indCon();
    const t = tarjetasDelFondo({ ind, stats: STATS, capitalPonderado: 50_000_000 });
    assert.equal(t.riesgo.cuotasVencidas, 450_000);
    assert.equal(t.riesgo.pctCapital, 2.4);
    assert.equal(t.riesgo.nivel, 'bajo');
    assert.equal(t.riesgo.interesesPorCobrar, 1_000_000);
    assert.equal(t.riesgo.sociosAtrasadosAhorro, 2);
    assert.deepEqual([3, 3.1, 5, 5.1].map(nivelRiesgo), ['bajo', 'aceptable', 'aceptable', 'atencion']);
});

test('sin datos no hay tarjetas', async () => {
    const { tarjetasDelFondo } = await cargar('repartoFondo.js');
    assert.equal(tarjetasDelFondo({ ind: null, stats: STATS }), null);
    assert.equal(tarjetasDelFondo({ ind: await indCon(), stats: null }), null);
});
