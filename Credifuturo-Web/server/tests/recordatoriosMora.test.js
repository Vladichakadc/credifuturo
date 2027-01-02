/**
 * Pruebas de los recordatorios de pago (services/recordatoriosMora.js, núcleo puro).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Vladi, 31 dic 2026: desde el 1 de enero de 2027 la mora cuesta $1.500 por día (ahorro: desde el día 11; cuota: desde
 * el día siguiente a su fecha máxima). Lo que se fija aquí:
 *   · cuándo toca avisar (5 a 1 días antes, el día, y los 3 primeros de atraso) y cuándo no;
 *   · quien ya consignó el ahorro del mes no recibe aviso, y el socio nuevo tiene su mes de gracia;
 *   · el importe que el aviso promete es exactamente el que cobran valorMoraAhorro y recargoCuota;
 *   · lo ya avisado no se repite y la memoria se poda.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/recordatoriosMora');
const { valorMoraAhorro } = require('../services/moraAhorro');
const { recargoCuota } = require('../services/moraPrestamo');

test('etapaDeAviso: ventana previa de 5 días, día del vencimiento y 3 días de mora', () => {
    assert.equal(R.etapaDeAviso(6), null);
    for (const d of [5, 4, 3, 2, 1]) assert.equal(R.etapaDeAviso(d), 'previo');
    assert.equal(R.etapaDeAviso(0), 'ultimo');
    for (const d of [-1, -2, -3]) assert.equal(R.etapaDeAviso(d), 'mora');
    assert.equal(R.etapaDeAviso(-4), null);
    assert.equal(R.etapaDeAviso(NaN), null);
});

const clientes = [{ id: 1 }, { id: 2 }, { id: 3, createdAt: '2027-01-02T10:00:00Z' }];
const ahorros = [{ clientId: 1, mesAbonado: 1, anioAbonado: 2027, status: 'Abono', amount: 200000 }];

test('ahorro: el día 5 avisa a quien no ha consignado; no a quien ya lo hizo ni al socio nuevo del mes', () => {
    const a = R.avisosDeAhorro({ clientes, ahorros, hoyISO: '2027-01-05' });
    assert.deepEqual(a.map(x => x.clientId), [2]);
    assert.equal(a[0].etapa, 'previo');
    assert.equal(a[0].dias, 5);
});

test('ahorro: una fila de concepto (distribución) no cubre el mes', () => {
    const con = [{ clientId: 2, mesAbonado: 1, anioAbonado: 2027, status: 'Distribucion Intereses Ahorros Mensuales', amount: 500000 }];
    assert.deepEqual(R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: con, hoyISO: '2027-01-10' }).map(x => x.etapa), ['ultimo']);
});

test('ahorro: día 11 a 13 es mora; el 14 ya no se insiste; el 4 todavía no toca', () => {
    for (const [dia, etapa] of [['2027-01-11', 'mora'], ['2027-01-13', 'mora']]) {
        assert.deepEqual(R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: dia }).map(x => x.etapa), [etapa]);
    }
    assert.equal(R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2027-01-14' }).length, 0);
    assert.equal(R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2027-01-04' }).length, 0);
});

test('ahorro: el texto de mora promete lo que cobra valorMoraAhorro ($1.500 por día desde 2027)', () => {
    const [a] = R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2027-01-13' });
    const m = R.mensajeDeAviso(a, '2027-01-13');
    assert.equal(valorMoraAhorro(3, '2027-01-13'), 4500);
    assert.match(m.message, /3 días de atraso/);
    assert.match(m.message, /\$4\.500 acumulados/);
    assert.match(m.message, /\$1\.500 más por cada día/);
    const previo = R.mensajeDeAviso(R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2027-01-05' })[0], '2027-01-05');
    assert.match(previo.title, /vence en 5 días/);
    assert.match(previo.message, /\$1\.500/);
});

test('ahorro de diciembre 2026: el día siguiente aún se cobra a la tarifa anterior y el aviso lo dice', () => {
    const [a] = R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2026-12-10' });
    assert.equal(a.etapa, 'ultimo');
    assert.match(R.mensajeDeAviso(a, '2026-12-10').message, /\$1\.000/);
});

const cuota = { id: 9, clientId: 2, idVm: 'SOL30', numero: 3, vence: '2027-02-10', valor: 421000 };

test('cuota: avisa en la ventana y calcula el recargo igual que recargoCuota', () => {
    assert.equal(R.avisosDeCuotas({ cuotas: [cuota], hoyISO: '2027-02-04' }).length, 0);
    const previo = R.avisosDeCuotas({ cuotas: [cuota], hoyISO: '2027-02-05' });
    assert.equal(previo[0].etapa, 'previo');
    assert.match(R.mensajeDeAviso(previo[0], '2027-02-05').message, /\$421\.000/);
    const [m] = R.avisosDeCuotas({ cuotas: [cuota], hoyISO: '2027-02-12' });
    assert.equal(m.etapa, 'mora');
    assert.equal(recargoCuota('2027-02-10', '2027-02-12').valor, 3000);
    assert.match(R.mensajeDeAviso(m, '2027-02-12').message, /\$3\.000/);
    assert.match(R.mensajeDeAviso(m, '2027-02-12').title, /cuota 3 del préstamo SOL30/);
});

test('cuota de 2026 que vence antes de la vigencia: no promete un recargo que no se cobra', () => {
    const vieja = { ...cuota, vence: '2026-12-10' };
    const [a] = R.avisosDeCuotas({ cuotas: [vieja], hoyISO: '2026-12-05' });
    assert.doesNotMatch(R.mensajeDeAviso(a, '2026-12-05').message, /\$1\.500/);
});

test('claveDeEnvio distingue socio, obligación y etapa; podarEnviados olvida lo viejo', () => {
    const [a] = R.avisosDeAhorro({ clientes: [{ id: 2 }], ahorros: [], hoyISO: '2027-01-05' });
    assert.equal(R.claveDeEnvio(a), '2|ahorro:2027-01|previo');
    const podado = R.podarEnviados({ viejo: '2026-01-01', reciente: '2027-01-01' }, '2027-01-05');
    assert.deepEqual(Object.keys(podado), ['reciente']);
});

test('aporte anual: avisa desde 8 días antes a quien le falta todo o una parte, y a nadie más', () => {
    const viejo = (clientId, o = {}) => ({ clientId, year: 2026, status: 'Activo', amount: 100000, ...o });
    const clientes = [1, 2, 3, 4, 6].map((id) => ({ id, fechaIngreso: '2024-12-01' })).concat({ id: 5, fechaIngreso: '2027-01-02' });
    const aportes = [viejo(1), viejo(2), viejo(3), viejo(4), viejo(6),
        { clientId: 2, year: 2027, status: 'Aporte Anual', amount: 100000 },                                     // pagó
        { clientId: 3, year: 2027, status: 'Aporte Anual', amount: 60000, origen: 'AjusteGanancias' },           // pagó una parte
        { clientId: 6, year: 2027, status: 'Desactivado', amount: 100000 }];                                     // anulado: no cuenta
    const a = R.avisosDeAporteAnual({ clientes, aportes, hoyISO: '2027-01-02' });
    assert.deepEqual(a.map((x) => [x.clientId, x.etapa, x.falta]), [[1, 'previo', 100000], [3, 'previo', 40000], [4, 'previo', 100000], [6, 'previo', 100000]]);
    const dia = (hoyISO) => R.avisosDeAporteAnual({ clientes: [clientes[0]], aportes, hoyISO })[0]?.etapa ?? null;
    assert.deepEqual(['2027-01-01', '2027-01-09', '2027-01-10', '2027-01-11', '2027-01-13', '2027-01-14', '2027-06-01'].map(dia),
        [null, 'previo', 'ultimo', 'mora', 'mora', null, null]);
});

test('aporte anual: los textos dicen cuánto falta, que es dinero del socio y nunca prometen un recargo', () => {
    const base = { tipo: 'aporte', anio: 2027, vence: '2027-01-10', falta: 100000, pagado: 0 };
    for (const etapa of ['previo', 'ultimo', 'mora']) {
        const m = R.mensajeDeAviso({ ...base, etapa }, '2027-01-02');
        assert.match(m.message, /\$100\.000/);
        assert.match(m.message, /Este dinero es tuyo/);
        assert.doesNotMatch(m.message, /1\.500/);
        assert.equal(m.link, '/dashboard/contributions');
    }
    assert.match(R.mensajeDeAviso({ ...base, etapa: 'mora' }).message, /No tiene recargo/);
    assert.match(R.mensajeDeAviso({ ...base, etapa: 'previo', falta: 40000, pagado: 60000 }).message, /Ya abonaste \$60\.000 y te faltan \$40\.000/);
});
