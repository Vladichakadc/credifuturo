/**
 * Pruebas de services/ajustesGanancias.js (aporte anual tomado de las utilidades) y de la mora de ahorros que el
 * reparto usa para descontar penalizaciones (services/moraAhorroSocios.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin base de datos: son reglas puras.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const aj = require('../services/ajustesGanancias');
const { calcularMoraAhorros } = require('../services/moraAhorroSocios');
const { siguienteIdVm } = require('../services/ahorros');

test('el aporte anual debe ser entero, positivo y MENOR que la utilidad disponible', () => {
    assert.deepEqual(aj.validarAporte(200000, 1000000), { ok: true, aporte: 200000 });
    assert.deepEqual(aj.validarAporte('200000', 1000000), { ok: true, aporte: 200000 });
    for (const malo of ['', null, undefined, 'abc', 0, -5, 1.5, NaN, Infinity]) {
        assert.equal(aj.validarAporte(malo, 1000000).ok, false, `debe rechazar ${String(malo)}`);
    }
    // El tope es estricto: igual a la utilidad no vale (el socio quedaría con cero ahorro).
    assert.equal(aj.validarAporte(1000000, 1000000).ok, false);
    assert.equal(aj.validarAporte(999999, 1000000).ok, true);
    assert.equal(aj.validarAporte(100000, 0).ok, false);
    assert.equal(aj.validarAporte(100000000, 1e12).ok, false, 'supera la columna DECIMAL(10,2)');
});

test('utilidad = ahorro + aporte anual; con penalización el neto baja y la caja no se mueve', () => {
    const p = aj.planDelSocio({ utilidad: 1000000, aporte: 300000 });
    assert.equal(p.ahorro + p.aporte, 1000000);
    assert.equal(p.neto, 700000);
    const conPen = aj.planDelSocio({ utilidad: 1000000, penalizacion: 45000, aporte: 300000 });
    assert.equal(conPen.disponible, 955000);
    assert.equal(conPen.neto, 655000);
    assert.equal(conPen.ahorro + conPen.aporte, 1000000, 'la línea de ahorro y la de aporte suman la utilidad');
});

test('la penalización nunca se descuenta por más que la utilidad del socio', () => {
    assert.deepEqual(aj.penalizacionADescontar({ penalizacion: 45000, utilidad: 1000000 }), { descontar: 45000, limitada: false, sinCobrar: 0 });
    assert.deepEqual(aj.penalizacionADescontar({ penalizacion: 45000, utilidad: 20000 }), { descontar: 20000, limitada: true, sinCobrar: 25000 });
    assert.deepEqual(aj.penalizacionADescontar({ penalizacion: 45000, utilidad: 0 }), { descontar: 0, limitada: true, sinCobrar: 45000 });
});

test('el aporte del reparto de un año es el del año siguiente y tiene su propia serie «AA»', () => {
    assert.equal(aj.anioDelAporte(2026), 2027);
    assert.ok(aj.esAporteAnual('Aporte Anual') && aj.esAporteAnual('  aporte  ANUAL '));
    assert.ok(!aj.esAporteAnual('Aporte Inicial') && !aj.esAporteAnual('Activo'));
    // Sin filas de ese estado arranca la serie AA, sin tocar la AM de siempre.
    const r = siguienteIdVm([{ id: 1, externalId: 'AM7', status: 'Abono' }, { id: 2, externalId: 'AI3', status: 'Activo' }], aj.ESTADO_APORTE_ANUAL);
    assert.equal(r.externalId, 'AA1');
    const r2 = siguienteIdVm([{ id: 9, externalId: 'AA1', status: 'Aporte Anual' }], aj.ESTADO_APORTE_ANUAL);
    assert.equal(r2.externalId, 'AA2');
});

test('las líneas de ajuste y de penalización son resultado del reparto de su año, no su base', () => {
    assert.ok(aj.esLineaDeAjuste({ origen: aj.ORIGEN_AJUSTE, numeroTransaccion: aj.marcaAjuste(2026) }, 2026));
    assert.ok(aj.esLineaDeAjuste({ origen: aj.ORIGEN_PENALIZACION, numeroTransaccion: aj.marcaPenalizacion(2026) }, 2026));
    assert.ok(!aj.esLineaDeAjuste({ origen: aj.ORIGEN_AJUSTE, numeroTransaccion: aj.marcaAjuste(2026) }, 2027), 'el año siguiente sí las cuenta como capital');
    assert.ok(!aj.esLineaDeAjuste({ origen: 'N/A', numeroTransaccion: 'N/A' }, 2026));
});

// ── La mora de ahorros ──────────────────────────────────────────────────────────────────────────────────────────
const socio = { id: 1, name: 'Ana', surname1: 'P', cedula: '1', createdAt: '2020-01-01T00:00:00Z' };
const base = (extra = {}) => ({ clientes: [socio], anio: 2026, mes: 12, ahora: new Date(2026, 11, 30, 12), hoyISO: '2026-12-30', ...extra });
const ahorroMes = (mes, extra = {}) => ({ clientId: 1, mesAbonado: mes, date: `2026-${String(mes).padStart(2, '0')}-05`, status: 'Abono', amount: 300000, valorAPenalizar: 0, ...extra });
const todosMenos = (faltan) => Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => !faltan.includes(m)).map((m) => ahorroMes(m));

test('mora: un socio al día no tiene penalización', () => {
    assert.equal(calcularMoraAhorros(base({ ahorros: todosMenos([]) })).carteraMora, 0);
});

test('mora: diciembre sin pagar corre desde el día 10 (20 días el 30 de dic, a $1.000)', () => {
    const r = calcularMoraAhorros(base({ ahorros: todosMenos([12]) }));
    assert.equal(r.sociosMora, 1);
    assert.equal(r.detalleMora[0].diasDesdeDia11, 20);
    assert.equal(r.carteraMora, 20 * 1000);
});

test('mora: la línea del reparto (distribución) NO cubre el mes de diciembre', () => {
    const reparto = ahorroMes(12, { status: 'Distribucion Intereses Ahorros Mensuales', amount: 150000, date: '2026-12-30' });
    const r = calcularMoraAhorros(base({ ahorros: [...todosMenos([12]), reparto] }));
    assert.equal(r.sociosMora, 1, 'antes la distribución «cubría» diciembre y la mora desaparecía sin pagar');
    assert.equal(r.carteraMora, 20000);
});

test('mora: el descuento de la penalización salda la mora ya cobrada y no se vuelve a contar', () => {
    const descuento = { clientId: 1, mesAbonado: null, date: '2026-12-30', status: 'Descuento Total Anual Penalizacion', amount: -20000, valorAPenalizar: 0 };
    const r = calcularMoraAhorros(base({ ahorros: [...todosMenos([12]), descuento] }));
    assert.equal(r.carteraMora, 0);
    assert.equal(r.sociosMora, 0);
});

test('mora: sin el descuento, un ahorro tardío congela la penalización en su fecha', () => {
    const tarde = ahorroMes(12, { date: '2026-12-15' });
    const r = calcularMoraAhorros(base({ ahorros: [...todosMenos([12]), tarde] }));
    assert.equal(r.carteraMora, 0, 'pagó el 15: el mes está cubierto');
    const marzoTarde = [...todosMenos([3]), ahorroMes(3, { mesAbonado: 3, date: '2026-03-20' })];
    const r2 = calcularMoraAhorros(base({ ahorros: marzoTarde }));
    assert.equal(r2.carteraMora, 0);
});
