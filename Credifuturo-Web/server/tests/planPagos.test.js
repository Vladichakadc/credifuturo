/**
 * Pruebas del plan de pagos de «Solicitud de Préstamos»
 * (client/src/utils/planPagos.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: el plan que ve el socio antes de pedir es, cuota a cuota, el mismo
 * que la Junta ve al estudiar la solicitud (services/amortizacion.js →
 * proyectarCronograma), y cada fila cuadra a la vista: cuota = capital + interés,
 * y la suma de los abonos a capital es el monto prestado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { proyectarCronograma } = require('../services/amortizacion');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const cargar = () => import(pathToFileURL(path.join(UTILS, 'planPagos.js')).href);

const cerca = (a, b, tol = 0.005) => Math.abs(a - b) <= tol;

test('coincide cuota a cuota con la proyección que ve la Junta', async () => {
    const { planDePagos } = await cargar();
    const casos = [];
    for (const monto of [500000, 1000000, 5500000, 1234567, 9000000]) {
        for (const cuotas of [1, 3, 6, 7, 12, 24]) {
            for (const tasa of [1.4, 1.6]) casos.push({ monto, cuotas, tasa });
        }
    }
    for (const c of casos) {
        const plan = planDePagos({ ...c, desde: new Date(2026, 11, 12) });
        const junta = proyectarCronograma({ capital: c.monto, cuotas: c.cuotas, tasaMensual: c.tasa });
        assert.equal(plan.filas.length, junta.filas.length);
        plan.filas.forEach((f, k) => {
            const j = junta.filas[k];
            assert.equal(f.capital, j.capital, `capital cuota ${k + 1} de ${JSON.stringify(c)}`);
            assert.equal(f.interes, j.interes, `interés cuota ${k + 1} de ${JSON.stringify(c)}`);
            assert.equal(f.cuota, j.cuota);
            assert.equal(f.saldoInicial, j.saldoInicial);
            assert.equal(f.saldoFinal, j.saldoFinal);
        });
        assert.equal(plan.totalInteres, junta.totalInteres);
        assert.equal(plan.totalAPagar, junta.totalAPagar);
        assert.equal(plan.primeraCuota, junta.primeraCuota);
        assert.equal(plan.ultimaCuota, junta.ultimaCuota);
    }
});

test('cada fila cuadra: cuota = capital + interés, y el capital suma el monto', async () => {
    const { planDePagos } = await cargar();
    const plan = planDePagos({ monto: 5500000, cuotas: 6, tasa: 1.6 });
    let capital = 0;
    let cuotas = 0;
    for (const f of plan.filas) {
        assert.ok(cerca(f.cuota, f.capital + f.interes));
        assert.ok(cerca(f.saldoFinal, f.saldoInicial - f.capital));
        capital += f.capital;
        cuotas += f.cuota;
    }
    assert.ok(cerca(capital, 5500000));
    assert.ok(cerca(cuotas, plan.totalAPagar, 0.01));
    assert.equal(plan.filas.at(-1).saldoFinal, 0);
});

test('la cuota baja cada mes lo mismo: el interés del abono fijo', async () => {
    const { planDePagos } = await cargar();
    const plan = planDePagos({ monto: 1200000, cuotas: 12, tasa: 1.4 });
    // 1.200.000 / 12 = 100.000 de capital; 100.000 × 1,4 % = 1.400 menos cada mes.
    assert.equal(plan.bajaMensual, 1400);
    assert.equal(plan.primeraCuota, 116800);
    assert.equal(plan.ultimaCuota, 101400);
    for (let k = 1; k < plan.filas.length; k++) {
        assert.ok(cerca(plan.filas[k - 1].cuota - plan.filas[k].cuota, 1400));
    }
    // 1.200.000 × 1,4 % × 13 / 2 = 109.200 de intereses: 9,10 por cada $100.
    assert.equal(plan.totalInteres, 109200);
    assert.ok(cerca(plan.interesPor100, 9.1, 1e-9));
});

test('fechas: día del desembolso con mínimo el 10, recortado al fin de mes', async () => {
    const { planDePagos, fechaCuota } = await cargar();
    // Antes del 10 se paga el 10 del mes siguiente.
    assert.equal(fechaCuota(new Date(2026, 11, 3), 1), '2027-01-10');
    // Después del 10 se conserva el día; el año cambia al pasar diciembre.
    assert.equal(fechaCuota(new Date(2026, 11, 15), 1), '2027-01-15');
    // Un 31 de enero paga el 28 de febrero, y vuelve al 31 en marzo.
    assert.equal(fechaCuota(new Date(2027, 0, 31), 1), '2027-02-28');
    assert.equal(fechaCuota(new Date(2027, 0, 31), 2), '2027-03-31');
    const plan = planDePagos({ monto: 1000000, cuotas: 24, tasa: 1.4, desde: new Date(2026, 11, 12) });
    assert.equal(plan.fechaPrimera, '2027-01-12');
    assert.equal(plan.fechaUltima, '2028-12-12');
});

test('sin monto, sin plazo o con tasa inválida no hay plan', async () => {
    const { planDePagos } = await cargar();
    assert.equal(planDePagos({ monto: 0, cuotas: 6, tasa: 1.4 }), null);
    assert.equal(planDePagos({ monto: 100000, cuotas: 0, tasa: 1.4 }), null);
    assert.equal(planDePagos({ monto: 100000, cuotas: 6, tasa: -1 }), null);
    const una = planDePagos({ monto: 100000, cuotas: 1, tasa: 1.4 });
    assert.equal(una.bajaMensual, 0);
    assert.equal(una.primeraCuota, 101400);
});
