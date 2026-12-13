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
    saldoEnBanco: 700,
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
    assert.equal(por.mora.actual, 2);      // 20 / 1000
    assert.equal(por.liquidez.actual, 70); // 700 / 1000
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
        stats: statsBase({ moraCarteraEP: 100, saldoEnBanco: 200, carteraDia: 800 }),
        execStats: null, yearCmp: null,
    });
    const por = Object.fromEntries(ind.senalesDetalle.map(s => [s.clave, s]));
    assert.equal(por.mora.ok, false);      // 10%
    assert.equal(por.liquidez.ok, false);  // 20%
    assert.equal(ind.puntaje, 3);
    assert.equal(ind.veredicto.nivel, 'revisar');
});
