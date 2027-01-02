'use strict';
// Submenús por tema (client/src/utils/submenus.js) y el filtro de estatus de varios valores del Panel Principal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { leerEstatus, condicionEstatus, cumpleEstatus } = require('../services/filtroEstatus');

const SRC = path.join(__dirname, '..', '..', 'client', 'src');
const cargar = () => import(path.join(SRC, 'utils', 'submenus.js'));
const leer = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? leer(path.join(d, e.name)) : [path.join(d, e.name)]));

test('cada submenú tiene temas sin repetir, y cada ancla pertenece a un solo tema', async () => {
    const { SUBMENUS } = await cargar();
    for (const [pagina, { nav, vistas }] of Object.entries(SUBMENUS)) {
        assert.ok(nav, pagina);
        const ids = vistas.map((v) => v.id);
        assert.equal(new Set(ids).size, ids.length, pagina);
        const anclas = vistas.flatMap((v) => v.anclas || []);
        assert.equal(new Set(anclas).size, anclas.length, pagina);
    }
});

test('la dirección manda; si no, el #ancla; si no, el primero', async () => {
    const { vistasDe, temaInicial } = await cargar();
    const v = vistasDe('panelEjecutivo');
    assert.equal(temaInicial(v, { pedida: 'riesgo', ancla: '#ejecutivo.comparadorAnios' }), 'riesgo');
    assert.equal(temaInicial(v, { ancla: '#ejecutivo.comparadorAnios' }), 'evolucion');
    assert.equal(temaInicial(v, { pedida: 'no-existe' }), v[0].id);
    assert.equal(temaInicial(v), v[0].id);
});

test('un tema apagado en «Cambios» no aparece ni se puede abrir por la dirección', async () => {
    const { vistasDe, temaInicial } = await cargar();
    const v = vistasDe('panelPrincipal', ['analisis']);
    assert.ok(!v.some((x) => x.id === 'analisis'));
    assert.equal(temaInicial(v, { pedida: 'analisis' }), v[0].id);
});

// Un tema del menú sin contenido es un botón que deja la página en blanco; un contenido sin botón no se ve nunca.
test('cada página pinta exactamente los temas de su submenú', async () => {
    const { SUBMENUS } = await cargar();
    const usos = new Map();
    for (const f of leer(path.join(SRC, 'pages')).filter((x) => x.endsWith('.jsx'))) {
        const t = fs.readFileSync(f, 'utf8');
        const m = t.match(/useSubmenu\('(\w+)'/);
        if (m) usos.set(m[1], [...(usos.get(m[1]) || []), { f, t }]);
    }
    for (const [pagina, { vistas }] of Object.entries(SUBMENUS)) {
        assert.ok(usos.has(pagina), `${pagina}: ninguna página lo usa`);
        for (const { f, t } of usos.get(pagina)) {
            const pintados = [...t.matchAll(/<PanelTema\b[^>]*\bid="(\w+)"/g)].map((x) => x[1]);
            const dinamico = /<PanelTema\b[^>]*\bid=\{/.test(t);
            for (const id of pintados) assert.ok(vistas.some((v) => v.id === id), `${path.basename(f)}: «${id}» no está en el menú`);
            if (!dinamico) assert.deepEqual([...new Set(pintados)].sort(), vistas.map((v) => v.id).sort(), path.basename(f));
        }
    }
});

test('los filtros son de selección múltiple: un desplegable de un solo valor solo queda en el Año del reparto', () => {
    const conUno = leer(SRC).filter((f) => f.endsWith('.jsx') && !f.endsWith('BarraFiltros.jsx'))
        .filter((f) => /<FiltroSelect\b/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f)).sort();
    // Cada año es un reparto aparte: dos repartos no se pueden sumar.
    assert.deepEqual(conUno, ['MiRepartoPage.jsx', 'RepartoUtilidadesPage.jsx']);
});

test('estatus: uno, varios, o «Todos»', () => {
    const Op = { in: Symbol('in') };
    assert.deepEqual(leerEstatus('Activo'), ['Activo']);
    assert.deepEqual(leerEstatus('Activo, Inactivo'), ['Activo', 'Inactivo']);
    for (const todos of [undefined, '', 'Todos']) assert.deepEqual(leerEstatus(todos), []);
    assert.equal(cumpleEstatus([], 'Retirado'), true);
    assert.equal(cumpleEstatus(['Activo'], 'Inactivo'), false);
    assert.equal(cumpleEstatus(['Activo', 'Inactivo'], 'Inactivo'), true);
    assert.ok(condicionEstatus(Op, ['Activo', 'Inactivo']));
});
