/**
 * Pruebas de las vistas de «Mi Panel» (client/src/utils/miPanelVistas.js) y de que la ficha del socio no pueda
 * leer datos de otro socio.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * Pedido de Vladi (31 dic 2026): fundir «Resumen Total Socio» con «Mi Panel» en la sesión del socio.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CLIENT = path.join(__dirname, '..', '..', 'client', 'src');
const cargar = () => import(pathToFileURL(path.join(CLIENT, 'utils', 'miPanelVistas.js')).href);

test('Mi Panel tiene tres vistas: resumen primero, luego la ficha y el extracto', async () => {
    const { vistasMiPanel } = await cargar();
    assert.deepEqual(vistasMiPanel().map((v) => v.id), ['resumen', 'ficha', 'extracto']);
});

test('una ?vista= desconocida, vacía o ajena abre el resumen', async () => {
    const { vistaMiPanelValida } = await cargar();
    assert.equal(vistaMiPanelValida('ficha'), 'ficha');
    assert.equal(vistaMiPanelValida('extracto'), 'extracto');
    for (const x of [null, undefined, '', 'admin', 'decisiones']) assert.equal(vistaMiPanelValida(x), 'resumen');
});

test('la ficha del socio (mio) solo lee rutas /my/* y nunca las del administrador', () => {
    const src = fs.readFileSync(path.join(CLIENT, 'pages', 'admin', 'SavingsSummaryPage.jsx'), 'utf8');
    // Cada llamada admin dentro de la ficha tiene su alternativa /my/* detrás de `mio`.
    for (const [admin, mio] of [
        ["'/admin/disbursed-loans/list'", "'/admin/my/loans'"],
        ["`/admin/payments/list?clientId=${socio.id}`", "'/admin/my/payments'"],
        ["`/admin/clients/${socio.id}/loan-capacity`", "'/admin/my/loan-capacity'"],
    ]) {
        assert.ok(src.includes(mio), `falta ${mio}`);
        assert.ok(new RegExp(`mio \\? ${mio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} : ${admin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(src), `${admin} debe ir detrás de mio`);
    }
    assert.ok(src.includes("api.get('/admin/my/savings')") && src.includes("api.get('/admin/my/initial-contributions')"));
    // La lista de socios del administrador no se pide en modo mio.
    assert.ok(/useEffect\(\(\) => \{\s*if \(mio\) return;\s*const fetchClients/.test(src));
});

test('Mi Panel monta la ficha en modo mio y /dashboard/cuenta redirige al extracto', () => {
    const panel = fs.readFileSync(path.join(CLIENT, 'pages', 'user', 'MiPanelPage.jsx'), 'utf8');
    assert.ok(panel.includes('<SavingsSummaryPage mio />'));
    const app = fs.readFileSync(path.join(CLIENT, 'App.jsx'), 'utf8');
    assert.ok(app.includes('path="cuenta" element={<Navigate to="/dashboard?vista=extracto" replace />}'));
    // La ficha del administrador sigue sin la bandera.
    assert.ok(/<SavingsSummaryPage\s+socioId=/.test(fs.readFileSync(path.join(CLIENT, 'pages', 'admin', 'ResumenSociosPage.jsx'), 'utf8')));
});
