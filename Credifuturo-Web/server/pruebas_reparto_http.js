#!/usr/bin/env node
/**
 * Banco de pruebas del reparto de utilidades sobre la ruta HTTP real.
 *
 * Base temporal propia y servidor de verdad. Complementa a pruebas_reparto.js
 * —que cubre la aritmética aislada— comprobando lo que solo se ve de extremo a
 * extremo: que el endpoint lea la fecha de pago correcta de la base, que el
 * detalle movimiento a movimiento solo llegue a quien puede verlo, y que los
 * parámetros de la Junta se validen antes de guardarse.
 *
 *   node pruebas_reparto_http.js
 *
 * Ninguna sección borra filas: la base desechable compite con las tareas de
 * arranque (semilla de scores, barrido de abonos) y un DELETE ahí se queda
 * colgado en SQLITE_BUSY.
 */
const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-reparto-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3062';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');
const { construirPeriodo, pesoDeFecha, diaUTC } = require('./services/reparto');

let ok = 0, fallos = 0;
const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO');
const cerca = (a, b, tol = 1) => Math.abs(Number(a) - Number(b)) <= tol;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); }
    else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cedula, password: CLAVE }),
    }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};

// Se reparte sobre un año cerrado para que las cifras esperadas no dependan del
// día en que se corran las pruebas.
const ANIO = require("./services/fechaFondo").anioFondo() - 1; // el año de Colombia, como el servidor
const P = construirPeriodo(ANIO, `${ANIO + 2}-01-01`);
// El peso de una fecha concreta: la ponderación es por día, no por mes.
const pesoDe = (iso) => pesoDeFecha(diaUTC(iso), P);
const CUOTA = 200000;

