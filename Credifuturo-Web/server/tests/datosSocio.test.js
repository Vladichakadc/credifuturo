/**
 * Pruebas del formato de cada campo de «Registrar Nuevo Socio» (y de «Editar socio»).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Las reglas viven dos veces: client/src/utils/datosSocio.js (formulario) y
 * services/datosSocio.js (servidor). Aquí se prueba que ambas copias dicen lo mismo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const servidor = require('../services/datosSocio');
const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'datosSocio.js');
const cliente = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-15';

test('el formulario y el servidor exportan las mismas reglas', async () => {
    const c = await cliente();
    assert.deepEqual(Object.keys(c).sort(), Object.keys(servidor).sort());
    for (const k of Object.keys(servidor)) {
        if (typeof servidor[k] !== 'function') assert.deepEqual(c[k], servidor[k], k);
    }
});

test('cédula: solo dígitos, sin puntos ni espacios', () => {
    assert.equal(servidor.limpiarCedula(' 14.297.227 '), '14297227');
    assert.equal(servidor.limpiarCedula('1-234-567'), '1234567');
});

test('nombres con mayúscula inicial, partículas en minúscula', () => {
    const { nombrePropio } = servidor;
    assert.equal(nombrePropio('JUAN DE LA CRUZ'), 'Juan de la Cruz');
    assert.equal(nombrePropio('maría  del pilar '), 'María del Pilar');
    assert.equal(nombrePropio('de la torre'), 'De la Torre');
    assert.equal(nombrePropio("McAllister o'neil"), "McAllister O'Neil");
});

test('socio fundador según la fecha de ingreso (hasta el 31 dic 2024)', () => {
    assert.equal(servidor.fundadorPorFecha('2024-12-31'), 'SI');
    assert.equal(servidor.fundadorPorFecha('2025-01-01'), 'NO');
});

test('tasa en porcentaje → decimal; vacío es null; 0 se conserva', () => {
    assert.equal(servidor.tasaADecimal('1,6'), 0.016);
    assert.equal(servidor.tasaADecimal('0'), 0);
    assert.equal(servidor.tasaADecimal(''), null);
    assert.ok(Number.isNaN(servidor.tasaADecimal('abc')));
});

test('fechas: solo fechas reales del calendario', () => {
    assert.equal(servidor.esFechaISO('2026-02-28'), true);
    assert.equal(servidor.esFechaISO('2027-02-30'), false);
    assert.equal(servidor.esFechaISO('15/12/2026'), false);
});

test('alta: campos obligatorios y formatos', () => {
    const e = servidor.validarSocio({ cedula: '12a', name: '', fechaIngreso: '2027-02-30' }, { nuevo: true, hoy: HOY });
    assert.ok(e.cedula && e.name && e.surname1 && e.fechaIngreso);
    const bien = servidor.normalizarSocio({
        cedula: '1.234.567', name: 'ANA maría', surname1: 'pérez', email: ' Ana@Correo.COM ',
        genero: 'f', socioFundador: 'no', estatus: 'Activo', fechaIngreso: '2025-03-01', ciudad: 'bogotá',
    });
    assert.equal(bien.cedula, '1234567');
    assert.equal(bien.name, 'Ana María');
    assert.equal(bien.email, 'ana@correo.com');
    assert.equal(bien.genero, 'F');
    assert.equal(bien.socioFundador, 'NO');
    assert.deepEqual(servidor.validarSocio(bien, { nuevo: true, hoy: HOY }), {});
});

test('alta: límites de fechas, estatus, correo y tasa', () => {
    const base = { cedula: '1234567', name: 'Ana', surname1: 'Pérez', fechaIngreso: '2025-03-01' };
    const v = (extra, op = {}) => servidor.validarSocio({ ...base, ...extra }, { nuevo: true, hoy: HOY, ...op });
    assert.ok(v({ fechaIngreso: '2024-11-30' }).fechaIngreso, 'antes de la constitución');
    assert.ok(v({ fechaIngreso: '2026-12-16' }).fechaIngreso, 'futura');
    assert.ok(v({ fechaBaja: '2025-02-01' }).fechaBaja, 'baja antes del ingreso');
    assert.ok(v({ estatus: 'Inactivo' }).estatus, 'el servidor no acepta «Inactivo»');
    assert.ok(v({ email: 'ana@correo' }).email);
    assert.ok(v({ cedula: '12345' }).cedula, 'muy corta');
    assert.ok(v({ cedula: '12345678901' }).cedula, 'muy larga');
    assert.ok(v({ porcentajePrestamo: 0.2 }).porcentajePrestamo, 'más del 10 %');
    assert.ok(v({ porcentajePrestamo: '12' }, { tasaEnPorcentaje: true }).porcentajePrestamo);
    assert.equal(v({ porcentajePrestamo: '1,6' }, { tasaEnPorcentaje: true }).porcentajePrestamo, undefined);
});

test('edición: solo se valida lo que cambia, así un dato viejo no bloquea', () => {
    const original = { cedula: '14.297.227', name: 'ana', surname1: '', fechaIngreso: '2024-12-01', estatus: 'Activo', porcentajePrestamo: 0.016 };
    const cambios = servidor.soloCambios({ ...original, cedula: '14297227', ciudad: 'Cali', porcentajePrestamo: '0.016' }, original);
    assert.deepEqual(cambios, { ciudad: 'Cali' });
    assert.deepEqual(servidor.validarSocio(cambios, { hoy: HOY, original }), {});
    assert.ok(servidor.validarSocio({ name: '' }, { hoy: HOY, original }).name, 'no se puede vaciar el nombre');
    assert.ok(servidor.validarSocio({ fechaBaja: '2024-11-01' }, { hoy: HOY, original }).fechaBaja);
});

test('el formulario y el servidor responden igual caso por caso', async () => {
    const c = await cliente();
    const casos = [
        [{ cedula: '12a', name: '', fechaIngreso: '2027-02-30' }, { nuevo: true, hoy: HOY }],
        [{ cedula: '1234567', name: 'Ana', surname1: 'Pérez', fechaIngreso: '2025-03-01', estatus: 'Inactivo', email: 'x@y' }, { nuevo: true, hoy: HOY }],
        [{ porcentajePrestamo: '11' }, { hoy: HOY, tasaEnPorcentaje: true, original: { fechaIngreso: '2025-01-01' } }],
    ];
    for (const [datos, op] of casos) {
        assert.deepEqual(c.validarSocio(datos, op), servidor.validarSocio(datos, op));
        assert.deepEqual(c.normalizarSocio(datos), servidor.normalizarSocio(datos));
    }
    for (const n of ['JUAN DE LA CRUZ', "o'neil-garcía", '  la  paz ']) assert.equal(c.nombrePropio(n), servidor.nombrePropio(n));
});
