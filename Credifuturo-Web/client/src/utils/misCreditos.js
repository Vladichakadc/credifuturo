// Cifras de «Mis Créditos» (la vista del socio de sus préstamos y cuotas), sin React, para probarlas sin navegador
// (`server/tests/misCreditos.test.js`).
//
// Por qué existe (rediseño del 13 dic 2026): la página calculaba las cifras en línea y dos salían mal.
//   · «Saldo Pendiente» leía `loan.saldoPendiente`, un campo que el préstamo NO tiene; caía siempre a
//     `valorPrestado`, así que mostraba todo lo prestado como si no se hubiera pagado nada.
//   · Por la misma razón la columna «% Avance» de la tabla salía en 100 % para cualquier crédito vigente
//     (capital − 0) y «Saldo Insoluto» en $0.
// Aquí el saldo sale de las CUOTAS, con la misma regla que `server/services/deuda.js` (la «Deuda vigente» de
// Mi Panel y de la ficha del admin): capital = `saldoInicial` de la primera cuota sin pagar; intereses = los de
// las cuotas sin pagar; lo ya abonado a una cuota pendiente se resta. Así el socio lee la misma deuda en
// todas las pantallas.
//
// Las fechas se comparan como TEXTO 'YYYY-MM-DD' (la ruta /my/payments ya devuelve `fechaPagoMax` corregida
// de día/mes invertidos): un `Date` de un día pasado por una zona horaria se corre un día.

export const ESTADOS_VIVOS = ['vigente', 'activo', 'desembolsado'];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const txt = (v) => String(v ?? '').trim();
const bajo = (v) => txt(v).toLowerCase();

export const idDe = (x) => txt(x?.idVm);
export const esPrestamoVivo = (loan) => ESTADOS_VIVOS.includes(bajo(loan?.estado));
export const esPagada = (c) => bajo(c?.estado) === 'pago' || c?.esPrepago === true || c?.esPrepago === 1;

/** 'YYYY-MM-DD' de una cuota (su fecha máxima de pago), o '' si no se puede leer. */
export const fechaCuota = (c) => {
    const s = txt(c?.fechaPagoMax || c?.fechaPago).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
};

/** Estado de una cuota para el socio: 'pagada', 'vencida' (sin pagar y con fecha ya pasada, o marcada Mora) o 'por_pagar'. */
export function estadoCuota(c, hoyISO) {
    if (esPagada(c)) return 'pagada';
    if (bajo(c?.estado) === 'mora') return 'vencida';
    const f = fechaCuota(c);
    return f && hoyISO && f < hoyISO ? 'vencida' : 'por_pagar';
}

export const ETIQUETA_ESTADO_CUOTA = { pagada: 'Pagada', por_pagar: 'Por pagar', vencida: 'Vencida' };

/** Partes de una cuota: capital e interés programados (interés acotado entre 0 y el valor) y lo ya pagado de ella. */
const partesCuota = (c) => {
    const valor = Math.max(0, num(c.valorCuotaVariable));
    const interes = Math.min(valor, Math.max(0, num(c.valorInteresesAmortizados)));
    return { valor, interes, capital: valor - interes, pagado: Math.max(0, num(c.valorCuotaPago)) };
};

/** Lo que falta de una cuota sin pagar, descontando lo ya abonado a ella (primero a intereses, luego a capital). */
const faltaDeCuota = (c) => {
    const { valor, interes, pagado } = partesCuota(c);
    const falta = Math.max(0, valor - pagado);
    const interesFalta = Math.max(0, interes - pagado);
    return { falta, interes: Math.min(falta, interesFalta), capital: falta - Math.min(falta, interesFalta) };
};

const ordenar = (cuotas) => [...cuotas].sort((a, b) => (num(a.itemQuantity) - num(b.itemQuantity)) || (num(a.id) - num(b.id)));

