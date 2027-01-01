#!/usr/bin/env node
/**
 * Banco de pruebas del formulario «Registrar Nuevo Ahorro»: el Id_VM que continúa la serie de
 * cada estado y la devolución de «Devolución Ahorros Anuales», que descuenta del ahorro del socio
 * (a diferencia de los estados que llevan intereses, que no).
 *
 * Base temporal propia y rutas HTTP reales. Lo que cubre es lo que solo se ve de verdad
 * pasando por la ruta completa: que el servidor ponga el signo, que el saldo cuente el aporte
 * inicial, que el ID sea único y que el socio reciba un aviso que diga la verdad.
 *
 *   node pruebas_ahorros.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-ahorros-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3071';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
// La clave de las cuentas de prueba se genera en cada corrida: dejarla escrita en el archivo
// sería una credencial en el repositorio, aunque sea de una base desechable.
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');
const Notification = require('./models/Notification');

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api/admin`;
let H = null, HUser = null;

const entrar = async (cedula) => {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cedula, password: CLAVE }),
    }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const get = (ruta, h = H) => fetch(`${BASE}${ruta}`, { headers: h }).then(async r => ({ ...(await r.json().catch(() => ({}))), http: r.status }));
const enviar = (metodo, ruta, cuerpo, h = H) => fetch(`${BASE}${ruta}`, { method: metodo, headers: h, body: JSON.stringify(cuerpo) })
    .then(async r => ({ ...(await r.json().catch(() => ({}))), http: r.status }));

const DEV = 'Devolucion Total Intereses Ahorros Mensuales';
const DIST = 'Distribucion Intereses Ahorros Mensuales';   // lleva las ganancias del socio: ACREDITA
const ANUAL = 'Devolución Ahorros Anuales';                 // devuelve solo ahorros: DESCUENTA

(async () => {
    await sequelize.sync();
    await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)');

    await Client.create({ name: 'Gerente', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'g@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });
    const ana = await Client.create({ name: 'Ana', apellido1: 'Gomez', cedula: '52001234', customerId: '3', email: 'a@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    const beto = await Client.create({ name: 'Beto', apellido1: 'Ruiz', cedula: '52009999', customerId: '4', email: 'b@prueba.local',
        password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });

    // Histórico: cada estado con su propia serie. Ana tiene 4.000 de aporte inicial (que la lista de
    // ahorros NO muestra) y 6.000 de abono: su ahorro real es 10.000.
    const f = (clientId, externalId, status, amount, extra = {}) => Saving.create({
        clientId, externalId, status, amount, valorAhorrado: amount, type: 'Mensual', date: '2026-10-05', year: 2026,
        month: 'Octubre', monthInt: 10, mesAbonado: 10, anioAbonado: 2026, penalizacion: 'NO', diasPenalizacion: 0,
        valorAPenalizar: 0, banco: 'N/A', numeroTransaccion: 'N/A', origen: 'N/A', itemQuantity: 1, ...extra });
    await f(ana.id, 'AI001', 'Aporte Inicial', 4000, { type: 'Aporte Inicial' });
    await f(beto.id, 'AM0', 'Abono', 20000);   // Beto tiene ahorro de sobra para los descuentos de prueba
    await f(ana.id, 'AM1', 'Abono', 6000);
    await f(beto.id, 'DV1', DEV, -1000);
    await f(beto.id, 'DV2', DEV, -2000);
    await f(beto.id, 'DI1', DIST, 800);   // distribución histórica: una ACREDITACIÓN (positiva)
    await f(beto.id, 'DI2', DIST, 900);

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    H = await entrar('14297227');
    HUser = await entrar('52001234');

    console.log('\n══════════════════════════════════════════════');
    console.log('  REGISTRAR AHORRO: ID POR ESTADO Y DESCUENTO');
    console.log('══════════════════════════════════════════════');

    // ── 1. El Id_VM continúa la serie del estado ───────────────────────────────────
    console.log('\n1. El siguiente Id_VM sigue la serie del estado elegido');
    const sig = async (estado) => (await get(`/savings/siguiente-id?status=${encodeURIComponent(estado)}`)).externalId;
    comprobar('Abono → AM2', (await sig('Abono')) === 'AM2');
    comprobar('Devolución → DV3', (await sig(DEV)) === 'DV3');
    comprobar('Distribución → DI3', (await sig(DIST)) === 'DI3');
    comprobar('el estado NUEVO, sin ninguna fila, arranca su propia serie → DA1 (no la de los abonos)', (await sig(ANUAL)) === 'DA1');
    comprobar('y el servidor dice que es una serie nueva', (await get(`/savings/siguiente-id?status=${encodeURIComponent(ANUAL)}`)).prefijo === 'DA');
    comprobar('Aporte Inicial conserva el relleno → AI002', (await sig('Aporte Inicial')) === 'AI002');
    comprobar('un estado sin filas cae a la serie AM → AM2', (await sig('Estado Nunca Usado')) === 'AM2');

    // ── 2. El POST asigna ese mismo ID ─────────────────────────────────────────────
    console.log('\n2. Lo que se ve es lo que se guarda');
    const abono = await enviar('POST', '/savings', { clientId: ana.id, status: 'Abono', amount: 1000, date: '2026-11-08', month: 'Noviembre' });
    comprobar('un Abono se guarda como AM2', abono.http === 201 && abono.externalId === 'AM2', `${abono.http} ${abono.externalId}`);
    const dev = await enviar('POST', '/savings', { clientId: beto.id, status: DEV, amount: -500, date: '2026-11-08', month: 'Noviembre' });
    comprobar('una Devolución se guarda como DV3 (su propia serie)', dev.http === 201 && dev.externalId === 'DV3', `${dev.http} ${dev.externalId}`);
    comprobar('la siguiente de Abono continúa → AM3', (await sig('Abono')) === 'AM3');

    // ── 3. El saldo cuenta TODO el ahorro del socio ────────────────────────────────
    console.log('\n3. El saldo es el ahorro real (aporte inicial incluido)');
    const s0 = await get(`/savings/saldo/${ana.id}`);
    comprobar('Ana: 4.000 aporte + 6.000 + 1.000 abonos = 11.000', num(s0.saldo) === 11000, `saldo=${s0.saldo}`);
    comprobar('la lista de ahorros NO muestra su aporte inicial (por eso el saldo no sale de ahí)',
        !(await get('/savings/list')).data.some(x => x.externalId === 'AI001'));

    // Dejamos a Ana en 10.000 para el ejemplo del encargo: borramos el abono de 1.000.
    await enviar('DELETE', `/savings/${abono.id}`, {});
    comprobar('tras quitar ese abono, Ana tiene 10.000', num((await get(`/savings/saldo/${ana.id}`)).saldo) === 10000);

    // ── 4. El descuento: 10.000 − 5.000 = 5.000 ────────────────────────────────────
    console.log('\n4. «Devolución Ahorros Anuales» descuenta del ahorro (el ejemplo del encargo)');
    const idEsperado = await sig(ANUAL);
    const d1 = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: 5000, descuento: true, date: '2026-11-08', month: 'Noviembre' });
    comprobar('se registra', d1.http === 201, `${d1.http} ${d1.error || ''}`);
    comprobar('el servidor guarda el importe en NEGATIVO (−5.000)', num(d1.amount) === -5000, `amount=${d1.amount}`);
    comprobar('y el valor neto también (−5.000)', num(d1.valorAhorrado) === -5000, `valorAhorrado=${d1.valorAhorrado}`);
    comprobar('usa el Id_VM de la serie de ese estado (DA1, la primera)', d1.externalId === idEsperado && idEsperado === 'DA1', `${d1.externalId}`);
    comprobar('la respuesta trae saldo antes → después: 10.000 → 5.000',
        d1._saldo && num(d1._saldo.antes) === 10000 && num(d1._saldo.despues) === 5000 && num(d1._saldo.descuento) === 5000, JSON.stringify(d1._saldo));
    comprobar('el ahorro de Ana queda en 5.000', num((await get(`/savings/saldo/${ana.id}`)).saldo) === 5000);
    comprobar('sin penalización, aunque se registre un día 25 (es un movimiento del fondo)', await (async () => {
        const tarde = await enviar('POST', '/savings', { clientId: beto.id, status: ANUAL, amount: 100, descuento: true, date: '2026-11-25', month: 'Noviembre' });
        return tarde.http === 201 && tarde.penalizacion === 'NO' && num(tarde.valorAPenalizar) === 0 && num(tarde.amount) === -100;
    })());

    // ── 5. El límite: no se puede descontar más de lo que hay ──────────────────────
    console.log('\n5. No se puede descontar más de lo que el socio tiene');
    const antesN = await Saving.count();
    const demasiado = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: 5001, descuento: true, date: '2026-11-08', month: 'Noviembre' });
    comprobar('5.001 sobre un ahorro de 5.000 se rechaza (400)', demasiado.http === 400, `${demasiado.http}`);
    comprobar('y el mensaje dice cuánto es el descuento y cuánto tiene', /supera el ahorro/.test(demasiado.error || '') && /5\.001/.test(demasiado.error || '') && /5\.000/.test(demasiado.error || ''), demasiado.error);
    comprobar('no se creó ninguna fila', (await Saving.count()) === antesN);
    const cero0 = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: 0, descuento: true, date: '2026-11-08', month: 'Noviembre' });
    const neg = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: -5, descuento: true, date: '2026-11-08', month: 'Noviembre' });
    comprobar('un valor a descontar de 0 se rechaza (400)', cero0.http === 400, `${cero0.http}`);
    comprobar('uno negativo también: el formulario manda el valor en positivo y el signo lo pone el servidor', neg.http === 400, `${neg.http}`);
    const exacto = await enviar('POST', '/savings', { clientId: ana.id, status: ANUAL, amount: 5000, descuento: true, date: '2026-11-09', month: 'Noviembre' });
    comprobar('descontar justo lo que queda (5.000) se permite y deja el ahorro en 0', exacto.http === 201 && num((await get(`/savings/saldo/${ana.id}`)).saldo) === 0, `${exacto.http} ${exacto.error || ''}`);

    // ── 6. Sin la bandera, nada cambia (importaciones, histórico) ──────────────────
    console.log('\n6. Sin la bandera de descuento el importe se guarda tal cual');
    const credito = await enviar('POST', '/savings', { clientId: beto.id, status: DIST, amount: 700, date: '2026-11-09', month: 'Noviembre' });
    comprobar('una distribución sin bandera sigue siendo una acreditación positiva', credito.http === 201 && num(credito.amount) === 700, `${credito.http} amount=${credito.amount}`);

    console.log('\n6b. Los estados que llevan intereses NO descuentan ni se limitan al ahorro');
    // Beto tiene unos 20.000 de ahorro; una distribución de 999.999 (ahorro + ganancias) es legítima.
    const enorme = await enviar('POST', '/savings', { clientId: beto.id, status: DIST, amount: 999999, descuento: true, date: '2026-11-09', month: 'Noviembre' });
    comprobar('«Distribucion Intereses…» con la bandera NO se vuelve un descuento: queda positiva', enorme.http === 201 && num(enorme.amount) === 999999 && !enorme._saldo, `${enorme.http} amount=${enorme.amount}`);
    comprobar('y no le aplica el límite del ahorro (un reparto con ganancias puede superarlo)', enorme.http === 201);
    const devInt = await enviar('POST', '/savings', { clientId: beto.id, status: DEV, amount: 30000, descuento: true, date: '2026-11-09', month: 'Noviembre' });
    comprobar('«Devolucion Total Intereses…» con la bandera tampoco se limita al ahorro', devInt.http === 201 && num(devInt.amount) === 30000 && !devInt._saldo, `${devInt.http} amount=${devInt.amount}`);
    const sinBandera = await enviar('POST', '/savings', { clientId: beto.id, status: ANUAL, amount: -123, date: '2026-11-09', month: 'Noviembre' });
    comprobar('«Devolución Ahorros Anuales» sin la bandera se guarda tal cual (importaciones, API)', sinBandera.http === 201 && num(sinBandera.amount) === -123, `${sinBandera.http} amount=${sinBandera.amount}`);

    // ── 7. Editar un descuento ─────────────────────────────────────────────────────
    console.log('\n7. Editar un descuento');
    const cero = await Saving.findByPk(exacto.id);            // el de 5.000 que dejó a Ana en 0
    const edit = await enviar('PUT', `/savings/${cero.id}`, { status: ANUAL, amount: 2000, descuento: true, date: '2026-11-09' });
    comprobar('bajarlo a 2.000 se guarda como −2.000', edit.http === 200 && num(edit.amount) === -2000 && num(edit.valorAhorrado) === -2000, `${edit.http} ${edit.amount}`);
    comprobar('el saldo «antes» de la edición NO cuenta esa fila: 5.000 (ni los −5.000 del otro descuento)… queda 3.000 después',
        edit._saldo && num(edit._saldo.antes) === 5000 && num(edit._saldo.despues) === 3000 && num((await get(`/savings/saldo/${ana.id}`)).saldo) === 3000, JSON.stringify(edit._saldo));
    const editMucho = await enviar('PUT', `/savings/${cero.id}`, { status: ANUAL, amount: 5001, descuento: true, date: '2026-11-09' });
    comprobar('subirlo por encima de lo que había antes (5.001) se rechaza', editMucho.http === 400, `${editMucho.http}`);

    // ── 8. Las dos pantallas lo ven ────────────────────────────────────────────────
    console.log('\n8. Aparece en Lista de Ahorros y en Devoluciones');
    const lista = await get('/savings/list?type=Todos');
    const enLista = lista.data.find(x => x.id === d1.id);
    comprobar('está en la Lista de Ahorros, con el socio y en negativo', !!enLista && num(enLista.amount) === -5000 && enLista.clientName === 'Ana');
    const anuales = await get('/savings/list?type=Todos&status=Ahorros%20Anuales');
    comprobar('la consulta de Devoluciones por «Ahorros Anuales» trae los descuentos, con la tilde guardada', anuales.data.some(x => x.id === d1.id));
    comprobar('y NO trae las distribuciones con intereses (DI1, DI2), que no son devoluciones de ahorros', !anuales.data.some(x => /^DI/.test(x.externalId)));
    comprobar('la consulta de Devoluciones por su estado exacto sigue trayendo las devoluciones', (await get(`/savings/list?type=Todos&status=${encodeURIComponent(DEV)}`)).data.some(x => x.externalId === 'DV3'));

    // ── 9. El aviso al socio dice la verdad ────────────────────────────────────────
    console.log('\n9. El socio recibe un aviso que dice lo que pasó');
    const avisos = await Notification.findAll({ where: { clientId: ana.id }, order: [['id', 'ASC']] });
    const avisoDescuento = avisos.find(n => /descont/i.test(n.title));
    comprobar('hay un aviso de descuento (no «se registró un ahorro»)', !!avisoDescuento, avisos.map(n => n.title).join(' | '));
    comprobar('dice el valor descontado y el ahorro que quedó', avisoDescuento && /\$5\.000/.test(avisoDescuento.message) && /quedó en \$5\.000/.test(avisoDescuento.message), avisoDescuento?.message);
    comprobar('y nunca «$-5.000»', !avisos.some(n => /\$-/.test(n.message)));

    // ── 10. Seguridad y unicidad ───────────────────────────────────────────────────
    console.log('\n10. Seguridad y unicidad');
    comprobar('un socio sin permisos no puede consultar el siguiente ID (403)', (await get('/savings/siguiente-id?status=Abono', HUser)).http === 403);
    comprobar('ni el ahorro de otro socio (403)', (await get(`/savings/saldo/${ana.id}`, HUser)).http === 403);
    const carrera = await Promise.all([1, 2, 3].map(() => enviar('POST', '/savings', { clientId: beto.id, status: 'Abono', amount: 10, date: '2026-11-09', month: 'Noviembre' })));
    const ids = carrera.filter(r => r.http === 201).map(r => r.externalId);
    comprobar('tres registros simultáneos nunca comparten Id_VM', new Set(ids).size === ids.length && ids.length >= 1, `${JSON.stringify(carrera.map(r => r.http + ':' + (r.externalId || r.error)))}`);
    comprobar('el que choca recibe 409 pidiendo reintentar, no un error opaco', carrera.every(r => r.http === 201 || (r.http === 409 && /duplicado/i.test(r.error || ''))));

    // ── 11. Filtros de selección múltiple en el servidor ───────────────────────────
    console.log('\n11. La matriz suma varios años y la evolución suma varios socios');
    await f(ana.id, 'AM-25A', 'Abono', 700, { date: '2025-03-05', year: 2025, anioAbonado: 2025, mesAbonado: 3, monthInt: 3 });
    await f(ana.id, 'AM-24A', 'Abono', 300, { date: '2024-03-05', year: 2024, anioAbonado: 2024, mesAbonado: 3, monthInt: 3 });
    const celdaMarzo = async (q) => {
        const r = await get(`/savings/matriz?anio=${q}`);
        const fila = r.data.find(x => x.clientId === ana.id);
        return { abonos: fila.meses[2].abonos, r };
    };
    const a25 = await celdaMarzo('2025'), a24 = await celdaMarzo('2024'), dos = await celdaMarzo('2024,2025'), todos = await celdaMarzo('todos');
    comprobar('un año solo da su casilla (2025: 700; 2024: 300)', a25.abonos === 700 && a24.abonos === 300, `${a25.abonos} ${a24.abonos}`);
    comprobar('dos años marcados suman sus casillas: 1.000', dos.abonos === 1000, String(dos.abonos));
    comprobar('«todos» incluye esos dos', todos.abonos >= 1000);
    comprobar('responde qué años se pidieron', JSON.stringify(dos.r.aniosSeleccionados) === '[2024,2025]' && todos.r.aniosSeleccionados.length === 0 && a25.r.anio === 2025 && dos.r.anio === null, JSON.stringify([dos.r.aniosSeleccionados, a25.r.anio, dos.r.anio]));
    comprobar('con años ya terminados se exigen los doce meses', dos.r.mesLimite === 12 && a25.r.mesLimite === 12);

    const evo = async (ids, h = H) => get(`/savings-evolution${ids ? `?clientId=${ids}` : ''}`, h);
    const total = (r) => (r.serieMensual || []).reduce((t, x) => t + num(x.neto), 0);
    const soloAna = await evo(`${ana.id}`), soloBeto = await evo(`${beto.id}`), ambos = await evo(`${ana.id},${beto.id}`);
    comprobar('la evolución de dos socios es la SUMA de las de cada uno', Math.abs(total(ambos) - (total(soloAna) + total(soloBeto))) < 1, `${total(ambos)} vs ${total(soloAna)}+${total(soloBeto)}`);
    comprobar('y dice qué socios sumó', JSON.stringify(ambos.clientIds) === JSON.stringify([ana.id, beto.id]));
    const propia = await evo(`${ana.id}`, HUser);
    comprobar('un socio puede pedir la suya', propia.http === 200);
    const ajena = await evo(`${ana.id},${beto.id}`, HUser);
    comprobar('pero no una lista que incluya a otro: 403 (basta un id ajeno)', ajena.http === 403, String(ajena.http));

    // ── 12. «Ahorro por año»: una sola cuenta en el Panel Principal y en el Ejecutivo ──────────
    console.log('\n12. «Ahorro por año» es la misma cifra en las dos pantallas y no lo resta una devolución');
    const panel = await get('/dashboard-stats'), ejec = await get('/executive-stats');
    const serie = (a) => JSON.stringify((a || []).map(x => [x.anio, x.total]));
    comprobar('Panel Principal y Panel Ejecutivo dan la misma serie', serie(panel.ahorroPorAnio) === serie(ejec.series?.ahorroPorAnio), `${serie(panel.ahorroPorAnio)} vs ${serie(ejec.series?.ahorroPorAnio)}`);
    const antes12 = serie(panel.ahorroPorAnio);
    await enviar('POST', '/savings', { clientId: beto.id, status: ANUAL, amount: 100, descuento: true, date: '2026-11-10', month: 'Noviembre' });
    const despues12 = await get('/executive-stats');
    comprobar('una devolución más NO cambia el ahorro del año (lo consignado no baja porque salió dinero)', serie((await get('/dashboard-stats')).ahorroPorAnio) === antes12 && serie(despues12.series?.ahorroPorAnio) === antes12);

    // ── 13. «Resultados del Año»: lo que ya existe del año siguiente ───────────────────────────
    console.log('\n13. El año siguiente trae sus intereses agendados, sin contar lo ya cobrado ni lo de préstamos muertos');
    const { DisbursedLoan, LoanPayment } = require('./models');
    const anioSig = require("./services/fechaFondo").anioFondo() + 1;
    await DisbursedLoan.create({ idVm: 'VM_S1', clientId: ana.id, estado: 'Vigente', fechaPrestamo: '2026-06-10', valorPrestado: 1000000, cuotas: 4, interesMensual: 0.014, itemQuantity: 1 });
    await DisbursedLoan.create({ idVm: 'VM_S0', clientId: ana.id, estado: 'Cancelado', fechaPrestamo: '2025-06-10', valorPrestado: 500000, cuotas: 2, interesMensual: 0.014, itemQuantity: 1 });
    const cuotaS = (idVm, n, estado, interes, fecha) => LoanPayment.create({ clientId: ana.id, idVm, itemQuantity: n, externalId: `${idVm}-P${n}`, estado, saldoInicial: 100000, saldoFinal: 90000,
        valorCuotaPago: 0, valorCuotaVariable: 20000, valorInteresesAmortizados: interes, interesMensual: 0.014, mesPago: 'Enero', fechaPagoMax: fecha, cuotasPrestamo: 4 });
    await cuotaS('VM_S1', 1, 'Pendiente', 14000, `${anioSig}-01-10`);
    await cuotaS('VM_S1', 2, 'Pendiente', 10000, `${anioSig}-02-10`);
    await cuotaS('VM_S1', 3, 'Pago', 7000, `${anioSig}-03-10`);           // cobrada por adelantado
    await cuotaS('VM_S0', 1, 'Pendiente', 99999, `${anioSig}-01-10`);     // préstamo cancelado: no se va a cobrar
    const yc = await get('/year-comparison');
    comprobar('responde por el año siguiente', yc.siguienteAnio?.anio === anioSig, JSON.stringify(yc.siguienteAnio));
    comprobar('agendado = cuotas sin pagar de préstamos vivos (14.000 + 10.000), sin el cancelado', yc.siguienteAnio?.intereses.agendado === 24000, JSON.stringify(yc.siguienteAnio?.intereses));
    comprobar('cobrado por adelantado = 7.000 y el total los suma: 31.000', yc.siguienteAnio?.intereses.cobrado === 7000 && yc.siguienteAnio?.intereses.total === 31000);
    comprobar('sin cierre de NU guardado para ese año: null, no cero', yc.siguienteAnio?.nu === null);
    comprobar('sin créditos desembolsados ese año: colocación 0', yc.siguienteAnio?.colocacion === 0);

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* la base temporal puede estar en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
