#!/usr/bin/env node
/**
 * Banco del CAMBIO DE AÑO (1 ene 2027), por la ruta HTTP real y con base temporal propia. El reloj del proceso se mueve
 * entre tres momentos: 31 dic 2026 a mediodía; 31 dic 2026 a las 8 p. m. en Colombia (en UTC ya es 2027); y 1 ene 2027.
 *
 *   node pruebas_cambio_de_anio.js            comprueba y termina
 *   SERVIR=1 node pruebas_cambio_de_anio.js   deja el servidor arriba en 2027 para mirarlo en el navegador
 */
const MEDIODIA = '2026-12-31T12:00:00-05:00', NOCHE = '2026-12-31T20:00:00-05:00', ENERO = '2027-01-01T09:00:00-05:00';
const RealDate = Date;
let base = new RealDate(MEDIODIA).getTime(), desde = RealDate.now();
const ahora = () => base + (RealDate.now() - desde);
global.Date = class extends RealDate { constructor(...a) { if (a.length === 0) super(ahora()); else super(...a); } static now() { return ahora(); } };
const irA = (iso) => { base = new RealDate(iso).getTime(); desde = RealDate.now(); };

const os = require('os'), path = require('path'), fs = require('fs');
const RUTA = path.join(os.tmpdir(), `credifuturo-anio-${process.pid}.sqlite`);
Object.assign(process.env, { DATABASE_PATH: RUTA, JWT_SECRET: require('crypto').randomBytes(32).toString('hex'), NODE_ENV: 'development', PORT: process.env.PORT || '3091', TZ: 'UTC' });
const bcrypt = require('bcryptjs');
const CLAVE = process.env.CLAVE_PRUEBA || require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving, DisbursedLoan, LoanPayment } = require('./models');
const AppSetting = require('./models/AppSetting');

let ok = 0, fallos = 0;
const comprobar = (d, c, det = '') => { if (c) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det !== '' ? ` — ${JSON.stringify(det)}` : ''}`); } };
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
let H;
const entrar = async () => { const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula: '14297227', password: CLAVE }) }).then((x) => x.json()); H = { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` }; };
const get = (r) => fetch(`${BASE}/admin${r}`, { headers: H }).then((x) => x.json());
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const f2 = (n) => String(n).padStart(2, '0');

