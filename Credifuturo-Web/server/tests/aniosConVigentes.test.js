const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const cargar = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'aniosConVigentes.js')).href);

test('Préstamos abre también con los años de los créditos vigentes', async () => {
    const { aniosConVigentes } = await cargar();
    const prestamos = [
        { estado: 'Vigente', anioDesembolso: 2026 },
        { estado: ' vigente ', anioDesembolso: '2026' },
        { estado: 'Cancelado', anioDesembolso: 2024 },
        { estado: 'Vigente', anioDesembolso: null },
    ];
    assert.deepEqual(aniosConVigentes([2027, 2028], prestamos), [2026, 2027, 2028]);
    assert.deepEqual(aniosConVigentes([2027], [{ estado: 'Cancelado', anioDesembolso: 2026 }]), [2027]);
    assert.deepEqual(aniosConVigentes([2027, 2028], []), [2027, 2028]);
});
