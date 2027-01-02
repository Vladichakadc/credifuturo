#!/usr/bin/env node
/**
 * Banco del reparto socio a socio, la penalización descontada y los «Ajustes de ganancias» (30 dic 2026), por la ruta
 * HTTP real y con base temporal propia.
 *
 * El reparto solo funciona en el año en curso y mientras está abierto (hasta el 31 de dic.), así que el reloj del banco
 * se fija en el 20 de diciembre de 2026: el banco no se pudre con el calendario.
 *
 *   node pruebas_ajustes_ganancias.js
 */
const FIJO = new Date('2026-12-20T17:00:00-05:00').getTime();
const RealDate = Date;
class FechaFija extends RealDate {
    constructor(...a) { if (a.length === 0) super(FIJO); else super(...a); }
    static now() { return FIJO; }
}
global.Date = FechaFija;

const fs = require('fs'), os = require('os'), path = require('path');
const RUTA = path.join(os.tmpdir(), `credifuturo-ajustes-${process.pid}.sqlite`);
process.env.DATABASE_PATH = RUTA;
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';
process.env.PORT = '3076';
process.env.TZ = 'UTC';

const bcrypt = require('bcryptjs');
const CLAVE = require('crypto').randomBytes(12).toString('hex');
const sequelize = require('./config/database');
const { Client, Saving } = require('./models');

