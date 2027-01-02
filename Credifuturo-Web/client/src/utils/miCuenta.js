// Cifras de «Mi cuenta» (DetalleCuentaPage) sin React, para poder probarlas sin navegador
// (server/tests/miCuenta.test.js).
//
// Rediseño del 13 dic 2026, con los mismos conceptos de «Mis Créditos» (utils/misCreditos.js):
//   · Un solo lugar para cada cifra. Antes la banda verde, las tarjetas y los gráficos repetían lo mismo con otro
//     nombre: «Penalizaciones» (banda) y «Recargos por mora» (tarjeta) eran dos cifras distintas para la misma
//     pregunta; «Composición del Patrimonio» volvía a pintar ahorros y aportes de la banda; «Tendencia mensual» y
//     «Mi ahorro mes a mes» eran el mismo gráfico con dos fechas distintas; «Próxima cuota» ya vive en Mis Créditos.
//   · Todo sale de los movimientos que pasan los filtros. El saldo de cada movimiento se calcula SIEMPRE sobre el
//     historial completo: un filtro decide qué se ve, nunca cambia lo que el socio tiene.
//
// Las fechas son fechas-día ('YYYY-MM-DD'): año y mes se leen del texto, no de un Date, porque un Date que pasa por
// una zona horaria se corre de día (y un 1 de enero se vuelve 31 de diciembre).

import { esEstadoAporteAnual } from './datosAporte.js';
export const MESES_ABR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_NOMBRE = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Día del mes hasta el que se puede pagar el ahorro sin recargo (la mora corre desde el 11). */
export const DIA_LIMITE_AHORRO = 10;

// mesAbonado puede venir numérico (7) o como nombre ("Julio") según el origen del dato.
export const parseMes = (m) => {
    if (m == null) return null;
    const n = Number(m);
    if (!isNaN(n) && n >= 1 && n <= 12) return n;
    const t = String(m).trim().toLowerCase();
    const idx = MESES_NOMBRE.indexOf(t === 'setiembre' ? 'septiembre' : t);
    return idx >= 0 ? idx + 1 : null;
};

