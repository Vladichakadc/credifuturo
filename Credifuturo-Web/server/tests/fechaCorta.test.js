'use strict';
// La única forma de mostrar una fecha en pantalla (client/src/utils/fechas.js).
const test = require('node:test');
const assert = require('node:assert/strict');

test('fechaCorta: un día no se corre, un instante se lee en Colombia y lo importado al revés se corrige', async () => {
    const { fechaCorta } = await import('../../client/src/utils/fechas.js');
    for (const [v, mes, esperado] of [
        ['2027-02-10', undefined, '10 feb 2027'],
        ['2027-02-10T00:00:00.000Z', undefined, '10 feb 2027'],
        ['2027-01-02T01:30:00.000Z', undefined, '1 ene 2027'],   // 8:30 p. m. del 1 en Colombia
        ['2027-01-02 01:30:00.000 +00:00', undefined, '1 ene 2027'],
        [new Date('2027-01-02T01:30:00Z'), undefined, '1 ene 2027'],
        ['10-02-2027', undefined, '10 feb 2027'],
        ['2026-09-07', 'Julio', '9 jul 2026'],                   // AAAA-DD-MM
        ['2026-09-07', '9', '7 sep 2026'],
        ['2026-15-03', undefined, '15 mar 2026'],
        ['N/A', undefined, 'N/A'],
        ['', undefined, '—'], [null, undefined, '—'],
    ]) assert.equal(fechaCorta(v, mes), esperado, String(v));
});
