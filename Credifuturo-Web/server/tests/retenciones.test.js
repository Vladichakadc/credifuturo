/**
 * Lo retenido del reparto (services/retenciones.js): qué cifras se guardan en la
 * tabla RetencionesReparto y cómo se suman para la tarjeta «Total retenido».
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const reparto = require('../services/reparto');
const { fotoDeRetencion, esLaMisma, totalizar, porDestino } = require('../services/retenciones');

const socios = [
    { id: 1, capitalPonderado: 1_000_000, aperturaPermanente: 0 },
    { id: 2, capitalPonderado: 3_000_000, aperturaPermanente: 0 },
    { id: 3, capitalPonderado: 6_000_000, aperturaPermanente: 0 },
];

test('porcentaje general: retiene antes de repartir y la resta cuadra', () => {
    const retencion = { tipo: 'porcentaje', valor: 10, alcance: 'general', destino: 'Fondo de reserva' };
    const r = reparto.construirReparto(socios, { monto: 1_000_000, retencion });
    const f = fotoDeRetencion(r, retencion);
    assert.equal(f.ganancia, 1_000_000);
    assert.equal(f.montoRetenido, 100_000);
    assert.equal(f.aRepartir, 900_000);
    assert.equal(f.alcance, 'general');
    assert.equal(f.destino, 'Fondo de reserva');
    assert.equal(f.montoRetenido + f.aRepartir, f.ganancia);
});

test('valor fijo general', () => {
    const retencion = { tipo: 'valor', valor: 250_000, alcance: 'general', destino: 'Gastos de asamblea' };
    const f = fotoDeRetencion(reparto.construirReparto(socios, { monto: 1_000_000, retencion }), retencion);
    assert.equal(f.tipo, 'valor');
    assert.equal(f.montoRetenido, 250_000);
    assert.equal(f.aRepartir, 750_000);
});

test('por socio: suma lo que de verdad se le cobró a cada uno', () => {
    const retencion = { tipo: 'valor', valor: 50_000, alcance: 'porSocio', destino: 'Navidad' };
    // El socio 1 solo recibe 100.000 brutos; 50.000 a cada uno = 150.000.
    const r = reparto.construirReparto(socios, { monto: 1_000_000, retencion });
    assert.equal(r.retenido, 0, 'por socio no sale de la bolsa');
    const f = fotoDeRetencion(r, retencion);
    assert.equal(f.alcance, 'porSocio');
    assert.equal(f.montoRetenido, r.filas.reduce((s, x) => s + x.aporteGeneral, 0));
    assert.equal(f.montoRetenido, 150_000);
    assert.equal(f.aRepartir, 850_000);
});

test('por socio con un valor mayor que la parte de alguien: no cobra lo que no hay', () => {
    const retencion = { tipo: 'valor', valor: 200_000, alcance: 'porSocio', destino: 'x' };
    const r = reparto.construirReparto(socios, { monto: 1_000_000, retencion });
    const f = fotoDeRetencion(r, retencion);
    // socio 1 tiene 100.000; los otros dos pagan 200.000 cada uno
    assert.equal(f.montoRetenido, 500_000);
});

test('los descuentos individuales no cuentan como retención', () => {
    const retencion = { tipo: 'porcentaje', valor: 10, alcance: 'general', destino: 'Reserva' };
    const descuentos = { 3: { tipo: 'porcentaje', valor: 50, motivo: 'mora' } };
    const r = reparto.construirReparto(socios, { monto: 1_000_000, retencion, descuentos });
    assert.ok(r.totalDescuentos > 0);
    assert.equal(fotoDeRetencion(r, retencion).montoRetenido, 100_000);
});

test('sin ganancia o sin regla, nada retenido', () => {
    const vacia = fotoDeRetencion(reparto.construirReparto(socios, { monto: 0 }), null);
    assert.equal(vacia.montoRetenido, 0);
    assert.equal(vacia.tipo, 'porcentaje');
    assert.equal(vacia.destino, '');
});

test('el destino se recorta a 200 caracteres', () => {
    const retencion = { tipo: 'porcentaje', valor: 5, destino: `  ${'a'.repeat(300)}  ` };
    assert.equal(fotoDeRetencion(reparto.construirReparto(socios, { monto: 100, retencion }), retencion).destino.length, 200);
});

test('esLaMisma: igual regla y cifras → no se escribe otra fila', () => {
    const retencion = { tipo: 'porcentaje', valor: 10, alcance: 'general', destino: 'Reserva' };
    const f = fotoDeRetencion(reparto.construirReparto(socios, { monto: 1_000_000, retencion }), retencion);
    assert.equal(esLaMisma(f, null), false);
    assert.equal(esLaMisma(f, { ...f, valor: '10.00', ganancia: '1000000.00', montoRetenido: '100000.00' }), true);
    assert.equal(esLaMisma(f, { ...f, destino: 'Otra cosa' }), false);
    assert.equal(esLaMisma(f, { ...f, ganancia: 1_000_001 }), false);
    assert.equal(esLaMisma(f, { ...f, valor: 11 }), false);
});

test('totalizar suma solo las filas vigentes', () => {
    const t = totalizar([
        { anio: 2025, vigente: true, montoRetenido: 80_000, ganancia: 800_000, aRepartir: 720_000, destino: 'Reserva' },
        { anio: 2026, vigente: false, montoRetenido: 90_000, ganancia: 900_000, aRepartir: 810_000, destino: 'Reserva' },
        { anio: 2026, vigente: true, montoRetenido: 100_000, ganancia: 1_000_000, aRepartir: 900_000, destino: 'Navidad' },
    ]);
    assert.equal(t.totalRetenido, 180_000);
    assert.equal(t.totalGanancia, 1_800_000);
    assert.deepEqual(t.porAnio.map((f) => f.anio), [2026, 2025]);
    assert.equal(t.porAnio[0].destino, 'Navidad');
    assert.deepEqual(totalizar([]), { totalRetenido: 0, totalGanancia: 0, porAnio: [] });
});

test('porDestino: una tarjeta por destino, con su total y sus años', () => {
    const { porAnio } = totalizar([
        { anio: 2025, montoRetenido: 300_000, destino: 'Fondo de reserva', vigente: true },
        { anio: 2026, montoRetenido: 500_000, destino: 'fondo de  reserva ', vigente: true },
        { anio: 2024, montoRetenido: 200_000, destino: 'Gastos de asamblea', vigente: true },
        { anio: 2023, montoRetenido: 0, destino: 'Nada', vigente: true },
        { anio: 2022, montoRetenido: 50_000, destino: '', vigente: true },
        { anio: 2026, montoRetenido: 999_999, destino: 'Fondo de reserva', vigente: false },
    ]);
    const r = porDestino(porAnio);
    assert.equal(r.totalRetenido, 1_050_000);
    assert.deepEqual(r.destinos.map((d) => d.destino), ['fondo de reserva', 'Gastos de asamblea', '']);
    const reserva = r.destinos[0];
    assert.equal(reserva.total, 800_000);
    assert.equal(reserva.ultimoAnio, 2026);
    assert.deepEqual(reserva.porAnio, [{ anio: 2026, montoRetenido: 500_000 }, { anio: 2025, montoRetenido: 300_000 }]);
    // Solo cifras del fondo: nada de quién lo registró.
    assert.ok(!('registradoPor' in reserva));
});

test('porDestino: sin retenciones no hay tarjetas', () => {
    assert.deepEqual(porDestino([]), { totalRetenido: 0, destinos: [] });
});

test('la reserva rige solo en el año en que se guardó; la del anterior queda prevista', () => {
    const { reservaDelAnio } = require('../services/retenciones');
    const regla = { tipo: 'valor', valor: 20000, alcance: 'porSocio', destino: 'Fondo' };
    assert.equal(reservaDelAnio(regla, 2026, 2026).retencion.valor, 20000);
    const enero = reservaDelAnio(regla, 2026, 2027);
    assert.equal(enero.retencion.valor, 0);
    assert.equal(enero.prevista.valor, 20000);
    // El año escrito en la regla manda sobre la fecha de actualización de la fila.
    assert.equal(reservaDelAnio({ ...regla, anio: 2026 }, 2027, 2027).prevista.valor, 20000);
    assert.equal(reservaDelAnio({ ...regla, valor: 0 }, 2026, 2027).prevista, null);
    assert.equal(reservaDelAnio(null, null, 2027).prevista, null);
});