/** 'YYYY-MM-DD' o null. Acepta '2026-03-05T00:00:00.000Z' (se queda con el día escrito). */
export const isoDia = (f) => {
    if (!f) return null;
    const s = String(f).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

/** Date local a medianoche de una fecha-día (para mostrarla); null si no hay fecha. */
export const fechaLocal = (iso) => (iso ? new Date(`${iso}T00:00:00`) : null);

const normaliza = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Clasifica un movimiento POR SU ESTADO, con independencia del signo (el estado es el mismo dato con el que la
 * administración arma sus pantallas). `null` = ahorro corriente. El descuento se mira primero: es lo único que se
 * afirma con certeza (el socio PERDIÓ ese dinero por pagar tarde). Un negativo con un estado que no se reconoce es
 * una «salida» y conserva su estado tal cual: ponerle nombre sería inventar.
 */
export const clasificarMovimiento = (status, esNegativo) => {
    const t = normaliza(status);
    if (t.includes('descuento') || t.includes('penaliz')) return { tipo: 'descuento', concepto: 'Descuento anual por penalización' };
    if (t.includes('devolucion')) return { tipo: 'devolucion', concepto: 'Devolución de ahorros' };
    if (t.includes('distribucion')) return { tipo: 'distribucion', concepto: 'Distribución de intereses' };
    if (esNegativo) return { tipo: 'salida', concepto: String(status || '').trim() || 'Movimiento de salida' };
    return null;
};

/**
 * Extracto unificado (ahorros + aportes + lo que mueve el fondo) con saldo corrido sobre el historial completo.
 * Devuelve las filas de la más reciente a la más antigua.
 */
export function construirMovimientos(savings = [], aportes = []) {
    const rows = [];
    (savings || []).forEach((s) => {
        const bruto = Number(s.amount || 0);
        const acreditado = Number(s.valorAhorrado ?? s.amount ?? 0);
        // Se miran los DOS importes: hay filas históricas que dejaron `amount` en cero y guardaron el valor solo en
        // `valorAhorrado`.
        const clasif = clasificarMovimiento(s.status, bruto < 0 || acreditado < 0);
        const neto = clasif ? (bruto !== 0 ? bruto : acreditado) : acreditado;
        const mesNum = parseMes(s.mesAbonado);
        const anioAb = Number(s.anioAbonado) || null;
        const fecha = isoDia(s.date);
        // Solo el ahorro MENSUAL cuenta para la puntualidad y el mapa de meses; un abono de saldo a favor u otro tipo
        // no es «el ahorro del mes».
        const mensual = !clasif && (!s.type || s.type === 'Mensual');
        rows.push({
            id: `s-${s.id}`,
            fecha,
            tipo: clasif ? clasif.tipo : 'ahorro',
            concepto: clasif
                ? clasif.concepto
                : `Ahorro mensual${mesNum ? ` · abona ${MESES_ABR[mesNum - 1]} ${anioAb || ''}`.trimEnd() : ''}`,
            bruto,
            // Solo el ahorro corriente puede traer recargo (en cero para el resto, para no contarlo dos veces).
            recargo: clasif ? 0 : Math.max(0, bruto - neto),
            dias: Number(s.diasPenalizacion || 0),
            neto,
            mensual,
            mesAbonado: mesNum,
            anioAbonado: anioAb,
            externalId: s.externalId || '', estado: s.status || '',
            banco: s.banco || '', observaciones: s.observaciones || '',
            periodo: mesNum ? `${MESES_ABR[mesNum - 1]} ${anioAb || ''}`.trim() : '',
            savingId: s.id, soporte: s.soporte || null,
        });
    });
    (aportes || []).forEach((a) => {
        const v = Number(a.amount || 0);
        const clasif = clasificarMovimiento(a.status, v < 0);
        rows.push({
            id: `a-${a.id}`, fecha: isoDia(a.date), tipo: clasif ? clasif.tipo : 'aporte',
            concepto: clasif ? clasif.concepto : (esEstadoAporteAnual(a.status) ? `Aporte anual ${a.year || ''}`.trim() : 'Aporte inicial'), bruto: v, recargo: 0, dias: 0, neto: v,
            mensual: false, mesAbonado: null, anioAbonado: null,
            externalId: a.externalId || '', estado: a.status || '',
            banco: a.banco || '', observaciones: a.observaciones || '', periodo: '',
            savingId: a.id, soporte: a.soporte || null,
        });
    });
    // Orden estable: por fecha y, a igual fecha, por orden de llegada. Sin fecha, al principio (no se descartan).
    rows.forEach((r, i) => { r._orden = i; });
    rows.sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '') || x._orden - y._orden);
    let saldo = 0;
    rows.forEach((r) => { saldo += r.neto; r.saldo = saldo; delete r._orden; });
    return rows.reverse();
}

export const anioDe = (r) => (r.fecha ? r.fecha.slice(0, 4) : null);
export const mesDe = (r) => (r.fecha ? String(Number(r.fecha.slice(5, 7))) : null);

/** Opciones de los filtros de movimiento y puntualidad. */
export const TIPOS_MOVIMIENTO = [
    { value: 'ahorro', label: 'Ahorros' },
    { value: 'aporte', label: 'Aportes' },
    { value: 'distribucion', label: 'Distribución de intereses' },
    { value: 'devolucion', label: 'Devolución de ahorros' },
    { value: 'descuento', label: 'Descuentos y recargos' },
    { value: 'salida', label: 'Otras salidas' },
];
export const OPCIONES_PUNTUALIDAD = [
    { value: 'a_tiempo', label: 'Pagado a tiempo' },
    { value: 'con_recargo', label: 'Pagado con recargo' },
];
export const OPCIONES_SOPORTE = [
    { value: 'con', label: 'Con soporte' },
    { value: 'sin', label: 'Sin soporte' },
];

/**
 * «Descuentos y recargos» reúne lo que el socio vive como una sola pregunta (¿qué me costó pagar tarde?): el descuento
 * anual y los abonos a los que se les restó recargo.
 */
const coincideTipo = (r, tipos) => tipos.some((t) => (t === 'descuento' ? (r.tipo === 'descuento' || r.recargo > 0) : r.tipo === t));

/**
 * Filtra el extracto. Todos los filtros son de selección múltiple; `[]` = sin filtro.
 *   anios / meses: año y mes del movimiento (fecha de consignación). Mes en texto '1'..'12'.
 *   tipos: TIPOS_MOVIMIENTO.  puntualidad: solo ahorros pagados a tiempo / con recargo (deja fuera lo demás).
 *   soporte: con o sin comprobante.
 */