/**
 * Resumen de UN préstamo con sus cuotas. Devuelve capital prestado/pagado/pendiente, intereses pagados/por pagar,
 * deuda (capital + intereses − abonado), cuotas pagadas/total, avance del capital (0..1), próxima cuota, lo vencido
 * y la fecha de la última cuota. Un préstamo vivo sin cuotas cargadas cuenta por lo prestado y se marca `estimado`
 * (como en deuda.js); uno cancelado no debe nada.
 */
export function resumenPrestamo(loan, cuotas = [], hoyISO = '') {
    const vivo = esPrestamoVivo(loan);
    const prestado = Math.max(0, num(loan?.valorPrestado || loan?.monto));
    const orden = ordenar(cuotas);
    const sinPagar = orden.filter((c) => !esPagada(c));
    const pagadas = orden.length - sinPagar.length;

    let capitalPendiente;
    let estimado = false;
    if (!vivo) capitalPendiente = 0;
    else if (!orden.length) { capitalPendiente = prestado; estimado = true; }
    else {
        const primera = sinPagar[0];
        const s = primera ? num(primera.saldoInicial) : 0;
        capitalPendiente = s > 0 ? s : 0;
    }
    // Igual que deuda.js: intereses de las cuotas sin pagar, sin acotarlos al valor de la cuota.
    const interesesPorPagar = vivo ? sinPagar.reduce((t, c) => t + Math.max(0, num(c.valorInteresesAmortizados)), 0) : 0;
    const abonado = vivo ? sinPagar.reduce((t, c) => t + partesCuota(c).pagado, 0) : 0;
    const interesesPagados = orden.filter(esPagada).reduce((t, c) => t + partesCuota(c).interes, 0);
    const capitalPagado = Math.max(0, prestado - capitalPendiente);
    const deuda = vivo ? Math.max(0, capitalPendiente + interesesPorPagar - abonado) : 0;

    const conFecha = sinPagar.map((c) => ({ c, f: fechaCuota(c) })).filter((x) => x.f).sort((a, b) => (a.f < b.f ? -1 : a.f > b.f ? 1 : 0));
    const proxima = vivo && conFecha.length ? conFecha[0] : null;
    const vencidas = vivo ? sinPagar.filter((c) => estadoCuota(c, hoyISO) === 'vencida') : [];
    const fechas = orden.map(fechaCuota).filter(Boolean).sort();

    return {
        idVm: idDe(loan), estado: txt(loan?.estado) || 'Sin estado', vivo, estimado,
        fechaPrestamo: txt(loan?.fechaPrestamo).slice(0, 10),
        tasaMensual: num(loan?.interesMensual),
        prestado, capitalPagado, capitalPendiente, interesesPagados, interesesPorPagar, abonado, deuda,
        cuotasPagadas: pagadas, cuotasTotal: orden.length || (parseInt(loan?.cuotas, 10) || 0),
        avance: !vivo ? (prestado > 0 ? 1 : 0) : (prestado > 0 ? Math.min(1, capitalPagado / prestado) : 0),
        proxima: proxima ? { fecha: proxima.f, valor: faltaDeCuota(proxima.c).falta, n: num(proxima.c.itemQuantity) || null, idVm: idDe(loan) } : null,
        vencido: { n: vencidas.length, monto: vencidas.reduce((t, c) => t + faltaDeCuota(c).falta, 0) },
        fechaFin: fechas.length ? fechas[fechas.length - 1] : '',
        banco: txt(loan?.banco), observaciones: txt(loan?.observaciones),
    };
}

/** Agrupa cuotas por préstamo (idVm recortado). */
export function cuotasPorPrestamo(payments = []) {
    const mapa = new Map();
    for (const p of payments) {
        const id = idDe(p);
        if (!id) continue;
        if (!mapa.has(id)) mapa.set(id, []);
        mapa.get(id).push(p);
    }
    return mapa;
}

/** Días entre dos fechas 'YYYY-MM-DD' (b − a), contados como días de calendario. */
export function diasEntre(a, b) {
    if (!a || !b) return null;
    const ua = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    const ub = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    return Math.round((ub - ua) / 86400000);
}

