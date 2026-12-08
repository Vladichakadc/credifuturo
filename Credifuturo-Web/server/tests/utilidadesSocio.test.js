/**
 * Paridad entre las dos implementaciones del reparto completo:
 *   · client/src/utils/reparto.js  → construirReparto (la pantalla del gerente y la Junta)
 *   · server/services/reparto.js   → construirReparto (la ruta de «tu parte», que solo devuelve la fila del socio)
 *
 * La ruta del socio calcula en el servidor para no mandarle las cifras de los demás, y por eso la aritmética existe dos
 * veces. Esta prueba es lo que impide que diverjan: sobre datos aleatorios, con factor de permanencia, retención general
 * y por socio, y descuentos, las dos tienen que dar los MISMOS pesos para cada socio y las mismas sumas.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const servidor = require('../services/reparto');

const cliente = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'reparto.js')).href);

// Generador determinista (mulberry32): una falla se puede reproducir con la misma semilla.
const semilla = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function sociosAleatorios(rnd, n) {
    return Array.from({ length: n }, (_, i) => {
        const capitalPonderado = Math.round(rnd() * 20_000_000);
        return { id: i + 1, fullName: `Socio ${i}`, capitalPonderado, capitalBase: capitalPonderado + Math.round(rnd() * 3_000_000), aperturaPermanente: rnd() < 0.5 ? Math.round(rnd() * 5_000_000) : 0 };
    });
}

test('el reparto del servidor coincide con el del cliente sobre datos aleatorios', async () => {
    const { construirReparto: delCliente } = await cliente();
    const rnd = semilla(20261208);
    const retenciones = [null, { tipo: 'porcentaje', valor: 10, alcance: 'general' }, { tipo: 'valor', valor: 500000, alcance: 'general' },
        { tipo: 'porcentaje', valor: 8, alcance: 'porSocio' }, { tipo: 'valor', valor: 50000, alcance: 'porSocio' }];
    for (let caso = 0; caso < 200; caso++) {
        const socios = sociosAleatorios(rnd, 2 + Math.floor(rnd() * 25));
        const opciones = {
            factorPermanencia: [1, 1.1, 1.5][caso % 3],
            monto: Math.round(rnd() * 30_000_000),
            retencion: retenciones[caso % retenciones.length],
            descuentos: rnd() < 0.5 ? { [socios[0].id]: { tipo: rnd() < 0.5 ? 'porcentaje' : 'valor', valor: rnd() < 0.5 ? 25 : 200000, motivo: 'prueba' } } : {},
        };
        const a = delCliente(socios, opciones);
        const b = servidor.construirReparto(socios, opciones);
        const clave = (r) => r.filas.map((f) => [f.id, f.utilidadBruta, f.aporteGeneral, f.descuentoIndividual, f.descuento, f.utilidad]).sort((x, y) => x[0] - y[0]);
        assert.deepEqual(clave(b), clave(a), `caso ${caso}: las filas difieren`);
        assert.equal(b.totalRepartido, a.totalRepartido, `caso ${caso}: total repartido`);
        assert.equal(b.retenido, a.retenido, `caso ${caso}: retenido`);
        assert.equal(b.cuadra, a.cuadra, `caso ${caso}: cuadra`);
        assert.ok(b.cuadra, `caso ${caso}: la identidad ganancia = repartido + retenido + descuentos debe cumplirse`);
    }
});

test('sin monto no se reparte nada y nadie queda con una parte inventada', () => {
    const r = servidor.construirReparto([{ id: 1, capitalPonderado: 1000, aperturaPermanente: 0 }, { id: 2, capitalPonderado: 3000, aperturaPermanente: 0 }], { monto: 0 });
    assert.equal(r.totalRepartido, 0);
    assert.ok(r.filas.every((f) => f.utilidad === 0));
});