export function filtrarMovimientos(movimientos = [], f = {}) {
    const anios = f.anios || [];
    const meses = f.meses || [];
    const tipos = f.tipos || [];
    const puntualidad = f.puntualidad || [];
    const soporte = f.soporte || [];
    return movimientos.filter((r) => {
        if (anios.length && !anios.includes(anioDe(r))) return false;
        if (meses.length && !meses.includes(mesDe(r))) return false;
        if (tipos.length && !coincideTipo(r, tipos)) return false;
        if (puntualidad.length) {
            if (r.tipo !== 'ahorro') return false;
            const p = r.recargo > 0 ? 'con_recargo' : 'a_tiempo';
            if (!puntualidad.includes(p)) return false;
        }
        if (soporte.length && !soporte.includes(r.soporte ? 'con' : 'sin')) return false;
        return true;
    });
}

/**
 * Agrupa por año los movimientos de un tipo. Se suma CON SIGNO y la orientación se decide una sola vez sobre el
 * agregado: así una reversa resta (120.000 entregados y anulados al año siguiente dan 0, no 240.000) y la cifra se lee
 * en positivo tanto si el fondo los guarda en positivo como en negativo. Las filas sin fecha se agrupan aparte.
 */
export function agruparPorAnio(filas = []) {
    const porAnio = new Map();
    filas.forEach((r) => {
        const anio = r.fecha ? Number(r.fecha.slice(0, 4)) : null;
        const acum = porAnio.get(anio) || { anio, total: 0, veces: 0 };
        acum.total += r.neto;
        acum.veces += 1;
        porAnio.set(anio, acum);
    });
    const lista0 = [...porAnio.values()];
    const orientacion = lista0.reduce((s, x) => s + x.total, 0) < 0 ? -1 : 1;
    const lista = lista0.map((x) => ({ ...x, total: x.total * orientacion }))
        .sort((x, y) => (y.anio ?? -Infinity) - (x.anio ?? -Infinity));
    return { lista, total: lista.reduce((s, x) => s + x.total, 0) };
}

const suma = (filas, campo = 'neto') => filas.reduce((s, r) => s + (Number(r[campo]) || 0), 0);

/**
 * Las cifras de la página para los movimientos visibles.
 *   ahorros     neto acreditado del ahorro mensual (ya sin recargos)   consignado  lo que el socio pagó por su ahorro
 *   aportes     aportes iniciales                                      capitalPropio = ahorros + aportes
 *   distribuciones / devoluciones  en positivo (lo que el fondo le entregó)
 *   descuentos  { anual, recargos, total, ... } lo que le costó pagar tarde
 *   rendimiento intereses distribuidos por cada peso puesto (null sin capital)
 *   puntualidad { pct, aTiempo, total }  ultimoAporte  fecha-día del último abono de ahorro
 */
export function resumenCuenta(visibles = []) {
    const deTipo = (t) => visibles.filter((r) => r.tipo === t);
    const ahorrosF = deTipo('ahorro');
    const ahorros = suma(ahorrosF);
    const recargos = suma(ahorrosF, 'recargo');
    const aportes = suma(deTipo('aporte'));
    const distribuciones = agruparPorAnio(deTipo('distribucion'));
    const devoluciones = agruparPorAnio(deTipo('devolucion'));
    const anuales = deTipo('descuento');
    const descAnual = Math.abs(suma(anuales));
    const conRecargo = ahorrosF.filter((r) => r.recargo > 0);
    const capitalPropio = ahorros + aportes;
    const aTiempo = ahorrosF.length - conRecargo.length;
    const ultimoAporte = ahorrosF.reduce((max, r) => (r.fecha && (!max || r.fecha > max) ? r.fecha : max), null);
    return {
        ahorros,
        consignado: ahorros + recargos,
        aportes,
        capitalPropio,
        distribuciones,
        devoluciones,
        salidas: Math.abs(suma(deTipo('salida'))),
        descuentos: {
            anual: descAnual,
            recargos,
            total: descAnual + recargos,
            vecesAnual: anuales.length,
            vecesRecargo: conRecargo.length,
            dias: suma(conRecargo, 'dias'),
        },
        rendimiento: capitalPropio > 0 ? distribuciones.total / capitalPropio : null,
        puntualidad: {
            pct: ahorrosF.length ? aTiempo / ahorrosF.length : null,
            aTiempo,
            total: ahorrosF.length,
        },
        ultimoAporte,
        movimientoNeto: suma(visibles),
    };
}

