/**
 * Pruebas de «Ingresos y salidas» de la ficha del socio (client/src/utils/ingresosSocio.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: la distribución y el aporte anual de un reparto son DOS líneas y se ven por separado (caso de Juan Carlos
 * Tascón); la tabla, el gráfico y las tarjetas salen de las mismas filas; y lo que no tiene fecha se avisa, no se pierde.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'ingresosSocio.js');
const cargar = () => import(pathToFileURL(RUTA).href);

let n = 0;
const fila = (o) => ({ id: ++n, clientId: 1, type: 'Mensual', status: 'Abono', amount: 100000, valorAhorrado: 100000, valorAPenalizar: 0, mesAbonado: 3, anioAbonado: 2026, ...o });
const neto = (v, o) => fila({ amount: v, valorAhorrado: v, ...o });

// Juan Carlos Tascón: utilidad 2026 de $500.000, con $30.000 de penalización descontada y $120.000 de aporte anual.
const tascon = () => [
    neto(200000, { mesAbonado: 1 }),
    neto(200000, { mesAbonado: 2 }),
    neto(300000, { type: 'Aporte Inicial', status: 'Activo', mesAbonado: 12, anioAbonado: 2025 }),
    neto(350000, { status: 'Distribucion Intereses Ahorros Mensuales', mesAbonado: 12, numeroTransaccion: 'REPARTO-2026' }),
    neto(120000, { type: 'Aporte Inicial', status: 'Aporte Anual', mesAbonado: 1, anioAbonado: 2027, numeroTransaccion: 'AJUSTE-2026' }),
    neto(-30000, { status: 'Descuento Total Anual Penalizacion', mesAbonado: null, numeroTransaccion: 'PENALIZACION-2026', diasPenalizacion: 12, valorAPenalizar: 0 }),
];

test('cada fila cae en su concepto: el aporte anual NO es el aporte inicial ni la distribución', async () => {
    const { conceptoDe } = await cargar();
    assert.equal(conceptoDe(neto(1, { status: 'Abono' })), 'mensual');
    assert.equal(conceptoDe(neto(1, { type: 'Aporte Inicial', status: 'Activo' })), 'aporteInicial');
    assert.equal(conceptoDe(neto(1, { type: 'Aporte Inicial', status: 'Aporte Anual' })), 'aporteAnual');
    assert.equal(conceptoDe(neto(1, { type: 'Aporte Inicial', status: '  aporte   ANUAL ' })), 'aporteAnual');
    assert.equal(conceptoDe(neto(1, { status: 'Distribucion Intereses Ahorros Mensuales' })), 'distribucion');
    assert.equal(conceptoDe(neto(-1, { status: 'Devolucion Total Intereses Ahorros Mensuales' })), 'devolucion');
    assert.equal(conceptoDe(neto(-1, { status: 'Devolución Ahorros Anuales' })), 'devolucion');
    assert.equal(conceptoDe(neto(-1, { status: 'Descuento Total Anual Penalizacion' })), 'penalizacion');
    assert.equal(conceptoDe(neto(1, { status: 'Abono Saldo a Favor' })), 'saldoAFavor');
});

test('la tabla de ingresos muestra la distribución y el aporte anual en filas separadas, por año de cuota', async () => {
    const { tablaIngresos } = await cargar();
    const t = tablaIngresos(tascon());
    const por = Object.fromEntries(t.filas.map((f) => [f.id, f]));
    assert.deepEqual(t.columnas, ['2025', '2026', '2027']);
    assert.equal(por.distribucion.total, 350000);
    assert.equal(por.aporteAnual.total, 120000);
    assert.equal(por.aporteAnual.porAnio['2027'], 120000);
    assert.equal(por.mensual.total, 400000);
    assert.equal(por.aporteInicial.porAnio['2025'], 300000);
    assert.equal(por.penalizacion.total, -30000);
    assert.equal(t.entra.total, 400000 + 300000 + 350000 + 120000);
    assert.equal(t.sale.total, -30000);
    assert.equal(t.neto.total, t.entra.total + t.sale.total);
    // La suma de las columnas es el total, en cada fila y en los totales.
    for (const f of [...t.filas, t.entra, t.sale, t.neto]) {
        assert.equal(t.columnas.reduce((s, c) => s + (f.porAnio[c] || 0), 0), f.total);
    }
});

test('el reparto de la utilidad se rearma con sus líneas aunque estén acreditadas a años distintos', async () => {
    const { repartosDelSocio } = await cargar();
    const r = repartosDelSocio(tascon());
    assert.equal(r.length, 1);
    assert.equal(r[0].anio, 2026);
    assert.equal(r[0].distribucion, 350000);
    assert.equal(r[0].aporteAnual, 120000);
    assert.equal(r[0].penalizacion, 30000);
    assert.equal(r[0].utilidad, 500000);
    assert.equal(r[0].conAporteAnual, true);
    assert.equal(r[0].cuadra, true);
    assert.ok(Math.abs(r[0].pctAporte - 0.24) < 1e-9);
});

test('sin marca del ajuste, el aporte anual lo pagó el socio: no es parte de la utilidad', async () => {
    const { repartosDelSocio } = await cargar();
    const r = repartosDelSocio([
        neto(80000, { status: 'Distribucion Intereses Ahorros Mensuales', anioAbonado: 2025 }),
        neto(100000, { type: 'Aporte Inicial', status: 'Aporte Anual', anioAbonado: 2026, numeroTransaccion: '52F88' }),
    ]);
    assert.equal(r.length, 1);
    assert.equal(r[0].anio, 2025);
    assert.equal(r[0].utilidad, 80000);
    assert.equal(r[0].aporteAnual, 0);
});

test('un socio sin reparto no inventa uno', async () => {
    const { repartosDelSocio, resumenIngresos } = await cargar();
    assert.deepEqual(repartosDelSocio([neto(5, {})]), []);
    assert.equal(resumenIngresos([neto(5, {})]).ultimoReparto, null);
});

test('los filtros de concepto y sentido se suman a los de año, mes y estado', async () => {
    const { filtrarIngresos } = await cargar();
    const f = tascon();
    assert.equal(filtrarIngresos(f, { conceptos: ['aporteAnual'] }).length, 1);
    assert.equal(filtrarIngresos(f, { conceptos: ['distribucion', 'aporteAnual'] }).length, 2);
    assert.equal(filtrarIngresos(f, { sentidos: ['sale'] }).length, 1);
    assert.equal(filtrarIngresos(f, { sentidos: ['entra'] }).length, 5);
    assert.equal(filtrarIngresos(f, { anios: ['2027'], conceptos: ['aporteAnual'] }).length, 1);
    assert.equal(filtrarIngresos(f, { anios: ['2026'], conceptos: ['aporteAnual'] }).length, 0);
    assert.equal(filtrarIngresos(f, {}).length, f.length, 'sin filtros no recorta nada');
    assert.equal(filtrarIngresos(f, { conceptos: ['aporteAnual'] }, { omitir: ['conceptos'] }).length, f.length, 'omitir quita el filtro');
});

test('la serie del gráfico: una barra por año, o por mes si hay años marcados, y suma lo mismo que la tabla', async () => {
    const { serieIngresos, tablaIngresos } = await cargar();
    const f = tascon();
    const porAnio = serieIngresos(f, {}, '2026-12-30');
    assert.equal(porAnio.nivel, 'anio');
    assert.deepEqual(porAnio.barras.map((b) => b.clave), ['2025', '2026', '2027']);
    assert.equal(porAnio.barras.reduce((s, b) => s + b.neto, 0), tablaIngresos(f).neto.total);
    const b2026 = porAnio.barras.find((b) => b.anio === 2026);
    assert.equal(b2026.valores.distribucion, 350000);
    assert.equal(b2026.sale, -30000);
    const porMes = serieIngresos(f, { anios: ['2026'] }, '2026-12-30');
    assert.equal(porMes.nivel, 'mes');
    assert.equal(porMes.barras.length, 12);
    // 2027 es futuro: solo sale su mes con dinero (el aporte anual de enero).
    const m27 = serieIngresos(f, { anios: ['2027'] }, '2026-12-30');
    assert.deepEqual(m27.barras.map((b) => b.clave), ['2027-1']);
    // Un mes fuera del filtro de mes se atenúa, no se borra.
    const foco = serieIngresos(f, { anios: ['2026'], meses: ['1'] }, '2026-12-30');
    assert.equal(foco.barras.find((b) => b.mes === 2).enFiltro, false);
    assert.equal(foco.barras.find((b) => b.mes === 1).enFiltro, true);
});

test('lo que no trae período se avisa en su propia columna y sigue sumando', async () => {
    const { tablaIngresos } = await cargar();
    const t = tablaIngresos([neto(10, {}), neto(5, { anioAbonado: null, year: null, monthInt: null, mesAbonado: null })]);
    assert.equal(t.hayIndeterminado, true);
    assert.deepEqual(t.columnas, ['2026', 'sin']);
    assert.equal(t.neto.total, 15);
});

test('el resumen de las tarjetas sale de la misma tabla: ingresos, salidas, neto y la mayor fuente', async () => {
    const { resumenIngresos, tablaIngresos } = await cargar();
    const f = tascon();
    const r = resumenIngresos(f);
    const t = tablaIngresos(f);
    assert.equal(r.ingresos, t.entra.total);
    assert.equal(r.salidas, t.sale.total);
    assert.equal(r.neto, r.ingresos + r.salidas);
    assert.equal(r.mayorFuente.id, 'mensual');
    assert.equal(r.ultimoReparto.anio, 2026);
    assert.equal(r.penalizacion.dias, 12);
});
