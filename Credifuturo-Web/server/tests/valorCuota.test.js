/**
 * Pruebas de client/src/utils/valorCuota.js: el aviso del formulario de pagos cuando
 * alguien escribe en «Valor de la cuota» lo que el socio pagó.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Nació del caso SOL26 (11 dic 2026): $160.000 pagados sobre una cuota que el
 * cronograma valoraba en $156.571,43 y anotados también como valor de la cuota. Las
 * cifras son las del registro del servidor.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'valorCuota.js');
const cargar = () => import(pathToFileURL(RUTA).href);

const r2 = (n) => parseFloat(Number(n).toFixed(2));

/** Préstamo de $1.000.000 a 7 cuotas al 1,6 %, recién desembolsado. */
function sol26() {
    const filas = []; let saldo = 1000000; const cap = 1000000 / 7;
    for (let k = 1; k <= 7; k++) {
        const interes = r2(saldo * 0.016);
        const sf = k === 7 ? 0 : r2(saldo - cap);
        filas.push({ id: 100 + k, itemQuantity: k, saldoInicial: r2(saldo), valorInteresesAmortizados: interes, valorCuotaVariable: r2(saldo - sf + interes), saldoFinal: sf, esPrepago: false });
        saldo = sf;
    }
    return filas;
}

test('lo que el cronograma le pide a la cuota 2 de SOL26 son $156.571,43', async () => {
    const { valorSegunCronograma } = await cargar();
    const filas = sol26();
    assert.equal(valorSegunCronograma(filas, 102), 156571.43);
    assert.equal(valorSegunCronograma(filas, 101), 158857.14);
});

test('la última cuota no tiene siguiente que mida su amortización', async () => {
    const { valorSegunCronograma } = await cargar();
    assert.equal(valorSegunCronograma(sol26(), 107), null);
    assert.equal(valorSegunCronograma([], 1), null);
    assert.equal(valorSegunCronograma(sol26(), 999), null);
});

test('una cuota que sobró tras un abono no cuenta como siguiente', async () => {
    const { valorSegunCronograma } = await cargar();
    const filas = sol26();
    // La 7 quedó cancelada por prepago: la 6 pasa a ser la última viva.
    Object.assign(filas[6], { saldoInicial: 0, valorInteresesAmortizados: 0, valorCuotaVariable: 0, saldoFinal: 0, esPrepago: true });
    assert.equal(valorSegunCronograma(filas, 106), null);
});

test('escribir lo pagado como valor de la cuota avisa, con la cifra que pide el cronograma', async () => {
    const { avisoValorEscrito } = await cargar();
    const aviso = avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 156571.43, valorEscrito: '160000', pagado: '160000' });
    assert.ok(aviso, 'debe avisar');
    assert.equal(aviso.valorCronograma, 156571.43);
    assert.equal(aviso.sobra, 3428.57);
    assert.match(aviso.texto, /\$156\.571/);
    assert.match(aviso.texto, /\$3\.429 de más/);
});

test('no avisa si no tocó el valor: una carga histórica rara no molesta cada vez que se abre', async () => {
    const { avisoValorEscrito } = await cargar();
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 160000, valorEscrito: '160000', pagado: '160000' }), null);
});

test('no avisa si el valor escrito es el del cronograma, aunque el pago sea mayor', async () => {
    const { avisoValorEscrito } = await cargar();
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 160000, valorEscrito: '156571.43', pagado: '160000' }), null);
});

test('no avisa cuando lo escrito no esconde ningún pago de más', async () => {
    const { avisoValorEscrito } = await cargar();
    // Bajó el valor y el pago sigue por debajo de lo que el cronograma pide.
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 156571.43, valorEscrito: '150000', pagado: '156000' }), null);
    // Sin pago anotado o sin valor, nada que avisar.
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 156571.43, valorEscrito: '160000', pagado: '' }), null);
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 102, valorGuardado: 156571.43, valorEscrito: '', pagado: '160000' }), null);
});

test('en la última cuota no hay con qué comparar y no se avisa', async () => {
    const { avisoValorEscrito } = await cargar();
    assert.equal(avisoValorEscrito({ cuotasDelPrestamo: sol26(), cuotaId: 107, valorGuardado: 145142.86, valorEscrito: '160000', pagado: '160000' }), null);
});
