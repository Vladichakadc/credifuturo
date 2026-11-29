/**
 * Pruebas de la analítica de la lista de pagos (client/src/utils/pagosAnalitica.js).
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * El módulo es ESM puro del cliente; aquí se importa dinámicamente. Lo central es
 * una sola afirmación: las tarjetas de la página y los gráficos salen de la
 * misma regla, y esa regla da EXACTAMENTE las cifras de la cuenta que antes vivía
 * en línea dentro de la página (copiada abajo, tal cual, como referencia).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const RUTA = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'pagosAnalitica.js');
const cargar = () => import(pathToFileURL(RUTA).href);

// ── Referencias copiadas de PaymentsListPage.jsx ────────────────────────────
const MESES_MIN = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** safeParseDate de la página, sin el useCallback. */
function parseFecha(dateVal, mesRef) {
    if (!dateVal) return null;
    let s = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
    if (s.includes('T')) s = s.split('T')[0];
    const parts = s.split('-');
    if (parts.length !== 3) return new Date(s + 'T00:00:00');
    const [p1, p2, p3] = parts.map(Number);
    if (String(parts[0]).length === 4) {
        const y = p1, m = p2, d = p3;
        if (mesRef) {
            const idx = MESES_MIN.indexOf(mesRef.toLowerCase().trim()) + 1;
            if (idx > 0) {
                if (m === idx) return new Date(y, m - 1, d);
                if (d === idx) return new Date(y, d - 1, m);
            }
        }
        return new Date(y, m - 1, d);
    }
    if (String(parts[2]).length === 4) return new Date(p3, p2 - 1, p1);
    return new Date(s + 'T00:00:00');
}

/** La cuenta original de `stats`, tal cual estaba. */
function statsOriginal(filtered, todas, hoy) {
    const paidKeySet = new Set(
        todas
            .filter(p => ['pago', 'abono'].includes((p.estado || '').trim().toLowerCase()))
            .map(p => `${p.clientId}|${(p.idVm || '').trim().toLowerCase()}|${(p.mesPago || '').trim().toLowerCase()}`)
    );
    return filtered.reduce((acc, curr) => {
        const valCuota = parseFloat(curr.valorCuotaVariable || 0);
        const valPago = parseFloat(curr.valorCuotaPago || 0);
        acc.totalCuotas++;
        const isPago = (curr.estado || '').trim().toLowerCase() === 'pago';
        const isPendiente = (curr.estado || '').trim().toLowerCase() === 'pendiente';
        if (isPago) { acc.cuotasPagadas++; acc.totalRecaudo += valPago; }
        else if (isPendiente) {
            acc.carteraActiva += valCuota;
            const k = `${curr.clientId}|${(curr.idVm || '').trim().toLowerCase()}|${(curr.mesPago || '').trim().toLowerCase()}`;
            if (paidKeySet.has(k)) return acc;
            const f = parseFecha(curr.fechaPagoMax, curr.mesPago);
            if (f && f < hoy) acc.moraCartera += valCuota;
        }
        return acc;
    }, { totalCuotas: 0, cuotasPagadas: 0, totalRecaudo: 0, carteraActiva: 0, moraCartera: 0 });
}

// ── Datos ───────────────────────────────────────────────────────────────────
const HOY = new Date(2026, 10, 15); // 15 nov 2026, medianoche local

/** Generador determinista: el mismo conjunto en cada ejecución. */
function lcg(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }

function datosAleatorios(n = 400) {
    const r = lcg(42);
    const estados = ['Pago', 'Pendiente', 'Pendiente', 'Pendiente', 'Cancelado', 'Mora', 'Abono'];
    return Array.from({ length: n }, (_, i) => {
        const mes = Math.floor(r() * 12);
        const anio = 2026 + Math.floor(r() * 2);
        const dia = 1 + Math.floor(r() * 28);
        const pad = (x) => String(x).padStart(2, '0');
        // Un tercio de las filas con día y mes cruzados, como las importadas.
        const cruzada = r() < 0.33 && dia <= 12;
        const f = cruzada ? `${anio}-${pad(dia)}-${pad(mes + 1)}` : `${anio}-${pad(mes + 1)}-${pad(dia)}`;
        // Las de mes con día ≤12 cruzado solo se entienden si mesPago desambigua.
        return {
            id: i + 1, clientId: 1 + Math.floor(r() * 6), idVm: `SOL${1 + Math.floor(r() * 8)}`,
            mesPago: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'][cruzada ? dia - 1 : mes],
            fechaPagoMax: f,
            estado: estados[Math.floor(r() * estados.length)],
            valorCuotaVariable: String(Math.round(300000 + r() * 700000) + (r() < 0.5 ? 0.67 : 0)),
            valorCuotaPago: r() < 0.5 ? String(Math.round(300000 + r() * 900000)) : null,
        };
    });
}

