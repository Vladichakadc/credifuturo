/**
 * Pruebas de las cifras de «Mis Créditos» (client/src/utils/misCreditos.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Lo central: la deuda que ve el socio en Mis Créditos es la MISMA de `services/deuda.js` (Mi Panel, ficha
 * del admin). Antes la página leía `loan.saldoPendiente`, un campo que no existe, y mostraba todo lo
 * prestado como pendiente y un avance de 100 % en cualquier crédito vigente.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { pendienteDePrestamo } = require('../services/deuda');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'misCreditos.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const HOY = '2026-12-13';

// Préstamo de $1.200.000 a 4 cuotas (sistema alemán: capital fijo $300.000, interés 1,5 % sobre el saldo).
const cuota = (n, fecha, estado, extra = {}) => {
    const saldoInicial = 1200000 - 300000 * (n - 1);
    const interes = Math.round(saldoInicial * 0.015);
    return {
        id: 100 + n, idVm: 'VM-1', itemQuantity: n, fechaPagoMax: fecha, estado,
        saldoInicial, valorInteresesAmortizados: interes, valorCuotaVariable: 300000 + interes,
        valorCuotaPago: estado === 'Pago' ? 300000 + interes : 0, saldoFinal: saldoInicial - 300000, ...extra,
    };
};
const prestamo = { idVm: 'VM-1', estado: 'Vigente', valorPrestado: 1200000, fechaPrestamo: '2026-08-20', interesMensual: '0.0150', cuotas: 4 };
const cuotas = [
    cuota(1, '2026-09-30', 'Pago'),
    cuota(2, '2026-10-31', 'Pago'),
    cuota(3, '2026-11-30', 'Pendiente'), // ya pasó: vencida
    cuota(4, '2026-12-31', 'Pendiente'),
];

test('la deuda de un préstamo es la misma de services/deuda.js', async () => {
    const { resumenPrestamo } = await cargar();
    const r = resumenPrestamo(prestamo, cuotas, HOY);
    const d = pendienteDePrestamo(cuotas);
    assert.equal(r.capitalPendiente, d.capital);
    assert.equal(r.interesesPorPagar, d.intereses);
    assert.equal(r.abonado, d.abonado);
    assert.equal(r.deuda, d.total);
    assert.equal(r.capitalPendiente, 600000);
});

test('con un abono parcial a una cuota pendiente, la deuda también coincide', async () => {
    const { resumenPrestamo } = await cargar();
    const conAbono = cuotas.map((c) => (c.itemQuantity === 3 ? { ...c, estado: 'Abono', valorCuotaPago: 100000 } : c));
    const r = resumenPrestamo(prestamo, conAbono, HOY);
    const d = pendienteDePrestamo(conAbono);
    assert.equal(r.deuda, d.total);
    assert.equal(r.abonado, 100000);
});

test('el avance es el capital pagado sobre lo prestado (antes salía 100 % siempre)', async () => {
    const { resumenPrestamo } = await cargar();
    const r = resumenPrestamo(prestamo, cuotas, HOY);
    assert.equal(r.capitalPagado, 600000);
    assert.equal(r.avance, 0.5);
    assert.equal(r.cuotasPagadas, 2);
    assert.equal(r.cuotasTotal, 4);
});

test('una cuota sin pagar con fecha pasada está vencida; la próxima es la más antigua sin pagar', async () => {
    const { resumenPrestamo, estadoCuota } = await cargar();
    assert.equal(estadoCuota(cuotas[0], HOY), 'pagada');
    assert.equal(estadoCuota(cuotas[2], HOY), 'vencida');
    assert.equal(estadoCuota(cuotas[3], HOY), 'por_pagar');
    assert.equal(estadoCuota({ ...cuotas[3], estado: 'Mora' }, HOY), 'vencida');
    const r = resumenPrestamo(prestamo, cuotas, HOY);
    assert.equal(r.vencido.n, 1);
    assert.equal(r.vencido.monto, cuotas[2].valorCuotaVariable);
    assert.equal(r.proxima.fecha, '2026-11-30');
    assert.equal(r.fechaFin, '2026-12-31');
});

test('la cuota que vence hoy todavía no está vencida', async () => {
    const { estadoCuota } = await cargar();
    assert.equal(estadoCuota({ estado: 'Pendiente', fechaPagoMax: HOY }, HOY), 'por_pagar');
});

test('un préstamo cancelado no debe nada aunque tenga cuotas sin marcar', async () => {
    const { resumenPrestamo } = await cargar();
    const r = resumenPrestamo({ ...prestamo, estado: 'Cancelado' }, cuotas, HOY);
    assert.equal(r.vivo, false);
    assert.equal(r.deuda, 0);
    assert.equal(r.proxima, null);
    assert.equal(r.vencido.n, 0);
});

test('un préstamo vivo sin cuotas cargadas cuenta por lo prestado y se marca estimado', async () => {
    const { resumenPrestamo } = await cargar();
    const r = resumenPrestamo({ ...prestamo, idVm: 'VM-9' }, [], HOY);
    assert.equal(r.estimado, true);
    assert.equal(r.capitalPendiente, 1200000);
    assert.equal(r.deuda, 1200000);
});

test('el resumen suma solo préstamos vivos en la deuda y todos en lo desembolsado', async () => {
    const { resumenCreditos } = await cargar();
    const viejo = { idVm: 'VM-0', estado: 'Cancelado', valorPrestado: 500000, fechaPrestamo: '2025-01-10' };
    const viejas = [{ idVm: 'VM-0', itemQuantity: 1, estado: 'Pago', fechaPagoMax: '2025-02-10', saldoInicial: 500000, valorInteresesAmortizados: 7500, valorCuotaVariable: 507500, valorCuotaPago: 507500 }];
    const r = resumenCreditos([prestamo, viejo], [...cuotas, ...viejas], HOY);
    assert.equal(r.prestamos, 2);
    assert.equal(r.vivos, 1);
    assert.equal(r.totalDesembolsado, 1700000);
    assert.equal(r.deuda.total, pendienteDePrestamo(cuotas).total);
    assert.equal(r.estadoPagos, 'vencido');
    assert.equal(r.filas[0].idVm, 'VM-1', 'los vivos van primero');
    assert.equal(r.interesesPagados, cuotas[0].valorInteresesAmortizados + cuotas[1].valorInteresesAmortizados + 7500);
    assert.equal(r.proxima.dias, -13);
});

test('sin préstamos vivos el estado de pagos es «sin deuda»', async () => {
    const { resumenCreditos } = await cargar();
    const r = resumenCreditos([{ ...prestamo, estado: 'Cancelado' }], cuotas, HOY);
    assert.equal(r.estadoPagos, 'sin_deuda');
    assert.equal(r.avance, null);
});

test('el calendario reconcilia: vencido + meses + más adelante = lo que falta pagar', async () => {
    const { calendarioPagos } = await cargar();
    const lejana = cuota(4, '2028-03-31', 'Pendiente', { id: 999, itemQuantity: 5 });
    const c = calendarioPagos([...cuotas, lejana], HOY, { meses: 12 });
    const faltante = [cuotas[2], cuotas[3], lejana].reduce((t, x) => t + x.valorCuotaVariable, 0);
    assert.equal(c.total, faltante);
    assert.equal(c.vencido.capital + c.vencido.interes, cuotas[2].valorCuotaVariable);
    const dic = c.barras.find((b) => b.clave === '2026-12');
    assert.equal(dic.capital, 300000);
    assert.equal(dic.interes, cuotas[3].valorInteresesAmortizados);
    assert.equal(c.despues.cuotas, 1);
    assert.equal(c.barras.length, 12);
    assert.equal(c.barras[11].clave, '2027-11');
});

test('en el calendario, lo abonado a una cuota se descuenta primero de intereses', async () => {
    const { calendarioPagos } = await cargar();
    const c4 = { ...cuotas[3], estado: 'Abono', valorCuotaPago: 1000 };
    const c = calendarioPagos([c4], HOY);
    const dic = c.barras.find((b) => b.clave === '2026-12');
    assert.equal(dic.interes, c4.valorInteresesAmortizados - 1000);
    assert.equal(dic.capital, 300000);
});

test('el calendario ignora préstamos que no están vivos cuando se le pasa la lista', async () => {
    const { calendarioPagos } = await cargar();
    const c = calendarioPagos(cuotas, HOY, { vivos: new Set(['OTRO']) });
    assert.equal(c.total, 0);
});

test('filtros: vacío = sin filtro; dentro de un filtro, unión; entre filtros, intersección', async () => {
    const { filtrarCreditos } = await cargar();
    const otro = { idVm: 'VM-2', estado: 'Cancelado', valorPrestado: 400000, fechaPrestamo: '2025-03-01' };
    const pagosOtro = [{ idVm: 'VM-2', itemQuantity: 1, estado: 'Pago', fechaPagoMax: '2025-04-01', valorCuotaVariable: 406000 }];
    const loans = [prestamo, otro];
    const pays = [...cuotas, ...pagosOtro];

    const todo = filtrarCreditos(loans, pays, {}, HOY);
    assert.equal(todo.loans.length, 2);
    assert.equal(todo.cuotas.length, 5);

    const union = filtrarCreditos(loans, pays, { prestamos: ['VM-1', 'VM-2'] }, HOY);
    assert.equal(union.loans.length, 2);

    const inter = filtrarCreditos(loans, pays, { prestamos: ['VM-1', 'VM-2'], estados: ['Vigente'] }, HOY);
    assert.deepEqual(inter.loans.map((l) => l.idVm), ['VM-1']);
    assert.equal(inter.payments.length, 4, 'las cuotas siguen a su préstamo');

    const anio = filtrarCreditos(loans, pays, { anios: ['2025'] }, HOY);
    assert.deepEqual(anio.loans.map((l) => l.idVm), ['VM-2']);
});

test('los filtros de cuota recortan la lista de cuotas pero no los préstamos ni sus cuotas completas', async () => {
    const { filtrarCreditos } = await cargar();
    const r = filtrarCreditos([prestamo], cuotas, { estadosCuota: ['vencida', 'por_pagar'] }, HOY);
    assert.equal(r.loans.length, 1);
    assert.equal(r.payments.length, 4);
    assert.equal(r.cuotas.length, 2);
    const anio = filtrarCreditos([prestamo], cuotas, { aniosCuota: ['2027'] }, HOY);
    assert.equal(anio.cuotas.length, 0);
});

test('tasa efectiva anual de una tasa mensual', async () => {
    const { tasaEfectivaAnual } = await cargar();
    assert.ok(Math.abs(tasaEfectivaAnual(0.015) - 0.1956) < 0.0001);
    assert.equal(tasaEfectivaAnual(0), 0);
});

test('«Ver cuotas» solo recorta las cuotas del préstamo elegido y deja los préstamos como están', async () => {
    const { cuotasDelElegido } = await cargar();
    const loans = [{ idVm: 'VM-1' }, { idVm: 'VM-2' }];
    const cuotas = [cuota(1, '2026-10-05', 'Pago'), { ...cuota(1, '2026-11-05', 'Pendiente'), id: 201, idVm: 'VM-2' }];
    const sinElegir = cuotasDelElegido(cuotas, '', loans);
    assert.equal(sinElegir.elegido, '');
    assert.equal(sinElegir.cuotas.length, 2);
    const conElegido = cuotasDelElegido(cuotas, 'VM-2', loans);
    assert.equal(conElegido.elegido, 'VM-2');
    assert.deepEqual(conElegido.cuotas.map((c) => c.id), [201]);
    assert.equal(loans.length, 2, 'la lista de préstamos no se toca');
    // Si otro filtro sacó el préstamo elegido, la tabla vuelve a mostrar todas las cuotas.
    const fuera = cuotasDelElegido(cuotas, 'VM-2', [{ idVm: 'VM-1' }]);
    assert.equal(fuera.elegido, '');
    assert.equal(fuera.cuotas.length, 2);
});
