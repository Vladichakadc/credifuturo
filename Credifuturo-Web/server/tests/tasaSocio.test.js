const test = require('node:test');
const assert = require('node:assert');
const t = require('../services/tasaSocio');

test('qué estados cuentan como retiro de ahorros', () => {
    assert.ok(t.esRetiroDeAhorros('Devolución Ahorros Anuales'));
    assert.ok(t.esRetiroDeAhorros('Devolucion Total Intereses Ahorros Mensuales '));
    assert.ok(!t.esRetiroDeAhorros('Distribucion Intereses Ahorros Mensuales'), 'un reparto acredita');
    assert.ok(!t.esRetiroDeAhorros('Descuento Total Anual Penalizacion'), 'es una multa');
    assert.ok(!t.esRetiroDeAhorros('Abono'));
    assert.ok(!t.esRetiroDeAhorros('Devolucion'), 'la devolución a secas no se sabe de qué es');
});

test('el año sale de date y, si falta, de year', () => {
    assert.strictEqual(t.anioDeFila({ date: '2026-03-04', year: 1999 }), 2026);
    assert.strictEqual(t.anioDeFila({ date: null, year: '2025' }), 2025);
    assert.strictEqual(t.anioDeFila({}), null);
});

const f = (id, status, amount, date) => ({ id, status, amount, valorAhorrado: amount, date });
const ANUAL = 'Devolución Ahorros Anuales';
const DEV = 'Devolucion Total Intereses Ahorros Mensuales';

test('un retiro PARCIAL no mueve la tasa; uno TOTAL la sube a 1,6 % (con cualquiera de los dos estados)', () => {
    const base = [f(1, 'Abono', 50000, '2026-01-10')];
    assert.strictEqual(t.tasaCorrespondiente(base, 2026), 0.014);
    assert.strictEqual(t.tasaCorrespondiente([...base, f(2, ANUAL, -20000, '2026-02-01')], 2026), 0.014, 'parcial (el caso de Juan Carlos)');
    assert.strictEqual(t.tasaCorrespondiente([...base, f(2, ANUAL, -50000, '2026-02-01')], 2026), 0.016, 'total');
    assert.strictEqual(t.tasaCorrespondiente([...base, f(2, DEV, -50000, '2026-02-01')], 2026), 0.016);
    assert.strictEqual(t.tasaCorrespondiente([...base, f(2, DEV, -52000, '2026-02-01')], 2026), 0.016, 'con intereses: supera lo ahorrado, también es total');
});

test('dos retiros parciales que juntos agotan el ahorro: el segundo es el total', () => {
    const filas = [f(1, 'Abono', 50000, '2026-01-10'), f(2, ANUAL, -20000, '2026-02-01')];
    assert.strictEqual(t.tasaCorrespondiente(filas, 2026), 0.014);
    filas.push(f(3, ANUAL, -30000, '2026-03-01'));
    assert.strictEqual(t.tasaCorrespondiente(filas, 2026), 0.016);
    assert.deepStrictEqual(t.retirosTotales(filas).map((x) => x.id), [3]);
});

test('«total» se juzga contra el ahorro de ese momento, no contra el de hoy', () => {
    // retiró todo en marzo y volvió a ahorrar después: sigue habiendo retirado todo
    const filas = [f(1, 'Abono', 50000, '2026-01-10'), f(2, ANUAL, -50000, '2026-03-01'), f(3, 'Abono', 10000, '2026-04-01')];
    assert.strictEqual(t.tasaCorrespondiente(filas, 2026), 0.016);
    // y lo contrario: un retiro parcial seguido de más ahorro nunca fue total
    const otro = [f(1, 'Abono', 50000, '2026-01-10'), f(2, ANUAL, -20000, '2026-03-01'), f(3, 'Abono', 10000, '2026-04-01')];
    assert.strictEqual(t.tasaCorrespondiente(otro, 2026), 0.014);
});

test('un retiro de importe positivo (otra convención) también resta', () => {
    const filas = [f(1, 'Abono', 50000, '2026-01-10'), f(2, DEV, 50000, '2026-02-01')];
    assert.strictEqual(t.tasaCorrespondiente(filas, 2026), 0.016);
});

test('el socio que ingresó este año arranca en 1,6 %; el del año pasado, no', () => {
    assert.strictEqual(t.tasaCorrespondiente([], 2026, '2026-03-15'), 0.016);
    assert.strictEqual(t.tasaCorrespondiente([], 2026, '2025-12-31'), 0.014);
    assert.strictEqual(t.tasaCorrespondiente([], 2027, '2026-03-15'), 0.014, 'al cambiar el año deja de ser nuevo');
    assert.strictEqual(t.tasaCorrespondiente([], 2026, null), 0.014);
    assert.ok(t.ingresoEsteAnio('2026-01-01', 2026) && !t.ingresoEsteAnio(undefined, 2026));
});

test('la tasa es del año: un retiro total de años anteriores ya no cuenta', () => {
    const r = (d) => [f(1, 'Abono', 50000, '2020-01-01'), f(2, ANUAL, -50000, d)];
    assert.strictEqual(t.tasaCorrespondiente(r('2026-01-01'), 2026), 0.016, 'retiró este año');
    assert.strictEqual(t.tasaCorrespondiente(r('2025-12-31'), 2026), 0.014, 'retiró el año pasado y este año no: baja a 1,4');
    assert.strictEqual(t.tasaCorrespondiente(r('2026-06-01'), 2027), 0.014, 'en enero de 2027 vuelve a 1,4 si no retira de nuevo');
    assert.strictEqual(t.tasaCorrespondiente(r('2027-01-01'), 2026), 0.014, 'una fecha futura no cuenta todavía');
});

test('una tasa fijada a mano no se pisa; la que puso el mecanismo sí se actualiza', () => {
    assert.ok(t.puedeCambiar(null, undefined));
    assert.ok(t.puedeCambiar(0.014, undefined), 'sin anotación y en la política: se adopta');
    assert.ok(!t.puedeCambiar(0.015, undefined), '1,5 % es decisión humana');
    assert.ok(t.puedeCambiar(0.016, 0.016), 'sigue siendo la automática');
    assert.ok(!t.puedeCambiar(0.016, 0.014), 'alguien la subió a mano sobre la automática');
    assert.ok(!t.puedeCambiar(0.014, 0.016));
});
