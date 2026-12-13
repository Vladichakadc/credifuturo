/**
 * «Tu reparto» (13 dic 2026): lo que el servidor manda al socio que no es de la Junta (services/miReparto.js) y las
 * cuentas de su pantalla (client/src/utils/miReparto.js).
 *
 * Lo central: al socio solo le llega su fila y cifras agregadas del fondo, nunca nombres, cédulas ni la fila de otro.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resumenMiReparto, capitalDelAnio, CAMPOS_YO } = require('../services/miReparto');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'miReparto.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const reparto = {
    ganancia: 1_000_000,
    retenido: 100_000,
    aRepartir: 900_000,
    totalDescuentos: 0,
    totalRepartido: 900_000,
    totalCapitalPonderado: 10_000_000,
    cuadra: true,
    filas: [
        { id: 1, nombre: 'ANA PÉREZ', cedula: '111', base: 1_000_000, participacion: 0.1, utilidad: 90_000, capitalBase: 2_000_000, capitalPonderado: 1_000_000, premioPermanencia: 10.4 },
        { id: 2, nombre: 'LUIS GÓMEZ', cedula: '222', base: 3_000_000, participacion: 0.3, utilidad: 270_000, capitalBase: 4_000_000, capitalPonderado: 3_000_000 },
        { id: 3, nombre: 'EVA RUIZ', cedula: '333', base: 6_000_000, participacion: 0.6, utilidad: 540_000, capitalBase: 6_000_000, capitalPonderado: 6_000_000, descuentoRegla: { motivo: 'mora' } },
    ],
};

test('resumenMiReparto: solo la fila propia, sin nombres ni cédulas', () => {
    const r = resumenMiReparto(reparto, 1);
    assert.equal(r.yo.id, 1);
    assert.equal(r.yo.utilidad, 90_000);
    assert.equal(r.yo.premioPermanencia, 10);
    assert.ok(!('nombre' in r.yo) && !('cedula' in r.yo));
    assert.deepEqual(Object.keys(r.yo).sort(), [...CAMPOS_YO, 'descuentoMotivo'].sort());
    const texto = JSON.stringify(r);
    for (const prohibido of ['ANA', 'LUIS', 'EVA', '111', '222', '333', 'mora']) assert.ok(!texto.includes(prohibido), prohibido);
});

test('resumenMiReparto: agregados del fondo', () => {
    const { fondo } = resumenMiReparto(reparto, 3);
    assert.equal(fondo.socios, 3);
    assert.equal(fondo.receptores, 3);
    assert.equal(fondo.promedio, 300_000);
    assert.equal(fondo.totalCapitalBase, 12_000_000);
    assert.equal(fondo.totalBase, 10_000_000);
    assert.equal(fondo.totalRetenido, 100_000);
    assert.ok(Math.abs(fondo.rendimientoSobreAhorro - 0.075) < 1e-9);
    assert.equal(resumenMiReparto(reparto, 3).yo.descuentoMotivo, 'mora');
});

test('resumenMiReparto: null si el socio no está en el reparto', () => {
    assert.equal(resumenMiReparto(reparto, 99), null);
    assert.equal(resumenMiReparto(null, 1), null);
});

test('capitalDelAnio: lo del socio y lo de todos', () => {
    const c = capitalDelAnio(reparto.filas, 2, 2025);
    assert.deepEqual(c, { anio: 2025, capitalBase: 4_000_000, capitalPonderado: 3_000_000, totalCapitalBase: 12_000_000, totalCapitalPonderado: 10_000_000 });
    assert.equal(capitalDelAnio(reparto.filas, 99, 2025).capitalBase, 0);
});

test('simularAbonoSocio: el abono agranda la base propia y la del fondo', async () => {
    const { simularAbonoSocio } = await cargar();
    const yo = { base: 1_000_000, participacion: 0.1, utilidad: 90_000 };
    const s = simularAbonoSocio({ yo, totalBase: 10_000_000, monto: 1_000_000, aRepartir: 900_000, extra: 1_000_000 });
    assert.ok(Math.abs(s.participacion - 2 / 11) < 1e-9);
    assert.equal(s.utilidad, Math.round((2 / 11) * 900_000));
    const sin = simularAbonoSocio({ yo, totalBase: 10_000_000, monto: 1_000_000, aRepartir: 900_000, extra: 0 });
    assert.equal(sin.utilidad, 90_000);
    assert.equal(simularAbonoSocio({ yo: null }), null);
});

test('rendimientoPorAnio: lo del socio frente al fondo, sobre lo ahorrado', async () => {
    const { rendimientoPorAnio } = await cargar();
    const filas = rendimientoPorAnio({
        ganancias: [{ anio: 2026, tipo: 'estimado', valor: 90_000 }, { anio: 2025, tipo: 'recibido', valor: 50_000 }],
        historial: [{ anio: 2025, capitalBase: 1_000_000, totalCapitalBase: 10_000_000 }, { anio: 2026, capitalBase: 2_000_000, totalCapitalBase: 12_000_000 }],
        gananciaFondo: { 2025: 400_000, 2026: 900_000 },
    });
    assert.deepEqual(filas.map((f) => f.anio), [2025, 2026]);
    assert.ok(Math.abs(filas[0].tu - 0.05) < 1e-9);
    assert.ok(Math.abs(filas[0].fondo - 0.04) < 1e-9);
    assert.ok(Math.abs(filas[0].diferencia - 0.01) < 1e-9);
    assert.ok(Math.abs(filas[1].tu - 0.045) < 1e-9);
});

test('filtrarYAcumular: el total y el acumulado siguen los filtros', async () => {
    const { filtrarYAcumular } = await cargar();
    const base = [
        { anio: 2025, tipo: 'recibido', total: 100 },
        { anio: 2026, tipo: 'estimado', total: 50 },
    ];
    const todo = filtrarYAcumular(base);
    assert.equal(todo.total, 150);
    assert.equal(todo.recibido, 100);
    assert.equal(todo.estimado, 50);
    assert.deepEqual(todo.filas.map((f) => f.acumulado), [100, 150]);
    assert.equal(filtrarYAcumular(base, { incluirEstimado: false }).total, 100);
    assert.equal(filtrarYAcumular(base, { desde: 2026 }).total, 50);
});