/**
 * Resumen de todos los préstamos (ya filtrados) del socio: una fila por préstamo y los totales del módulo.
 * La deuda, la próxima cuota y lo vencido solo cuentan préstamos vivos; lo desembolsado y los intereses pagados,
 * todos. `estadoPagos`: 'sin_deuda' | 'al_dia' | 'vencido'.
 */
export function resumenCreditos(loans = [], payments = [], hoyISO = '') {
    const porId = cuotasPorPrestamo(payments);
    const filas = loans.map((l) => resumenPrestamo(l, porId.get(idDe(l)) || [], hoyISO))
        .sort((a, b) => (Number(b.vivo) - Number(a.vivo)) || b.fechaPrestamo.localeCompare(a.fechaPrestamo) || b.idVm.localeCompare(a.idVm, undefined, { numeric: true }));
    const vivos = filas.filter((f) => f.vivo);
    const suma = (lista, k) => lista.reduce((t, f) => t + f[k], 0);
    const proximas = vivos.map((f) => f.proxima).filter(Boolean).sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    const proxima = proximas[0] ? { ...proximas[0], dias: diasEntre(hoyISO, proximas[0].fecha) } : null;
    const vencido = { n: suma(vivos.map((f) => f.vencido), 'n'), monto: suma(vivos.map((f) => f.vencido), 'monto') };
    const prestadoVivo = suma(vivos, 'prestado');
    const capitalPagadoVivo = suma(vivos, 'capitalPagado');
    const deuda = { capital: suma(vivos, 'capitalPendiente'), intereses: suma(vivos, 'interesesPorPagar'), abonado: suma(vivos, 'abonado'), total: suma(vivos, 'deuda') };
    return {
        filas,
        prestamos: filas.length,
        vivos: vivos.length,
        totalDesembolsado: suma(filas, 'prestado'),
        deuda,
        proxima,
        vencido,
        estadoPagos: !vivos.length || deuda.total <= 0 ? 'sin_deuda' : vencido.n > 0 ? 'vencido' : 'al_dia',
        avance: prestadoVivo > 0 ? Math.min(1, capitalPagadoVivo / prestadoVivo) : null,
        capitalPagadoVivo, prestadoVivo,
        interesesPagados: suma(filas, 'interesesPagados'),
        interesesPorPagar: deuda.intereses,
        cuotasPagadas: suma(filas, 'cuotasPagadas'),
        cuotasTotal: suma(filas, 'cuotasTotal'),
        estimado: vivos.some((f) => f.estimado),
    };
}

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Calendario de lo que falta por pagar: una barra «Vencido» (lo que ya debió pagarse; aparte, para no inflar el primer
 * mes ni esconder el atraso), una por cada uno de los próximos `meses` meses (desde el mes de hoy) con capital e
 * intereses, y «Más adelante» para lo que cae después. Solo cuotas sin pagar de préstamos vivos (`vivos`: Set de idVm,
 * o null para no filtrar). Una cuota sin fecha legible se cuenta en `sinFecha` y nunca se pierde. Todo reconcilia:
 * vencido + meses + másAdelante + sinFecha = total por pagar de esas cuotas.
 */