/**
 * Saldo de la cuenta. Sin años marcados es el saldo de hoy; con años marcados, el saldo corrido al último movimiento
 * de esos años (la misma cifra de la columna «Saldo» del extracto). El tipo de movimiento no lo cambia: un saldo
 * incluye todos los tipos.
 */
export function saldoDelPeriodo(movimientos = [], anios = []) {
    const ultimo = movimientos.find((r) => !anios.length || anios.includes(anioDe(r))) || null;
    return { saldo: ultimo ? ultimo.saldo : 0, fecha: ultimo ? ultimo.fecha : null };
}

/**
 * Evolución del saldo al cierre de cada mes, sobre el historial completo, con los meses sin movimiento rellenos (el
 * saldo se arrastra: un hueco en el eje del tiempo dibujaría una caída que no existió). Con años marcados se devuelven
 * solo los meses de esos años, con el saldo real que tenían. Cada punto: `{clave:'2026-03', etiqueta:'Mar 26', saldo,
 * entradas, salidas, neto}`.
 */
export function evolucionSaldo(movimientos = [], anios = []) {
    const conFecha = movimientos.filter((r) => r.fecha).slice().reverse(); // cronológico
    if (!conFecha.length) return [];
    // Lo que no tiene fecha se suma de entrada (va primero en el saldo corrido).
    let saldo = movimientos.filter((r) => !r.fecha).reduce((s, r) => s + r.neto, 0);
    const porMes = new Map();
    conFecha.forEach((r) => {
        const k = r.fecha.slice(0, 7);
        const m = porMes.get(k) || { entradas: 0, salidas: 0 };
        if (r.neto >= 0) m.entradas += r.neto; else m.salidas += -r.neto;
        porMes.set(k, m);
    });
    const [y0, m0] = conFecha[0].fecha.slice(0, 7).split('-').map(Number);
    const [y1, m1] = conFecha[conFecha.length - 1].fecha.slice(0, 7).split('-').map(Number);
    const puntos = [];
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (y++, m = 1) : m++) {
        const clave = `${y}-${String(m).padStart(2, '0')}`;
        const mov = porMes.get(clave) || { entradas: 0, salidas: 0 };
        saldo += mov.entradas - mov.salidas;
        puntos.push({
            clave, anio: String(y), etiqueta: `${MESES_ABR[m - 1]} ${String(y).slice(2)}`,
            saldo, entradas: mov.entradas, salidas: mov.salidas, neto: mov.entradas - mov.salidas,
        });
    }
    return anios.length ? puntos.filter((p) => anios.includes(p.anio)) : puntos;
}

/**
 * Cascada «Cómo se formó tu saldo» con los movimientos visibles: lo que entró sube y lo que salió baja, y la última
 * barra es el resultado (el saldo de hoy si no hay filtros; el movimiento del período si los hay). Cada paso trae su
 * valor CON SIGNO, así que la suma de los pasos es exactamente la suma de la columna «Acreditado» del extracto.
 * Pasos en cero se omiten (salvo los ahorros, que son el punto de partida).
 */
export function pasosCascada(visibles = []) {
    const r = resumenCuenta(visibles);
    const conSigno = (t) => suma(visibles.filter((x) => x.tipo === t));
    const pasos = [
        { clave: 'ahorro', etiqueta: 'Ahorros consignados', valor: r.consignado },
        { clave: 'recargo', etiqueta: 'Recargos por mora', valor: -r.descuentos.recargos },
        { clave: 'aporte', etiqueta: 'Aportes iniciales', valor: r.aportes },
        { clave: 'distribucion', etiqueta: 'Intereses distribuidos', valor: conSigno('distribucion') },
        { clave: 'devolucion', etiqueta: 'Devoluciones', valor: conSigno('devolucion') },
        { clave: 'descuento', etiqueta: 'Descuento anual', valor: conSigno('descuento') },
        { clave: 'salida', etiqueta: 'Otras salidas', valor: conSigno('salida') },
    ];
    return pasos.filter((p) => p.clave === 'ahorro' || Math.round(p.valor) !== 0);
}

