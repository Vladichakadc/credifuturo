const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const cargar = (rel) => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', rel)).href);
// Las cifras de producción del 2 ene 2027, con la caja ya sin el saldo a favor de SOL26 ($14.064) contado dos veces.
const STATS = { saldoEnBanco: 31198276, rendimientoNUEnCuenta: 2049026, rentabilidadCajaNU: 0, retenidoReparto: 480000, totalAhorradoGeneral: 68960660 };

test('la nota del disponible dice de qué año es lo de NU y suma lo que muestra la tarjeta', async () => {
    const { disponibleTotal, notaDisponible } = await cargar('disponible.js');
    assert.equal(disponibleTotal(STATS), 32767302);
    assert.equal(notaDisponible(STATS, 2027), 'Caja $31.198.276 + NU de 2026, que sigue en la cuenta, $2.049.026 + NU de 2027 $0 − retenido del reparto $480.000');
    assert.match(notaDisponible({ ...STATS, rendimientoNUEnCuenta: 2099026, rentabilidadCajaNU: 50000 }, 2028), /NU de 2026 a 2027.*\$2\.049\.026 \+ NU de 2028 \$50\.000/);
    assert.equal(notaDisponible({ saldoEnBanco: 10, rentabilidadCajaNU: 5 }, 2026), 'Caja $10 + NU de 2026 $5');
});

test('el cuadre pone nombre a cada peso entre el dinero del fondo y el ahorro de los socios (producción, 2 ene 2027)', async () => {
    const { cuadreFondo } = await cargar('cuadreFondo.js');
    const c = cuadreFondo({ ...STATS, cuadre: { intereses: 4185647.22, recargosCuota: 0, recargosAhorro: 141000, repartido: 5820715 } }, 36127682);
    assert.equal(c.total, 69374984);
    assert.equal(c.diferencia, 414324);
    assert.deepEqual(c.filas.map((f) => [f.clave, f.valor]), [['retenido', 480000], ['sinRepartir', 74958], ['recargos', -141000]]);
    assert.equal(c.porAclarar, 366); // SOL19 $200 y SOL17 $167: pagos de más que siguen sin asignar
    assert.equal(cuadreFondo(STATS, 1), null, 'servidor sin el desglose: no se inventa');
});

test('patrimonioMensual acumula sin huecos hasta el mes en curso', async () => {
    const { patrimonioMensual } = await cargar('savingsSeries.js');
    assert.deepEqual(patrimonioMensual([{ mes: '2026-11', total: 10 }, { mes: '2027-01', total: 5 }], 2027, 1).map((p) => [p.label, p.acumCausado]), [['Nov 26', 10], ['Dic 26', 10], ['Ene 27', 15]]);
});