(async () => {
    await sequelize.sync();
    await sequelize.query("CREATE UNIQUE INDEX IF NOT EXISTS ux_disbursed_id_vm ON DisbursedLoans(id_vm)");
    const socios = [];
    for (let i = 0; i < 5; i++) socios.push(await Client.create({ name: ['Gerente', 'Ana', 'Beto', 'Carla', 'Dino'][i], apellido1: 'Prueba', surname1: 'Prueba', cedula: i ? `5200100${i}` : '14297227', customerId: String(i + 1),
        email: `s${i}@prueba.local`, password: bcrypt.hashSync(CLAVE, 10), role: i ? 'user' : 'admin', estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' }));
    await sequelize.query("UPDATE Clients SET createdAt = '2020-01-10 00:00:00'");
    let n = 0;
    const linea = (c, anio, mes, extra = {}) => Saving.create({ clientId: c.id, externalId: `X${++n}`, date: `${anio}-${f2(mes)}-05`, year: anio, month: MESES[mes - 1], monthInt: mes, mesAbonado: mes, anioAbonado: anio,
        type: 'Mensual', status: 'Abono', amount: 300000, valorAhorrado: 300000, penalizacion: 'NO', valorAPenalizar: 0, itemQuantity: 1, banco: 'N/A', ...extra });
    for (const c of socios) { for (let m = 7; m <= 12; m++) await linea(c, 2025, m); for (let m = 1; m <= 12; m++) await linea(c, 2026, m); }
    await linea(socios[1], 2026, 11, { amount: 300000, valorAhorrado: 289000, valorAPenalizar: 11000, diasPenalizacion: 11 });
    // El reparto de 2026 y la penalización descontada a un socio.
    for (const c of socios) await linea(c, 2026, 12, { date: '2026-12-30', amount: 100000, valorAhorrado: 100000, status: 'Distribucion Intereses Ahorros Mensuales', origen: 'Repartir', numeroTransaccion: 'REPARTO-2026' });
    await linea(socios[1], 2026, 12, { date: '2026-12-30', mesAbonado: null, amount: -20000, valorAhorrado: -20000, diasPenalizacion: 20, status: 'Descuento Total Anual Penalizacion', origen: 'PenalizacionReparto', numeroTransaccion: 'PENALIZACION-2026' });

    // Un préstamo migrado de 2025 (ya liquidado) y uno de 24 cuotas que va de enero de 2026 a diciembre de 2027: el mismo
    // nombre de mes sale dos veces. En 2026 se pagaron 12, y enero de 2027 se pagó por adelantado.
    const prestamo = async (idVm, c, anio, valor, cuotas, pagadas, estado) => {
        await DisbursedLoan.create({ idVm, clientId: c.id, fechaPrestamo: `${anio - (anio === 2026 ? 1 : 0)}-12-10`, anioDesembolso: anio, valorPrestado: valor, monto: valor, cuotas, interesMensual: 0.014, estado, banco: 'N/A' });
        for (let k = 0; k < cuotas; k++) {
            const a = anio + Math.floor(k / 12), m = (k % 12) + 1, cap = valor / cuotas, ini = valor - cap * k, int = Math.round(ini * 0.014);
            await LoanPayment.create({ clientId: c.id, idVm, id_ep: `P${++n}`, itemQuantity: k + 1, cuotasPrestamo: cuotas, mesPago: MESES[m - 1], fechaPagoMax: `${a}-${f2(m)}-10`, saldoInicial: ini, saldoFinal: ini - cap,
                interesMensual: 0.014, valorInteresesAmortizados: int, valorCuotaVariable: cap + int, valorCuotaPago: k < pagadas ? cap + int : 0, estado: k < pagadas ? 'Pago' : 'Pendiente', estadoPrestamo: estado });
        }
    };
    await prestamo('SOL1', socios[2], 2025, 1200000, 12, 12, 'Cancelado');
    await prestamo('SOL2', socios[3], 2026, 12000000, 24, 13, 'Vigente');
    await AppSetting.create({ key: 'rentabilidadCajaNU', value: '2049026' });
    await AppSetting.create({ key: 'metaGananciaAnual', value: '2448052' });
    await AppSetting.create({ key: 'reparto.retencion', value: JSON.stringify({ tipo: 'valor', valor: 20000, alcance: 'porSocio', destino: 'Reserva' }) });

    require('./server.js');
    await new Promise((r) => setTimeout(r, 4500));
    await entrar();

    const anual = (s) => ({ caja: s.saldoEnBanco, nu: s.rentabilidadCajaNU, nuCuenta: s.rendimientoNUEnCuenta, recargos: s.recargosMora, patrimonio: s.patrimonioSinUtilidades, base: s.baselines.anio });
    console.log('\n══ 31 DE DICIEMBRE, MEDIODÍA ══');
    const dic = await get('/dashboard-stats'); const D = anual(dic);
    const ahorroReal = 90 * 300000 + 300000, cuotas = (await LoanPayment.sum('valorCuotaPago', { where: { idVm: 'SOL2' } }));
    comprobar('la caja es ahorro − prestado + recaudado desde 2026 (con las 13 cuotas, no 12)', Math.abs(D.caja - Math.round(ahorroReal - 12000000 + cuotas)) <= 1, { D, esperado: ahorroReal - 12000000 + cuotas });
    comprobar('NU de 2026 y recargos del año', D.nu === 2049026 && D.recargos === 31000, D);
    comprobar('el patrimonio resta el reparto de 2026', dic.totalAhorradoGeneral - D.patrimonio === 480000, D);

    console.log('\n══ 31 DE DICIEMBRE, 8 P. M. EN COLOMBIA (UTC YA DICE 2027) ══');
    irA(NOCHE); await entrar();
    const noche = anual(await get('/dashboard-stats'));
    comprobar('el panel sigue en 2026: mismas cifras que al mediodía', JSON.stringify(noche) === JSON.stringify(D), { D, noche });
    comprobar('la comparación también sigue en 2026', (await get('/year-comparison')).corte.anioActual === 2026);

    console.log('\n══ 1 DE ENERO DE 2027 ══');
    irA(ENERO); await entrar();
    const s = await get('/dashboard-stats'); const E = anual(s);
    comprobar('la caja NO cambia por cambiar de año', E.caja === D.caja, { D: D.caja, E: E.caja });
    comprobar('marcar años en el filtro tampoco la mueve', (await get('/dashboard-stats?years=2026')).saldoEnBanco === D.caja && (await get('/dashboard-stats?years=2028')).saldoEnBanco === D.caja);
    comprobar('NU de 2027 empieza en $0 pero el dinero sigue en la cuenta', E.nu === 0 && E.nuCuenta === 2049026, E);
    comprobar('los recargos de 2027 empiezan en $0', E.recargos === 0 && s.totalPenaltyValue === 0 && s.descuentoAnualVigente === 0, E);
    comprobar('el patrimonio de 2027 es todo lo ahorrado', E.patrimonio === s.totalAhorradoGeneral && s.utilidadesRepartidasEnPatrimonio === 0, E);
    const intereses2026 = await sequelize.query("SELECT ROUND(SUM(valor_intereses_amortizados)) t FROM LoanPayments WHERE estado='Pago' AND strftime('%Y',fecha_pago_max)='2026'", { type: 'SELECT' });
    comprobar('2026 queda como referencia: intereses, NU, recargos y patrimonio de cierre', s.baselines.anio === 2026 && s.baselines.intereses === intereses2026[0].t && s.baselines.nu === 2049026 && s.baselines.mora === 31000 && s.baselines.patrimonio === s.totalAhorradoGeneral, s.baselines);
    const cmp = await get('/year-comparison');
    comprobar('la comparación: 2027 en curso, 2026 con su NU', cmp.corte.anioActual === 2027 && cmp.nu.porAnio[2026] === 2049026 && cmp.nu.porAnio[2027] === 0, cmp.nu);
    const evo = await get('/savings-evolution');
    const dicEvo = evo.serieMensual.find((x) => Number(x.anio) === 2026 && x.mes === 12);
    comprobar('la serie de ahorro ya no aparta el reparto de 2026', dicEvo.utilidades > 0 && dicEvo.utilidadesAnio === 0, dicEvo);
    comprobar('el patrimonio en el tiempo termina en la cifra de la tarjeta', evo.patrimonio.porMes.reduce((t, f) => t + f.total, 0) === E.patrimonio, evo.patrimonio);
    comprobar('hace 12 meses = lo que había entrado hasta el 1 ene 2026 (6 meses × 5 socios)', evo.patrimonio.haceUnAnio === 9000000, evo.patrimonio.haceUnAnio);
    const { cuadreFondo } = await import('../client/src/utils/cuadreFondo.js');
    const capital = (await get('/fund/cartera')).capitalEnLaCalle.capital;
    const cuadre = cuadreFondo(s, capital);
    comprobar('caja + NU + prestado = ahorro de los socios + lo que es del fondo, sin nada por aclarar', cuadre.porAclarar === 0 && cuadre.total === E.caja + 2049026 + capital, cuadre);
    comprobar('un peso perdido de la caja sí sale como «por aclarar»', cuadreFondo({ ...s, saldoEnBanco: s.saldoEnBanco - 100000 }, capital).porAclarar === -100000);
    const ex = await get('/executive-stats');
    comprobar('los indicadores ejecutivos responden en 2027', !!ex.cartera && ex.cartera.vencida === 0, ex.cartera);
    irA('2027-02-15T09:00:00-05:00'); await entrar();
    comprobar('febrero de 2027 sin pagar es mora aunque febrero de 2026 esté pagado', (await get('/dashboard-stats')).moraCarteraEP > 0);
    irA(ENERO); await entrar();

    const retener = (cuerpo) => fetch(`${BASE}/admin/reparto/retenciones`, { method: 'POST', headers: H, body: JSON.stringify({ anio: 2027, monto: 84000, ...cuerpo }) }).then((x) => x.json());
    const sola = await retener({ auto: true });
    comprobar('abrir Reparto en 2027 no retiene con la regla que se guardó en 2026', sola.ok && sola.creada === false && (await get('/dashboard-stats')).retenidoReparto === 0, sola);
    const rk = await get('/savings/ranking');
    comprobar('la reserva de 2026 no descuenta en 2027: queda prevista para el final del año', rk.parametros?.retencion?.valor === 0 && rk.parametros?.reservaPrevista?.valor === 20000, rk.parametros);
    comprobar('sin decidir la reserva no se puede registrar ni repartir', (await retener({})).creada === false
        && (await fetch(`${BASE}/admin/reparto/repartir`, { method: 'POST', headers: H, body: JSON.stringify({ anio: 2027, monto: 84000, clientIds: [1] }) })).status === 409);
    if (process.env.SERVIR) { console.log(`\nSERVIDOR EN 2027: puerto ${process.env.PORT} · ${ok} ✓ ${fallos} ✗`); return; }

    console.log('\n══ EL PRIMER NU DE 2027 GUARDA EL CIERRE DE 2026 ══');
    await fetch(`${BASE}/admin/settings/rentabilidadCajaNU`, { method: 'PUT', headers: H, body: JSON.stringify({ value: 50000 }) });
    const t = await get('/dashboard-stats');
    comprobar('2027 dice $50.000, 2026 conserva $2.049.026 y la cuenta suma los dos', t.rentabilidadCajaNU === 50000 && t.baselines.nu === 2049026 && t.rendimientoNUEnCuenta === 2099026, { nu: t.rentabilidadCajaNU, b: t.baselines.nu, c: t.rendimientoNUEnCuenta });
    await fetch(`${BASE}/admin/settings/reparto.retencion`, { method: 'PUT', headers: H, body: JSON.stringify({ value: JSON.stringify({ tipo: 'valor', valor: 20000, alcance: 'porSocio', destino: 'Reserva' }) }) });
    const rk2 = await get('/savings/ranking');
    comprobar('al aplicarla en 2027 rige y deja de estar pendiente', rk2.parametros?.retencion?.valor === 20000 && rk2.parametros?.reservaPrevista === null, rk2.parametros);
    comprobar('«Guardar reparto» sí la registra, y desde ahí abrir la página la mantiene al día', (await retener({})).creada === true && (await retener({ auto: true, monto: 90000 })).creada === true);
    comprobar('el cierre quedó guardado', (await AppSetting.findOne({ where: { key: 'rentabilidadCajaNUCierre2026' } }))?.value === '2049026');

    console.log('\n══ UN RECARGO COBRADO EN 2027 POR UNA CUOTA DE 2026 SUMA EN 2027 ══');
    const moraDe = (c, a) => c.series.find((x) => Number(x.anio) === a)?.totalAnio?.mora || 0;
    const a0 = await get('/dashboard-stats'), c0 = await get('/year-comparison');
    await linea(socios[1], 2026, 12, { date: '2027-01-02', amount: 100000, valorAhorrado: 96000, valorAPenalizar: 4000, diasPenalizacion: 3, penalizacion: 'SI' });
    const a1 = await get('/dashboard-stats'), c1 = await get('/year-comparison');
    comprobar('ganancia y «Recargos por Mora» de 2027 suben $4.000, y 3 días', a1.totalPenaltyValue - a0.totalPenaltyValue === 4000 && a1.recargosMora - a0.recargosMora === 4000 && a1.totalPenaltyDays - a0.totalPenaltyDays === 3, [a0.totalPenaltyDays, a1.totalPenaltyDays, a1.totalPenaltyValue]);
    comprobar('el detalle lo lista', a1.detallePenalidad.some((d) => Number(d.valor) === 4000));
    comprobar('los recargos de 2026 no cambian', a1.baselines.mora === a0.baselines.mora && a1.baselines.mora === 31000, a1.baselines.mora);
    comprobar('la comparación lo pone en enero de 2027, no en 2026', moraDe(c1, 2027) - moraDe(c0, 2027) === 4000 && moraDe(c1, 2026) === moraDe(c0, 2026), [moraDe(c1, 2026), moraDe(c1, 2027)]);
    const q1 = cuadreFondo(a1, capital), q0 = cuadreFondo(a0, capital);
    comprobar('la caja sube los $100.000 consignados y el cuadre no se descuadra', a1.saldoEnBanco - a0.saldoEnBanco === 100000 && q1.porAclarar === q0.porAclarar, [q0.porAclarar, q1.porAclarar]);

    console.log(`\n${ok} bien, ${fallos} mal`);
    try { fs.unlinkSync(RUTA); } catch { /* temporal */ }
    process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