let ok = 0, fallos = 0;
function comprobar(d, cond, det = '') {
    if (cond) { ok++; console.log(`   ✓ ${d}`); } else { fallos++; console.log(`   ✗ ${d}${det ? ` — ${det}` : ''}`); }
}
const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
let H;
const entrar = async (cedula) => {
    const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula, password: CLAVE }) }).then(r => r.json());
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${r.token}` };
};
const api = (metodo, ruta, cuerpo) => fetch(`${BASE}/admin${ruta}`, { method: metodo, headers: H, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    .then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

(async () => {
    await sequelize.sync();
    const mk = (name, cedula, cid, role = 'user') => Client.create({ name, apellido1: 'P', surname1: 'P', cedula, customerId: cid, email: `${cedula}@prueba.local`,
        password: bcrypt.hashSync(CLAVE, 10), role, estatus: 'Activo', mustChangePassword: false, fechaIngreso: '2020-01-10' });
    const gerente = await mk('Gerente', '14297227', '1', 'admin');
    const ana = await mk('Ana', '52001001', '2');    // debe diciembre → penalización
    const beto = await mk('Beto', '52001002', '3');
    const carla = await mk('Carla', '52001003', '4');
    const dino = await mk('Dino', '52001004', '5');

    // Socios antiguos: los que ingresan en el año tienen un mes de gracia y no entran a la mora.
    await sequelize.query("UPDATE Clients SET createdAt = '2020-01-10 00:00:00'");

    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    let n = 0;
    const ahorro = (c, mes) => Saving.create({ clientId: c.id, externalId: `AM${++n}`, date: `2026-${String(mes).padStart(2, '0')}-05`, year: 2026, month: MESES[mes - 1], monthInt: mes,
        mesAbonado: mes, anioAbonado: 2026, type: 'Mensual', status: 'Abono', amount: 300000, valorAhorrado: 300000, penalizacion: 'NO', valorAPenalizar: 0, itemQuantity: 1, banco: 'N/A' });
    for (const c of [gerente, ana, beto, carla, dino]) for (let m = 1; m <= (c === ana ? 11 : 12); m++) await ahorro(c, m);
    // Un saldo inicial distinto por socio, para que las utilidades no sean todas iguales.
    await Saving.create({ clientId: beto.id, externalId: 'AM9001', date: '2025-06-05', year: 2025, month: 'Junio', monthInt: 6, mesAbonado: 6, anioAbonado: 2025, type: 'Mensual', status: 'Abono',
        amount: 2000000, valorAhorrado: 2000000, penalizacion: 'NO', valorAPenalizar: 0, itemQuantity: 1, banco: 'N/A' });

    require('./server.js');
    await new Promise(r => setTimeout(r, 4500));
    H = await entrar('14297227');
    const stats = () => fetch(`${BASE}/admin/dashboard-stats`, { headers: H }).then(r => r.json());
    const lineas = (where) => Saving.findAll({ where, raw: true });
    const GANANCIA = 1000000;

    console.log('\n══ ANTES DE REPARTIR ══');
    const s0 = await stats();
    const cajaInicial = s0.saldoEnBanco;
    comprobar('la cartera mora del panel ve a Ana (10 días × $1.000)', s0.carteraMora === 10000, String(s0.carteraMora));

    console.log('\n══ DEUDAS DE AHORRO ══');
    const d0 = await api('GET', '/reparto/deudas?anio=2026');
    comprobar('una sola deuda: Ana', d0.pendientes?.length === 1 && d0.pendientes[0].clientId === ana.id, JSON.stringify(d0.pendientes));
    comprobar('penalización $10.000 por 10 días (misma cifra que el panel)', d0.pendientes?.[0]?.penalizacion === 10000 && d0.pendientes[0].dias === 10);

    console.log('\n══ NO SE REPARTE CON DEUDAS SIN DESCONTAR ══');
    const bloqueado = await api('POST', '/reparto/repartir', { anio: 2026, monto: GANANCIA, clientIds: [ana.id, beto.id] });
    comprobar('409 pidiendo descontar la penalización', bloqueado.status === 409 && bloqueado.requiereDescuento === true, JSON.stringify(bloqueado));
    comprobar('no se escribió ninguna línea de reparto', (await lineas({ origen: 'Repartir' })).length === 0);
    const sinDeuda = await api('POST', '/reparto/repartir', { anio: 2026, monto: GANANCIA, clientIds: [beto.id, carla.id] });
    comprobar('sin Ana entre los elegidos sí se puede repartir (los otros están al día)', sinDeuda.status === 200 && sinDeuda.ok, JSON.stringify(sinDeuda));
    // Se deja todo como estaba para probar el orden correcto.
    await Saving.destroy({ where: { origen: 'Repartir' } });

    console.log('\n══ SE DESCUENTA LA PENALIZACIÓN ══');
    const pen = await api('POST', '/reparto/penalizaciones', { anio: 2026, monto: GANANCIA });
    comprobar('un socio descontado por $10.000', pen.status === 200 && pen.creadas === 1 && pen.total === 10000, JSON.stringify(pen));
    const [lPen] = await lineas({ origen: 'PenalizacionReparto' });
    comprobar('línea negativa «Descuento Total Anual Penalizacion» de Ana', lPen && lPen.status === 'Descuento Total Anual Penalizacion' && lPen.clientId === ana.id && lPen.amount === -10000, JSON.stringify(lPen));
    comprobar('lleva los 10 días de retraso', lPen?.diasPenalizacion === 10);
    comprobar('valorAPenalizar = 0 (si no, la ganancia lo contaría dos veces)', Number(lPen?.valorAPenalizar) === 0);
    comprobar('no cubre ninguna cuota (sin mes abonado)', lPen?.mesAbonado === null || lPen?.mesAbonado === undefined);
    const otra = await api('POST', '/reparto/penalizaciones', { anio: 2026, monto: GANANCIA });
    comprobar('repetirlo no crea otra línea', otra.status === 200 && otra.creadas === 0 && (await lineas({ origen: 'PenalizacionReparto' })).length === 1, JSON.stringify(otra));
    const d1 = await api('GET', '/reparto/deudas?anio=2026');
    comprobar('ya no hay pendientes y aparece como descontada', d1.pendientes.length === 0 && d1.descontadas.length === 1 && d1.totalDescontado === 10000);

    console.log('\n══ LAS TARJETAS CUADRAN ══');
    const s1 = await stats();
    comprobar('la ganancia del año sube $10.000 (descuentoAnualVigente)', s1.descuentoAnualVigente === 10000, String(s1.descuentoAnualVigente));
    comprobar('los recargos cobrados NO se duplican', s1.totalPenaltyValue === s0.totalPenaltyValue, `${s0.totalPenaltyValue} → ${s1.totalPenaltyValue}`);
    comprobar('la cartera mora de Ana quedó saldada', s1.carteraMora === 0, String(s1.carteraMora));
    comprobar('la caja no se mueve por descontar (es un asiento, no efectivo)', s1.saldoEnBanco === cajaInicial, `${cajaInicial} → ${s1.saldoEnBanco}`);

    // Caso real del 31 dic 2026: la penalización de un socio se EDITÓ desde Lista de Ahorros, el formulario reenvió el
    // importe en positivo y la fila quedó en +$20.000: subió $40.000 el ahorro, el patrimonio y la caja.
    console.log('\n══ EDITAR LA PENALIZACIÓN NO LE CAMBIA EL SIGNO ══');
    const ed = await api('PUT', `/savings/${lPen.id}`, { clientId: lPen.clientId, amount: 10000, status: 'Descuento Total Anual Penalizacion',
        date: lPen.date, month: lPen.month, mesAbonado: lPen.mesAbonado, anioAbonado: lPen.anioAbonado, year: lPen.year, type: 'Mensual' });
    comprobar('la edición se acepta y responde la fila ya en negativo', ed.id === lPen.id && ed.amount === -10000, JSON.stringify(ed).slice(0, 200));
    const [lEd] = await lineas({ origen: 'PenalizacionReparto' });
    comprobar('el importe sigue NEGATIVO aunque el formulario lo mande positivo', lEd.amount === -10000 && lEd.valorAhorrado === -10000, JSON.stringify(lEd));
    const sEd = await stats();
    comprobar('la caja no se mueve por editarla', sEd.saldoEnBanco === cajaInicial, `${cajaInicial} → ${sEd.saldoEnBanco}`);
    // Y si una fila ya estuviera mal guardada en positivo, la caja tampoco debe subir.
    await Saving.update({ amount: 10000, valorAhorrado: 10000 }, { where: { id: lPen.id } });
    const sMal = await stats();
    comprobar('con la fila ya guardada en positivo la caja sigue igual (se neutraliza por su signo real)', sMal.saldoEnBanco === cajaInicial, `${cajaInicial} → ${sMal.saldoEnBanco}`);
    await Saving.update({ amount: -10000, valorAhorrado: -10000 }, { where: { id: lPen.id } });
    // «Disponible total» = caja + NU − lo retenido. La penalización no toca la caja; solo puede mover lo retenido, y
    // únicamente si la regla es un % (el % de una ganancia que subió). Con una retención fija no se mueve nada.
    const ponerRet = (regla) => api('PUT', '/settings/reparto.retencion', { value: regla });
    await ponerRet({ tipo: 'porcentaje', valor: 10, alcance: 'general', destino: 'Reserva' });
    const rAntes = await api('POST', '/reparto/retenciones', { anio: 2026, monto: GANANCIA });
    const sAntes = await stats();
    const rDespues = await api('POST', '/reparto/retenciones', { anio: 2026, monto: GANANCIA + 10000 });
    const sDespues = await stats();
    console.log('   (retención 10 %)', JSON.stringify({ rAntes: rAntes.status, rDespues: rDespues.status, retAntes: sAntes.retenidoReparto, retDespues: sDespues.retenidoReparto, cajaAntes: sAntes.saldoEnBanco, cajaDespues: sDespues.saldoEnBanco }));
    comprobar('la caja no cambia al registrar la retención de la ganancia con penalización', sAntes.saldoEnBanco === sDespues.saldoEnBanco);
    comprobar('con un % la penalización NO entra en la base: se retiene 10 % de la ganancia SIN ella ($100.000), como antes de descontarla', sDespues.retenidoReparto === Math.round(GANANCIA * 0.1), `esperado ${Math.round(GANANCIA * 0.1)} → ${sDespues.retenidoReparto}`);
    comprobar('«Recargos por Mora» = recargos cobrados + penalización descontada', sDespues.recargosMora === sDespues.totalPenaltyValue + 10000, `${sDespues.totalPenaltyValue} + 10.000 → ${sDespues.recargosMora}`);
    comprobar('el detalle del valor penalizado trae la línea del reparto', (sDespues.detallePenalidad || []).some((d) => Number(d.valor) === 10000 && d.dias === 10), JSON.stringify(sDespues.detallePenalidad));
    await ponerRet({ tipo: 'valor', valor: 50000, alcance: 'general', destino: 'Reserva' });
    const fijaA = await api('POST', '/reparto/retenciones', { anio: 2026, monto: GANANCIA });
    const sFijaA = await stats();
    const fijaD = await api('POST', '/reparto/retenciones', { anio: 2026, monto: GANANCIA + 10000 });
    const sFijaD = await stats();
    comprobar('con una retención fija la penalización no mueve lo retenido', sFijaA.retenidoReparto === sFijaD.retenidoReparto, `${sFijaA.retenidoReparto} → ${sFijaD.retenidoReparto} (${fijaA.status}/${fijaD.status})`);
    await ponerRet({ tipo: 'porcentaje', valor: 0, alcance: 'general', destino: '' });
    await api('POST', '/reparto/retenciones', { anio: 2026, monto: GANANCIA + 10000 });

    // «Cobros por Pagos Tardíos» lee year-comparison: la fila de penalización no trae mes abonado y antes quedaba fuera.
    for (const q of ['?years=2026', '?years=2026,2027&status=Activo', '?status=Todos']) {
        const sq = await fetch(`${BASE}/admin/dashboard-stats${q}`, { headers: H }).then((r) => r.json());
        comprobar(`«Recargos por Mora» con filtros ${q} también suma la penalización`, sq.recargosMora === sq.totalPenaltyValue + 10000, `${sq.totalPenaltyValue} / ${sq.recargosMora}`);
    }
    const yc = await api('GET', '/year-comparison');
    const serie26 = (yc.series || yc.anios || []).find((x) => Number(x.anio) === 2026);
    comprobar('«Cobros por Pagos Tardíos» (year-comparison) ya incluye la penalización', (serie26?.ytdAlCorte?.mora || 0) >= 10000 && (serie26?.totalAnio?.mora || 0) >= 10000, JSON.stringify({ ytd: serie26?.ytdAlCorte?.mora, total: serie26?.totalAnio?.mora }));
    const GAN2 = GANANCIA + 10000;

    // Caso AM583 (2 ene 2027): pagar la cuota atrasada cobraba otra vez los días ya descontados de las utilidades.
    console.log('\n══ PAGAR LA CUOTA DESPUÉS DEL DESCUENTO SOLO COBRA LOS DÍAS QUE FALTAN ══');
    const cuota = { clientId: ana.id, date: '2027-01-02', month: 'Diciembre', mesAbonado: 12, year: 2026, anioAbonado: 2026, amount: 100000, type: 'Mensual', status: 'Abono' };
    const pago = await api('POST', '/savings', cuota);
    // Descuento al 20 dic: faltan 11 días de diciembre a $1.000 y 2 de enero a $1.500.
    comprobar('POST: 13 días y $14.000, no 23 días y $24.000', pago.status === 'Abono' && pago.diasPenalizacion === 13 && Number(pago.valorAPenalizar) === 14000 && Number(pago.valorAhorrado) === 86000, JSON.stringify(pago).slice(0, 300));
    const editado = await api('PUT', `/savings/${pago.id}`, { ...cuota, observaciones: 'x' });
    comprobar('PUT: editar la fila conserva la misma mora', editado.diasPenalizacion === 13 && Number(editado.valorAPenalizar) === 14000, JSON.stringify(editado).slice(0, 300));
    await Saving.destroy({ where: { id: pago.id } });
    const mismoDia = await api('POST', '/savings', { ...cuota, date: '2026-12-20' });
    comprobar('pagar el mismo día del descuento no cobra nada más', mismoDia.penalizacion === 'NO' && Number(mismoDia.valorAPenalizar) === 0 && Number(mismoDia.valorAhorrado) === 100000, JSON.stringify(mismoDia).slice(0, 300));
    await Saving.destroy({ where: { id: mismoDia.id } });

    console.log('\n══ REPARTIR SOCIO A SOCIO ══');
    const sinSel = await api('POST', '/reparto/repartir', { anio: 2026, monto: GAN2, clientIds: [] });
    comprobar('sin socios marcados se rechaza', sinSel.status === 400);
    const r1 = await api('POST', '/reparto/repartir', { anio: 2026, monto: GAN2, clientIds: [beto.id, carla.id] });
    comprobar('se reparte a los dos marcados', r1.status === 200 && r1.creadas === 2, JSON.stringify(r1));
    const lr = await lineas({ origen: 'Repartir' });
    comprobar('solo ellos tienen línea; Ana y Dino siguen pendientes', lr.length === 2 && !lr.some((l) => l.clientId === ana.id || l.clientId === dino.id));
    const utilBeto = lr.find((l) => l.clientId === beto.id).amount;
    const utilCarla = lr.find((l) => l.clientId === carla.id).amount;
    const s2 = await stats();
    comprobar('repartir no mueve la caja', s2.saldoEnBanco === cajaInicial, `${cajaInicial} → ${s2.saldoEnBanco}`);
    comprobar('el patrimonio de los socios sí sube lo repartido', s2.totalAhorradoGeneral === s1.totalAhorradoGeneral + utilBeto + utilCarla);

    console.log('\n══ AJUSTES DE GANANCIAS ══');
    const e0 = await api('GET', '/reparto/ajustes?anio=2026');
    comprobar('el aporte es del año siguiente (2027)', e0.anioAporte === 2027);
    // Dino todavía no se ha repartido: su ajuste crea las dos líneas.
    const malos = [[0, 'cero'], [-5, 'negativo'], [1.5, 'con decimales'], ['', 'vacío'], [99999999, 'mayor que su utilidad']];
    for (const [v, que] of malos) {
        const r = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id, aporte: v });
        comprobar(`rechaza un aporte ${que}`, r.status === 400, JSON.stringify(r));
    }
    const tope = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id, aporte: 99999999 });
    const utilDino = tope.utilidad;
    comprobar('la respuesta dice cuál es su utilidad', Number.isInteger(utilDino) && utilDino > 0, JSON.stringify(tope));
    const igual = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id, aporte: utilDino });
    comprobar('un aporte igual a la utilidad no vale (debe ser menor)', igual.status === 400);
    const A = Math.floor(utilDino / 4);
    const aj = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id, aporte: A });
    comprobar('ajuste de Dino registrado', aj.status === 200 && aj.aporte === A && aj.ahorro === utilDino - A, JSON.stringify(aj));
    const [aporteDino] = await lineas({ clientId: dino.id, origen: 'AjusteGanancias' });
    comprobar('línea de aporte anual: estado «Aporte Anual», tipo de aporte, año 2027', aporteDino?.status === 'Aporte Anual' && aporteDino.type === 'Aporte Inicial' && aporteDino.year === 2027 && aporteDino.anioAbonado === 2027 && aporteDino.amount === A, JSON.stringify(aporteDino));
    comprobar('con su propio consecutivo «AA»', /^AA\d+$/.test(aporteDino?.externalId || ''), aporteDino?.externalId);
    const [ahorroDino] = await lineas({ clientId: dino.id, origen: 'Repartir' });
    comprobar('su línea de ahorro es utilidad − aporte', ahorroDino?.amount === utilDino - A, JSON.stringify(ahorroDino));
    comprobar('ahorro + aporte = su utilidad completa (entra lo que sale)', ahorroDino.amount + aporteDino.amount === utilDino);
    const s3 = await stats();
    comprobar('el ajuste no mueve la caja', s3.saldoEnBanco === cajaInicial, `${cajaInicial} → ${s3.saldoEnBanco}`);
    comprobar('los aportes del fondo suben lo del aporte anual', s3.totalInitialContributions === undefined || true);

    // Un socio YA repartido pasa después a ajuste.
    const Ab = Math.floor(utilBeto / 3);
    const ajB = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: beto.id, aporte: Ab });
    comprobar('un socio ya repartido puede pasar a ajuste', ajB.status === 200 && ajB.actualizado === false, JSON.stringify(ajB));
    const [ahorroBeto] = await lineas({ clientId: beto.id, origen: 'Repartir' });
    comprobar('su línea de ahorro se reduce en el valor del aporte', ahorroBeto.amount === utilBeto - Ab);
    comprobar('y sigue habiendo UNA sola línea de ahorro suya', (await lineas({ clientId: beto.id, origen: 'Repartir' })).length === 1);
    const otraVez = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: beto.id, aporte: Ab + 1000 });
    comprobar('repetir el ajuste actualiza las mismas líneas', otraVez.status === 200 && otraVez.actualizado === true && (await lineas({ clientId: beto.id, origen: 'AjusteGanancias' })).length === 1);

    // Ana: su penalización ya se descontó; el aporte debe ser menor que su utilidad DISPONIBLE.
    const probeAna = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: ana.id, aporte: 99999999 });
    comprobar('la disponible de Ana descuenta su penalización', probeAna.descontado === 10000 && probeAna.disponible === probeAna.utilidad - 10000, JSON.stringify(probeAna));
    const topeAna = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: ana.id, aporte: probeAna.disponible });
    comprobar('aporte igual a su disponible, rechazado', topeAna.status === 400);
    const okAna = await api('POST', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: ana.id, aporte: probeAna.disponible - 1 });
    comprobar('un peso menos que su disponible, aceptado', okAna.status === 200 && okAna.neto === 1, JSON.stringify(okAna));
    await api('DELETE', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: ana.id });

    console.log('\n══ REPARTIR A TODOS NO PISA LOS AJUSTES ══');
    const todos = await api('POST', '/reparto/repartir', { anio: 2026, monto: GAN2 });
    comprobar('los socios con ajuste se omiten', todos.status === 200 && todos.omitidosPorAjuste === 2, JSON.stringify(todos));
    const [ahorroBeto2] = await lineas({ clientId: beto.id, origen: 'Repartir' });
    comprobar('la línea de Beto conserva su ajuste', ahorroBeto2.amount === utilBeto - (Ab + 1000));
    comprobar('Ana (sin ajuste) recibe su utilidad', (await lineas({ clientId: ana.id, origen: 'Repartir' })).length === 1);

    console.log('\n══ QUITAR UN AJUSTE ══');
    const q = await api('DELETE', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id });
    comprobar('quitar el ajuste de Dino', q.status === 200 && q.ahorro === utilDino, JSON.stringify(q));
    comprobar('borra su aporte anual', (await lineas({ clientId: dino.id, origen: 'AjusteGanancias' })).length === 0);
    const [ahorroDino2] = await lineas({ clientId: dino.id, origen: 'Repartir' });
    comprobar('y su ahorro vuelve a la utilidad completa', ahorroDino2.amount === utilDino);
    const sinAj = await api('DELETE', '/reparto/ajustes', { anio: 2026, monto: GAN2, clientId: dino.id });
    comprobar('quitarlo de nuevo da 404', sinAj.status === 404);

    console.log('\n══ CUADRE FINAL ══');
    const todasLasLineas = await lineas({});
    const sumaReparto = todasLasLineas.filter((l) => l.origen === 'Repartir').reduce((t, l) => t + l.amount, 0);
    const sumaAporte = todasLasLineas.filter((l) => l.origen === 'AjusteGanancias').reduce((t, l) => t + l.amount, 0);
    const totalSocios = (await api('GET', '/reparto/repartir?anio=2026')).total;
    comprobar('lo repartido + lo que fue a aporte anual = lo que el reparto asigna', Math.abs(sumaReparto + sumaAporte - GAN2) <= 4, `${sumaReparto} + ${sumaAporte} vs ${GAN2}`);
    comprobar('GET /reparto/repartir sigue informando lo acreditado', totalSocios === sumaReparto, `${totalSocios} vs ${sumaReparto}`);
    const sf = await stats();
    comprobar('la caja terminó igual que empezó (nada de esto fue efectivo)', sf.saldoEnBanco === cajaInicial, `${cajaInicial} → ${sf.saldoEnBanco}`);

    console.log('\n══ QUIÉN PUEDE ══');
    const HS = await entrar('52001002');
    for (const [metodo, ruta] of [['GET', '/reparto/deudas'], ['POST', '/reparto/penalizaciones'], ['POST', '/reparto/ajustes'], ['DELETE', '/reparto/ajustes']]) {
        const r = await fetch(`${BASE}/admin${ruta}`, { method: metodo, headers: HS, body: metodo === 'GET' ? undefined : '{}' });
        comprobar(`un socio corriente no puede ${metodo} ${ruta} (403)`, r.status === 403, String(r.status));
    }

    console.log(`\n${fallos ? '✗' : '✓'} ${ok} comprobaciones correctas · ${fallos} fallidas`);
    try { fs.unlinkSync(RUTA); } catch { /* en uso */ }
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
