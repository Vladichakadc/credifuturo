/**
 * Pruebas de la tabla del módulo Socios (client/src/utils/tablaSocios.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: cada fila se revisa con las mismas reglas del formulario de alta (datosSocio.js); la tasa que se ve,
 * se filtra y se exporta es la de perfil; los filtros se combinan como en el resto del sistema; y la tabla dinámica
 * cuenta cada socio una sola vez, con totales que cuadran.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'tablaSocios.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-15';

const socio = (o = {}) => ({
    id: 1, customerId: '1', cedula: '1012345678', name: 'Ana', surname1: 'Pérez', surname2: 'Gómez', genero: 'F',
    email: 'ana.perez@credifuturo.com', pais: 'Colombia', ciudad: 'Bogotá', tipoCliente: 'Socio', socioFundador: 'SI',
    referido: '', cargo: '', fechaIngreso: '2024-12-01', fechaBaja: null, estatus: 'Activo',
    porcentajePrestamo: 0.015, porcentajeEfectivo: 1.5, porcentajeFuente: 'manual', ...o,
});

test('filaTabla: un socio correcto no tiene nada por revisar y se lee en palabras', async () => {
    const { filaTabla } = await cargar();
    const f = filaTabla(socio(), { hoy: HOY });
    assert.deepEqual(f.revisar, []);
    assert.equal(f.nombre, 'Ana Pérez Gómez');
    assert.equal(f.generoTexto, 'Femenino');
    assert.equal(f.anioIngreso, 2024);
    assert.equal(f.estado, 'activo');
    assert.equal(f.tasaPerfil, 1.5);
    assert.equal(f.tasaEstado, 'igual');
});

test('filaTabla: la fecha con hora pegada se lee como fecha', async () => {
    const { filaTabla } = await cargar();
    const f = filaTabla(socio({ fechaIngreso: '2025-03-04T00:00:00.000Z', socioFundador: 'NO' }), { hoy: HOY });
    assert.equal(f.fechaIngreso, '2025-03-04');
    assert.deepEqual(f.revisar, []);
});

test('tasa: se muestra la de perfil; un préstamo activo a otra tasa queda como aviso, no como la tasa', async () => {
    const { filaTabla } = await cargar();
    const distinta = filaTabla(socio({ porcentajeEfectivo: 2, porcentajeFuente: 'loan' }), { hoy: HOY });
    assert.equal(distinta.tasaPerfil, 1.5);
    assert.equal(distinta.tasaPrestamo, 2);
    assert.equal(distinta.tasaEstado, 'distinta');

    // Sin tasa de perfil pero con préstamo activo: sigue «sin tasa asignada» (antes el filtro no lo encontraba).
    const sin = filaTabla(socio({ porcentajePrestamo: null, porcentajeEfectivo: 1.8, porcentajeFuente: 'loan' }), { hoy: HOY });
    assert.equal(sin.tasaPerfil, null);
    assert.equal(sin.tasaEstado, 'sin');
});

test('revisión: estatus, género, correo, cédula y fechas fuera de regla se marcan con su motivo', async () => {
    const { filaTabla } = await cargar();
    const f = filaTabla(socio({
        estatus: 'Inactivo', genero: 'X', email: 'ana@', cedula: '12AB', fechaIngreso: '2024-11-01',
    }), { hoy: HOY });
    const tipos = f.revisar.map((r) => r.tipo).sort();
    assert.deepEqual(tipos, ['cedula', 'correo', 'estatus', 'fechas', 'genero']);
    assert.ok(f.revisar.every((r) => r.mensaje.length > 0));
    assert.equal(f.estado, 'otro');
});

test('revisión: fundador que no coincide con su fecha de ingreso', async () => {
    const { filaTabla } = await cargar();
    const debiaSer = filaTabla(socio({ socioFundador: 'NO', fechaIngreso: '2024-12-20' }), { hoy: HOY });
    assert.deepEqual(debiaSer.revisar.map((r) => r.tipo), ['fundador']);
    assert.match(debiaSer.revisar[0].mensaje, /debería ser fundador/);

    const noDebia = filaTabla(socio({ socioFundador: 'SI', fechaIngreso: '2025-02-01' }), { hoy: HOY });
    assert.deepEqual(noDebia.revisar.map((r) => r.tipo), ['fundador']);
    assert.match(noDebia.revisar[0].mensaje, /no debería ser fundador/);
});

test('filasTabla: cédula y Customer ID repetidos se marcan en los dos socios', async () => {
    const { filasTabla } = await cargar();
    const filas = filasTabla([socio({ id: 1 }), socio({ id: 2, customerId: '2' }), socio({ id: 3, customerId: '3', cedula: '99887766' })], { hoy: HOY });
    assert.deepEqual(filas.map((f) => f.revisar.filter((r) => r.tipo === 'repetido').length), [1, 1, 0]);
});

test('filtrarTabla: unión dentro de un filtro, intersección entre filtros, búsqueda sin tildes', async () => {
    const { filasTabla, filtrarTabla, filtrosVacios, cuantosFiltros } = await cargar();
    const filas = filasTabla([
        socio({ id: 1, customerId: '1', cedula: '1000001', ciudad: 'Bogotá' }),
        socio({ id: 2, customerId: '2', cedula: '1000002', ciudad: 'Medellín', name: 'José', socioFundador: 'NO', fechaIngreso: '2025-05-01' }),
        socio({ id: 3, customerId: '3', cedula: '1000003', ciudad: 'Cali', estatus: 'Desactivado' }),
    ], { hoy: HOY });

    const f = filtrosVacios();
    assert.equal(cuantosFiltros(f), 0);
    assert.equal(filtrarTabla(filas, f).length, 3);

    assert.deepEqual(filtrarTabla(filas, { ...f, ciudad: ['Bogotá', 'Medellín'] }).map((x) => x.id), [1, 2]);
    assert.deepEqual(filtrarTabla(filas, { ...f, ciudad: ['Bogotá', 'Cali'], estatus: ['Activo'] }).map((x) => x.id), [1]);
    assert.deepEqual(filtrarTabla(filas, { ...f, busqueda: 'jose' }).map((x) => x.id), [2]);
    assert.deepEqual(filtrarTabla(filas, { ...f, fundador: ['No fundador'] }).map((x) => x.id), [2]);
    assert.equal(cuantosFiltros({ ...f, ciudad: ['Cali'], busqueda: 'x' }), 2);
});

test('filtrarTabla: «Datos por revisar» filtra por tipo de problema', async () => {
    const { filasTabla, filtrarTabla, filtrosVacios } = await cargar();
    const filas = filasTabla([
        socio({ id: 1, customerId: '1', cedula: '1000001' }),
        socio({ id: 2, customerId: '2', cedula: '1000002', email: 'malo' }),
        socio({ id: 3, customerId: '3', cedula: '1000003', genero: 'Z' }),
    ], { hoy: HOY });
    assert.deepEqual(filtrarTabla(filas, { ...filtrosVacios(), revisar: ['correo'] }).map((x) => x.id), [2]);
    assert.deepEqual(filtrarTabla(filas, { ...filtrosVacios(), datos: ['Por revisar'] }).map((x) => x.id), [2, 3]);
});

test('tablaDinamica: cada socio cuenta una vez y los totales cuadran', async () => {
    const { filasTabla, tablaDinamica } = await cargar();
    const filas = filasTabla([
        socio({ id: 1, customerId: '1', cedula: '1000001', ciudad: 'Bogotá' }),
        socio({ id: 2, customerId: '2', cedula: '1000002', ciudad: 'Bogotá', estatus: 'Desactivado' }),
        socio({ id: 3, customerId: '3', cedula: '1000003', ciudad: 'Cali' }),
        socio({ id: 4, customerId: '4', cedula: '1000004', ciudad: '' }),
    ], { hoy: HOY });
    const t = tablaDinamica(filas, 'ciudad', 'estatus');
    assert.deepEqual(t.columnas, ['Activo', 'Desactivado']);
    assert.deepEqual(t.filas.map((r) => r.valor), ['Bogotá', 'Cali', 'Sin dato']);
    assert.deepEqual(t.filas[0].cuentas, [1, 1]);
    assert.equal(t.total, 4);
    assert.deepEqual(t.totalesColumna, [3, 1]);
    assert.equal(t.filas.reduce((s, r) => s + r.total, 0), t.total);
    assert.equal(t.maximo, 1);

    const sola = tablaDinamica(filas, 'estatus');
    assert.deepEqual(sola.columnas, ['Socios']);
    assert.deepEqual(sola.filas.map((r) => [r.valor, r.total]), [['Activo', 3], ['Desactivado', 1]]);
});

test('tablaDinamica: los años de ingreso van en orden', async () => {
    const { filasTabla, tablaDinamica } = await cargar();
    const filas = filasTabla([
        socio({ id: 1, customerId: '1', cedula: '1000001', fechaIngreso: '2026-01-05', socioFundador: 'NO' }),
        socio({ id: 2, customerId: '2', cedula: '1000002', fechaIngreso: '2024-12-05' }),
        socio({ id: 3, customerId: '3', cedula: '1000003', fechaIngreso: '2025-07-01', socioFundador: 'NO' }),
        socio({ id: 4, customerId: '4', cedula: '1000004', fechaIngreso: '2026-02-01', socioFundador: 'NO' }),
    ], { hoy: HOY });
    assert.deepEqual(tablaDinamica(filas, 'anioIngreso').filas.map((r) => r.valor), ['2024', '2025', '2026']);
});

test('resumenTabla y filaExcel: tarjetas de las mismas filas; el Excel lleva la tasa de perfil', async () => {
    const { filasTabla, resumenTabla, filaExcel } = await cargar();
    const filas = filasTabla([
        socio({ id: 1, customerId: '1', cedula: '1000001', porcentajeEfectivo: 2, porcentajeFuente: 'loan' }),
        socio({ id: 2, customerId: '2', cedula: '1000002', estatus: 'Desactivado', porcentajePrestamo: null }),
        socio({ id: 3, customerId: '3', cedula: '1000003', estatus: 'Retirado', socioFundador: 'NO', fechaIngreso: '2025-01-10' }),
    ], { hoy: HOY });
    assert.deepEqual(resumenTabla(filas), {
        socios: 3, activos: 1, desactivados: 1, otroEstatus: 1, fundadores: 2, sinTasa: 1, tasaDistinta: 1, porRevisar: 1,
    });
    const x = filaExcel(filas[0]);
    assert.equal(x['% Prestamo'], 1.5);
    assert.equal(x['Fecha de Ingreso'], '01-12-2024');
    assert.equal(x['Genero'], 'Femenino');
    assert.equal(filaExcel(filas[1])['% Prestamo'], '');
    assert.match(filaExcel(filas[2])['Por revisar'], /Estatus/);
});

test('ClientListPage usa el helper y abre la ficha del socio al tocar la fila', () => {
    const fs = require('node:fs');
    const pagina = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'pages', 'admin', 'ClientListPage.jsx'), 'utf8');
    assert.match(pagina, /from '\.\.\/\.\.\/utils\/tablaSocios'/);
    assert.match(pagina, /navigate\(`\/admin\/clients\/\$\{[a-z]+\.id\}`\)/);
    assert.doesNotMatch(pagina, /Lista de Clientes/);
});
