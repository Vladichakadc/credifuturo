/**
 * Pruebas de las cuentas de Gestión de Ahorros y Resumen Total Socio (client/src/utils/gestionAhorros.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: las tarjetas y los gráficos salen de las mismas filas filtradas; el período es el de la cuota; el neto
 * nunca cae al bruto; el crecimiento compara el mismo tramo; un filtro vacío no vacía la pantalla.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'gestionAhorros.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const fila = (o) => ({ clientId: 1, amount: 100000, valorAhorrado: 100000, valorAPenalizar: 0, status: 'Abono', type: 'Mensual', ...o });

test('netoDeAhorro: un neto de 0 no cae al bruto; sin neto se calcula monto − penalización', async () => {
    const { netoDeAhorro } = await cargar();
    assert.equal(netoDeAhorro(fila({ valorAhorrado: 0, valorAPenalizar: 100000 })), 0);
    assert.equal(netoDeAhorro(fila({ valorAhorrado: null, valorAPenalizar: 1500 })), 98500);
    assert.equal(netoDeAhorro(fila({ valorAhorrado: '', amount: '50000' })), 50000);
    assert.equal(netoDeAhorro(fila({ valorAhorrado: -300000, amount: -300000 })), -300000);
});

test('periodoDeAhorro: manda la cuota (anioAbonado/mesAbonado), con year/monthInt de respaldo', async () => {
    const { periodoDeAhorro } = await cargar();
    // Pagó en diciembre de 2026 la cuota de enero de 2027.
    assert.deepEqual(periodoDeAhorro({ year: 2026, monthInt: 1, anioAbonado: 2027, mesAbonado: 1 }), { anio: 2027, mes: 1 });
    assert.deepEqual(periodoDeAhorro({ year: 2024, monthInt: 5 }), { anio: 2024, mes: 5 });
    assert.deepEqual(periodoDeAhorro({ year: 2024 }), { anio: 2024, mes: null });
});

test('filtrarAhorros: selección múltiple (unión dentro de un filtro, intersección entre filtros) y vacío = todo', async () => {
    const { filtrarAhorros } = await cargar();
    const filas = [
        fila({ id: 1, clientId: 1, anioAbonado: 2025, mesAbonado: 1 }),
        fila({ id: 2, clientId: 2, anioAbonado: 2025, mesAbonado: 2, status: 'Abono Saldo a Favor' }),
        fila({ id: 3, clientId: 1, anioAbonado: 2026, mesAbonado: 1, type: 'Aporte Inicial' }),
        fila({ id: 4, clientId: 3, anioAbonado: 2026, mesAbonado: 3 }),
    ];
    const ids = (r) => r.map((f) => f.id);
    assert.deepEqual(ids(filtrarAhorros(filas, {})), [1, 2, 3, 4]);
    assert.deepEqual(ids(filtrarAhorros(filas, { anios: ['2025', '2026'], meses: [1] })), [1, 3]);
    assert.deepEqual(ids(filtrarAhorros(filas, { socios: [1, 3] })), [1, 3, 4]);
    assert.deepEqual(ids(filtrarAhorros(filas, { estados: ['Abono'], tipos: ['Mensual'] })), [1, 4]);
    assert.deepEqual(ids(filtrarAhorros(filas, { meses: [1] }, { omitir: ['meses'] })), [1, 2, 3, 4]);
    const nombreDe = (s) => (s.clientId === 2 ? 'María Peña' : 'Otro');
    assert.deepEqual(ids(filtrarAhorros(filas, { busqueda: 'pena' }, { nombreDe })), [2]);
});

test('resumenAhorros: neto, devoluciones aparte, penalidades y promedios', async () => {
    const { resumenAhorros } = await cargar();
    const r = resumenAhorros([
        fila({ clientId: 1, anioAbonado: 2026, mesAbonado: 1, amount: 100000, valorAPenalizar: 1500, valorAhorrado: 98500, diasPenalizacion: 3 }),
        fila({ clientId: 1, anioAbonado: 2026, mesAbonado: 2 }),
        fila({ clientId: 2, anioAbonado: 2026, mesAbonado: 2, amount: 300000, valorAhorrado: 300000 }),
        fila({ clientId: 2, type: 'Aporte Inicial', amount: 500000, valorAhorrado: 500000, anioAbonado: 2026 }),
        fila({ clientId: 1, amount: -50000, valorAhorrado: -50000, status: 'Devolución Ahorros Anuales', anioAbonado: 2026, mesAbonado: 12 }),
    ]);
    assert.equal(r.neto, 98500 + 100000 + 300000 + 500000 - 50000);
    assert.equal(r.devoluciones, 50000);
    assert.equal(r.aportes, 500000);
    assert.equal(r.mensual, 498500);
    assert.equal(r.penalidades, 1500);
    assert.equal(r.diasPenalizacion, 3);
    assert.equal(r.sociosConPenalidad, 1);
    assert.equal(r.socios, 2);
    assert.equal(r.promedioPorSocio, 498500 / 2);
    assert.equal(r.mesesConAhorro, 2); // enero y febrero de 2026
    assert.equal(r.promedioMensual, 498500 / 2);
});

test('crecimientoMismoTramo: compara contra el mismo tramo de cuotas, no contra el año anterior completo', async () => {
    const { crecimientoMismoTramo } = await cargar();
    const filas = [
        fila({ anioAbonado: 2025, mesAbonado: 3, valorAhorrado: 100000 }),
        fila({ anioAbonado: 2025, mesAbonado: 11, valorAhorrado: 900000 }), // fuera del tramo ene–ago
        fila({ anioAbonado: 2026, mesAbonado: 3, valorAhorrado: 150000 }),
        fila({ anioAbonado: 2026, mesAbonado: 3, type: 'Aporte Inicial', valorAhorrado: 999999 }),
    ];
    const c = crecimientoMismoTramo(filas, '2026-08-10');
    assert.equal(c.actual, 150000);
    assert.equal(c.previo, 100000);
    assert.equal(Math.round(c.pct), 50);
    assert.equal(c.tramo, 'enero a agosto');
    // Un año ya cerrado se compara completo.
    assert.equal(crecimientoMismoTramo(filas, '2026-08-10', 2025).hastaMes, 12);
    // Sin base no hay porcentaje.
    assert.equal(crecimientoMismoTramo(filas, '2026-08-10', 2025).pct, null);
    // En enero el año apenas empieza: no se juzga (daba «−100 %» el 1 de enero). Un año cerrado sí se compara.
    const ene = [fila({ anioAbonado: 2026, mesAbonado: 1, valorAhorrado: 300000 }), fila({ anioAbonado: 2025, mesAbonado: 1, valorAhorrado: 200000 })];
    assert.deepEqual([crecimientoMismoTramo(ene, '2027-01-02').pct, crecimientoMismoTramo(ene, '2027-01-02').prematuro], [null, true]);
    assert.equal(crecimientoMismoTramo(ene, '2027-01-02', 2026).pct, 50);
});

test('serieAhorro: sin año, una barra por año; con años, una por mes y el filtro de mes atenúa sin borrar', async () => {
    const { serieAhorro } = await cargar();
    const filas = [
        fila({ anioAbonado: 2025, mesAbonado: 1, valorAhorrado: 100000 }),
        fila({ anioAbonado: 2026, mesAbonado: 1, valorAhorrado: 200000, valorAPenalizar: 1000 }),
        fila({ anioAbonado: 2026, mesAbonado: 2, valorAhorrado: 50000 }),
        fila({ anioAbonado: 2026, mesAbonado: 12, valorAhorrado: 70000 }), // cuota futura ya pagada
    ];
    const porAnio = serieAhorro(filas, { meses: [1] }, '2026-03-15');
    assert.equal(porAnio.nivel, 'anio');
    assert.deepEqual(porAnio.barras.map((b) => [b.anio, b.ahorro]), [[2025, 100000], [2026, 200000]]);

    const porMes = serieAhorro(filas, { anios: ['2026'], meses: [2] }, '2026-03-15');
    assert.equal(porMes.nivel, 'mes');
    // Ene, Feb, Mar (hasta hoy) y Dic porque ya tiene dinero; abril a noviembre aún no llegan.
    assert.deepEqual(porMes.barras.map((b) => b.etiqueta), ['Ene', 'Feb', 'Mar', 'Dic']);
    assert.deepEqual(porMes.barras.map((b) => b.enFiltro), [false, true, false, false]);
    assert.equal(porMes.barras[0].penalidad, 1000);
    const dos = serieAhorro(filas, { anios: [2025, 2026] }, '2026-03-15');
    assert.equal(dos.barras[0].etiqueta, 'Ene 25');
});

test('ahorroPorEstado y topSocios: ordenados y con «Otros» cuando sobran partes', async () => {
    const { ahorroPorEstado, topSocios } = await cargar();
    const filas = ['A', 'B', 'C', 'D'].map((e, i) => fila({ status: e, clientId: i + 1, valorAhorrado: (i + 1) * 1000 }));
    const estados = ahorroPorEstado(filas, 3);
    assert.deepEqual(estados.map((e) => e.estado), ['D', 'C', 'Otros']);
    assert.equal(estados[2].neto, 3000);
    const top = topSocios(filas, { n: 2, nombreDe: (s) => `S${s.clientId}` });
    assert.deepEqual(top.map((t) => [t.nombre, t.neto]), [['S4', 4000], ['S3', 3000]]);
});

test('tendenciaMensualSocio: por mes de la cuota, sin aportes iniciales, devoluciones restan', async () => {
    const { tendenciaMensualSocio } = await cargar();
    const serie = tendenciaMensualSocio([
        fila({ anioAbonado: 2026, mesAbonado: 1, year: 2025, monthInt: 1, valorAhorrado: 100000 }),
        fila({ anioAbonado: 2026, mesAbonado: 1, type: 'Aporte Inicial', valorAhorrado: 500000 }),
        fila({ anioAbonado: 2026, mesAbonado: 1, valorAhorrado: -20000 }),
    ], ['2026', '2025']);
    assert.equal(serie[0].monto, 80000);
    assert.equal(serie[0]['2026'], 80000);
    assert.equal(serie[0]['2025'], 0);
});

test('recargos: lo cobrado en la cuota más lo descontado de las utilidades, y el filtro trae las dos', async () => {
    const { recargosDe, filtrarAhorros } = await import('../../client/src/utils/gestionAhorros.js');
    const filas = [
        { id: 1, amount: 100000, valorAPenalizar: 4000, diasPenalizacion: 3, clientEstatus: 'Activo' },
        { id: 2, amount: -20000, valorAPenalizar: 0, diasPenalizacion: 20, status: 'Descuento Total Anual Penalizacion', clientEstatus: 'Desactivado' },
        { id: 3, amount: 50000, valorAPenalizar: 0, diasPenalizacion: 0, clientEstatus: 'Activo' },
    ];
    const r = recargosDe(filas);
    assert.deepEqual([r.valor, r.dias, r.detalle.length], [24000, 23, 2]);
    const ids = (f) => filtrarAhorros(filas, f).map((x) => x.id);
    assert.deepEqual(ids({ recargo: ['SI'] }), [1, 2]);
    assert.deepEqual(ids({ recargo: ['NO'] }), [3]);
    assert.deepEqual(ids({ estatus: ['Activo'] }), [1, 3]);
    assert.deepEqual(ids({}), [1, 2, 3]);
});
