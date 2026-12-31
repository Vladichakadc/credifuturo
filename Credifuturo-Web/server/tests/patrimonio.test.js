/**
 * Patrimonio de los socios y el reparto del año (client/src/utils/patrimonio.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: repartir sube el patrimonio (eso se ve), pero los rendimientos que dividen la ganancia entre el patrimonio
 * usan la base ANTES del reparto; si no, el resultado del año entra en su propia base y cada «Repartir» lo bajaría.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const cargar = (rel) => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', rel)).href);

test('patrimonioBase: resta lo que el reparto del año metió; sin el dato, es el patrimonio de siempre', async () => {
    const { patrimonioBase, repartoEnPatrimonio, notaRepartoEnPatrimonio } = await cargar('patrimonio.js');
    assert.equal(patrimonioBase({ totalAhorradoGeneral: 10150000, patrimonioSinUtilidades: 10000000 }), 10000000);
    assert.equal(patrimonioBase({ totalAhorradoGeneral: 10150000 }), 10150000, 'servidor viejo: se comporta como antes');
    assert.equal(patrimonioBase({ totalAhorradoGeneral: 5, patrimonioSinUtilidades: 0 }), 0, 'un cero real no cae al total');
    assert.equal(patrimonioBase(null), 0);
    assert.equal(repartoEnPatrimonio({ utilidadesRepartidasEnPatrimonio: 150000 }), 150000);
    assert.equal(notaRepartoEnPatrimonio({}), null, 'sin reparto no hay nota');
    assert.match(notaRepartoEnPatrimonio({ utilidadesRepartidasEnPatrimonio: 150000 }), /\$150\.000.*ya repartidas.*ganancia/);
});

test('repartir no cambia el rendimiento: la ganancia se mide contra el patrimonio antes del reparto', async () => {
    const { indicadoresFondo } = await cargar('nuestroFondo.js');
    const antes = { totalAhorradoGeneral: 10000000, patrimonioSinUtilidades: 10000000, utilidadesRepartidasEnPatrimonio: 0 };
    const despues = { totalAhorradoGeneral: 10150000, patrimonioSinUtilidades: 10000000, utilidadesRepartidasEnPatrimonio: 150000 };
    const a = indicadoresFondo(antes, { gananciaAnio: 500000 });
    const d = indicadoresFondo(despues, { gananciaAnio: 500000 });
    assert.equal(d.rentabilidadPatrimonioPct, a.rentabilidadPatrimonioPct);
    assert.equal(a.rentabilidadPatrimonioPct, 5);
});
