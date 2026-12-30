/**
 * Pruebas de client/src/utils/ajustesGanancias.js: el estado de cada socio frente al reparto, lo que suma lo marcado,
 * el espejo de la validación del aporte anual y el cuadre del reparto.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * También fija que el cliente y el servidor validan igual el aporte (si no, la pantalla dejaría escribir algo que el
 * servidor rechaza, o al revés).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const servidor = require('../services/ajustesGanancias');

const cargar = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'ajustesGanancias.js')).href);

const filas = [
    { id: 1, fullName: 'Ana', utilidad: 400000 },   // debe penalización sin descontar
    { id: 2, fullName: 'Beto', utilidad: 300000 },  // ya repartido
    { id: 3, fullName: 'Carla', utilidad: 200000 }, // con ajuste
    { id: 4, fullName: 'Dino', utilidad: 100000 },  // pendiente
];
const deudas = { pendientes: [{ clientId: 1, penalizacion: 15000, dias: 15 }], descontadas: [{ clientId: 3, monto: 5000 }] };
const ajustes = {
    repartido: [{ clientId: 2, monto: 300000 }, { clientId: 3, monto: 150000 }],
    conAjuste: [{ clientId: 3, aporteAnual: 50000, ahorro: 150000 }],
};

test('cada socio queda en su estado y solo se marcan los que no tienen ajuste ni deuda', async () => {
    const { estadoDelSocio } = await cargar();
    const r = estadoDelSocio({ filas, deudas, ajustes });
    assert.deepEqual(r.map((s) => s.estado), ['con-deuda', 'repartido', 'con-ajuste', 'pendiente']);
    assert.deepEqual(r.map((s) => s.puedeMarcarse), [false, true, false, true]);
    // La utilidad disponible descuenta la penalización ya cobrada (Carla: 200.000 − 5.000).
    assert.equal(r[2].disponible, 195000);
    assert.equal(r[2].aporteAnual, 50000);
});

test('la selección suma solo las utilidades de los socios que se pueden marcar', async () => {
    const { estadoDelSocio, resumenDeSeleccion } = await cargar();
    const r = estadoDelSocio({ filas, deudas, ajustes });
    assert.deepEqual(resumenDeSeleccion(r, new Set([2, 4])), { cuantos: 2, total: 400000 });
    // Un socio con deuda o con ajuste no entra aunque alguien lo hubiera marcado antes.
    assert.deepEqual(resumenDeSeleccion(r, new Set([1, 3])), { cuantos: 0, total: 0 });
});

test('el cliente valida el aporte exactamente como el servidor', async () => {
    const { validarAporte } = await cargar();
    const casos = [200000, '200000', ' 200000 ', '', null, undefined, 'abc', 0, -5, 1.5, NaN, Infinity, 999999, 1000000, 99999999, 100000000];
    for (const c of casos) {
        for (const disponible of [1000000, 500, 0]) {
            assert.equal(validarAporte(c, disponible).ok, servidor.validarAporte(c, disponible).ok, `${String(c)} con disponible ${disponible}`);
        }
    }
});

test('el efecto del aporte: ahorro + aporte = utilidad y el neto descuenta la penalización', async () => {
    const { efectoDelAporte } = await cargar();
    const e = efectoDelAporte({ utilidad: 1000000, descontado: 45000, aporte: 300000 });
    assert.equal(e.ahorro + e.aporte, 1000000);
    assert.equal(e.neto, 655000);
    const delServidor = servidor.planDelSocio({ utilidad: 1000000, penalizacion: 45000, aporte: 300000 });
    assert.deepEqual(e, { ahorro: delServidor.ahorro, aporte: delServidor.aporte, neto: delServidor.neto }, 'cliente y servidor calculan lo mismo');
});

test('el cuadre del reparto es cero cuando todo está al día y avisa de las líneas desactualizadas', async () => {
    const { estadoDelSocio, cuadreDelReparto } = await cargar();
    const alDia = estadoDelSocio({ filas, deudas: { pendientes: [], descontadas: [] }, ajustes: {
        repartido: [{ clientId: 1, monto: 400000 }, { clientId: 2, monto: 300000 }, { clientId: 3, monto: 150000 }],
        conAjuste: [{ clientId: 3, aporteAnual: 50000, ahorro: 150000 }],
    } });
    const c = cuadreDelReparto(alDia);
    assert.equal(c.utilidades, 1000000);
    assert.equal(c.ahorro, 850000);
    assert.equal(c.aporte, 50000);
    assert.equal(c.pendiente, 100000, 'Dino sigue pendiente');
    assert.equal(c.diferencia, 0);
    assert.equal(c.desactualizados, 0);

    // Si la ganancia subió después de repartir a Beto, su línea queda vieja y el cuadre lo dice.
    const viejo = estadoDelSocio({ filas: filas.map((f) => (f.id === 2 ? { ...f, utilidad: 310000 } : f)), deudas: { pendientes: [], descontadas: [] }, ajustes });
    const c2 = cuadreDelReparto(viejo);
    assert.equal(c2.desactualizados, 1);
    assert.equal(c2.diferencia, 10000);
});

test('los filtros de estado muestran solo ese estado', async () => {
    const { estadoDelSocio, filtrarPorEstado } = await cargar();
    const r = estadoDelSocio({ filas, deudas, ajustes });
    assert.equal(filtrarPorEstado(r, 'todos').length, 4);
    assert.deepEqual(filtrarPorEstado(r, 'pendiente').map((s) => s.nombre), ['Dino']);
    assert.deepEqual(filtrarPorEstado(r, 'con-ajuste').map((s) => s.nombre), ['Carla']);
});
