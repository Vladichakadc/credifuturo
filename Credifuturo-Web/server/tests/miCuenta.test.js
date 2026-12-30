/**
 * Pruebas de las cifras de «Mi cuenta» (client/src/utils/miCuenta.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: los filtros deciden qué se ve, nunca cambian lo que el socio tiene (el saldo corrido se calcula sobre
 * todo el historial), y cada cifra sale una sola vez (el costo de pagar tarde reúne el descuento anual y los recargos,
 * que antes eran dos tarjetas con cifras distintas).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'miCuenta.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-13';

// Socio que ingresó en octubre de 2025: su primer ahorro mensual es el de noviembre de 2025.
const ahorro = (id, date, mes, anio, amount, valorAhorrado = amount, extra = {}) => ({
    id, date, mesAbonado: mes, anioAbonado: anio, amount, valorAhorrado, status: 'Pagado', type: 'Mensual', ...extra,
});
const savings = [
    ahorro(1, '2025-11-05', 11, 2025, 100000),
    ahorro(2, '2025-12-14', 'Diciembre', 2025, 104000, 100000, { diasPenalizacion: 4 }), // pagó tarde: $4.000 de recargo
    ahorro(3, '2026-01-08', 1, 2026, 100000),
    ahorro(4, '2026-02-09', 2, 2026, 100000, 100000, { soporte: 'drive/2.pdf' }),
    // marzo 2026 sin abono
    ahorro(5, '2026-04-10', 4, 2026, 120000),
    ahorro(6, '2026-12-02', 12, 2026, 120000),
    ahorro(7, '2026-12-02', 1, 2027, 120000), // adelantado
    { id: 8, date: '2026-01-20', amount: 30000, valorAhorrado: 30000, status: 'Distribución de intereses' },
    { id: 9, date: '2026-01-20', amount: -6000, valorAhorrado: -6000, status: 'Descuento por penalización' },
    { id: 10, date: '2026-02-15', amount: -50000, valorAhorrado: -50000, status: 'Devolución de ahorros' },
];
const aportes = [{ id: 1, date: '2025-10-20', amount: 200000, status: 'Pagado' }];

test('el saldo corrido sale del historial completo y el extracto va del más reciente al más antiguo', async () => {
    const { construirMovimientos } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    assert.equal(movs.length, 11);
    assert.equal(movs[movs.length - 1].tipo, 'aporte');
    const total = 200000 + 100000 * 4 + 120000 * 3 + 30000 - 6000 - 50000;
    assert.equal(movs[0].saldo, total);
    const tarde = movs.find((m) => m.id === 's-2');
    assert.equal(tarde.recargo, 4000);
    assert.equal(tarde.mesAbonado, 12);
    assert.equal(movs.find((m) => m.id === 's-10').tipo, 'devolucion');
    assert.equal(movs.find((m) => m.id === 's-9').recargo, 0, 'el descuento anual no es un recargo');
});

test('una fecha del 1 de enero se queda en su año (no se corre por zona horaria)', async () => {
    const { construirMovimientos, filtrarMovimientos } = await cargar();
    const movs = construirMovimientos([ahorro(1, '2026-01-01T00:00:00.000Z', 1, 2026, 100000)], []);
    assert.equal(movs[0].fecha, '2026-01-01');
    assert.equal(filtrarMovimientos(movs, { anios: ['2026'] }).length, 1);
    assert.equal(filtrarMovimientos(movs, { anios: ['2025'] }).length, 0);
});

test('los filtros son de selección múltiple y se combinan', async () => {
    const { construirMovimientos, filtrarMovimientos } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    assert.equal(filtrarMovimientos(movs, {}).length, movs.length);
    assert.equal(filtrarMovimientos(movs, { anios: ['2025'] }).length, 3);
    assert.equal(filtrarMovimientos(movs, { anios: ['2026'], meses: ['1', '2'] }).length, 5);
    // «Descuentos y recargos» trae el descuento anual y el ahorro que pagó recargo.
    assert.deepEqual(filtrarMovimientos(movs, { tipos: ['descuento'] }).map((m) => m.id).sort(), ['s-2', 's-9']);
    assert.deepEqual(filtrarMovimientos(movs, { puntualidad: ['con_recargo'] }).map((m) => m.id), ['s-2']);
    assert.equal(filtrarMovimientos(movs, { puntualidad: ['a_tiempo', 'con_recargo'] }).length, 7);
    assert.deepEqual(filtrarMovimientos(movs, { soporte: ['con'] }).map((m) => m.id), ['s-4']);
    assert.equal(filtrarMovimientos(movs, { tipos: ['ahorro', 'aporte'], anios: ['2025'] }).length, 3);
});

test('el costo de pagar tarde reúne el descuento anual y los recargos en una sola cifra', async () => {
    const { construirMovimientos, resumenCuenta } = await cargar();
    const r = resumenCuenta(construirMovimientos(savings, aportes));
    assert.equal(r.descuentos.anual, 6000);
    assert.equal(r.descuentos.recargos, 4000);
    assert.equal(r.descuentos.total, 10000);
    assert.equal(r.descuentos.dias, 4);
    assert.equal(r.ahorros, 760000);
    assert.equal(r.consignado, 764000);
    assert.equal(r.capitalPropio, 960000);
    assert.equal(r.distribuciones.total, 30000);
    assert.equal(r.devoluciones.total, 50000, 'la devolución se lee en positivo');
    assert.equal(r.rendimiento, 30000 / 960000);
    assert.equal(r.puntualidad.total, 7);
    assert.equal(r.puntualidad.aTiempo, 6);
    assert.equal(r.ultimoAporte, '2026-12-02');
});

test('una distribución anulada al año siguiente suma cero, no el doble', async () => {
    const { construirMovimientos, resumenCuenta } = await cargar();
    const movs = construirMovimientos([
        { id: 1, date: '2025-12-20', amount: 120000, status: 'Distribución de intereses' },
        { id: 2, date: '2026-01-05', amount: -120000, status: 'Distribución de intereses' },
    ], []);
    assert.equal(resumenCuenta(movs).distribuciones.total, 0);
});

test('la cascada suma exactamente lo acreditado y el saldo del período sale del extracto', async () => {
    const { construirMovimientos, pasosCascada, saldoDelPeriodo, filtrarMovimientos } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    const pasos = pasosCascada(movs);
    const suma = pasos.reduce((s, p) => s + p.valor, 0);
    assert.equal(suma, movs[0].saldo);
    assert.deepEqual(pasos.map((p) => p.clave), ['ahorro', 'recargo', 'aporte', 'distribucion', 'devolucion', 'descuento']);
    // Con filtro de año el saldo es el que tenía al cierre de ese año (no se recalcula desde cero).
    assert.equal(saldoDelPeriodo(movs, ['2025']).saldo, 400000);
    assert.equal(saldoDelPeriodo(movs, []).saldo, movs[0].saldo);
    const vis2026 = filtrarMovimientos(movs, { anios: ['2026'] });
    assert.equal(pasosCascada(vis2026).reduce((s, p) => s + p.valor, 0), movs[0].saldo - 400000);
});

test('la evolución del saldo arrastra los meses sin movimiento', async () => {
    const { construirMovimientos, evolucionSaldo } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    const puntos = evolucionSaldo(movs);
    assert.equal(puntos[0].clave, '2025-10');
    assert.equal(puntos[puntos.length - 1].clave, '2026-12');
    assert.equal(puntos.length, 15);
    const marzo = puntos.find((p) => p.clave === '2026-03');
    const febrero = puntos.find((p) => p.clave === '2026-02');
    assert.equal(marzo.saldo, febrero.saldo, 'marzo sin movimiento conserva el saldo de febrero');
    assert.equal(marzo.neto, 0);
    assert.equal(puntos[puntos.length - 1].saldo, movs[0].saldo);
    const solo2025 = evolucionSaldo(movs, ['2025']);
    assert.deepEqual(solo2025.map((p) => p.clave), ['2025-10', '2025-11', '2025-12']);
    assert.equal(solo2025[2].saldo, 400000);
});

test('el ahorro del año compara contra el mismo tramo del año anterior', async () => {
    const { construirMovimientos, ahorroDelAnio } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    const a = ahorroDelAnio(movs, '2026', HOY);
    assert.equal(a.actual, 100000 * 2 + 120000 * 3);
    // 2025 hasta el 13 dic: solo noviembre (el abono de diciembre llegó el 14, después del corte).
    assert.equal(a.previo, 100000);
    assert.equal(a.enCurso, true);
    assert.equal(Math.round(a.pct), 460);
    // Un año cerrado se compara completo contra el anterior completo.
    assert.equal(ahorroDelAnio(movs, '2025', HOY).actual, 200000);
    // En enero se compara contra el 1–31 de enero del año anterior, no contra el año completo.
    const b = ahorroDelAnio(movs, '2026', '2026-01-31');
    assert.equal(b.actual, 100000);
    assert.equal(b.previo, 0);
    assert.equal(b.pct, null, 'sin base no hay porcentaje');
});

test('mapa de puntualidad: a tiempo, con recargo, pendiente, por vencer, futuro y antes de ingresar', async () => {
    const { construirMovimientos, mapaPuntualidad, rachaAhorro } = await cargar();
    const movs = construirMovimientos(savings, aportes);
    const mapa = mapaPuntualidad(movs, { hoyISO: HOY, inicio: '2025-10-20' });
    assert.deepEqual(mapa.map((x) => x.anio), [2027, 2026, 2025]);
    const m2025 = mapa.find((x) => x.anio === 2025).meses;
    assert.equal(m2025[9].estado, 'no_aplica', 'el mes de ingreso no se exige');
    assert.equal(m2025[10].estado, 'a_tiempo');
    assert.equal(m2025[11].estado, 'con_recargo');
    assert.equal(m2025[11].dias, 4);
    const m2026 = mapa.find((x) => x.anio === 2026).meses;
    assert.equal(m2026[2].estado, 'pendiente', 'marzo venció sin abono');
    assert.equal(m2026[4].estado, 'pendiente');
    assert.equal(m2026[11].estado, 'a_tiempo');
    const m2027 = mapa.find((x) => x.anio === 2027).meses;
    assert.equal(m2027[0].estado, 'a_tiempo', 'enero 2027 pagado por adelantado');
    assert.equal(m2027[1].estado, 'futuro');
    assert.equal(rachaAhorro(mapa), 2, 'diciembre 2026 y enero 2027 (noviembre 2026 quedó sin abono)');
    // Filtro de año.
    assert.deepEqual(mapaPuntualidad(movs, { hoyISO: HOY, inicio: '2025-10-20', anios: ['2025'] }).map((x) => x.anio), [2025]);
});

test('el mes en curso no es pendiente hasta que pasa el día 10', async () => {
    const { construirMovimientos, mapaPuntualidad, estadoAhorro } = await cargar();
    const movs = construirMovimientos([ahorro(1, '2026-11-03', 11, 2026, 100000)], []);
    const antes = estadoAhorro(movs, { hoyISO: '2026-12-10', inicio: '2026-10-01' });
    assert.equal(antes.estado, 'por_pagar');
    assert.equal(antes.porVencer, 12);
    const despues = estadoAhorro(movs, { hoyISO: '2026-12-11', inicio: '2026-10-01' });
    assert.equal(despues.estado, 'pendiente');
    assert.deepEqual(despues.pendientes, [12]);
    const mapa = mapaPuntualidad(movs, { hoyISO: '2026-12-10', inicio: '2026-10-01' });
    assert.equal(mapa[0].meses[11].estado, 'por_vencer');
});

test('estado del ahorro: al día, adelantados y socio retirado', async () => {
    const { construirMovimientos, estadoAhorro, mapaPuntualidad } = await cargar();
    const alDia = construirMovimientos([
        ahorro(1, '2026-11-03', 11, 2026, 100000),
        ahorro(2, '2026-12-03', 12, 2026, 100000),
        ahorro(3, '2026-12-03', 1, 2027, 100000),
    ], []);
    const e = estadoAhorro(alDia, { hoyISO: HOY, inicio: '2026-10-05' });
    assert.equal(e.estado, 'al_dia');
    assert.equal(e.adelantados, 1);
    // Un socio retirado no acumula meses pendientes después de su último abono.
    const ret = construirMovimientos([ahorro(1, '2026-05-03', 5, 2026, 100000)], []);
    const mapa = mapaPuntualidad(ret, { hoyISO: HOY, inicio: '2026-04-01', retirado: true });
    assert.ok(mapa[0].meses.slice(5).every((m) => m.estado === 'no_aplica'));
    assert.equal(estadoAhorro(ret, { hoyISO: HOY, inicio: '2026-04-01', retirado: true }).estado, 'retirado');
});

test('sin fecha de ingreso, el mapa empieza en el primer mes abonado', async () => {
    const { construirMovimientos, mapaPuntualidad } = await cargar();
    const movs = construirMovimientos([ahorro(1, '2026-09-05', 9, 2026, 100000)], []);
    const meses = mapaPuntualidad(movs, { hoyISO: HOY })[0].meses;
    assert.equal(meses[7].estado, 'no_aplica');
    assert.equal(meses[8].estado, 'a_tiempo');
    assert.equal(meses[9].estado, 'pendiente');
    assert.deepEqual(mapaPuntualidad([], { hoyISO: HOY }), []);
});

test('el total del extracto suma todos los movimientos filtrados: el bruto solo de ahorros y aportes, y el neto con signo', async () => {
    const { totalesExtracto } = await cargar();
    const filas = [
        { tipo: 'ahorro', bruto: 300000, recargo: 5000, neto: 295000 },
        { tipo: 'aporte', bruto: 150000, recargo: 0, neto: 150000 },
        { tipo: 'devolucion', bruto: 0, recargo: 0, neto: -100000 },
        { tipo: 'distribucion', bruto: 80000, recargo: 0, neto: 80000 },
    ];
    assert.deepEqual(totalesExtracto(filas), { registros: 4, bruto: 450000, penalizaciones: 5000, neto: 425000 });
    assert.deepEqual(totalesExtracto([]), { registros: 0, bruto: 0, penalizaciones: 0, neto: 0 });
});