test('da exactamente las cifras de la cuenta original en línea', async () => {
    const A = await cargar();
    const todas = datosAleatorios();
    // Un subconjunto filtrado, como cuando el usuario toca un filtro.
    for (const filtradas of [todas, todas.filter((p) => p.clientId <= 3), todas.filter((p) => p.mesPago === 'Marzo')]) {
        const ref = statsOriginal(filtradas, todas, HOY);
        const ctx = { hoy: HOY, conPago: A.clavesConPago(todas), parseFecha };
        const t = A.totalesPorSituacion(filtradas, ctx);

        assert.equal(t.total.n, ref.totalCuotas);
        assert.equal(t.pagada.n, ref.cuotasPagadas);
        assert.ok(Math.abs(t.pagada.valor - ref.totalRecaudo) < 1e-6, 'recaudo');
        assert.ok(Math.abs(t.mora.valor - ref.moraCartera) < 1e-6, 'mora');
        // La cartera activa de la tarjeta = lo pendiente: al día + mora.
        assert.ok(Math.abs((t.alDia.valor + t.mora.valor) - ref.carteraActiva) < 1e-6, 'cartera activa');
    }
});

test('las cuatro situaciones son disjuntas y suman el total', async () => {
    const A = await cargar();
    const todas = datosAleatorios();
    const t = A.totalesPorSituacion(todas, { hoy: HOY, conPago: A.clavesConPago(todas), parseFecha });
    assert.equal(t.pagada.n + t.alDia.n + t.mora.n + t.otra.n, todas.length);
    assert.ok(t.mora.n > 0 && t.alDia.n > 0 && t.pagada.n > 0 && t.otra.n > 0, 'el conjunto ejercita las cuatro');
});

test('una pendiente vencida que ya tiene pago registrado ese mes NO es mora', async () => {
    const A = await cargar();
    const base = { clientId: 1, idVm: 'SOL30', mesPago: 'Septiembre', fechaPagoMax: '2026-09-10', valorCuotaVariable: '700000' };
    const filas = [
        { ...base, id: 1, estado: 'Pendiente' },
        { ...base, id: 2, estado: 'Pago', valorCuotaPago: '700000' }, // duplicado ya cobrado
    ];
    const ctx = { hoy: HOY, conPago: A.clavesConPago(filas), parseFecha };
    assert.equal(A.situacionDeCuota(filas[0], ctx), 'alDia');
    // Sin el pago, la misma fila sí es mora.
    const sola = { hoy: HOY, conPago: A.clavesConPago([filas[0]]), parseFecha };
    assert.equal(A.situacionDeCuota(filas[0], sola), 'mora');
});

test('la fecha cruzada (YYYY-DD-MM) se entiende por mesPago, no por posición', async () => {
    const A = await cargar();
    // 9 de diciembre guardado como 2026-09-12: sin mesPago parecería septiembre.
    const fila = { id: 1, clientId: 1, idVm: 'SOL1', mesPago: 'Diciembre', fechaPagoMax: '2026-09-12', estado: 'Pendiente', valorCuotaVariable: '500000' };
    const ctx = { hoy: HOY, conPago: new Set(), parseFecha };
    assert.equal(A.situacionDeCuota(fila, ctx), 'alDia', 'vence el 9 de dic: aún no es mora el 15 de nov');
    const { meses } = A.serieMensual([fila], ctx);
    assert.equal(meses[0].clave, '2026-12');
});

test('serieMensual separa el mismo mes de años distintos y cuenta lo que no puede ubicar', async () => {
    const A = await cargar();
    const f = (id, mesPago, fecha, estado = 'Pendiente', extra = {}) =>
        ({ id, clientId: 1, idVm: 'SOL2', mesPago, fechaPagoMax: fecha, estado, valorCuotaVariable: '100000', ...extra });
    const filas = [
        f(1, 'Enero', '2026-01-10', 'Pago', { valorCuotaPago: '100000' }),
        f(2, 'Enero', '2027-01-10'),
        f(3, 'Febrero', '2027-02-10'),
        f(4, '', 'basura'),            // ni mes ni fecha utilizables
        f(5, 'Marzo', null),           // sin fecha
    ];
    const { meses, sinUbicar } = A.serieMensual(filas, { hoy: HOY, conPago: A.clavesConPago(filas), parseFecha });
    assert.deepEqual(meses.map((m) => m.clave), ['2026-01', '2027-01', '2027-02'], 'dos eneros, dos barras, en orden');
    assert.equal(sinUbicar, 2, 'lo dañado se cuenta, no se esconde');
    assert.equal(meses.reduce((s, m) => s + A.SITUACIONES.reduce((a, k) => a + m[k].n, 0), 0) + sinUbicar, filas.length);
    assert.equal(meses[0].etiqueta, 'Ene 26');
});

test('días de mora y días para vencer', async () => {
    const A = await cargar();
    assert.equal(A.diasDeMora(new Date(2026, 10, 5), HOY), 10);
    assert.equal(A.diasDeMora(new Date(2026, 10, 20), HOY), 0);
    assert.equal(A.diasParaVencer(new Date(2026, 10, 20), HOY), 5);
    assert.equal(A.diasParaVencer(new Date(2026, 10, 5), HOY), 0);
    assert.equal(A.diasDeMora(null, HOY), 0);
});

test('el borde de la mora: vence hoy NO es mora; vencida ayer, sí', async () => {
    const A = await cargar();
    const fila = (fecha) => ({ id: 1, clientId: 1, idVm: 'SOL3', mesPago: 'Noviembre', fechaPagoMax: fecha, estado: 'Pendiente', valorCuotaVariable: '1' });
    const ctx = { hoy: HOY, conPago: new Set(), parseFecha };
    assert.equal(A.situacionDeCuota(fila('2026-11-15'), ctx), 'alDia', 'hoy todavía se puede pagar');
    assert.equal(A.situacionDeCuota(fila('2026-11-14'), ctx), 'mora', 'ayer ya venció');
});