export function calendarioPagos(payments = [], hoyISO, { meses = 12, vivos = null } = {}) {
    const a0 = +hoyISO.slice(0, 4), m0 = +hoyISO.slice(5, 7) - 1;
    const claveMes = (k) => `${a0 + Math.floor((m0 + k) / 12)}-${String(((m0 + k) % 12) + 1).padStart(2, '0')}`;
    const barras = Array.from({ length: meses }, (_, k) => {
        const clave = claveMes(k);
        return { clave, etiqueta: `${MES_CORTO[+clave.slice(5, 7) - 1]} ${clave.slice(2, 4)}`, capital: 0, interes: 0, cuotas: 0, tipo: 'mes' };
    });
    const vencido = { clave: 'vencido', etiqueta: 'Vencido', capital: 0, interes: 0, cuotas: 0, tipo: 'vencido' };
    const despues = { clave: 'despues', etiqueta: 'Más adelante', capital: 0, interes: 0, cuotas: 0, tipo: 'despues' };
    let sinFecha = 0;
    const ultimo = barras.length ? barras[barras.length - 1].clave : '';
    for (const c of payments) {
        if (esPagada(c)) continue;
        if (vivos && !vivos.has(idDe(c))) continue;
        const { falta, capital, interes } = faltaDeCuota(c);
        if (!(falta > 0)) continue;
        const estado = estadoCuota(c, hoyISO);
        const f = fechaCuota(c);
        let destino;
        if (estado === 'vencida') destino = vencido;
        else if (!f) { sinFecha += falta; continue; }
        else if (f.slice(0, 7) > ultimo) destino = despues;
        else destino = barras.find((b) => b.clave === f.slice(0, 7)) || barras[0];
        destino.capital += capital; destino.interes += interes; destino.cuotas++;
    }
    const total = (b) => b.capital + b.interes;
    const suma = [vencido, ...barras, despues].reduce((t, b) => t + total(b), 0) + sinFecha;
    return { vencido, barras, despues, sinFecha, total: suma };
}

/**
 * Filtros del módulo (todos de selección múltiple; arreglo vacío = sin filtro; varios valores = la unión).
 *   · De préstamo: `prestamos` (idVm), `estados` (estado del préstamo), `anios` (año de desembolso). Deciden qué
 *     préstamos entran, y las cuotas los siguen: una cuota pasa si su préstamo pasó.
 *   · De cuota: `estadosCuota` (pagada / por_pagar / vencida) y `aniosCuota` (año de su fecha de pago). Solo
 *     recortan la lista de cuotas y lo que se cuenta sobre ella; no cambian qué préstamos hay ni lo que se debe hoy.
 * Devuelve `{ loans, payments, cuotas }`: préstamos filtrados, TODAS sus cuotas (para deuda y avance) y las cuotas
 * que además pasan los filtros de cuota (tabla, calendario y exportación).
 */
export function filtrarCreditos(loans = [], payments = [], filtros = {}, hoyISO = '') {
    const { prestamos = [], estados = [], anios = [], estadosCuota = [], aniosCuota = [] } = filtros;
    const hayDePrestamo = prestamos.length || estados.length || anios.length;
    const enLista = (lista, v) => lista.some((x) => bajo(x) === bajo(v));
    const loansF = loans.filter((l) => (
        (!prestamos.length || enLista(prestamos, idDe(l)))
        && (!estados.length || enLista(estados, txt(l.estado) || 'Sin estado'))
        && (!anios.length || enLista(anios, txt(l.fechaPrestamo).slice(0, 4)))
    ));
    const ids = new Set(loansF.map(idDe).filter(Boolean));
    const paymentsF = hayDePrestamo ? payments.filter((p) => ids.has(idDe(p))) : payments;
    const cuotas = paymentsF.filter((p) => (
        (!estadosCuota.length || estadosCuota.includes(estadoCuota(p, hoyISO)))
        && (!aniosCuota.length || enLista(aniosCuota, fechaCuota(p).slice(0, 4)))
    ));
    return { loans: loansF, payments: paymentsF, cuotas };
}

/** Tasa efectiva anual equivalente a una tasa mensual (fracción: 0.014 → 0.1816). */
/**
 * Cuotas de UN préstamo elegido con «Ver cuotas». Solo recorta la tabla de cuotas: las tarjetas de préstamos,
 * las cifras de arriba y las gráficas no cambian. Si el préstamo elegido ya no está entre `loansVisibles`
 * (otro filtro lo sacó), no se recorta nada y se devuelve `elegido: ''`.
 */
export function cuotasDelElegido(cuotas = [], idVm = '', loansVisibles = []) {
    const id = txt(idVm);
    const visible = id && loansVisibles.some((l) => idDe(l) === id);
    if (!visible) return { elegido: '', cuotas };
    return { elegido: id, cuotas: cuotas.filter((c) => idDe(c) === id) };
}

export const tasaEfectivaAnual = (mensual) => (Number(mensual) > 0 ? Math.pow(1 + Number(mensual), 12) - 1 : 0);
