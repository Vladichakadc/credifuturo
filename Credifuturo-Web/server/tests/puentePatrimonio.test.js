const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const cargar = (rel) => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', rel)).href);

test('el puente arranca en hace 12 meses, suma los trimestres y termina en el patrimonio de hoy', async () => {
    const { patrimonioMensual } = await cargar('savingsSeries.js');
    const { puentePatrimonio } = await cargar('puentePatrimonio.js');
    const porMes = [{ mes: '2025-12', total: 1000 }, { mes: '2026-01', total: 500 }, { mes: '2026-03', total: 300 }, { mes: '2026-06', total: -200 }, { mes: '2026-12', total: 900 }, { mes: '2027-01', total: 50 }];
    const puntos = patrimonioMensual(porMes, 2027, 1);
    const p = puentePatrimonio(puntos);
    assert.deepEqual(p.barras.map((b) => [b.etiqueta, b.delta]), [['Ene 26', 1500], ['Feb–Abr 26', 300], ['May–Jul 26', -200], ['Ago–Oct 26', 0], ['Nov–Ene 27', 950], ['Hoy', 2550]]);
    assert.equal(p.barras[0].delta + p.barras.slice(1, -1).reduce((t, b) => t + b.delta, 0), puntos.at(-1).acumCausado);
    assert.equal(p.cambio, 1050);
    assert.equal(p.mejor.etiqueta, 'Nov–Ene 27');
    const baja = p.barras[2];
    assert.ok(baja.negativo && baja.base === 1600 && baja.valor === 200);
});

test('con poca historia no inventa un recorrido', async () => {
    const { puentePatrimonio } = await cargar('puentePatrimonio.js');
    assert.equal(puentePatrimonio([]), null);
    assert.equal(puentePatrimonio([{ label: 'Ene 27', acumCausado: 5 }]), null);
});
