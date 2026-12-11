/**
 * Pruebas de las cifras de la cabecera del Reparto de Utilidades
 * (client/src/utils/repartoIndicadores.js) y del formato de pesos de las
 * etiquetas de los gráficos (fmtCorto en client/src/utils/savingsSeries.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: el promedio por socio de la cabecera es el MISMO que la línea del
 * promedio de GraficoReparto (lo repartido entre quienes reciben algo), también
 * con retención y descuentos. Antes la cabecera dividía la ganancia bruta.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const cargar = (f) => import(pathToFileURL(path.join(UTILS, f)).href);

const socio = (id, capitalPonderado, capitalBase = capitalPonderado) => ({
    id, fullName: `Socio ${id}`, capitalPonderado, capitalBase,
    capitalApertura: 0, capitalCierre: capitalBase,
});
const SOCIOS = [socio(1, 6_000_000), socio(2, 3_000_000, 4_000_000), socio(3, 1_000_000, 2_000_000), socio(4, 0, 0)];

// La línea de promedio de GraficoReparto, copiada tal cual como referencia.
const promedioDelGrafico = (reparto) => {
    const datos = reparto.filas.filter(f => f.utilidad > 0);
    return datos.length ? reparto.totalRepartido / datos.length : 0;
};

test('sin retención: promedio = ganancia ÷ socios que reciben, y coincide con el gráfico', async () => {
    const { construirReparto } = await cargar('reparto.js');
    const { indicadoresCabecera } = await cargar('repartoIndicadores.js');
    const r = construirReparto(SOCIOS, { monto: 1_000_000 });
    const c = indicadoresCabecera(r);
    assert.equal(c.receptores, 3);           // el socio sin capital no recibe
    assert.equal(c.repartido, 1_000_000);
    assert.equal(c.retenido, 0);
    assert.equal(c.promedio, promedioDelGrafico(r));
    assert.equal(c.rentabilidad, 1_000_000 / 10_000_000);
    assert.equal(c.rentabilidadSocios, c.rentabilidad);
});

test('con retención general: el promedio sale de lo repartido, no de la ganancia bruta', async () => {
    const { construirReparto } = await cargar('reparto.js');
    const { indicadoresCabecera } = await cargar('repartoIndicadores.js');
    const r = construirReparto(SOCIOS, { monto: 1_000_000, retencion: { tipo: 'porcentaje', valor: 20, alcance: 'general' } });
    const c = indicadoresCabecera(r);
    assert.equal(c.ganancia, 1_000_000);
    assert.equal(c.retenido, 200_000);
    assert.equal(c.repartido, 800_000);
    assert.equal(c.promedio, promedioDelGrafico(r));
    assert.notEqual(c.promedio, 1_000_000 / 3); // la cuenta vieja
    assert.equal(c.rentabilidadSocios, 800_000 / 10_000_000);
    assert.equal(c.ganancia, c.repartido + c.retenido); // nada se pierde
});

test('un descuento que deja a un socio en cero: no cuenta como receptor y se informa aparte', async () => {
    const { construirReparto } = await cargar('reparto.js');
    const { indicadoresCabecera } = await cargar('repartoIndicadores.js');
    const r = construirReparto(SOCIOS, { monto: 1_000_000, descuentos: { 3: { tipo: 'porcentaje', valor: 100, motivo: 'x' } } });
    const c = indicadoresCabecera(r);
    assert.equal(c.receptores, 2);
    assert.equal(c.sinParte, 1);
    assert.equal(c.promedio, promedioDelGrafico(r));
    assert.equal(c.ganancia, c.repartido + c.retenido);
});

test('sin capital que haya trabajado: rentabilidad null (se pinta «—»), no 0%', async () => {
    const { construirReparto } = await cargar('reparto.js');
    const { indicadoresCabecera, pctCo } = await cargar('repartoIndicadores.js');
    const c = indicadoresCabecera(construirReparto([socio(1, 0, 0)], { monto: 500_000 }));
    assert.equal(c.rentabilidad, null);
    assert.equal(pctCo(c.rentabilidad), '—');
    assert.equal(c.receptores, 0);
    assert.equal(c.promedio, 0);
    assert.equal(indicadoresCabecera(null), null);
});

test('pctCo escribe con coma decimal', async () => {
    const { pctCo } = await cargar('repartoIndicadores.js');
    assert.equal(pctCo(0.016234), '1,62%');
    assert.equal(pctCo(0.1, 1), '10,0%');
});

test('fmtCorto: las etiquetas de los gráficos van en pesos completos', async () => {
    // Antes era un formato corto («$1,0M», «$250k»); desde dic. 2026 el gráfico muestra la
    // cifra completa, igual que el resto de la app.
    const { fmtCorto } = await cargar('savingsSeries.js');
    assert.equal(fmtCorto(999_600), '$999.600');
    assert.equal(fmtCorto(999_499), '$999.499');
    assert.equal(fmtCorto(12_345_678), '$12.345.678');
    assert.equal(fmtCorto(999.6), '$1.000');
    assert.equal(fmtCorto(12.4), '$12');
    assert.equal(fmtCorto(-250_000), '-$250.000');
    assert.equal(fmtCorto(-0.2), '$0');        // sin «-$0»
    assert.equal(fmtCorto(0), '$0');
    assert.equal(fmtCorto(null), '$0');
});
