/**
 * Soporte de registro que le llega al gerente por cada ahorro, aporte o préstamo
 * (services/comprobanteRegistro.js): datos, correo en HTML y PDF.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Sin base de datos ni correo: funciones puras.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../services/comprobanteRegistro');

const socio = { name: 'José', surname1: 'Peña', surname2: 'Ruiz', cedula: '79863805' };
const ahora = new Date('2026-12-15T15:32:00Z'); // 10:32 en Colombia

const ahorro = {
    externalId: 'AM345', amount: 150000, valorAhorrado: 150000, date: '2026-12-15', status: 'Abono',
    mesAbonado: 12, anioAbonado: 2026, banco: 'Nequi', numeroTransaccion: 'M123', type: 'Mensual',
    penalizacion: 'NO', observaciones: '',
};

test('formatos: pesos y fechas como en el resto de la app', () => {
    assert.equal(s.pesos(1234567.6), '$1.234.568');
    assert.equal(s.pesos(-5000), '-$5.000');
    assert.equal(s.pesos(0), '$0');
    assert.equal(s.fechaLarga('2026-01-01'), '1 de enero de 2026');
    assert.equal(s.momentoColombia(ahora), '15 de diciembre de 2026, 10:32');
});

test('un ahorro mensual lleva socio, concepto, cuota, banco y transacción', () => {
    const d = s.datosDeAhorro(ahorro, socio, { registradoPor: 'Vladimir', ahora });
    assert.equal(d.tipo, 'Ahorro');
    assert.equal(d.numero, 'AM345');
    assert.equal(d.socio, 'José Peña Ruiz');
    assert.equal(d.monto, 150000);
    const filas = Object.fromEntries(d.filas);
    assert.equal(filas['Concepto'], 'Abono');
    assert.equal(filas['Cuota de'], 'diciembre de 2026');
    assert.equal(filas['Banco'], 'Nequi');
    assert.equal(filas['N.º de transacción'], 'M123');
    assert.equal(filas['Penalización'], undefined, 'sin mora no aparece la fila');
    assert.equal(filas['Valor ahorrado'], undefined, 'si es igual al valor registrado no se repite');
});

test('un aporte se titula Aporte; una mora y un retiro se ven tal cual', () => {
    assert.equal(s.datosDeAhorro({ ...ahorro, type: 'Aporte Inicial' }, socio).tipo, 'Aporte');
    const conMora = s.datosDeAhorro({ ...ahorro, penalizacion: 'SI', valorAPenalizar: 4500, diasPenalizacion: 3, valorAhorrado: 145500 }, socio);
    const filas = Object.fromEntries(conMora.filas);
    assert.equal(filas['Penalización'], '$4.500 por 3 día(s) de mora');
    assert.equal(filas['Valor ahorrado'], '$145.500');
    const retiro = s.datosDeAhorro({ ...ahorro, amount: -200000, status: 'Retiro' }, socio);
    assert.equal(retiro.tipo, 'Movimiento de ahorro');
    assert.equal(retiro.montoEtiqueta, 'Valor que sale del ahorro');
});

test('un préstamo lleva plazo, interés, primera cuota y el neto de un retanqueo', () => {
    const d = s.datosDePrestamo(
        { idVm: 'SOL88', valorPrestado: 2000000, cuotas: 6, interesMensual: 0.015, fechaPrestamo: '2026-12-15', banco: 'Bancolombia' },
        socio,
        { schedule: [{ valorCuotaVariable: 363333.33, fechaPagoMax: '2027-01-15' }], refinanciacion: { netoEntregado: -50000 } }
    );
    assert.equal(d.tipo, 'Préstamo');
    const filas = Object.fromEntries(d.filas);
    assert.equal(filas['Plazo'], '6 cuota(s) mensuales');
    assert.equal(filas['Interés'], '1,5% mensual');
    assert.equal(filas['Primera cuota'], '$363.333, hasta el 15 de enero de 2027');
    assert.equal(filas['Retanqueo'], 'El socio debe consignar $50.000');
});

test('asunto y nombre del PDF', () => {
    const d = s.datosDeAhorro(ahorro, socio);
    assert.equal(s.asuntoComprobante(d), '[Credifuturo] Soporte de ahorro AM345 · José Peña Ruiz · $150.000');
    assert.equal(s.nombreArchivoComprobante(s.datosDePrestamo({ idVm: 'SOL88', valorPrestado: 1 }, socio)), 'soporte-prestamo-sol88.pdf');
});

test('el HTML lleva los datos y no deja pasar etiquetas escritas en las observaciones', () => {
    const d = s.datosDeAhorro({ ...ahorro, observaciones: '<script>alert(1)</script> pagó & listo' }, socio, { registradoPor: 'Vladimir', ahora });
    const html = s.htmlComprobante(d);
    assert.ok(html.includes('$150.000'));
    assert.ok(html.includes('José Peña Ruiz'));
    assert.ok(html.includes('#166534'), 'colores de Credifuturo');
    assert.ok(html.includes('Registrado por Vladimir el 15 de diciembre de 2026, 10:32'));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; pagó &amp; listo'));
});

test('el PDF es un PDF válido: tablas de posiciones correctas y tildes en Latin-1', () => {
    const d = s.datosDeAhorro({ ...ahorro, observaciones: 'Nota (con paréntesis) — y raya\\ larga '.repeat(30) }, socio, { ahora });
    const pdf = s.pdfComprobante(d);
    const texto = pdf.toString('latin1');
    assert.ok(texto.startsWith('%PDF-1.4'));
    assert.ok(texto.trimEnd().endsWith('%%EOF'));
    // Cada entrada de la tabla xref apunta al inicio de su objeto.
    const xref = parseInt(/startxref\n(\d+)/.exec(texto)[1], 10);
    assert.equal(texto.slice(xref, xref + 4), 'xref');
    const entradas = texto.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l));
    entradas.forEach((l, i) => {
        const pos = parseInt(l.slice(0, 10), 10);
        assert.equal(texto.slice(pos, pos + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`);
    });
    // El largo declarado del contenido coincide con el real.
    const largo = parseInt(/\/Length (\d+)/.exec(texto)[1], 10);
    const inicio = texto.indexOf('stream\n') + 'stream\n'.length;
    assert.equal(texto.indexOf('\nendstream', inicio) - inicio, largo);
    // «José Peña» va en Latin-1 (é = 0xE9, ñ = 0xF1), y la raya larga se cambia por un guion.
    assert.ok(pdf.includes(Buffer.from('Jos\xe9 Pe\xf1a', 'latin1')));
    assert.ok(!texto.includes('—'));
    assert.ok(texto.includes('\\(con par\xe9ntesis\\)'), 'los paréntesis van escapados');
});

test('el texto del PDF reemplaza lo que Helvetica no puede dibujar', () => {
    assert.equal(s.textoPdf('a — b → c 😀'), 'a - b -> c ?');
    assert.equal(s.textoPdf('x\ny'), 'x y');
    assert.deepEqual(s.partirLineas('uno dos tres cuatro', 8), ['uno dos', 'tres', 'cuatro']);
});