/**
 * Lo ahorrado (neto) en `anio` frente al año anterior. Para el año en curso se compara contra el MISMO TRAMO del año
 * anterior (1 de enero hasta hoy en ambos): contra el año anterior completo, en diciembre cualquiera «sube» y en marzo
 * cualquiera «cae». Para un año cerrado se comparan años completos. `pct` es null sin base con qué comparar.
 */
export function ahorroDelAnio(movimientos = [], anio, hoyISO) {
    const actualAnio = Number(String(hoyISO).slice(0, 4));
    const corte = String(hoyISO).slice(5, 10);
    const y = Number(anio) || actualAnio;
    const enCurso = y === actualAnio;
    const sumar = (yy) => movimientos.reduce((t, r) => {
        if (r.tipo !== 'ahorro' || !r.fecha || Number(r.fecha.slice(0, 4)) !== yy) return t;
        if (enCurso && r.fecha.slice(5, 10) > corte) return t;
        return t + r.neto;
    }, 0);
    const actual = sumar(y);
    const previo = sumar(y - 1);
    return { anio: y, previo, actual, enCurso, pct: previo > 0 ? ((actual - previo) / previo) * 100 : null };
}

/**
 * Mapa de puntualidad del ahorro mensual: por año y mes ABONADO (el período que cubre el pago), ¿cómo se pagó?
 *   a_tiempo     se pagó sin recargo           con_recargo  se pagó con recargo por mora
 *   pendiente    venció (pasó el día 10) y no hay abono      por_vencer  es el mes en curso y aún no vence
 *   futuro       aún no llega (si ya está pagado, cuenta como a_tiempo: es un pago adelantado)
 *   no_aplica    antes de que empezara a ahorrar (mes de ingreso y anteriores) o después de retirarse
 * `inicio`: 'YYYY-MM' del mes de ingreso (el primer ahorro mensual es el del mes siguiente). `retirado`: socio no
 * activo; entonces nada después de su último abono cuenta como pendiente.
 * Devuelve `[{anio, meses:[{mes, estado, recargo, dias, abonos}]}]` del más reciente al más antiguo.
 */
export function mapaPuntualidad(movimientos = [], { anios = [], hoyISO, inicio = null, retirado = false } = {}) {
    const hoy = String(hoyISO);
    const hoyAnio = Number(hoy.slice(0, 4));
    const hoyMes = Number(hoy.slice(5, 7));
    const hoyDia = Number(hoy.slice(8, 10));
    const abonos = new Map();
    movimientos.forEach((r) => {
        if (r.tipo !== 'ahorro' || !r.mensual) return;
        const y = r.anioAbonado || (r.fecha ? Number(r.fecha.slice(0, 4)) : null);
        const m = r.mesAbonado || (r.fecha ? Number(r.fecha.slice(5, 7)) : null);
        if (!y || !m) return;
        const k = `${y}-${m}`;
        const a = abonos.get(k) || { recargo: 0, dias: 0, abonos: 0, neto: 0 };
        a.recargo += r.recargo; a.dias += r.dias; a.abonos += 1; a.neto += r.neto;
        abonos.set(k, a);
    });
    const indice = (y, m) => y * 12 + (m - 1);
    const primeroAbonado = [...abonos.keys()].map((k) => k.split('-').map(Number)).reduce((min, [y, m]) => Math.min(min, indice(y, m)), Infinity);
    const ultimoAbonado = [...abonos.keys()].map((k) => k.split('-').map(Number)).reduce((max, [y, m]) => Math.max(max, indice(y, m)), -Infinity);
    // Primer mes que se le exige: el siguiente al de ingreso; sin fecha de ingreso, el primero que abonó.
    let desde = primeroAbonado;
    if (inicio && /^\d{4}-\d{2}/.test(inicio)) desde = indice(Number(inicio.slice(0, 4)), Number(inicio.slice(5, 7))) + 1;
    if (!Number.isFinite(desde)) return [];
    const aniosConDatos = new Set();
    for (let i = desde; i <= Math.max(indice(hoyAnio, hoyMes), ultimoAbonado); i += 1) aniosConDatos.add(Math.floor(i / 12));
    const lista = [...aniosConDatos].filter((y) => !anios.length || anios.includes(String(y))).sort((a, b) => b - a);
    return lista.map((y) => ({
        anio: y,
        meses: Array.from({ length: 12 }, (_, i) => {
            const m = i + 1;
            const a = abonos.get(`${y}-${m}`);
            const idx = indice(y, m);
            let estado;
            if (a) estado = a.recargo > 0 ? 'con_recargo' : 'a_tiempo';
            else if (idx < desde || (retirado && idx > ultimoAbonado)) estado = 'no_aplica';
            else if (y > hoyAnio || (y === hoyAnio && m > hoyMes)) estado = 'futuro';
            else if (y === hoyAnio && m === hoyMes && hoyDia <= DIA_LIMITE_AHORRO) estado = 'por_vencer';
            else estado = 'pendiente';
            return { mes: m, estado, recargo: a ? a.recargo : 0, dias: a ? a.dias : 0, abonos: a ? a.abonos : 0, neto: a ? a.neto : 0 };
        }),
    }));
}

