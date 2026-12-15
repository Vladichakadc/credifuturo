/**
 * Cuotas de un préstamo, listas para el detalle del Historial de Aprobación de préstamos (15 dic 2026).
 *
 * El servidor (GET /admin/loan-requests/:id/cuotas) responde de dos formas:
 *   · `fuente: 'real'`       → `cuotas`: filas de LoanPayment (las que el socio paga de verdad).
 *   · `fuente: 'proyectado'` → `cronograma.filas`: [{n, saldoInicial, capital, interes, cuota, saldoFinal}].
 * `filasDeCuotas` lleva las dos a una sola forma y `resumenDeCuotas` saca las cifras de las tarjetas. Funciones puras,
 * sin objetos Date: las fechas se comparan como texto ISO (YYYY-MM-DD), con el «hoy» de Bogotá que se les pase.
 */

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const MES_CORTO = { enero: 'Ene', febrero: 'Feb', marzo: 'Mar', abril: 'Abr', mayo: 'May', junio: 'Jun', julio: 'Jul', agosto: 'Ago', septiembre: 'Sep', octubre: 'Oct', noviembre: 'Nov', diciembre: 'Dic' };
const MES_POR_NUMERO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Estado normalizado de una cuota real: 'Pago' | 'Mora' | 'Abono' | 'Pendiente'. Un prepago cuenta como pagado. */
export function estadoDeCuota(c) {
    if (c?.esPrepago === true || c?.esPrepago === 1) return 'Pago';
    const e = String(c?.estado ?? '').trim().toLowerCase();
    if (e === 'pago' || e === 'pagado' || e === 'pagada') return 'Pago';
    if (e === 'mora') return 'Mora';
    if (e === 'abono') return 'Abono';
    return 'Pendiente';
}

/**
 * Una fila por cuota: {n, etiqueta, fechaLimite, valor, capital, interes, pagado, saldoFinal, estado, pagada, vencida}.
 * `vencida`: no está pagada y su fecha límite ya pasó (o está en mora). Las proyectadas nunca están vencidas.
 */
export function filasDeCuotas(respuesta, hoy = '') {
    if (!respuesta) return [];
    if (respuesta.fuente === 'real') {
        return (respuesta.cuotas || []).map((c, i) => {
            const valor = Math.max(0, num(c.valorCuotaVariable));
            const interes = Math.min(valor, Math.max(0, num(c.valorInteresesAmortizados)));
            const estado = estadoDeCuota(c);
            const pagada = estado === 'Pago';
            const fechaLimite = String(c.fechaPagoMax ?? '').slice(0, 10);
            const mes = MES_CORTO[String(c.mesPago ?? '').trim().toLowerCase()]
                || (/^\d{4}-\d{2}/.test(fechaLimite) ? MES_POR_NUMERO[Number(fechaLimite.slice(5, 7)) - 1] : null);
            const n = parseInt(c.itemQuantity, 10) || i + 1;
            return {
                n,
                etiqueta: mes && /^\d{4}/.test(fechaLimite) ? `${mes} ${fechaLimite.slice(2, 4)}` : `C${n}`,
                fechaLimite: fechaLimite || null,
                valor, capital: valor - interes, interes,
                pagado: Math.max(0, num(c.valorCuotaPago)),
                saldoFinal: num(c.saldoFinal),
                estado, pagada,
                vencida: !pagada && (estado === 'Mora' || (!!hoy && !!fechaLimite && fechaLimite < hoy)),
            };
        });
    }
    return (respuesta.cronograma?.filas || []).map((f) => ({
        n: f.n, etiqueta: `C${f.n}`, fechaLimite: null,
        valor: num(f.cuota), capital: num(f.capital), interes: num(f.interes),
        pagado: 0, saldoFinal: num(f.saldoFinal),
        estado: 'Proyectada', pagada: false, vencida: false,
    }));
}

/** Cifras de las tarjetas del detalle. `proxima`: la primera cuota sin pagar (o null si no queda ninguna). */
export function resumenDeCuotas(filas) {
    const r = {
        total: 0, pagadas: 0, enMora: 0, vencidas: 0, abonos: 0,
        valorTotal: 0, pagado: 0, capitalPendiente: 0, interesPendiente: 0, interesTotal: 0, proxima: null,
    };
    for (const f of filas || []) {
        r.total++;
        r.valorTotal += f.valor;
        r.interesTotal += f.interes;
        r.pagado += f.pagado;
        if (f.estado === 'Mora') r.enMora++;
        if (f.estado === 'Abono') r.abonos++;
        if (f.vencida) r.vencidas++;
        if (f.pagada) { r.pagadas++; continue; }
        r.capitalPendiente += f.capital;
        r.interesPendiente += f.interes;
        if (!r.proxima) r.proxima = f;
    }
    for (const k of ['valorTotal', 'pagado', 'capitalPendiente', 'interesPendiente', 'interesTotal']) r[k] = Math.round(r[k]);
    r.avance = r.total ? r.pagadas / r.total : 0;
    return r;
}
