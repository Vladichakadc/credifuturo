/**
 * Pruebas de los filtros del Panel de Inteligencia Financiera & Actividad
 * (client/src/utils/inteligenciaFiltros.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: las tarjetas del «Resumen del período» y el gráfico «Movimiento
 * mensual» salen de la misma cuenta, el año recorta el gráfico, el mes solo lo
 * atenúa, y un filtro vacío nunca deja la pantalla en blanco.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'inteligenciaFiltros.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const k = (anio, mes) => anio * 12 + (mes - 1);
// Serie con la forma de buildSerieMensual: abonos ≥ 0, retiros ≤ 0.
const SERIE = [
    { key: k(2025, 3), abonos: 100, retiros: 0, esFuturo: false },
    { key: k(2025, 4), abonos: 200, retiros: -50, esFuturo: false },
    { key: k(2026, 3), abonos: 150, retiros: 0, esFuturo: false },
    { key: k(2026, 4), abonos: 300, retiros: -20, esFuturo: false },
    { key: k(2026, 5), abonos: 0, retiros: 0, esFuturo: false },
    { key: k(2027, 1), abonos: 80, retiros: 0, esFuturo: true },
];

test('seVe: vacío o sin selección deja ver todo', async () => {
    const { seVe } = await cargar();
    assert.equal(seVe([], 'kpis'), true);
    assert.equal(seVe(undefined, 'kpis'), true);
    assert.equal(seVe(['kpis'], 'kpis'), true);
    assert.equal(seVe(['kpis'], 'resumen'), false);
    assert.equal(seVe([3], '3'), true, 'compara como texto: 3 y "3" son el mismo mes');
});

test('filtrarMovimiento: el año recorta, el mes solo marca', async () => {
    const { filtrarMovimiento } = await cargar();
    const filas = filtrarMovimiento(SERIE, { anios: [2026], meses: [4] });
    assert.deepEqual(filas.map((f) => f.mes), [3, 4, 5], 'quedan todos los meses de 2026');
    assert.deepEqual(filas.map((f) => f.enFiltro), [false, true, false]);
    assert.ok(filas.every((f) => f.anio === 2026));
});

test('filtrarMovimiento: sin filtros devuelve toda la serie', async () => {
    const { filtrarMovimiento } = await cargar();
    const filas = filtrarMovimiento(SERIE, {});
    assert.equal(filas.length, SERIE.length);
    assert.ok(filas.every((f) => f.enFiltro));
});

test('filtrarMovimiento: quitar un tipo lo deja en cero, no borra el mes', async () => {
    const { filtrarMovimiento } = await cargar();
    const soloAbonos = filtrarMovimiento(SERIE, { tipos: ['abonos'] });
    assert.ok(soloAbonos.every((f) => f.retiros === 0));
    assert.equal(soloAbonos.length, SERIE.length);
    const soloRetiros = filtrarMovimiento(SERIE, { tipos: ['retiros'] });
    assert.ok(soloRetiros.every((f) => f.abonos === 0));
    assert.equal(soloRetiros.find((f) => f.key === k(2025, 4)).flujo, -50);
});

test('resumenMovimiento: suma solo los meses marcados', async () => {
    const { filtrarMovimiento, resumenMovimiento } = await cargar();
    const filas = filtrarMovimiento(SERIE, { anios: [2026], meses: [3, 4] });
    const r = resumenMovimiento(filas, { serieCompleta: SERIE });
    assert.equal(r.abonos, 450);
    assert.equal(r.retiros, -20);
    assert.equal(r.neto, 430);
    assert.equal(r.meses, 2);
    assert.equal(r.promedioNeto, 215);
    assert.equal(r.mesesConRetiro, 1);
    assert.equal(r.mejorMes.label, 'Abril 2026');
    // Mismos meses de 2025: 100 + 200 = 300 → +50 %.
    assert.equal(r.vsAnterior.anterior, 300);
    assert.equal(r.vsAnterior.diferencia, 150);
    assert.equal(Math.round(r.vsAnterior.pct), 50);
});

test('resumenMovimiento: las tarjetas cuadran con las barras resaltadas', async () => {
    const { filtrarMovimiento, resumenMovimiento } = await cargar();
    for (const filtros of [{}, { anios: [2025, 2027] }, { meses: [4, 1] }, { tipos: ['retiros'] }, { anios: [2026], meses: [5] }]) {
        const filas = filtrarMovimiento(SERIE, filtros);
        const r = resumenMovimiento(filas, { serieCompleta: SERIE, tipos: filtros.tipos });
        const barras = filas.filter((f) => f.enFiltro);
        assert.equal(r.abonos, barras.reduce((s, f) => s + f.abonos, 0));
        assert.equal(r.retiros, barras.reduce((s, f) => s + f.retiros, 0));
        assert.equal(r.neto, r.abonos + r.retiros);
    }
});

test('resumenMovimiento: sin base del año anterior no inventa una comparación', async () => {
    const { filtrarMovimiento, resumenMovimiento } = await cargar();
    const r = resumenMovimiento(filtrarMovimiento(SERIE, { anios: [2025] }), { serieCompleta: SERIE });
    assert.equal(r.vsAnterior, null);
    // Con solo retiros no se compara abonos.
    const r2 = resumenMovimiento(filtrarMovimiento(SERIE, { anios: [2026], tipos: ['retiros'] }), { serieCompleta: SERIE, tipos: ['retiros'] });
    assert.equal(r2.vsAnterior, null);
});

test('resumenMovimiento: cuenta los meses abonados por adelantado y sobrevive a una serie vacía', async () => {
    const { filtrarMovimiento, resumenMovimiento } = await cargar();
    const r = resumenMovimiento(filtrarMovimiento(SERIE, { anios: [2027] }));
    assert.equal(r.mesesAdelantados, 1);
    const vacio = resumenMovimiento([]);
    assert.equal(vacio.meses, 0);
    assert.equal(vacio.promedioNeto, 0);
    assert.equal(vacio.mejorMes, null);
    assert.deepEqual(filtrarMovimiento(null), []);
});

test('contarFiltrosPanel: los años por defecto no cuentan', async () => {
    const { contarFiltrosPanel } = await cargar();
    assert.equal(contarFiltrosPanel({}), 0);
    assert.equal(contarFiltrosPanel({ aniosPorDefecto: false }), 1);
    assert.equal(contarFiltrosPanel({ secciones: ['kpis'], meses: [1, 2], tipos: [] }), 2);
});
