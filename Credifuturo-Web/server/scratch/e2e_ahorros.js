#!/usr/bin/env node
/**
 * Comprobación de punta a punta (servidor REAL + cliente compilado + navegador) del formulario
 * «Registrar Nuevo Ahorro»: Id_VM por estado y descuento de «Distribución de intereses».
 *
 * No es parte de la aplicación ni de `npm test`: es el guion que se usó para verlo funcionar en
 * un navegador sin simular la API. Requiere el cliente compilado y `vite preview` en el 5173 (el único origen que el CORS de desarrollo admite para los POST)
 * (su proxy lleva /api al 3000, donde arranca este script).
 *
 *   (client)  npx vite build && npx vite preview --port 5173 &
 *   (server)  NODE_PATH=$(npm root -g) node scratch/e2e_ahorros.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-e2e-ahorros-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3000';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require(path.join(__dirname, '..', 'config', 'database'));
const { Client, Saving } = require(path.join(__dirname, '..', 'models'));
const { chromium } = require('playwright');

const SALIDA = process.env.E2E_SALIDA || os.tmpdir();
const DEV = 'Devolucion Total Intereses Ahorros Mensuales';
const DIST = 'Distribucion Intereses Ahorros Mensuales';
const ANUAL = 'Devolución Ahorros Anuales';
let ok = 0, fallos = 0;
const comprobar = (d, c, det = '') => { if (c) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ' — ' + det : ''}`); } };

(async () => {
    await sequelize.sync();
    await Client.create({ name: 'Gerente', apellido1: 'P', cedula: '14297227', customerId: '1', email: 'g@prueba.local', password: bcrypt.hashSync(CLAVE, 10), role: 'admin', estatus: 'Activo', mustChangePassword: false });
    const ana = await Client.create({ name: 'Ana', apellido1: 'Gomez', cedula: '52001234', customerId: '3', email: 'a@prueba.local', password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    const beto = await Client.create({ name: 'Beto', apellido1: 'Ruiz', cedula: '52009999', customerId: '4', email: 'b@prueba.local', password: bcrypt.hashSync(CLAVE, 10), role: 'user', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    const f = (clientId, externalId, status, amount, extra = {}) => Saving.create({ clientId, externalId, status, amount, valorAhorrado: amount, type: 'Mensual', date: '2026-10-05', year: 2026, month: 'Octubre', monthInt: 10, mesAbonado: 10, anioAbonado: 2026, penalizacion: 'NO', diasPenalizacion: 0, valorAPenalizar: 0, banco: 'N/A', numeroTransaccion: 'N/A', origen: 'N/A', itemQuantity: 1, ...extra });
    await f(ana.id, 'AI001', 'Aporte Inicial', 4000, { type: 'Aporte Inicial' });   // el aporte inicial que la lista no muestra
    await f(ana.id, 'AM1', 'Abono', 6000);
    await f(beto.id, 'DV1', DEV, -1000);
    await f(beto.id, 'DV2', DEV, -2000);
    await f(beto.id, 'DI1', DIST, 800);   // distribución histórica: acreditación (positiva)
    await f(beto.id, 'DI2', DIST, 900);

    require(path.join(__dirname, '..', 'server.js'));
    await new Promise(r => setTimeout(r, 4500));

    const login = await fetch('http://127.0.0.1:3000/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula: '14297227', password: CLAVE }) }).then(r => r.json());

    const b = await chromium.launch();
    const pg = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    const errores = [];
    pg.on('pageerror', e => errores.push(e.message.slice(0, 160)));
    pg.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errores.push(m.text().slice(0, 160)));
    await pg.addInitScript(([t, u]) => { localStorage.clear(); localStorage.setItem('token', t); localStorage.setItem('user', u); }, [login.token, JSON.stringify(login.user)]);

    await pg.goto('http://localhost:5173/admin/savings', { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: /Nuevo Ahorro/ }).click();
    await pg.waitForTimeout(900);

    const idVm = () => pg.locator('label:has-text("Id_VM (auto)") + input, label:has-text("Id_VM (auto)") ~ input').first().inputValue().catch(async () => pg.locator('input[readonly]').first().inputValue());
    const estado = pg.getByLabel('Estado', { exact: true });

    console.log('\n1. El Id_VM sigue la serie del estado al cambiarlo');
    comprobar('al abrir, Estado = Abono y el Id_VM es AM2', (await idVm()) === 'AM2', await idVm());
    await estado.selectOption(DEV); await pg.waitForTimeout(700);
    comprobar('Estado → Devolución: el Id_VM pasa a DV3', (await idVm()) === 'DV3', await idVm());
    comprobar('y dice de dónde sale («último: DV2»)', await pg.getByText(/último:\s*DV2/).count() === 1);
    await estado.selectOption(DIST); await pg.waitForTimeout(700);
    comprobar('Estado → Distribución: el Id_VM pasa a DI3 (su serie existente)', (await idVm()) === 'DI3', await idVm());
    await estado.selectOption('Abono'); await pg.waitForTimeout(700);
    comprobar('de vuelta a Abono: AM2 otra vez (no se queda con el anterior)', (await idVm()) === 'AM2', await idVm());

    console.log('\n1b. El estado nuevo aparece en la lista aunque no tenga ninguna fila');
    const opciones = await estado.locator('option').allTextContents();
    comprobar('«Devolución Ahorros Anuales» está en la lista desplegable', opciones.includes(ANUAL), opciones.join(' | '));
    await estado.selectOption(ANUAL); await pg.waitForTimeout(700);
    comprobar('su Id_VM arranca la serie propia: DA1', (await idVm()) === 'DA1', await idVm());
    comprobar('y el formulario lo explica («empieza la serie DA»)', await pg.getByText(/empieza la serie DA/).count() === 1);
    await estado.selectOption(DIST); await pg.waitForTimeout(700);
    comprobar('«Distribucion Intereses…» NO descuenta: sigue la pantalla normal de monto y penalización',
        await pg.getByText('Monto y Penalización').count() >= 1 && await pg.getByText('Devolución de Ahorros').count() === 0);
    await estado.selectOption('Abono'); await pg.waitForTimeout(500);

    console.log('\n2. «Devolución Ahorros Anuales» descuenta y muestra el saldo');
    await estado.selectOption(ANUAL); await pg.waitForTimeout(700);
    comprobar('aparece la sección «Devolución de Ahorros» y desaparece la penalización', await pg.getByText('Devolución de Ahorros').count() >= 1 && await pg.getByText('Días de Penalización').count() === 0);
    await pg.getByLabel('Socio', { exact: true }).selectOption(String(ana.id)); await pg.waitForTimeout(900);
    const caja = async (t) => (await pg.locator(`p:has-text("${t}") + p`).first().innerText()).replace(/\s+/g, ' ');
    comprobar('Ahorro actual = $10.000 (aporte inicial incluido, que la lista no ve)', (await caja('Ahorro actual')) === '$10.000', await caja('Ahorro actual'));
    await pg.getByLabel('Valor a devolver').fill('5000'); await pg.waitForTimeout(300);
    comprobar('con 5.000: descuento «− $5.000» y ahorro final $5.000', (await caja('Valor a devolver')) === '− $5.000' && (await caja('Ahorro final')) === '$5.000', `${await caja('Valor a devolver')} / ${await caja('Ahorro final')}`);
    await pg.getByLabel('Valor a devolver').fill('10001'); await pg.waitForTimeout(300);
    comprobar('con 10.001 avisa que supera el ahorro y el botón se desactiva', await pg.getByText(/supera el ahorro del socio/).count() >= 1 && await pg.getByRole('button', { name: /Registrar Devolución/ }).isDisabled());
    await pg.screenshot({ path: path.join(SALIDA, 'ahorro-exceso.png') });
    await pg.getByLabel('Valor a devolver').fill('5000'); await pg.waitForTimeout(300);
    comprobar('con 5.000 el botón vuelve a estar activo', await pg.getByRole('button', { name: /Registrar Devolución/ }).isEnabled());
    await pg.screenshot({ path: path.join(SALIDA, 'ahorro-descuento.png') });

    console.log('\n3. Se guarda');
    await pg.getByLabel('Banco', { exact: true }).selectOption({ index: 1 });
    await pg.getByRole('button', { name: /Registrar Devolución/ }).click();
    await pg.waitForTimeout(1500);
    const toast = (await pg.locator('body').innerText());
    comprobar('el aviso dice «Devolución registrada», el Id_VM DA1 y el ahorro anterior/final', /Devolución registrada/.test(toast) && /DA1/.test(toast) && /Ahorro anterior: \$10\.000/.test(toast) && /Ahorro final: \$5\.000/.test(toast), toast.slice(0, 200).replace(/\s+/g, ' '));
    const guardado = await Saving.findOne({ where: { externalId: 'DA1' } });
    comprobar('en la base quedó en negativo: −5.000', guardado && Number(guardado.amount) === -5000 && Number(guardado.valorAhorrado) === -5000, JSON.stringify(guardado && guardado.toJSON()));
    comprobar('con el socio correcto y sin penalización', guardado && guardado.clientId === ana.id && guardado.penalizacion === 'NO');

    console.log('\n4. Aparece en Devoluciones de Ahorros');
    await pg.goto('http://localhost:5173/admin/savings/devoluciones', { waitUntil: 'networkidle' });
    await pg.waitForTimeout(800);
    const filas = await pg.locator('table tbody tr').allInnerTexts();
    const texto = filas.join('\n');
    comprobar('está la devolución DA1 de Ana, con su concepto y el valor en positivo ($5.000)', /DA1/.test(texto) && /Ana/.test(texto) && /\$5\.000/.test(texto), texto.slice(0, 300));
    comprobar('siguen las devoluciones de siempre (DV1 y DV2 de Beto)', /DV1/.test(texto) && /DV2/.test(texto));
    comprobar('NO se cuelan las distribuciones con intereses (DI1, DI2)', !/DI1/.test(texto) && !/DI2/.test(texto));
    const totales = await pg.locator('tfoot').innerText();
    comprobar('el total devuelto suma 1.000 + 2.000 + 5.000 = $8.000', /\$8\.000/.test(totales), totales.replace(/\s+/g, ' '));
    await pg.screenshot({ path: path.join(SALIDA, 'ahorro-devoluciones.png') });

    console.log('\n5. Editar la devolución ya guardada');
    await pg.goto('http://localhost:5173/admin/savings', { waitUntil: 'networkidle' });
    await pg.waitForTimeout(600);
    const filaDI3 = pg.locator('tr', { hasText: 'DA1' }).first();
    await filaDI3.locator('button').last().click();
    await pg.getByText(/Editar/).first().click();
    await pg.waitForTimeout(900);
    const valor = pg.getByLabel('Valor a devolver');
    comprobar('al editar, el valor se ve en POSITIVO (5000), no como −5000', (await valor.inputValue()) === '5000', await valor.inputValue().catch(() => '(sin campo)'));
    comprobar('el «Ahorro actual» es el de ANTES de ese descuento: $10.000 (no cuenta la fila que se edita)', (await caja('Ahorro actual')) === '$10.000', await caja('Ahorro actual'));
    await valor.fill('2000'); await pg.waitForTimeout(300);
    comprobar('con 2.000 el ahorro final es $8.000', (await caja('Ahorro final')) === '$8.000', await caja('Ahorro final'));
    await pg.getByRole('button', { name: /Guardar Cambios/ }).click();
    await pg.waitForTimeout(1500);
    const editado = await Saving.findOne({ where: { externalId: 'DA1' } });
    comprobar('queda guardado como −2.000 (el signo lo sigue poniendo el servidor)', editado && Number(editado.amount) === -2000 && Number(editado.valorAhorrado) === -2000, JSON.stringify(editado && editado.amount));

    console.log(errores.length ? '\nERRORES DE CONSOLA: ' + [...new Set(errores)].join(' | ') : '\nsin errores de consola');
    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    await b.close();
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
