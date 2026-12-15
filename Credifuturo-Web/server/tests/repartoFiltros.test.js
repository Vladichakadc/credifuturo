/**
 * Pruebas de los filtros y de las tarjetas interactivas del Reparto de Utilidades
 * (client/src/utils/repartoFiltros.js y client/src/utils/repartoTarjetas.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Pedido de Vladi (15 dic 2026): filtros de selección múltiple y tarjetas interactivas. Lo que se fija aquí:
 *   · dentro de un filtro las opciones se suman y entre filtros se cruzan; un filtro vacío no filtra;
 *   · los cuartos se cuentan sobre TODOS los socios, no sobre los filtrados;
 *   · filtrar no cambia la parte de nadie (las partes se calculan antes, sobre todos);
 *   · el desglose de la ganancia cuadra con el reparto, con y sin filtros.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const imp = (f) => import(pathToFileURL(path.join(UTILS, f)).href);

const SOCIOS = [
    // id, nombre, capital ponderado, capital base, peso, retiro, ingreso
    { id: 1, fullName: 'Ana', cedula: '111', capitalPonderado: 10_000_000, capitalBase: 10_000_000, pesoEfectivo: 1, fechaIngreso: '2020-02-01' },
    { id: 2, fullName: 'Beto', cedula: '222', capitalPonderado: 6_000_000, capitalBase: 9_000_000, pesoEfectivo: 0.66, fechaIngreso: '2022-05-10', huboRetiro: true, distribucionNoContada: 50_000 },
    { id: 3, fullName: 'Carla', cedula: '333', capitalPonderado: 1_500_000, capitalBase: 5_000_000, pesoEfectivo: 0.3, fechaIngreso: '2026-03-01' },
    { id: 4, fullName: 'Dario', cedula: '444', capitalPonderado: 200_000, capitalBase: 2_000_000, pesoEfectivo: 0.1, fechaIngreso: '2026-11-01' },
    { id: 5, fullName: 'Eva', cedula: '555', capitalPonderado: 0, capitalBase: 0, pesoEfectivo: 0, fechaIngreso: '2026-12-10' },
];

async function armar({ retencion = null, descuentos = {} } = {}) {
    const { construirReparto } = await imp('reparto.js');
    return construirReparto(SOCIOS, { monto: 1_770_000, retencion, descuentos });
}

test('un filtro vacío no filtra y conserva el orden', async () => {
    const { filtrarFilas, FILTROS_VACIOS } = await imp('repartoFiltros.js');
    const r = await armar();
    assert.deepEqual(filtrarFilas(r.filas, FILTROS_VACIOS).map((f) => f.id), r.filas.map((f) => f.id));
});

test('dentro de un filtro se suman las opciones; entre filtros se cruzan', async () => {
    const { filtrarFilas } = await imp('repartoFiltros.js');
    const r = await armar();
    const ids = (f) => filtrarFilas(r.filas, f, { anio: 2026 }).map((x) => x.id).sort();
    assert.deepEqual(ids({ socios: [1, 3] }), [1, 3]);
    assert.deepEqual(ids({ tiempos: ['todo', 'tarde'] }), [1, 4, 5]);
    assert.deepEqual(ids({ tiempos: ['todo', 'tarde'], ingresos: ['nuevo'] }), [4, 5]);
    assert.deepEqual(ids({ situaciones: ['retiro'] }), [2]);
    assert.deepEqual(ids({ situaciones: ['sinBase'] }), [5]);
});

test('los cuartos se cuentan sobre todos los socios, no sobre los filtrados', async () => {
    const { filtrarFilas, cuartosDe } = await imp('repartoFiltros.js');
    const r = await armar();
    const c = cuartosDe(r.filas);
    assert.equal(c.get(1), 1);
    assert.equal(c.get(5), 4);
    // Ana sigue en el primer cuarto aunque el filtro de socios deje solo a ella y a Eva.
    const ids = filtrarFilas(r.filas, { socios: [1, 5], cuartos: [1] }).map((f) => f.id);
    assert.deepEqual(ids, [1]);
});

test('filtrar no cambia la parte de nadie', async () => {
    const { filtrarFilas } = await imp('repartoFiltros.js');
    const r = await armar({ retencion: { tipo: 'porcentaje', valor: 10 } });
    const antes = new Map(r.filas.map((f) => [f.id, f.utilidad]));
    for (const f of filtrarFilas(r.filas, { tiempos: ['menor', 'tarde'] })) assert.equal(f.utilidad, antes.get(f.id));
});

test('las opciones traen el conteo de socios y los socios en orden alfabético', async () => {
    const { opcionesFiltros } = await imp('repartoFiltros.js');
    const r = await armar();
    const o = opcionesFiltros(r.filas, { anio: 2026 });
    assert.deepEqual(o.socios.map((s) => s.label), ['Ana', 'Beto', 'Carla', 'Dario', 'Eva']);
    assert.equal(o.socios[0].hint, 'C.C. 111');
    assert.equal(o.ingresos.find((i) => i.value === 'nuevo').hint, '3 socios');
    assert.equal(o.tiempos.find((t) => t.value === 'todo').hint, '1 socio');
});

test('contarFiltrosReparto cuenta los filtros puestos, no las opciones marcadas', async () => {
    const { contarFiltrosReparto } = await imp('repartoFiltros.js');
    assert.equal(contarFiltrosReparto({ socios: [1, 2], situaciones: [], tiempos: ['todo'] }), 2);
    assert.equal(contarFiltrosReparto(undefined), 0);
});

test('el destino de la ganancia cuadra con el reparto, sin filtros', async () => {
    const { destinoGanancia } = await imp('repartoTarjetas.js');
    const r = await armar({
        retencion: { tipo: 'porcentaje', valor: 10 },
        descuentos: { 2: { tipo: 'valor', valor: 30_000 } },
    });
    const d = destinoGanancia(r.filas, r, { hayFiltro: false });
    const por = Object.fromEntries(d.tramos.map((t) => [t.clave, t.monto]));
    assert.equal(d.ganancia, r.ganancia);
    assert.equal(por.repartido, r.totalRepartido);
    assert.equal(por.retencion, r.retenido);
    assert.equal(por.propios, r.totalDescuentosIndividuales);
    assert.equal(d.tramos.reduce((s, t) => s + t.monto, 0), r.ganancia);
});

test('con filtros, el destino es el de los socios que se ven y suma su parte', async () => {
    const { destinoGanancia } = await imp('repartoTarjetas.js');
    const r = await armar({ retencion: { tipo: 'porcentaje', valor: 10 } });
    const filas = r.filas.filter((f) => f.id === 1 || f.id === 2);
    const d = destinoGanancia(filas, r, { hayFiltro: true });
    const esperado = Math.round((filas[0].participacion + filas[1].participacion) * r.ganancia);
    assert.equal(d.ganancia, esperado);
    assert.equal(d.tramos.reduce((s, t) => s + t.monto, 0), esperado);
    assert.equal(d.tramos[0].monto, filas[0].utilidad + filas[1].utilidad);
});

test('por tiempo del ahorro: los grupos suman lo repartido y el rendimiento es sobre el capital ahorrado', async () => {
    const { porTiempo } = await imp('repartoTarjetas.js');
    const r = await armar();
    const g = porTiempo(r.filas);
    assert.equal(g.reduce((s, x) => s + x.recibe, 0), r.totalRepartido);
    assert.equal(g.reduce((s, x) => s + x.socios, 0), r.filas.length);
    const todo = g.find((x) => x.value === 'todo');
    assert.equal(todo.rinde, r.filas.find((f) => f.id === 1).utilidad / 10_000_000);
});

test('situaciones, por millón y frente al fondo', async () => {
    const { porSituacion, porMillon, frenteAlFondo } = await imp('repartoTarjetas.js');
    const { indicadoresCabecera } = await imp('repartoIndicadores.js');
    const r = await armar({ descuentos: { 3: { tipo: 'porcentaje', valor: 100 } } });
    const s = Object.fromEntries(porSituacion(r.filas).map((x) => [x.value, x.socios]));
    assert.equal(s.cero, 1);
    assert.equal(s.descuento, 1);
    assert.equal(s.retiro, 1);
    assert.equal(porMillon(0.1), 100_000);
    assert.equal(porMillon(null), null);
    const cab = indicadoresCabecera(r);
    const fr = frenteAlFondo(r.filas, cab.rentabilidadSocios);
    // Carla queda en cero (abajo); los que no tienen descuento rinden por encima del promedio que ella baja.
    assert.equal(fr.abajo, 1);
    assert.equal(fr.arriba + fr.igual + fr.abajo, 4);
});
