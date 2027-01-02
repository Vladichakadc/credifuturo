/**
 * Pruebas de la «Lista de Aportes Iniciales» (client/src/utils/aportesIniciales.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: las tarjetas suman el NETO (lo que ve el socio), activo + desactivado cuadran con el total, cada fila se
 * revisa con las reglas del formulario (datosAporte.js), un aporte repetido del mismo año se marca, y los filtros se
 * combinan como en el resto del sistema (vacío = sin filtro; unión dentro, cruce entre filtros).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'aportesIniciales.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-15';

// Una fila como la devuelve GET /admin/savings/list?type=Aporte Inicial.
const fila = (o = {}) => ({
    id: 1, clientId: 1, amount: 500000, valorAhorrado: 500000, valorAPenalizar: 0, penalizacion: 'NO',
    date: '2024-12-20', year: 2024, anioAbonado: 2024, status: 'Activo', type: 'Aporte Inicial',
    externalId: 'AI1', clientName: 'Ana', clientSurname: 'Pérez', clientCedula: '1012345678', clientCustomerId: '1',
    clientEstatus: 'Activo', banco: 'Nubank', numeroTransaccion: 'e826b904', origen: '9763', ...o,
});

test('filaAporte: un aporte correcto no tiene nada por revisar', async () => {
    const { filaAporte } = await cargar();
    const f = filaAporte(fila(), { hoy: HOY });
    assert.deepEqual(f.revisar, []);
    assert.equal(f.socio, 'Ana Pérez');
    assert.equal(f.anio, 2024);
    assert.equal(f.mesPago, 12);
    assert.equal(f.neto, 500000);
    assert.equal(f.recargo, 0);
});

test('filaAporte: un aporte de 2027 pagado en diciembre de 2026 es válido; uno de 2028 no', async () => {
    const { filaAporte } = await cargar();
    assert.deepEqual(filaAporte(fila({ date: '2026-12-05', year: 2027, anioAbonado: 2027 }), { hoy: HOY }).revisar, []);
    const f = filaAporte(fila({ date: '2026-12-05', year: 2028, anioAbonado: 2028 }), { hoy: HOY });
    assert.deepEqual(f.revisar, ['anio']);
    assert.match(f.motivos.anio, /2026 o del 2027/);
});

test('filaAporte: el año viene como texto en filas viejas y se lee igual', async () => {
    const { filaAporte } = await cargar();
    const f = filaAporte(fila({ date: '2025-12-05', year: '2026', anioAbonado: null }), { hoy: HOY });
    assert.equal(f.anio, 2026);
    assert.deepEqual(f.revisar, []);
});

test('filaAporte: un aporte viejo con recargo por mora queda marcado y la tarjeta usa el neto', async () => {
    const { filaAporte, resumenAportes } = await cargar();
    const f = filaAporte(fila({ amount: 500000, valorAhorrado: 485000, valorAPenalizar: 15000, penalizacion: 'SI' }), { hoy: HOY });
    assert.equal(f.recargo, 15000);
    assert.ok(f.revisar.includes('recargo'));
    const r = resumenAportes([f]);
    assert.equal(r.totalActivo, 485000);
    assert.equal(r.totalBrutoActivo, 500000);
    assert.equal(r.totalRecargo, 15000);
});

test('filaAporte: estados viejos se leen como Activo; uno desconocido se revisa', async () => {
    const { filaAporte, estadoAporte } = await cargar();
    assert.equal(estadoAporte('pagado'), 'Activo');
    assert.equal(estadoAporte(' desactivado '), 'Desactivado');
    assert.deepEqual(filaAporte(fila({ status: 'Pagado' }), { hoy: HOY }).revisar, []);
    assert.deepEqual(filaAporte(fila({ status: 'Pendiente' }), { hoy: HOY }).revisar, ['estado']);
});

test('filaAporte: fecha futura o anterior a la constitución, y valor en cero, se revisan', async () => {
    const { filaAporte } = await cargar();
    assert.ok(filaAporte(fila({ date: '2026-12-20', year: 2027 }), { hoy: HOY }).revisar.includes('fecha'));
    assert.ok(filaAporte(fila({ date: '2024-11-30', year: 2024 }), { hoy: HOY }).revisar.includes('fecha'));
    assert.ok(filaAporte(fila({ amount: 0, valorAhorrado: 0 }), { hoy: HOY }).revisar.includes('valor'));
});

test('filasAportes: dos aportes activos del mismo socio y año se marcan; un desactivado no cuenta', async () => {
    const { filasAportes } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, externalId: 'AI1' }),
        fila({ id: 2, externalId: 'AI2' }),
        fila({ id: 3, externalId: 'AI3', clientId: 2, clientName: 'Luis' }),
        fila({ id: 4, externalId: 'AI4', clientId: 2, clientName: 'Luis', status: 'Desactivado' }),
    ], { hoy: HOY });
    assert.deepEqual(filas.map((f) => f.revisar.includes('repetido')), [true, true, false, false]);
    assert.match(filas[0].motivos.repetido, /2 aportes activos para 2024/);
});

test('resumenAportes: activo + desactivado = total; socios por clientId aunque falte customerId', async () => {
    const { filasAportes, resumenAportes } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, clientId: 1, clientCustomerId: null }),
        fila({ id: 2, clientId: 2, clientCustomerId: null, amount: 600000, valorAhorrado: 600000 }),
        fila({ id: 3, clientId: 3, status: 'Desactivado' }),
    ], { hoy: HOY });
    const r = resumenAportes(filas);
    assert.equal(r.registros, 3);
    assert.equal(r.activos, 2);
    assert.equal(r.socios, 2);
    assert.equal(r.totalActivo, 1100000);
    assert.equal(r.totalDesactivado, 500000);
    assert.equal(r.activos + r.desactivados + r.otros, r.registros);
    assert.equal(r.promedioPorSocio, 550000);
});

test('filtrarAportes: vacío no filtra; unión dentro de un filtro y cruce entre filtros', async () => {
    const { filasAportes, filtrarAportes, filtrosVacios } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, clientId: 1, year: 2024, date: '2024-12-20' }),
        fila({ id: 2, clientId: 2, year: 2026, date: '2025-12-05', clientName: 'Luis', banco: 'Nequi' }),
        fila({ id: 3, clientId: 3, year: 2026, date: '2026-01-05', clientName: 'Rosa', status: 'Desactivado' }),
    ], { hoy: HOY });
    const v = filtrosVacios();
    assert.equal(filtrarAportes(filas, v).length, 3);
    assert.deepEqual(filtrarAportes(filas, { ...v, anios: ['2024', '2026'] }).map((f) => f.id), [1, 2, 3]);
    assert.deepEqual(filtrarAportes(filas, { ...v, anios: ['2026'], estados: ['Activo'] }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, bancos: ['Nequi'] }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, meses: ['12'] }).map((f) => f.id), [1, 2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, anios: ['2026'] }, { omitir: ['anios'] }).length, 3);
});

test('filtrarAportes: rango de fechas y de valor, y búsqueda sin tildes por apellido o cédula', async () => {
    const { filasAportes, filtrarAportes, filtrosVacios } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, date: '2024-12-20', amount: 500000, valorAhorrado: 500000 }),
        fila({ id: 2, clientId: 2, year: 2026, date: '2026-01-05', amount: 100000, valorAhorrado: 100000, clientName: 'Luis', clientSurname: 'Gómez', clientCedula: '79111222' }),
    ], { hoy: HOY });
    const v = filtrosVacios();
    assert.deepEqual(filtrarAportes(filas, { ...v, desde: '2025-01-01' }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, hasta: '2024-12-31' }).map((f) => f.id), [1]);
    assert.deepEqual(filtrarAportes(filas, { ...v, valorMin: '$ 200.000' }).map((f) => f.id), [1]);
    assert.deepEqual(filtrarAportes(filas, { ...v, valorMax: '100000' }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, busqueda: 'gomez' }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, busqueda: '79111' }).map((f) => f.id), [2]);
});

test('filtrarAportes: «Por revisar» deja ver las filas con observaciones o las que no tienen', async () => {
    const { filasAportes, filtrarAportes, filtrosVacios, SIN_OBSERVACIONES } = await cargar();
    const filas = filasAportes([
        fila({ id: 1 }),
        fila({ id: 2, clientId: 2, amount: 500000, valorAhorrado: 490000 }),
    ], { hoy: HOY });
    const v = filtrosVacios();
    assert.deepEqual(filtrarAportes(filas, { ...v, revisar: ['recargo'] }).map((f) => f.id), [2]);
    assert.deepEqual(filtrarAportes(filas, { ...v, revisar: [SIN_OBSERVACIONES] }).map((f) => f.id), [1]);
});

test('opcionesFiltros: cada opción cuenta las filas que dejan los demás filtros', async () => {
    const { filasAportes, opcionesFiltros, filtrosVacios } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, year: 2024 }),
        fila({ id: 2, clientId: 2, year: 2026, date: '2025-12-05', status: 'Desactivado' }),
        fila({ id: 3, clientId: 3, year: 2026, date: '2026-01-05' }),
    ], { hoy: HOY });
    const o = opcionesFiltros(filas, { ...filtrosVacios(), estados: ['Activo'] });
    assert.deepEqual(o.anios.map((x) => [x.value, x.hint]), [['2026', '1 aporte'], ['2024', '1 aporte']]);
    assert.deepEqual(o.estados.map((x) => [x.value, x.hint]), [['Activo', '2 aportes'], ['Desactivado', '1 aporte']]);
});

test('coberturaDelAnio: socios activos que ya pagaron el aporte del año y los que faltan', async () => {
    const { filasAportes, coberturaDelAnio, anioEnCurso } = await cargar();
    assert.equal(anioEnCurso('2026-12-15'), 2027);
    assert.equal(anioEnCurso('2026-06-15'), 2026);
    const filas = filasAportes([
        fila({ id: 1, clientId: 1, year: 2027, date: '2026-12-05' }),
        fila({ id: 2, clientId: 2, year: 2027, date: '2026-12-06', status: 'Desactivado' }),
    ], { hoy: HOY });
    const socios = [
        { id: 1, name: 'Ana', surname1: 'Pérez', estatus: 'Activo', fechaIngreso: '2024-12-01' },
        { id: 2, name: 'Luis', surname1: 'Gómez', estatus: 'Activo', fechaIngreso: '2024-12-01' },
        { id: 3, name: 'Rosa', surname1: 'Díaz', estatus: 'Desactivado', fechaIngreso: '2024-12-01' },
        { id: 4, name: 'Nuevo', surname1: 'Socio', estatus: 'Activo', fechaIngreso: '2028-01-10' },
    ];
    const c = coberturaDelAnio(filas, socios, 2027);
    assert.equal(c.obligados, 2);
    assert.equal(c.pagaron, 1);
    assert.deepEqual(c.pendientes.map((p) => p.nombre), ['Luis Gómez']);
});

test('porAnio: solo activos, neto y socios distintos por año', async () => {
    const { filasAportes, porAnio } = await cargar();
    const filas = filasAportes([
        fila({ id: 1, clientId: 1, year: 2024 }),
        fila({ id: 2, clientId: 2, year: 2024, status: 'Desactivado' }),
        fila({ id: 3, clientId: 1, year: 2026, date: '2026-01-05', amount: 100000, valorAhorrado: 100000 }),
    ], { hoy: HOY });
    assert.deepEqual(porAnio(filas).map((g) => [g.anio, g.total, g.socios]), [[2024, 500000, 1], [2026, 100000, 1]]);
});

test('filaExcel: cifras exactas y observaciones en palabras', async () => {
    const { filasAportes, filaExcel } = await cargar();
    const [f] = filasAportes([fila({ amount: 500000, valorAhorrado: 485000 })], { hoy: HOY });
    const x = filaExcel(f);
    assert.equal(x['Valor ($)'], 500000);
    assert.equal(x['Neto para el socio ($)'], 485000);
    assert.equal(x['Recargo heredado ($)'], 15000);
    assert.equal(x['Por revisar'], 'Recargo heredado');
});

test('aporte anual e ingreso: concepto, cuánto falta y quién pagó solo una parte', async () => {
    const { filasAportes, coberturaDelAnio, resumenAportes, filtrarAportes, filtrosVacios } = await cargar();
    const hoy = '2027-01-08';
    const filas = filasAportes([
        fila({ id: 1, clientId: 1 }),
        fila({ id: 2, clientId: 1, year: 2026, date: '2025-12-10', amount: 100000, valorAhorrado: 100000 }),
        fila({ id: 3, clientId: 1, year: 2027, date: '2026-12-30', amount: 60000, valorAhorrado: 60000, status: 'Aporte Anual', origen: 'AjusteGanancias', numeroTransaccion: 'AJUSTE-2026' }),
        fila({ id: 4, clientId: 2 }),
        fila({ id: 5, clientId: 3, year: 2027, date: '2027-01-05', amount: 700000, valorAhorrado: 700000 }),
    ], { hoy });
    assert.deepEqual(filas.map((f) => f.concepto), ['ingreso', 'anual', 'anual', 'ingreso', 'ingreso']);
    assert.ok(filas.every((f) => f.estado === 'Activo' && f.revisar.length === 0), 'el aporte tomado de utilidades no sale por revisar');
    assert.equal(resumenAportes(filtrarAportes(filas, { ...filtrosVacios(), conceptos: ['anual'] })).totalActivo, 160000);
    const socios = [1, 2, 3, 4].map((id) => ({ id, name: `S${id}`, estatus: 'Activo', fechaIngreso: id < 3 ? '2024-12-01' : '2027-01-02' }));
    const c = coberturaDelAnio(filas, socios, 2027);
    assert.equal(c.pagaron, 2);
    assert.deepEqual(c.pendientes.map((p) => [p.id, p.concepto, p.falta]), [[2, 'anual', 100000], [4, 'ingreso', 700000]]);
    assert.deepEqual(c.incompletos.map((p) => [p.id, p.falta]), [[1, 40000]]);
    assert.equal(c.totalFalta, 840000);
});

test('completar en dinero lo que no salió de la utilidad no es un aporte repetido; pagar de más sí', async () => {
    const { filasAportes } = await cargar();
    const parte = (amount) => filasAportes([
        fila({ id: 1, clientId: 1 }),
        fila({ id: 2, clientId: 1, year: 2027, date: '2026-12-30', amount: 60000, valorAhorrado: 60000, status: 'Aporte Anual', origen: 'AjusteGanancias', numeroTransaccion: 'AJUSTE-2026' }),
        fila({ id: 3, clientId: 1, year: 2027, date: '2027-01-05', amount, valorAhorrado: amount, status: 'Aporte Anual' }),
    ], { hoy: '2027-01-08' })[2].revisar;
    assert.deepEqual(parte(40000), []);
    assert.deepEqual(parte(100000), ['repetido']);
});
