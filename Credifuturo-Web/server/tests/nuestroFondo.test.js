/**
 * Pruebas de los indicadores de «Nuestro Fondo» (client/src/utils/nuestroFondo.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: cada indicador nuevo sale de cifras que dashboard-stats ya manda, un cociente sin denominador no
 * afirma nada (null → «—», nunca 0 %), y el semáforo del ahorro del mes no se prende antes del día límite de pago.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'nuestroFondo.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const STATS = {
    totalAhorradoGeneral: 50_000_000,
    saldoEnBanco: 12_000_000,
    rentabilidadCajaNU: 800_000,
    carteraActiva: 30_000_000,
    carteraDia: 27_000_000,
    totalIntereses: 6_000_000,
    totalInteresesPagados: 4_500_000,
    proximosVencimientos30d: { count: 14, monto: 3_200_000, socios: 9 },
    sociosAlDiaMes: { count: 18, total: 20 },
};

test('pct: sin denominador no hay porcentaje', async () => {
    const { pct } = await cargar();
    assert.equal(pct(25, 100), 25);
    assert.equal(pct(5, 0), null);
    assert.equal(pct(5, null), null);
    assert.equal(pct(5, -3), null);
});

test('textoPct: coma decimal y «—» sin dato', async () => {
    const { textoPct } = await cargar();
    assert.equal(textoPct(12.345), '12,3 %');
    assert.equal(textoPct(90, 0), '90 %');
    assert.equal(textoPct(null), '—');
    assert.equal(textoPct(NaN), '—');
});

test('indicadoresFondo: liquidez, cartera, socios y rentabilidad con las cifras de dashboard-stats', async () => {
    const { indicadoresFondo } = await cargar();
    const ind = indicadoresFondo(STATS, { gananciaAnio: 5_000_000 });

    assert.equal(ind.disponibleTotal, 12_800_000); // caja + NU
    assert.deepEqual(ind.entradas30d, { monto: 3_200_000, cuotas: 14, socios: 9 });

    assert.equal(ind.carteraActiva, 30_000_000);
    assert.equal(ind.carteraDia, 27_000_000);
    assert.equal(ind.carteraDiaPct, 90);

    assert.deepEqual(ind.sociosAlDia, { count: 18, total: 20, pct: 90 });

    assert.equal(ind.interesesPendientes, 1_500_000);
    assert.equal(ind.avanceInteresesPct, 75);
    assert.equal(ind.rentabilidadPatrimonioPct, 10); // 5 M ÷ 50 M
});

test('indicadoresFondo: sin ganancia del año (executive-stats cargando) la rentabilidad es null, no 0 %', async () => {
    const { indicadoresFondo } = await cargar();
    assert.equal(indicadoresFondo(STATS).rentabilidadPatrimonioPct, null);
    assert.equal(indicadoresFondo(STATS, { gananciaAnio: null }).rentabilidadPatrimonioPct, null);
    // Una ganancia de 0 sí es un dato: 0 %.
    assert.equal(indicadoresFondo(STATS, { gananciaAnio: 0 }).rentabilidadPatrimonioPct, 0);
});

test('indicadoresFondo: sin stats no revienta y no inventa porcentajes', async () => {
    const { indicadoresFondo } = await cargar();
    const ind = indicadoresFondo(null, { gananciaAnio: 100 });
    assert.equal(ind.disponibleTotal, 0);
    assert.equal(ind.carteraDiaPct, null);
    assert.equal(ind.sociosAlDia.pct, null);
    assert.equal(ind.avanceInteresesPct, null);
    assert.equal(ind.rentabilidadPatrimonioPct, null);
    assert.equal(ind.interesesPendientes, 0);
});

test('indicadoresFondo: intereses cobrados por encima de los proyectados no dejan pendientes negativos', async () => {
    const { indicadoresFondo } = await cargar();
    const ind = indicadoresFondo({ ...STATS, totalInteresesPagados: 7_000_000 });
    assert.equal(ind.interesesPendientes, 0);
});

test('estadoAhorroMes: sin semáforo hasta el día límite; después 90 % sano, 75 % en observación', async () => {
    const { estadoAhorroMes } = await cargar();
    assert.equal(estadoAhorroMes(20, 5), 'plazo-abierto');
    assert.equal(estadoAhorroMes(20, 10), 'plazo-abierto');
    assert.equal(estadoAhorroMes(95, 13), 'ok');
    assert.equal(estadoAhorroMes(90, 13), 'ok');
    assert.equal(estadoAhorroMes(80, 13), 'atencion');
    assert.equal(estadoAhorroMes(60, 13), 'alerta');
    assert.equal(estadoAhorroMes(null, 13), 'sin-dato');
});

test('TEMAS_FONDO: los cinco temas en el orden de un informe de fondo, con ancla única', async () => {
    const { TEMAS_FONDO } = await cargar();
    assert.deepEqual(TEMAS_FONDO.map((t) => t.titulo), [
        'Socios y ahorro', 'Liquidez', 'Cartera de créditos', 'Calidad de la cartera', 'Rentabilidad',
    ]);
    assert.equal(new Set(TEMAS_FONDO.map((t) => t.id)).size, TEMAS_FONDO.length);
    for (const t of TEMAS_FONDO) assert.match(t.id, /^tema-/);
});

test('motivoEstado: una línea en amarillo y rojo, nada en verde, sin dato o con plazo abierto', async () => {
    const { motivoEstado } = await cargar();
    assert.equal(motivoEstado('rentabilidad', 'atencion'), 'Va por debajo del año pasado');
    assert.match(motivoEstado('moraCartera', 'alerta'), /5 %/);
    assert.match(motivoEstado('carteraDia', 'atencion'), /95 %/);
    assert.equal(motivoEstado('ahorroMes', 'ok'), null);
    assert.equal(motivoEstado('ahorroMes', 'plazo-abierto'), null);
    assert.equal(motivoEstado('diasRetraso', 'alerta'), null);
    assert.equal(motivoEstado('desconocida', 'atencion'), null);
    assert.equal(motivoEstado('diferencial', undefined), null);
});
