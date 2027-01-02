const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const src = path.join(__dirname, '..', '..', 'client', 'src');
const cargar = () => import(path.join(src, 'utils', 'menuLateral.js'));

const NAV = [
    { type: 'link', label: 'Panel', path: '/admin' },
    { type: 'label', label: 'Gestión' },
    { type: 'link', label: 'Mi Panel', path: '/dashboard' },
    { type: 'submenu', key: 'ahorros', label: 'Ahorros', children: [{ label: 'Mi Ficha', path: '/dashboard?vista=ficha' }, { label: 'Nuevo', path: '/admin/savings?action=new' }, { label: 'Lista de Ahorros', path: '/admin/savings/list' }] },
    { type: 'submenu', key: 'socios', label: 'Socios', children: [{ label: 'Lista de Socios', path: '/admin/clients/list' }, { label: 'Nuevo Socio', path: '/admin/clients' }] },
    { type: 'submenu', key: 'informes', label: 'Informes', children: [{ label: 'No hay', path: '#' }] },
];

test('solo un enlace queda activo, también cuando dos comparten ruta', async () => {
    const { esActivo, paginasDelMenu } = await cargar();
    const todas = paginasDelMenu(NAV).map((p) => p.path);
    const activos = (pathname, search = '') => todas.filter((p) => esActivo(p, { pathname, search }, todas));
    assert.deepEqual(activos('/dashboard'), ['/dashboard']);
    assert.deepEqual(activos('/dashboard', '?vista=ficha'), ['/dashboard?vista=ficha']);
    assert.deepEqual(activos('/dashboard', '?vista=otra'), ['/dashboard']);
    assert.deepEqual(activos('/admin/'), ['/admin']);
    assert.deepEqual(activos('/admin/savings', '?action=new&x=1'), ['/admin/savings?action=new']);
    assert.ok(!todas.includes('#'));
});

test('el grupo de la página abierta, también desde la ficha de un socio', async () => {
    const { grupoActivo } = await cargar();
    assert.equal(grupoActivo(NAV, { pathname: '/admin/savings/list', search: '' }), 'ahorros');
    assert.equal(grupoActivo(NAV, { pathname: '/admin/clients/12', search: '' }), 'socios');
    assert.equal(grupoActivo(NAV, { pathname: '/admin', search: '' }), null);
    assert.equal(grupoActivo(NAV, { pathname: '/dashboard/otra', search: '' }), null);
});

test('secciones: lo que va antes del primer título no se pierde', async () => {
    const { seccionesDelMenu } = await cargar();
    assert.deepEqual(seccionesDelMenu(NAV).map((s) => [s.titulo, s.items.length]), [[null, 1], ['Gestión', 4]]);
});

test('el buscador encuentra sin tildes, por sonido, por cédula y por otras palabras', async () => {
    const { buscar, paginasDelMenu } = await cargar();
    const datos = { paginas: [...paginasDelMenu(NAV), { label: 'Matriz de Cuotas', path: '/admin/payments/matriz' }], socios: [
        { id: 1, customerId: '7', name: 'Ana', surname1: 'Vélez', cedula: '10020030', estatus: 'Desactivado' },
        { id: 2, customerId: '8', name: 'Ana', surname1: 'Ramírez', cedula: '52400700', estatus: 'Activo' }] };
    assert.deepEqual(buscar('belez', datos).socios.map((s) => s.id), [1]);
    assert.deepEqual(buscar('ramires ana', datos).socios.map((s) => s.id), [2]);
    assert.deepEqual(buscar('ana', datos).socios.map((s) => s.id), [2, 1], 'primero los activos');
    assert.deepEqual(buscar('400.7', datos).socios.map((s) => s.id), [2]);
    assert.deepEqual(buscar('8', datos).socios.map((s) => s.id), [2]);
    assert.equal(buscar('cuotas', datos).paginas[0].path, '/admin/payments/matriz');
    assert.equal(buscar('caja', datos).paginas[0].path, '/admin');
    assert.deepEqual(buscar('  ', datos), { paginas: [], socios: [] });
});

test('los dos menús usan el mismo componente y el del socio nunca pide la lista de socios', () => {
    const admin = fs.readFileSync(path.join(src, 'layouts', 'DashboardLayout.jsx'), 'utf8');
    const socio = fs.readFileSync(path.join(src, 'layouts', 'UserDashboardLayout.jsx'), 'utf8');
    for (const t of [admin, socio]) assert.match(t, /<MenuLateral/);
    assert.match(admin, /conSocios/);
    assert.doesNotMatch(socio, /conSocios/);
});
