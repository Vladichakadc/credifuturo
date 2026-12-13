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

// ── Ventana de detalle de cada tarjeta del «Resumen del período» (13 dic 2026) ──

test('detalleResumen abonos: mes a mes, con el mismo mes un año antes y el total de la tarjeta', async () => {
    const { filtrarMovimiento, resumenMovimiento, detalleResumen } = await cargar();
    const filas = filtrarMovimiento(SERIE, { anios: [2026] });
    const d = detalleResumen('abonos', filas, { serieCompleta: SERIE });
    const r = resumenMovimiento(filas, { serieCompleta: SERIE });
    assert.deepEqual(d.filas.map((f) => f.label), ['Marzo 2026', 'Abril 2026', 'Mayo 2026']);
    assert.equal(d.total.abonos, r.abonos, 'el total de la ventana es la cifra de la tarjeta');
    assert.equal(d.filas[0].anterior, 100);
    assert.equal(d.filas[0].diferencia, 50);
    assert.equal(d.filas[2].anterior, null, 'mayo 2025 no está en la serie: sin comparación');
    assert.equal(d.total.anterior, r.vsAnterior.anterior);
    assert.equal(d.total.diferencia, r.vsAnterior.diferencia);
});

test('detalleResumen retiros: solo los meses con retiros, y cuántos no tuvieron', async () => {
    const { filtrarMovimiento, detalleResumen } = await cargar();
    const d = detalleResumen('retiros', filtrarMovimiento(SERIE, { anios: [2026] }));
    assert.deepEqual(d.filas.map((f) => f.label), ['Abril 2026']);
    assert.equal(d.total.retiros, -20);
    assert.equal(d.mesesSin, 2);
    assert.ok(Math.abs(d.filas[0].pctDeAbonos - (20 / 300) * 100) < 1e-9);
});

test('detalleResumen neto: acumulado mes a mes y el mes abonado por adelantado marcado', async () => {
    const { filtrarMovimiento, resumenMovimiento, detalleResumen } = await cargar();
    const filas = filtrarMovimiento(SERIE, { anios: [2026, 2027] });
    const d = detalleResumen('neto', filas);
    assert.equal(d.total.neto, resumenMovimiento(filas).neto);
    assert.equal(d.filas[d.filas.length - 1].acumulado, d.total.neto);
    assert.equal(d.filas.find((f) => f.label === 'Enero 2027').adelantado, true);
    assert.equal(d.filas.find((f) => f.label === 'Mayo 2026').adelantado, false);
});

test('detalleResumen mejorMes: de más a menos abonos, sin meses en cero, respeta el filtro de meses', async () => {
    const { filtrarMovimiento, resumenMovimiento, detalleResumen } = await cargar();
    const filas = filtrarMovimiento(SERIE, { anios: [2025, 2026], meses: [3, 4, 5] });
    const d = detalleResumen('mejorMes', filas);
    assert.deepEqual(d.filas.map((f) => f.label), ['Abril 2026', 'Abril 2025', 'Marzo 2026', 'Marzo 2025']);
    assert.equal(d.filas[0].puesto, 1);
    assert.equal(d.filas[0].label, resumenMovimiento(filas).mejorMes.label, 'el primero es el mes de la tarjeta');
    const soloMarzo = detalleResumen('mejorMes', filtrarMovimiento(SERIE, { anios: [2026], meses: [3] }));
    assert.deepEqual(soloMarzo.filas.map((f) => f.label), ['Marzo 2026']);
});

test('contarFiltrosPanel: el filtro de temas cuenta como uno', async () => {
    const { contarFiltrosPanel } = await cargar();
    assert.equal(contarFiltrosPanel({ temas: ['credito', 'anio'] }), 1);
    assert.equal(contarFiltrosPanel({ aniosPorDefecto: false, temas: ['credito'], meses: [3] }), 3);
});

test('TEMAS y SECCIONES_POR_TEMA: cada sección del gráfico pertenece a un tema que existe', async () => {
    const { TEMAS, SECCIONES_POR_TEMA, SECCIONES } = await cargar();
    const temas = new Set(TEMAS.map((t) => t.value));
    const secciones = new Set(SECCIONES.map((s) => s.value));
    for (const [tema, lista] of Object.entries(SECCIONES_POR_TEMA)) {
        assert.ok(temas.has(tema), `tema ${tema}`);
        for (const s of lista) assert.ok(secciones.has(s), `sección ${s}`);
    }
});

const EXEC = {
    series: {
        colocacionPorAnio: [
            { anio: 2025, creditos: 4, total: 4000 },
            { anio: 2026, creditos: 2, total: 3000 },
        ],
        interesesPorAnio: [
            { anio: 2025, estado: 'Pago', intereses: 300 },
            { anio: 2026, estado: 'Pago', intereses: 100 },
            { anio: 2026, estado: 'Abono', intereses: 50 },
            { anio: 2026, estado: 'Pendiente', intereses: 200 },
            { anio: 2026, estado: 'Descartado', intereses: 999 },
        ],
    },
};

test('actividadCredito: suma solo los años marcados y separa cobrado de agendado', async () => {
    const { actividadCredito } = await cargar();
    const a = actividadCredito(EXEC, [2026]);
    assert.equal(a.creditos, 2);
    assert.equal(a.prestado, 3000);
    assert.equal(a.interesesCobrados, 150);
    assert.equal(a.interesesAgendados, 200);
    assert.deepEqual(a.porAnio.map((f) => f.anio), [2026]);
});

test('actividadCredito: sin años marcados cuenta todos, y sin datos no falla', async () => {
    const { actividadCredito } = await cargar();
    const a = actividadCredito(EXEC, []);
    assert.equal(a.creditos, 6);
    assert.equal(a.prestado, 7000);
    assert.equal(a.interesesCobrados, 450);
    assert.deepEqual(a.porAnio.map((f) => f.anio), [2025, 2026]);
    const vacio = actividadCredito(null, [2026]);
    assert.equal(vacio.creditos, 0);
    assert.deepEqual(vacio.porAnio, []);
});