(async () => {
    await sequelize.sync();

    const socios = {};
    const crear = async (nombre, cedula, id, extra = {}) => {
        socios[nombre] = await Client.create({
            name: nombre, apellido1: 'Prueba', cedula, customerId: String(id),
            email: `${nombre.toLowerCase()}@prueba.local`, password: bcrypt.hashSync(CLAVE, 10),
            role: extra.role || 'user', estatus: 'Activo', mustChangePassword: false,
        });
        return socios[nombre];
    };
    const gerente = await crear('Gerente', '14297227', 1, { role: 'admin' });
    // Leonardo Rojas: Junta que no es admin (está en JUNTA_CEDULAS).
    const junta = await crear('Leonardo', '79863805', 2);
    // Un socio corriente, fuera de la Junta: desde el 13 dic 2026 (#166) no abre
    // el reparto de todos, sino solo lo suyo en GET /admin/my/reparto.
    const enero = await crear('Enero', '36304875', 3);
    const tarde = await crear('Tarde', '52001002', 4);
    const conservo = await crear('Conservo', '52001003', 5);
    const retiro = await crear('Retiro', '52001004', 6);
    const parcial = await crear('Parcial', '52001005', 7);
    const mixto = await crear('Mixto', '52001006', 8);
    const utilRetiro = await crear('UtilRetiro', '52001007', 9);
    const utilFiel = await crear('UtilFiel', '52001008', 10);

    const abono = (cliente, fechaPago, mesAbonado, valor = CUOTA, extra = {}) => Saving.create({
        clientId: cliente.id, amount: valor, valorAhorrado: valor, date: fechaPago,
        mesAbonado, anioAbonado: ANIO, year: fechaPago ? Number(fechaPago.slice(0, 4)) : null, monthInt: mesAbonado,
        type: 'Mensual', status: 'Abono', ...extra,
    });

    // Enero paga las doce cuotas del año el 15 de enero; Tarde paga las mismas
    // doce el 20 de diciembre. Mismo dinero, mismos meses acreditados: el método
    // anterior les daba idéntico peso.
    for (let m = 1; m <= 12; m++) await abono(enero, `${ANIO}-01-15`, m);
    for (let m = 1; m <= 12; m++) await abono(tarde, `${ANIO}-12-20`, m);

    // Conservó y Retiró abren el año con el mismo saldo de años anteriores.
    await abono(conservo, `${ANIO - 2}-06-10`, 6, 5000000, { anioAbonado: ANIO - 2 });
    await abono(retiro, `${ANIO - 2}-06-10`, 6, 5000000, { anioAbonado: ANIO - 2 });
    await abono(retiro, `${ANIO}-03-31`, 3, -5000000, { status: 'Devolucion Total Intereses' });
    // Retiro PARCIAL: mismo capital de apertura, saca solo una parte.
    await abono(parcial, `${ANIO - 2}-06-10`, 6, 5000000, { anioAbonado: ANIO - 2 });
    await abono(parcial, `${ANIO}-03-31`, 3, -2000000, { status: 'Devolucion Parcial' });
    // El caso que reportó el fondo: ahorro del socio y movimiento del fondo en el
    // mismo mes. Sumados daban una cifra que no cuadraba con la Matriz de Ahorros.
    await abono(mixto, `${ANIO}-07-10`, 7, 500000);
    await abono(mixto, `${ANIO}-07-20`, 7, 500000, { status: 'Distribucion Intereses' });

    // La regla de la Junta: la distribución cuenta solo si el socio no retiró.
    // Dos socios idénticos salvo por el retiro.
    for (const s of [utilRetiro, utilFiel]) {
        await abono(s, `${ANIO - 1}-05-01`, 5, 3000000, { anioAbonado: ANIO - 1 });
        await abono(s, `${ANIO}-03-01`, 3, 400000, { status: 'Distribucion Intereses' });
    }
    await abono(utilRetiro, `${ANIO}-06-15`, 6, -1000000, { status: 'Devolucion Parcial' });

    // Un movimiento con la fecha de pago ilegible. El modelo declara `date` como
    // obligatoria, así que por la aplicación no puede entrar vacía — pero la
    // columna sí admite basura llegada por SQL directo, que es como se han hecho
    // las migraciones de este proyecto, y una cadena vacía no la detiene. Se
    // inserta igual, sin pasar por Sequelize, porque es exactamente la fila que
    // el respaldo tiene que saber tratar.
    await sequelize.query(
        `INSERT INTO Savings (clientId, amount, valorAhorrado, date, mesAbonado, anioAbonado, type, status, createdAt, updatedAt)
         VALUES (:cid, :v, :v, '', 7, :anio, 'Mensual', 'Abono', datetime('now'), datetime('now'))`,
        { replacements: { cid: junta.id, v: CUOTA, anio: ANIO } });
    // Un aporte inicial: no cuenta salvo que la Junta lo active.
    await abono(gerente, `${ANIO}-01-05`, 1, 1000000, { type: 'Aporte Inicial' });

    // AppSetting no está cableado en models/index.js, así que el sync() de
    // arriba no crea su tabla: hay que pedírselo al propio modelo. Los
    // parámetros del reparto (factor, retención, descuentos) viven ahí.
    const AppSetting = require('./models/AppSetting');
    await AppSetting.sync();

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    const H = await entrar('14297227');
    const HJunta = await entrar('79863805');
    const HSocio = await entrar('36304875');

    const pedir = async (headers, params = '') =>
        fetch(`${BASE}/admin/savings/ranking?anio=${ANIO}${params}`, { headers }).then(r => r.json());
    const de = (d, nombre) => d.socios.find(s => s.id === socios[nombre].id);

    console.log('\n══════════════════════════════════════════════');
    console.log('  REPARTO DE UTILIDADES — RUTA REAL');
    console.log('══════════════════════════════════════════════');

    // ───────────────────────────────────────────────────────────────
    console.log('\n1. El período y los parámetros llegan con el reparto');
    const d = await pedir(H);
    comprobar('responde correctamente', d.ok === true, JSON.stringify(d).slice(0, 160));
    comprobar('el período es el año pedido', d.periodo.anio === ANIO, `dio ${d.periodo.anio}`);
    comprobar('un año pasado va del 1 de enero al 31 de diciembre',
        d.periodo.inicio === `${ANIO}-01-01` && d.periodo.corte === `${ANIO}-12-31`);
    comprobar('y se marca como cerrado', d.periodo.cerrado === true);
    comprobar('el año tiene sus días exactos como denominador', d.periodo.dias === 365, `dio ${d.periodo.dias}`);
    // Sin los dos extremos de la rampa el simulador del socio no puede calcular
    // el peso de una fecha, y devolvía 0% para cualquier día.
    comprobar('llegan los dos extremos del período',
        d.periodo.inicio === `${ANIO}-01-01` && d.periodo.fin === `${ANIO}-12-31`,
        `${d.periodo.inicio} → ${d.periodo.fin}`);
    comprobar('el premio de permanencia arranca apagado', d.parametros.factorPermanencia === 1);

    // ───────────────────────────────────────────────────────────────
    console.log('\n2. Se pondera por la fecha de pago, no por el mes acreditado');
    {
        const e = de(d, 'Enero');
        const t = de(d, 'Tarde');
        comprobar('quien pagó todo el 15 de enero pesa los días desde ese día',
            cerca(e.capitalPonderado, 12 * CUOTA * pesoDe(`${ANIO}-01-15`), 2), `dio ${money(e.capitalPonderado)}`);
        comprobar('quien pagó lo mismo el 20 de diciembre pesa doce días',
            cerca(t.capitalPonderado, 12 * CUOTA * pesoDe(`${ANIO}-12-20`), 2), `dio ${money(t.capitalPonderado)}`);
        // El hallazgo que motivó el rediseño: los dos acreditan los meses 1..12,
        // así que el método anterior —que ponderaba por mesAbonado— les daba
        // exactamente la misma cifra a pesar de mover el dinero de forma opuesta.
        comprobar('los dos ya NO pesan igual, que era el defecto',
            e.capitalPonderado > t.capitalPonderado * 10,
            `${money(e.capitalPonderado)} vs ${money(t.capitalPonderado)}`);
        comprobar('los dos ahorraron exactamente lo mismo',
            e.ahorroPeriodo === t.ahorroPeriodo && e.ahorroPeriodo === 12 * CUOTA);
        comprobar('el desglose por mes pone todo el aporte de Enero en enero',
            de(d, 'Enero').porMes[1].ahorro === 12 * CUOTA);
        comprobar('con el peso efectivo del día en que entró',
            cerca(de(d, 'Enero').porMes[1].peso, pesoDe(`${ANIO}-01-15`), 1e-5));

        // El capital sin ponderar viaja junto al ponderado: sin él, la cifra
        // ponderada no se puede juzgar en pantalla.
        comprobar('los dos ahorraron lo mismo sin ponderar',
            e.capitalBase === t.capitalBase && e.capitalBase === 12 * CUOTA);
        comprobar('pero su peso efectivo es opuesto',
            cerca(e.pesoEfectivo, pesoDe(`${ANIO}-01-15`), 1e-5) && cerca(t.pesoEfectivo, pesoDe(`${ANIO}-12-20`), 1e-5),
            `${e.pesoEfectivo} vs ${t.pesoEfectivo}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n3. Quien no retiró el saldo del año anterior');
    {
        const c = de(d, 'Conservo');
        const r = de(d, 'Retiro');
        const pa = de(d, 'Parcial');
        comprobar('el capital previo entra como apertura y pesa el año completo',
            cerca(c.capitalPonderado, 5000000, 1), `dio ${money(c.capitalPonderado)}`);
        comprobar('un retiro TOTAL el 31 de marzo descuenta con el peso de ESE día',
            cerca(r.capitalPonderado, 5000000 - 5000000 * pesoDe(`${ANIO}-03-31`), 2), `dio ${money(r.capitalPonderado)}`);
        comprobar('un retiro PARCIAL descuenta solo lo retirado, con el peso de su día',
            cerca(pa.capitalPonderado, 5000000 - 2000000 * pesoDe(`${ANIO}-03-31`), 2), `dio ${money(pa.capitalPonderado)}`);
        comprobar('quien retiró parcialmente pesa más que quien retiró todo',
            pa.capitalPonderado > r.capitalPonderado);
        comprobar('y menos que quien no retiró nada', pa.capitalPonderado < c.capitalPonderado);
        comprobar('el que conservó tiene capital permanente', c.aperturaPermanente === 5000000);
        comprobar('el que retiró todo no tiene nada que premiar', r.aperturaPermanente === 0);
        comprobar('el que retiró la mitad conserva la mitad como permanente', pa.aperturaPermanente === 3000000,
            `dio ${money(pa.aperturaPermanente)}`);
        comprobar('un retiro no borra los meses anteriores: su peso no es cero', r.capitalPonderado > 0);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n4. El aporte inicial cuenta como capital');
    {
        // Ese dinero también está en el fondo prestándose; dejarlo fuera
        // subestimaba a los socios más antiguos.
        const g = de(d, 'Gerente');
        comprobar('el aporte inicial pesa por su día, igual que cualquier capital',
            cerca(g.capitalPonderado, 1000000 * pesoDe(`${ANIO}-01-05`), 1), `dio ${money(g.capitalPonderado)}`);
        comprobar('y aparece en el renglón de su mes', g.porMes[1].ahorro === 1000000);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n4b. El ahorro del socio no se mezcla con lo que mueve el fondo');
    {
        const m = de(d, 'Mixto');
        comprobar('el ahorro de julio es lo que el socio consignó', m.porMes[7].ahorro === 500000,
            `dio ${money(m.porMes[7].ahorro)}`);
        comprobar('el movimiento del fondo va en su propia columna', m.porMes[7].fondo === 500000,
            `dio ${money(m.porMes[7].fondo)}`);
        comprobar('el ahorro del año no arrastra el movimiento del fondo', m.ahorroPeriodo === 500000,
            `dio ${money(m.ahorroPeriodo)}`);
        comprobar('que se informa aparte', m.fondoPeriodo === 500000, `dio ${money(m.fondoPeriodo)}`);
        // Los dos sí son capital dentro del fondo, así que los dos pesan.
        // El del día 10 pesa más que el del 20: la ponderación es por día.
        comprobar('los dos pesan, cada uno por el día en que entró',
            cerca(m.porMes[7].ponderado, 500000 * pesoDe(`${ANIO}-07-10`) + 500000 * pesoDe(`${ANIO}-07-20`), 1),
            `dio ${money(m.porMes[7].ponderado)}`);
        comprobar('y el del día 10 pesa más que el del 20',
            (m.movimientos.find(x => x.fecha === `${ANIO}-07-10`)?.peso || 0)
            > (m.movimientos.find(x => x.fecha === `${ANIO}-07-20`)?.peso || 0));
        comprobar('cada movimiento se puede rastrear en el detalle',
            (m.movimientos || []).filter(x => x.mes === 7).length === 2);
    }

    console.log('\n4c. La distribución de intereses solo cuenta si el socio no retiró');
    {
        const fiel = de(d, 'UtilFiel');
        const salio = de(d, 'UtilRetiro');
        comprobar('quien no retiró conserva su distribución', fiel.distribucionNoContada === 0);
        comprobar('y no se le marca retiro', fiel.huboRetiro === false);
        comprobar('quien retiró parcialmente pierde la distribución entera',
            salio.distribucionNoContada === 400000, `dio ${money(salio.distribucionNoContada)}`);
        comprobar('y se le marca el retiro', salio.huboRetiro === true);
        comprobar('el capital ponderado del fiel es mayor',
            fiel.capitalPonderado > salio.capitalPonderado);
        // La distribución anulada sigue visible: el socio tiene que ver que
        // llegó y por qué no le cuenta.
        const marzo = salio.movimientos.find(m => m.mes === 3 && m.esDistribucion);
        comprobar('la distribución anulada sigue en el detalle, marcada', marzo?.noCuenta === true);
        comprobar('con aporte cero', marzo?.ponderado === 0);
    }

    console.log('\n4d. El panel y el reparto no pueden discrepar en el capital ponderado');
    {
        // "Retorno del Capital" del Panel de Administración divide la ganancia
        // entre esta misma cifra. Si las dos pantallas la calcularan por su
        // cuenta acabarían mostrando rentabilidades distintas del mismo fondo,
        // que es el problema que utils/fundProjection.js ya existe para evitar.
        const panel = await fetch(`${BASE}/admin/dashboard-stats`, { headers: H }).then(r => r.json());
        const dAnioActual = await fetch(`${BASE}/admin/savings/ranking`, { headers: H }).then(r => r.json());
        const sumaReparto = dAnioActual.socios.reduce((a, s) => a + s.capitalPonderado, 0);
        comprobar('dashboard-stats devuelve el capital ponderado',
            typeof panel.capitalPonderadoTotal === 'number', `dio ${typeof panel.capitalPonderadoTotal}`);
        comprobar('y coincide al peso con el del reparto',
            panel.capitalPonderadoTotal === sumaReparto,
            `${money(panel.capitalPonderadoTotal)} vs ${money(sumaReparto)}`);
    }

    console.log('\n4e. La retención y los descuentos que decide la Junta');
    {
        const poner = (clave, value, headers = H) => fetch(`${BASE}/admin/settings/${clave}`, {
            method: 'PUT', headers, body: JSON.stringify({ value: JSON.stringify(value) }),
        });

        // Los topes viven en el servidor: un valor que llegue por API mueve
        // dinero igual que uno tecleado en el formulario.
        comprobar('una retención sin tipo se rechaza', (await poner('reparto.retencion', { valor: 10 })).status === 400);
        comprobar('un porcentaje por encima de 100 se rechaza',
            (await poner('reparto.retencion', { tipo: 'porcentaje', valor: 150 })).status === 400);
        comprobar('una retención negativa se rechaza',
            (await poner('reparto.retencion', { tipo: 'valor', valor: -1 })).status === 400);
        comprobar('un destino larguísimo se rechaza',
            (await poner('reparto.retencion', { tipo: 'porcentaje', valor: 5, destino: 'x'.repeat(300) })).status === 400);
        const rOk = await poner('reparto.retencion', { tipo: 'porcentaje', valor: 15, destino: 'fondo de auxilios' });
        comprobar('una retención válida se acepta', rOk.status === 200, `HTTP ${rOk.status} ${JSON.stringify(await rOk.json())}`);

        comprobar('un descuento con socio inválido se rechaza',
            (await poner('reparto.descuentos', { abc: { tipo: 'valor', valor: 100 } })).status === 400);
        comprobar('un descuento sin tipo se rechaza',
            (await poner('reparto.descuentos', { 3: { valor: 100 } })).status === 400);
        comprobar('un descuento válido se acepta',
            (await poner('reparto.descuentos', { [socios.Enero.id]: { tipo: 'porcentaje', valor: 20, motivo: 'aporte al fondo' } })).status === 200);

        // Guardarlos sigue siendo del gerente: la Junta simula, no escribe.
        comprobar('la Junta no puede guardar la retención',
            (await poner('reparto.retencion', { tipo: 'porcentaje', valor: 50 }, HJunta)).status === 403);

        const d3 = await pedir(H);
        comprobar('el reparto devuelve la retención guardada',
            d3.parametros.retencion.valor === 15 && d3.parametros.retencion.destino === 'fondo de auxilios',
            JSON.stringify(d3.parametros.retencion));
        comprobar('y el descuento del socio',
            d3.parametros.descuentos[String(socios.Enero.id)]?.valor === 20,
            JSON.stringify(d3.parametros.descuentos));

        // ── El alcance: de la bolsa, o a cada socio ────────────────────────
        comprobar('un alcance desconocido se rechaza',
            (await poner('reparto.retencion', { tipo: 'valor', valor: 100, alcance: 'quien-sea' })).status === 400);

        // Lo ya guardado no lleva alcance: al normalizar tiene que quedar
        // 'general', o el primer guardado tras el despliegue cambiaría en
        // silencio un reparto que nadie tocó.
        await poner('reparto.retencion', { tipo: 'porcentaje', valor: 15, destino: 'fondo de auxilios' });
        const sinAlcance = await pedir(H);
        comprobar('una retención sin alcance se guarda como general',
            sinAlcance.parametros.retencion.alcance === 'general',
            JSON.stringify(sinAlcance.parametros.retencion));

        const pOk = await poner('reparto.retencion',
            { tipo: 'valor', valor: 50000, alcance: 'porSocio', destino: 'fondo de calamidad' });
        comprobar('una retención por socio se acepta', pOk.status === 200);
        const dPor = await pedir(H);
        comprobar('y vuelve con su alcance intacto',
            dPor.parametros.retencion.alcance === 'porSocio' && dPor.parametros.retencion.valor === 50000,
            JSON.stringify(dPor.parametros.retencion));

        // Se limpian para no arrastrarlos a las secciones siguientes.
        await poner('reparto.retencion', { tipo: 'porcentaje', valor: 0, alcance: 'general', destino: '' });
        await poner('reparto.descuentos', {});
    }

    console.log('\n5. La calidad de las fechas se informa, no se esconde');
    {
        comprobar('se cuentan los movimientos con fecha de pago real', d.diagnostico.pago === 37,
            `dio ${d.diagnostico.pago}`);
        comprobar('y el que no la tiene se marca como estimado', d.diagnostico.periodo === 1,
            `dio ${d.diagnostico.periodo}`);
        const j = de(d, 'Leonardo').movimientos.find(m => m.origenFecha === 'periodo');
        comprobar('el movimiento estimado se fecha a mitad del mes acreditado',
            j?.fecha === `${ANIO}-07-15`, `dio ${j?.fecha}`);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n6. El detalle solo llega a quien puede verlo');
    {
        // El reparto de todos es de la Junta desde el 13 dic 2026 (#166): el
        // socio corriente recibe 403 en esta ruta y lee lo suyo en /my/reparto.
        const rSocio = await fetch(`${BASE}/admin/savings/ranking?anio=${ANIO}`, { headers: HSocio });
        comprobar('un socio fuera de la Junta no abre el reparto de todos', rSocio.status === 403, `HTTP ${rSocio.status}`);
        const HOtro = await entrar('52001004');
        const rOtro = await fetch(`${BASE}/admin/savings/ranking?anio=${ANIO}`, { headers: HOtro });
        comprobar('ningún otro socio corriente tampoco', rOtro.status === 403, `HTTP ${rOtro.status}`);

        const mio = await fetch(`${BASE}/admin/my/reparto?anio=${ANIO}`, { headers: HSocio }).then(r => r.json());
        comprobar('el socio recibe su propio detalle en /my/reparto', mio.ok === true && mio.yo?.id === socios.Enero.id
            && !!mio.yo?.movimientos?.length, JSON.stringify(mio).slice(0, 160));
        comprobar('con la misma cifra que ve la Junta', mio.yo?.capitalPonderado === de(d, 'Enero').capitalPonderado,
            `dio ${money(mio.yo?.capitalPonderado)} y la Junta ve ${money(de(d, 'Enero').capitalPonderado)}`);
        comprobar('pero no la fila de nadie más', mio.socios === undefined
            && !JSON.stringify(mio).includes(socios.Conservo.cedula));
        comprobar('y sí los agregados del fondo', mio.fondo?.totalCapitalPonderado > 0 && mio.fondo?.socios > 1);

        const dJunta = await pedir(HJunta);
        comprobar('la Junta ve el detalle de todos', !!de(dJunta, 'Conservo').movimientos?.length);
        comprobar('y puede abrir el panel de parámetros', dJunta.puedeVerTodo === true);
        comprobar('el gerente también', d.puedeVerTodo === true);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n7. Los parámetros del reparto se validan antes de guardarse');
    {
        const poner = (clave, value, headers = H) => fetch(`${BASE}/admin/settings/${clave}`, {
            method: 'PUT', headers, body: JSON.stringify({ value }),
        });
        comprobar('un factor de 50 se rechaza', (await poner('reparto.factorPermanencia', 50)).status === 400);
        comprobar('un factor por debajo de 1 también', (await poner('reparto.factorPermanencia', 0.5)).status === 400);
        comprobar('un factor no numérico también', (await poner('reparto.factorPermanencia', 'mucho')).status === 400);
        comprobar('1,25 se acepta', (await poner('reparto.factorPermanencia', 1.25)).status === 200);
        // Guardar sigue siendo del gerente: la Junta simula, no escribe.
        comprobar('la Junta no puede guardarlo',
            (await poner('reparto.factorPermanencia', 1.5, HJunta)).status === 403);

        const d2 = await pedir(H);
        comprobar('el reparto ya lee el parámetro guardado', d2.parametros.factorPermanencia === 1.25);
    }

    // ───────────────────────────────────────────────────────────────
    console.log('\n8. Un año sin movimientos no rompe nada');
    {
        const vacio = await fetch(`${BASE}/admin/savings/ranking?anio=2005`, { headers: H }).then(r => r.json());
        comprobar('responde correctamente', vacio.ok === true);
        comprobar('todos los socios pesan cero',
            vacio.socios.every(s => s.capitalPonderado === 0));
        comprobar('el período existe igual', vacio.periodo.dias === 365, `dio ${vacio.periodo.dias}`);

        // Un año imposible no puede tumbar la pantalla ni, peor, calcular un
        // reparto sobre un período inventado: se ignora y se usa el año en curso.
        const anioActual = ANIO + 1;
        for (const malo of ['1999', '3000', 'ayer', '']) {
            const r = await fetch(`${BASE}/admin/savings/ranking?anio=${malo}`, { headers: H }).then(r => r.json());
            comprobar(`un año inválido ("${malo}") cae al año en curso`,
                r.ok === true && r.periodo.anio === anioActual, `dio ${r.periodo?.anio}`);
        }
    }

    console.log('\n──────────────────────────────────────────────');
    console.log(`${ok} comprobaciones correctas · ${fallos} fallidas`);
    console.log('──────────────────────────────────────────────\n');
    try { fs.unlinkSync(RUTA); } catch { /* base temporal */ }
    process.exit(fallos === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
