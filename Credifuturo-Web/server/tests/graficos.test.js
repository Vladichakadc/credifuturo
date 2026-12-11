/**
 * Pruebas de client/src/utils/graficos.js: ejes con números redondos, tendencia contra el mismo tramo del año
 * anterior y el color fijo por concepto. Módulo ESM del cliente, importado dinámicamente.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'graficos.js');
const cargar = () => import(pathToFileURL(RUTA).href);

test('los ejes salen en números redondos y el tope alcanza el máximo', async () => {
    const { ticksBonitos } = await cargar();
    for (const max of [1, 37, 900, 2950000, 3000000, 12345678, 5, 0.4]) {
        const { ticks, tope } = ticksBonitos(max);
        assert.ok(tope >= max, `el tope ${tope} cubre ${max}`);
        assert.equal(ticks[0], 0, 'parte de cero');
        assert.ok(ticks.length <= 7, `no más de 7 marcas (${ticks.length})`);
        const paso = ticks[1] - ticks[0];
        ticks.forEach((t, i) => assert.ok(Math.abs(t - i * paso) < 1e-6, 'marcas equidistantes'));
        const mantisa = paso / 10 ** Math.floor(Math.log10(paso));
        assert.ok([1, 2, 2.5, 5].some((v) => Math.abs(mantisa - v) < 1e-9), `paso ${paso} es 1, 2, 2,5 o 5 por una potencia de diez`);
    }
});

test('el caso que se veía mal: 2,95 M daba marcas de $2,3M y $750k', async () => {
    const { ticksBonitos } = await cargar();
    const { ticks, tope } = ticksBonitos(2950000);
    assert.deepEqual(ticks, [0, 1000000, 2000000, 3000000]);
    assert.equal(tope, 3000000);
});

test('sin datos o con un máximo inválido no revienta', async () => {
    const { ticksBonitos } = await cargar();
    for (const v of [0, -5, NaN, undefined, null]) {
        const { ticks, tope } = ticksBonitos(v);
        assert.ok(ticks.length >= 2 && tope > 0);
    }
});

const fila = (date, amount) => ({ date, amount });

test('la tendencia compara el MISMO tramo: enero → hoy en ambos años', async () => {
    const { tendenciaMismoCorte } = await cargar();
    // Ahorra 100 al mes en 2025 y en 2026; hoy es 7 de agosto de 2026.
    const filas = [];
    for (let m = 1; m <= 12; m++) filas.push(fila(`2025-${String(m).padStart(2, '0')}-05`, 100));
    for (let m = 1; m <= 8; m++) filas.push(fila(`2026-${String(m).padStart(2, '0')}-05`, 100));
    const t = tendenciaMismoCorte(filas, '2026-08-07');
    assert.equal(t.actual, 800);
    assert.equal(t.previo, 800, 'el 2025 solo cuenta hasta el 7 de agosto: 8 meses, no 12');
    assert.equal(t.pct, 0, 'ahorrando igual no hay caída: el error de calendario daría -33 %');
});

test('un movimiento posterior al corte del año anterior no cuenta', async () => {
    const { tendenciaMismoCorte } = await cargar();
    const t = tendenciaMismoCorte([fila('2025-08-07', 50), fila('2025-08-08', 999), fila('2026-08-07', 100)], '2026-08-07');
    assert.equal(t.previo, 50);
    assert.equal(t.actual, 100);
    assert.equal(t.pct, 100);
});

test('sin nada comparable en el año anterior no hay porcentaje', async () => {
    const { tendenciaMismoCorte } = await cargar();
    assert.equal(tendenciaMismoCorte([fila('2026-03-05', 100)], '2026-08-07').pct, null);
    assert.equal(tendenciaMismoCorte([], '2026-08-07').pct, null);
    assert.equal(tendenciaMismoCorte(null, '2026-08-07').actual, 0);
});

test('las devoluciones (importes negativos) restan', async () => {
    const { tendenciaMismoCorte } = await cargar();
    const t = tendenciaMismoCorte([fila('2026-02-05', 300), fila('2026-03-05', -100), fila('2025-02-05', 100)], '2026-08-07');
    assert.equal(t.actual, 200);
});

test('el texto del tramo', async () => {
    const { textoCorte } = await cargar();
    assert.equal(textoCorte('2026-12-07'), '1 de enero al 7 de diciembre');
});

test('hay un color por concepto y no se repiten', async () => {
    const { COLOR_CONCEPTO } = await cargar();
    const hex = Object.values(COLOR_CONCEPTO).map((c) => c.hex);
    assert.equal(new Set(hex).size, hex.length);
    assert.ok(['ahorro', 'aporte', 'prestamo', 'mora', 'nu', 'ganancia'].every((k) => COLOR_CONCEPTO[k]));
});

test('variacionPct: null sin base, nunca infinito', async () => {
    const { variacionPct } = await cargar();
    assert.equal(variacionPct(120, 100), 20);
    assert.equal(variacionPct(80, 100), -20);
    assert.equal(variacionPct(50, 0), null);
    assert.equal(variacionPct(50, undefined), null);
});

test('semaforoMora: umbrales 5 % y 10 %', async () => {
    const { semaforoMora } = await cargar();
    assert.equal(semaforoMora(0), 'ok');
    assert.equal(semaforoMora(4.99), 'ok');
    assert.equal(semaforoMora(5), 'atencion');
    assert.equal(semaforoMora(9.99), 'atencion');
    assert.equal(semaforoMora(10), 'alerta');
    assert.equal(semaforoMora(NaN), 'sin-dato');
});

test('cascada: cada paso se apila sobre el anterior y cierra en el total', async () => {
    const { cascada } = await cargar();
    const { barras, total } = cascada([{ clave: 'a', etiqueta: 'A', valor: 100 }, { clave: 'b', etiqueta: 'B', valor: 50 }, { clave: 'c', etiqueta: 'C', valor: 25 }]);
    assert.equal(total, 175);
    assert.deepEqual(barras.map((b) => b.base), [0, 100, 150, 0]);
    assert.deepEqual(barras.map((b) => b.valor), [100, 50, 25, 175]);
    assert.equal(barras[3].total, true);
});

test('cascada: un componente negativo baja el acumulado y no cruza el eje', async () => {
    const { cascada } = await cargar();
    const { barras, total } = cascada([{ clave: 'a', etiqueta: 'A', valor: 100 }, { clave: 'b', etiqueta: 'B', valor: -30 }]);
    assert.equal(total, 70);
    assert.equal(barras[1].negativo, true);
    assert.equal(barras[1].base, 70);
    assert.equal(barras[1].valor, 30);
    const q = cascada([{ clave: 'x', etiqueta: 'X', valor: -50 }]);
    assert.equal(q.barras[1].valor, 0);
    assert.ok(q.barras.every((b) => b.base >= 0 && b.valor >= 0));
});

test('cascada: valores no numéricos cuentan cero y sin pasos hay solo el total', async () => {
    const { cascada } = await cargar();
    assert.equal(cascada([{ clave: 'a', etiqueta: 'A', valor: 'x' }, { clave: 'b', etiqueta: 'B', valor: undefined }]).total, 0);
    assert.equal(cascada([]).barras.length, 1);
});

test('los colores de marca son los de tailwind', async () => {
    const { COLOR_MARCA } = await cargar();
    assert.equal(COLOR_MARCA.primario, '#166534');
    assert.equal(COLOR_MARCA.profundo, '#052e16');
});

const cuotaP = (n, estado, valor, interes, extra = {}) => ({ id: n, itemQuantity: n, estado, valorCuotaVariable: valor, valorInteresesAmortizados: interes, mesPago: 'Enero', fechaPagoMax: '2026-01-10', ...extra });

test('amortización: cada cuota es capital + intereses y separa pagadas de pendientes', async () => {
    const { amortizacionDePrestamo } = await cargar();
    const r = amortizacionDePrestamo([cuotaP(2, 'Pendiente', 260000, 10000), cuotaP(1, 'Pago', 264000, 14000)]);
    assert.deepEqual(r.barras.map((b) => b.n), [1, 2]);
    assert.equal(r.barras[0].capital, 250000);
    assert.equal(r.barras[0].capitalPagado, 250000);
    assert.equal(r.barras[1].capitalPendiente, 250000);
    assert.equal(r.pagadas, 1);
    assert.equal(r.total, 2);
    assert.equal(r.capitalPendiente, 250000);
    assert.equal(r.interesPendiente, 10000);
});

test('amortización: una cuota prepagada cuenta como pagada y el interés no pasa de la cuota', async () => {
    const { amortizacionDePrestamo } = await cargar();
    const r = amortizacionDePrestamo([cuotaP(1, 'Pendiente', 100000, 900000, { esPrepago: true }), cuotaP(2, 'Pendiente', 100000, -5)]);
    assert.equal(r.barras[0].pagada, true);
    assert.equal(r.barras[0].interes, 100000);
    assert.equal(r.barras[0].capital, 0);
    assert.equal(r.barras[1].interes, 0);
    assert.equal(r.pagadas, 1);
});

test('amortización: la etiqueta lleva mes y año, o la cuota si no se pueden leer', async () => {
    const { amortizacionDePrestamo } = await cargar();
    const r = amortizacionDePrestamo([cuotaP(1, 'Pago', 1, 0, { mesPago: 'Septiembre', fechaPagoMax: '2026-09-10' }), cuotaP(2, 'Pago', 1, 0, { mesPago: null, fechaPagoMax: null })]);
    assert.equal(r.barras[0].etiqueta, 'Sep 26');
    assert.equal(r.barras[1].etiqueta, 'C2');
    assert.equal(amortizacionDePrestamo(null).total, 0);
});

test('acumulado: suma mes a mes por fecha de llegada y no deja huecos', async () => {
    const { acumuladoMensual } = await cargar();
    const r = acumuladoMensual([{ date: '2026-01-05', amount: 100 }, { date: '2026-01-20', amount: 50 }, { date: '2026-04-05', amount: 200 }], '2026-05-10');
    assert.deepEqual(r.serie.map((s) => s.label), ['Ene 26', 'Feb 26', 'Mar 26', 'Abr 26', 'May 26']);
    assert.deepEqual(r.serie.map((s) => s.acum), [150, 150, 150, 350, 350]);
    assert.equal(r.total, 350);
});

test('acumulado: una devolución baja la línea y las fechas ilegibles se ignoran', async () => {
    const { acumuladoMensual } = await cargar();
    const r = acumuladoMensual([{ date: '2026-01-05', amount: 300 }, { date: '2026-02-05', amount: -100 }, { date: null, amount: 999 }, { date: '2026-02-09', amount: 'x' }], '2026-02-20');
    assert.deepEqual(r.serie.map((s) => s.acum), [300, 200]);
});

test('acumulado: cruza el año y sin movimientos no hay serie', async () => {
    const { acumuladoMensual } = await cargar();
    const r = acumuladoMensual([{ date: '2025-11-05', amount: 10 }], '2026-02-01');
    assert.deepEqual(r.serie.map((s) => s.label), ['Nov 25', 'Dic 25', 'Ene 26', 'Feb 26']);
    assert.equal(acumuladoMensual([], '2026-02-01').serie.length, 0);
});

test('cupo: deuda + disponible = cupo y los porcentajes suman 100', async () => {
    const { repartoDelCupo } = await cargar();
    const r = repartoDelCupo(3000000, 750000);
    assert.equal(r.disponible, 2250000);
    assert.equal(r.pctDeuda, 25);
    assert.equal(r.pctDisponible, 75);
    assert.equal(r.excedido, 0);
});

test('cupo: una deuda mayor que el cupo no dibuja más de 100 % y lo dice aparte', async () => {
    const { repartoDelCupo } = await cargar();
    const r = repartoDelCupo(1000000, 1400000);
    assert.equal(r.disponible, 0);
    assert.equal(r.pctDeuda, 100);
    assert.equal(r.excedido, 400000);
});

test('cupo: sin ahorro no hay cupo ni barra, y la deuda se informa', async () => {
    const { repartoDelCupo } = await cargar();
    const r = repartoDelCupo(0, 500000);
    assert.equal(r.sinCupo, true);
    assert.equal(r.excedido, 500000);
    assert.equal(repartoDelCupo(null, null).sinCupo, true);
});

const comp = (key, pts, max) => ({ key, label: key, pts, max, hint: '' });

test('desglose del score: estado por componente y penalizaciones aparte', async () => {
    const { desgloseScore } = await cargar();
    const r = desgloseScore([comp('capacidad', 35, 35), comp('cumplimiento', 20, 35), comp('antiguedad', 2, 10), comp('penalizaciones', -4, 0)]);
    assert.deepEqual(r.filas.map((f) => f.estado), ['pleno', 'parcial', 'bajo']);
    assert.equal(desgloseScore([comp('x', 31.4, 35)]).filas[0].estado, 'alto');
    assert.equal(r.penalizacion, -4);
    assert.equal(r.maximo, 80);
    assert.equal(r.filas.length, 3);
});

test('desglose del score: la oportunidad es el componente con más puntos por ganar', async () => {
    const { desgloseScore } = await cargar();
    const r = desgloseScore([comp('a', 35, 35), comp('b', 20, 35), comp('c', 2, 10)]);
    assert.equal(r.oportunidad.key, 'b');
    assert.equal(r.oportunidad.falta, 15);
    assert.equal(desgloseScore([comp('a', 35, 35)]).oportunidad, null);
    assert.equal(desgloseScore(null).filas.length, 0);
});

test('acomodarEtiqueta: una cifra que no cabe se achica y luego se escalona, nunca se esconde', async () => {
    const { acomodarEtiqueta } = await cargar();
    // Cabe: queda igual.
    assert.deepEqual(acomodarEtiqueta({ texto: '$1.234.567', fontSize: 10, index: 1, cuantos: 4, lienzo: 700 }), { tamano: 10, subir: 0 });
    // Sin datos del lienzo no se toca.
    assert.deepEqual(acomodarEtiqueta({ texto: '$1.234.567', fontSize: 10, index: 1, cuantos: 12, lienzo: 0 }), { tamano: 10, subir: 0 });
    // Un poco justo: letra más chica, sin escalonar.
    const justo = acomodarEtiqueta({ texto: '$1.234.567', fontSize: 10, index: 1, cuantos: 12, lienzo: 760 });
    assert.ok(justo.tamano < 10 && justo.tamano >= 7);
    assert.equal(justo.subir, 0);
    // Doce meses en un teléfono: se escalonan; las pares abajo, las impares un renglón arriba.
    const par = acomodarEtiqueta({ texto: '$12.345.678', fontSize: 10, index: 0, cuantos: 12, lienzo: 360 });
    const impar = acomodarEtiqueta({ texto: '$12.345.678', fontSize: 10, index: 1, cuantos: 12, lienzo: 360 });
    assert.equal(par.subir, 0);
    assert.ok(impar.subir > 0);
    assert.ok(par.tamano >= 7);
});

