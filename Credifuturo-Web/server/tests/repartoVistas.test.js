/**
 * Pruebas del menú de vistas del Reparto de Utilidades (client/src/utils/repartoVistas.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Pedido de Vladi (15 dic 2026): organizar el módulo en vistas con un menú de botones. Lo que se fija aquí:
 *   · cada pantalla tiene sus botones y ninguno de más (la vista personal no gana «Lectura» ni «Cómo va el año»;
 *     las decisiones solo aparecen donde antes aparecía el panel de la Junta);
 *   · una ?vista= desconocida o ajena abre la primera;
 *   · el aviso «sin guardar» solo salta cuando la retención o los descuentos de verdad difieren de lo guardado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UTILS = path.join(__dirname, '..', '..', 'client', 'src', 'utils');
const cargar = () => import(pathToFileURL(path.join(UTILS, 'repartoVistas.js')).href);
const ids = (vs) => vs.map((v) => v.id);

test('vista de administración con panel: siete vistas, la tabla primero y «Ajustes de ganancias» tras las decisiones', async () => {
    const { vistasDelReparto } = await cargar();
    assert.deepEqual(ids(vistasDelReparto({ esVistaAdmin: true, mostrarPanelJunta: true })),
        ['reparto', 'lectura', 'fondo', 'registrados', 'decisiones', 'ajustes', 'calculo']);
});

test('vista de administración sin permiso de panel: sin «Decisiones»', async () => {
    const { vistasDelReparto } = await cargar();
    assert.deepEqual(ids(vistasDelReparto({ esVistaAdmin: true, mostrarPanelJunta: false })),
        ['reparto', 'lectura', 'fondo', 'registrados', 'calculo']);
});

test('vista personal de la Junta: lo tuyo primero y nunca lectura ni año del fondo', async () => {
    const { vistasDelReparto } = await cargar();
    const admin = vistasDelReparto({ esVistaAdmin: false, mostrarPanelJunta: false });
    assert.deepEqual(ids(admin), ['mio', 'reparto', 'calculo']);
    assert.equal(admin.find((v) => v.id === 'reparto').etiqueta, 'Reparto de todos');
    // La Junta que no es admin gobierna desde aquí, así que solo ella tiene «Decisiones» en la vista personal.
    assert.deepEqual(ids(vistasDelReparto({ esVistaAdmin: false, mostrarPanelJunta: true })),
        ['mio', 'reparto', 'decisiones', 'calculo']);
});

test('cada vista tiene etiqueta y descripción, y las etiquetas no se repiten', async () => {
    const { vistasDelReparto } = await cargar();
    for (const op of [true, false]) {
        const vs = vistasDelReparto({ esVistaAdmin: op, mostrarPanelJunta: true });
        assert.equal(new Set(vs.map((v) => v.etiqueta)).size, vs.length);
        for (const v of vs) assert.ok(v.etiqueta && v.descripcion, v.id);
    }
});

test('vistaValida: la pedida si existe aquí; si no, la primera', async () => {
    const { vistasDelReparto, vistaValida } = await cargar();
    const adm = vistasDelReparto({ esVistaAdmin: true, mostrarPanelJunta: true });
    const soc = vistasDelReparto({ esVistaAdmin: false, mostrarPanelJunta: false });
    assert.equal(vistaValida('lectura', adm), 'lectura');
    assert.equal(vistaValida(null, adm), 'reparto');
    assert.equal(vistaValida('no-existe', adm), 'reparto');
    // Un enlace de la vista de administración abierto en la personal no muestra lo que esta no tiene.
    assert.equal(vistaValida('lectura', soc), 'mio');
    assert.equal(vistaValida('decisiones', soc), 'mio');
    assert.equal(vistaValida('x', []), null);
});

test('cambiosSinGuardar: igual a lo guardado no avisa, aunque venga escrito distinto', async () => {
    const { cambiosSinGuardar } = await cargar();
    const guardado = {
        retencion: { tipo: 'porcentaje', valor: 10, destino: 'Fondo de reserva' }, // sin alcance = general
        descuentos: { 7: { tipo: 'valor', valor: 50000, motivo: 'mora' } },
    };
    assert.equal(cambiosSinGuardar({
        retencion: { tipo: 'porcentaje', valor: '10', alcance: 'general', destino: ' Fondo de reserva ' },
        descuentos: { 7: { tipo: 'valor', valor: '50000', motivo: 'mora' }, 9: { tipo: 'porcentaje', valor: 0 } },
        guardado,
    }), false);
    // Sin retención guardada y en pantalla una de valor 0: tampoco es un cambio.
    assert.equal(cambiosSinGuardar({ retencion: { tipo: 'valor', valor: 0, destino: '' }, descuentos: {}, guardado: { factorPermanencia: 1 } }), false);
    assert.equal(cambiosSinGuardar({ guardado: null }), false);
});

test('cambiosSinGuardar: avisa con cualquier diferencia real', async () => {
    const { cambiosSinGuardar } = await cargar();
    const guardado = { retencion: { tipo: 'porcentaje', valor: 10, destino: 'Reserva' }, descuentos: {} };
    const base = { retencion: { ...guardado.retencion }, descuentos: {} };
    assert.equal(cambiosSinGuardar({ ...base, guardado }), false);
    assert.equal(cambiosSinGuardar({ ...base, retencion: { ...base.retencion, valor: 12 }, guardado }), true);
    assert.equal(cambiosSinGuardar({ ...base, retencion: { ...base.retencion, tipo: 'valor' }, guardado }), true);
    assert.equal(cambiosSinGuardar({ ...base, retencion: { ...base.retencion, alcance: 'porSocio' }, guardado }), true);
    assert.equal(cambiosSinGuardar({ ...base, retencion: { ...base.retencion, destino: 'Otro' }, guardado }), true);
    assert.equal(cambiosSinGuardar({ ...base, descuentos: { 3: { tipo: 'porcentaje', valor: 5 } }, guardado }), true);
});
