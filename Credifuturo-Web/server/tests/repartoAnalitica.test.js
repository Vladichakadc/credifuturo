/**
 * Pruebas de la lectura del reparto de la vista de administración
 * (client/src/utils/repartoAnalitica.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: el puente de la ganancia cuadra peso a peso con el reparto (con todo el fondo y con un grupo de socios),
 * y los indicadores siguen las filas que se les pasan, que es como siguen la búsqueda de la pantalla.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const cargar = (f) => import(pathToFileURL(path.join(UTILS, f)).href);

const porMes = (apertura, enero = 0, julio = 0) => {
    const filas = Array.from({ length: 13 }, (_, mes) => ({ mes, peso: 1, ahorro: 0, fondo: 0, ponderado: 0, n: 0 }));
    if (apertura) Object.assign(filas[0], { ahorro: apertura, ponderado: apertura, n: 1 });
    if (enero) Object.assign(filas[1], { ahorro: enero, ponderado: enero, n: 1 });
    if (julio) Object.assign(filas[7], { ahorro: julio, ponderado: julio / 2, n: 1 });
    return filas;
};

const socio = (id, { apertura = 0, enero = 0, julio = 0, retiro = false, permanente = apertura } = {}) => ({
    id,
    fullName: `Socio ${id}`,
    capitalApertura: apertura,
    aperturaPermanente: permanente,
    capitalBase: apertura + enero + julio,
    capitalPonderado: apertura + enero + julio / 2,
    huboRetiro: retiro,
    porMes: porMes(apertura, enero, julio),
});

async function armar(opciones = {}) {
    const { construirReparto } = await cargar('reparto.js');
    const socios = [
        socio(1, { apertura: 1_000_000, enero: 500_000 }),
        socio(2, { enero: 800_000 }),
        socio(3, { julio: 600_000, retiro: true }),
        socio(4, { apertura: 400_000, permanente: 100_000, retiro: true }),
    ];
    return construirReparto(socios, { monto: 1_000_000, ...opciones });
}

test('el puente cuadra con todo el fondo, con retención, aporte y descuento propio', async () => {
    const { puenteGanancia } = await cargar('repartoAnalitica.js');
    const reparto = await armar({
        retencion: { tipo: 'porcentaje', valor: 10, destino: 'Calamidad' },
        descuentos: { 2: { tipo: 'pesos', valor: 50_000 } },
    });
    const p = puenteGanancia(reparto.filas, reparto, { destino: 'Calamidad' });
    assert.equal(p.ganancia, reparto.ganancia);
    assert.equal(p.repartido, reparto.totalRepartido);
    assert.equal(p.seQueda, reparto.totalRetenido);
    assert.deepEqual(p.pasos.map(x => x.clave), ['ganancia', 'retencion', 'propios', 'repartido']);
    assert.equal(p.pasos[1].etiqueta, 'Retención · Calamidad');
    // El último escalón que resta deja la cascada exactamente en lo repartido.
    assert.equal(p.pasos[p.pasos.length - 2].acum, p.repartido);
});

test('el puente de un grupo usa su porción de la retención general y cuadra consigo mismo', async () => {
    const { puenteGanancia } = await cargar('repartoAnalitica.js');
    const reparto = await armar({ retencion: { tipo: 'porcentaje', valor: 20, destino: '' } });
    const grupo = reparto.filas.slice(0, 2);
    const p = puenteGanancia(grupo, reparto);
    const repartido = grupo.reduce((s, f) => s + f.utilidad, 0);
    assert.equal(p.repartido, repartido);
    assert.equal(p.ganancia, repartido + p.pasos.find(x => x.clave === 'retencion').valor);
    // Sin nada que se quede, el puente es solo ganancia y reparto.
    const limpio = await armar();
    assert.deepEqual(puenteGanancia(limpio.filas, limpio).pasos.map(x => x.clave), ['ganancia', 'repartido']);
});

test('concentración: partes iguales dan tantos socios efectivos como receptores, y el 20 % se lleva el 20 %', async () => {
    const { concentracion } = await cargar('repartoAnalitica.js');
    const iguales = Array.from({ length: 10 }, (_, i) => ({ id: i, fullName: `S${i}`, utilidad: 100 }));
    const c = concentracion(iguales);
    assert.equal(c.receptores, 10);
    assert.ok(Math.abs(c.efectivos - 10) < 1e-9);
    assert.equal(c.nivel, 'diversificado');
    assert.equal(c.top.cuantos, 2);
    assert.ok(Math.abs(c.top.parte - 0.2) < 1e-9);
    // Con 25 socios, el 20 % son los cinco primeros.
    assert.equal(concentracion(Array.from({ length: 25 }, (_, i) => ({ id: i, utilidad: 10 }))).top.cuantos, 5);

    const uno = concentracion([{ id: 1, utilidad: 900 }, { id: 2, utilidad: 100 }, { id: 3, utilidad: 0 }]);
    assert.equal(uno.receptores, 2);
    assert.equal(uno.nivel, 'concentrado');
    assert.equal(uno.top.socios[0].id, 1);
    assert.equal(concentracion([{ utilidad: 0 }]), null);
});

test('rentabilidades: mediana, puntas y quienes quedan bajo la mitad', async () => {
    const { rentabilidades, mediana } = await cargar('repartoAnalitica.js');
    assert.equal(mediana([3, 1, 2]), 2);
    assert.equal(mediana([4, 1, 2, 3]), 2.5);
    assert.equal(mediana([]), null);
    const r = rentabilidades([
        { id: 1, fullName: 'A', capitalBase: 1000, utilidad: 100 },
        { id: 2, fullName: 'B', capitalBase: 1000, utilidad: 80 },
        { id: 3, fullName: 'C', capitalBase: 1000, utilidad: 20 },
        { id: 4, fullName: 'D', capitalBase: 0, utilidad: 50 },
    ]);
    assert.equal(r.socios, 3);
    assert.equal(r.mediana, 0.08);
    assert.equal(r.minima.nombre, 'C');
    assert.equal(r.maxima.nombre, 'A');
    assert.equal(r.bajoMitad, 1);
});

test('aprovechamiento y permanencia salen de las filas que se pasan', async () => {
    const { aprovechamiento, permanencia } = await cargar('repartoAnalitica.js');
    const reparto = await armar();
    const a = aprovechamiento(reparto.filas);
    assert.equal(a.capital, reparto.totalCapitalBase);
    assert.equal(a.ponderado, reparto.totalCapitalPonderado);
    assert.ok(Math.abs(a.tasa - reparto.totalCapitalPonderado / reparto.totalCapitalBase) < 1e-12);
    assert.ok(Math.abs(a.parteApertura - 1_400_000 / reparto.totalCapitalPonderado) < 1e-12);

    const p = permanencia(reparto.filas);
    assert.equal(p.apertura, 1_400_000);
    assert.equal(p.permanente, 1_100_000);
    assert.equal(p.conRetiro, 2);
    assert.equal(p.socios, 4);
    assert.equal(permanencia([]).tasa, null);
});

test('capital por mes: suma los socios y corta en el mes del corte', async () => {
    const { capitalPorMes } = await cargar('repartoAnalitica.js');
    const reparto = await armar();
    const todo = capitalPorMes(reparto.filas);
    assert.equal(todo.serie[0].nombre, 'Anterior');
    assert.equal(todo.serie.find(m => m.mes === 1).entro, 1_300_000);
    assert.equal(todo.serie.find(m => m.mes === 7).cuenta, 300_000);
    assert.equal(todo.totalCuenta, reparto.totalCapitalPonderado);
    const junio = capitalPorMes(reparto.filas, { mesCorte: 6 });
    assert.ok(!junio.serie.some(m => m.mes > 6));
});

test('tramos: cuentan a todos los que reciben, y los que quedan en cero aparte', async () => {
    const { tramos } = await cargar('repartoAnalitica.js');
    const filas = [
        { base: 1, utilidad: 50_000 }, { base: 1, utilidad: 120_000 }, { base: 1, utilidad: 380_000 },
        { base: 1, utilidad: 400_000 }, { base: 1, utilidad: 0 },
    ];
    const t = tramos(filas);
    assert.equal(t[0].ceros, true);
    assert.equal(t[0].socios, 1);
    assert.equal(t.reduce((s, x) => s + x.socios, 0), 5);
    assert.equal(t.reduce((s, x) => s + x.suma, 0), 950_000);
    assert.deepEqual(tramos([]), []);
});