/**
 * Estado del ahorro del socio HOY, sobre el año en curso: al día, mes por pagar (el actual, antes del día 10) o meses
 * vencidos sin abono. Solo el año en curso: los huecos de años viejos vienen del histórico en Excel y no se le
 * cobran al socio desde esta pantalla. También cuenta los meses pagados por adelantado.
 */
export function estadoAhorro(movimientos = [], { hoyISO, inicio = null, retirado = false } = {}) {
    const anio = Number(String(hoyISO).slice(0, 4));
    const mapa = mapaPuntualidad(movimientos, { anios: [String(anio), String(anio + 1)], hoyISO, inicio, retirado });
    const este = mapa.find((x) => x.anio === anio);
    const meses = este ? este.meses : [];
    const pendientes = meses.filter((m) => m.estado === 'pendiente').map((m) => m.mes);
    const porVencer = meses.find((m) => m.estado === 'por_vencer') || null;
    const mesActual = Number(String(hoyISO).slice(5, 7));
    const adelantados = mapa.reduce((n, x) => n + x.meses.filter((m) => (x.anio > anio || m.mes > mesActual) && x.anio >= anio && m.abonos > 0).length, 0);
    const estado = retirado ? 'retirado' : pendientes.length ? 'pendiente' : porVencer ? 'por_pagar' : 'al_dia';
    return { estado, pendientes, porVencer: porVencer ? porVencer.mes : null, adelantados, anio };
}

/**
 * Racha: meses abonados seguidos (en el mapa de puntualidad) contando hacia atrás desde el último mes que ya venció.
 * Un mes por vencer no rompe la racha (aún está a tiempo).
 */
export function rachaAhorro(mapa = []) {
    const meses = [...mapa].sort((a, b) => a.anio - b.anio).flatMap((x) => x.meses.map((m) => ({ ...m, anio: x.anio })));
    let i = meses.length - 1;
    while (i >= 0 && ['futuro', 'por_vencer', 'no_aplica'].includes(meses[i].estado) && meses[i].abonos === 0) i -= 1;
    let racha = 0;
    for (; i >= 0 && meses[i].abonos > 0; i -= 1) racha += 1;
    return racha;
}

/**
 * La fila de totales al final del «Extracto de movimientos» (pedido de Vladi, 30 dic 2026). Suma TODOS los movimientos
 * que pasan los filtros, no solo las filas que se ven antes de «Ver los restantes»: un total que cambia al desplegar la
 * lista no sirve. El bruto solo suma donde el socio consignó algo (ahorros y aportes), igual que la columna; el neto es
 * lo que suma al patrimonio. El saldo corrido NO se suma: es un acumulado, no un movimiento.
 */
export function totalesExtracto(visibles = []) {
    let bruto = 0; let penalizaciones = 0; let neto = 0;
    for (const r of visibles) {
        if (r.tipo === 'ahorro' || r.tipo === 'aporte') bruto += Number(r.bruto) || 0;
        penalizaciones += Number(r.recargo) || 0;
        neto += Number(r.neto) || 0;
    }
    return { registros: visibles.length, bruto, penalizaciones, neto };
}
