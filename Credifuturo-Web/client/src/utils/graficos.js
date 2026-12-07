// Reglas de gráficos del fondo que no dependen de React (y por eso se prueban sin navegador).
//
//   · COLOR_CONCEPTO — un color por CONCEPTO, el mismo en todas las pantallas. Si el ahorro es verde en una
//     tarjeta y azul en otra, el ojo no aprende nada; con un color fijo, «verde» pasa a significar ahorro sin leer.
//   · ticksBonitos   — marcas del eje Y en números redondos ($0, $1M, $2M…), nunca $2,3M ni $750k.
//   · tendenciaMismoCorte — comparar un año a medias con el anterior COMPLETO mide el calendario, no al socio
//     (en agosto cualquiera parece haber caído 40 %). Se compara contra el mismo tramo del año anterior.

/** Color por concepto. Los tonos de Tailwind equivalentes están al lado, para tarjetas e iconos. */
export const COLOR_CONCEPTO = {
    ahorro: { hex: '#10b981', texto: 'text-emerald-600', fondo: 'bg-emerald-50' },     // lo que el socio ahorró
    aporte: { hex: '#f59e0b', texto: 'text-amber-600', fondo: 'bg-amber-50' },         // aporte inicial
    prestamo: { hex: '#2563eb', texto: 'text-blue-600', fondo: 'bg-blue-50' },         // lo que debe / lo prestado
    mora: { hex: '#dc2626', texto: 'text-red-600', fondo: 'bg-red-50' },               // retraso y recargos
    nu: { hex: '#8A05BE', texto: 'text-purple-700', fondo: 'bg-purple-50' },           // cuenta NU
    ganancia: { hex: '#d97706', texto: 'text-amber-700', fondo: 'bg-amber-50' },       // resultado del fondo
};

/**
 * Marcas «bonitas» para un eje que parte de cero: 1, 2, 2,5 o 5 por una potencia de diez.
 * Devuelve `{ ticks, tope }`; el tope siempre alcanza el máximo (o es 1 si no hay datos).
 */
export function ticksBonitos(max, cuantas = 4) {
    const m = Number.isFinite(max) && max > 0 ? max : 1;
    const crudo = m / Math.max(1, cuantas);
    const potencia = 10 ** Math.floor(Math.log10(crudo));
    const f = crudo / potencia;
    const paso = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * potencia;
    const n = Math.ceil(m / paso - 1e-9);
    const tope = n * paso;
    return { ticks: Array.from({ length: n + 1 }, (_, i) => +(i * paso).toFixed(6)), tope };
}

const mmdd = (iso) => String(iso).slice(5, 10);
const anioDe = (iso) => Number(String(iso).slice(0, 4));

/**
 * Lo ahorrado en el año en curso frente al MISMO TRAMO del año anterior (enero hasta el día de hoy en ambos).
 * `filas`: `{date: 'YYYY-MM-DD', amount}`; `hoyISO`: la fecha de hoy en Colombia (utils/fechas). Todo se lee como texto,
 * sin objetos Date: una fecha-día que pasa por una zona horaria se corre de día.
 * `pct` es null cuando el año anterior no tiene nada en ese tramo: no hay con qué comparar, y dividir entre cero
 * o entre casi nada produce porcentajes ilegibles.
 */
export function tendenciaMismoCorte(filas, hoyISO) {
    const anio = anioDe(hoyISO);
    const corte = mmdd(hoyISO);
    const sumar = (y) => (filas || []).reduce((t, r) => {
        if (!r?.date || anioDe(r.date) !== y || mmdd(r.date) > corte) return t;
        return t + (Number(r.amount) || 0);
    }, 0);
    const actual = sumar(anio);
    const previo = sumar(anio - 1);
    return {
        anioActual: anio, anioPrevio: anio - 1, corte, actual, previo,
        pct: previo > 0 ? ((actual - previo) / previo) * 100 : null,
    };
}

/** «1 de enero al 7 de diciembre», para decir en la pantalla qué tramo se comparó. */
export function textoCorte(hoyISO) {
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const [, m, d] = String(hoyISO).split('-').map(Number);
    return `1 de enero al ${d} de ${meses[m - 1]}`;
}

/** Variación porcentual; null (no 0, no infinito) cuando no hay base con qué comparar. */
export function variacionPct(actual, previo) {
    const p = Number(previo);
    if (!Number.isFinite(p) || p <= 0) return null;
    return ((Number(actual) - p) / p) * 100;
}

/** Semáforo de la cartera vencida sobre la cartera activa: <5 % normal, <10 % atención, desde ahí alerta. */
export function semaforoMora(pct) {
    if (!Number.isFinite(pct)) return 'sin-dato';
    return pct < 5 ? 'ok' : pct < 10 ? 'atencion' : 'alerta';
}

/** Colores corporativos de Credifuturo (tailwind.config.js → `brand`). Los gráficos nuevos los usan de marco: totales, títulos y metas. */
export const COLOR_MARCA = { primario: '#166534', profundo: '#052e16', lima: '#84cc16', dorado: '#fbbf24' };

/**
 * Cascada (waterfall): cada componente se apila sobre el acumulado anterior y la última barra es el total.
 * `pasos`: `[{clave, etiqueta, valor}]`. Devuelve `{barras, total}`; cada barra trae `base` (el hueco transparente
 * que la levanta), `valor` (su altura) y `acum`. Un componente negativo BAJA la cascada (`valor` positivo con la
 * base ya descontada, `negativo: true`); el acumulado nunca dibuja bajo cero, porque una barra que cruza el eje
 * no se lee. Valores no numéricos cuentan 0.
 */
export function cascada(pasos) {
    let acum = 0;
    const barras = (pasos || []).map((p) => {
        const v = Number(p.valor);
        const valor = Number.isFinite(v) ? v : 0;
        const antes = acum;
        acum += valor;
        const negativo = valor < 0;
        const base = Math.max(0, Math.min(antes, acum));
        return { clave: p.clave, etiqueta: p.etiqueta, base, valor: Math.abs(valor), delta: valor, acum, negativo, total: false };
    });
    const total = acum;
    barras.push({ clave: 'total', etiqueta: 'Ganancia total', base: 0, valor: Math.max(0, total), delta: total, acum: total, negativo: false, total: true });
    return { barras, total };
}

/**
 * Cómo se paga UN crédito, cuota por cuota: cada cuota es capital + intereses, y está pagada o pendiente.
 * `cuotas`: las filas de `/my/payments` de ese préstamo. Capital = valor de la cuota − sus intereses (la cuota
 * programada, no lo que se pagó: un abono extra reescribe saldos pero no cambia lo que dice la cuota). El interés
 * nunca pasa del valor de la cuota ni baja de cero. Pagada = `Pago` o prepagada (neteada en un retanqueo).
 * Devuelve `{barras, pagadas, total, capitalPendiente, interesPendiente}`.
 */
export function amortizacionDePrestamo(cuotas) {
    const MES = { enero: 'Ene', febrero: 'Feb', marzo: 'Mar', abril: 'Abr', mayo: 'May', junio: 'Jun', julio: 'Jul', agosto: 'Ago', septiembre: 'Sep', octubre: 'Oct', noviembre: 'Nov', diciembre: 'Dic' };
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
    const orden = [...(cuotas || [])].sort((a, b) => (num(a.itemQuantity) - num(b.itemQuantity)) || (num(a.id) - num(b.id)));
    let capitalPendiente = 0, interesPendiente = 0, pagadas = 0;
    const barras = orden.map((c, i) => {
        const valor = Math.max(0, num(c.valorCuotaVariable));
        const interes = Math.min(valor, Math.max(0, num(c.valorInteresesAmortizados)));
        const capital = valor - interes;
        const pagada = String(c.estado ?? '').trim().toLowerCase() === 'pago' || c.esPrepago === true || c.esPrepago === 1;
        if (pagada) pagadas++; else { capitalPendiente += capital; interesPendiente += interes; }
        const mes = MES[String(c.mesPago ?? '').trim().toLowerCase()];
        const anio = String(c.fechaPagoMax ?? '').slice(0, 4);
        return {
            n: num(c.itemQuantity) || i + 1,
            etiqueta: mes && /^\d{4}$/.test(anio) ? `${mes} ${anio.slice(2)}` : `C${num(c.itemQuantity) || i + 1}`,
            capital, interes, valor, pagada,
            capitalPagado: pagada ? capital : 0, capitalPendiente: pagada ? 0 : capital,
            interesPagado: pagada ? interes : 0, interesPendiente: pagada ? 0 : interes,
        };
    });
    return { barras, pagadas, total: barras.length, capitalPendiente: Math.round(capitalPendiente), interesPendiente: Math.round(interesPendiente) };
}

/**
 * Lo ahorrado, acumulado mes a mes, desde el primer movimiento hasta el mes de hoy (los meses sin movimiento repiten
 * el acumulado: una línea sin huecos). `filas`: `{date:'YYYY-MM-DD', amount}` — se agrupa por la FECHA en que el dinero
 * llegó, no por el período que abona (un socio que paga todo el año en enero ya tiene ese dinero en enero). Las
 * devoluciones (importes negativos) bajan la línea. Todo se lee como texto, sin objetos Date.
 * Devuelve `{serie:[{key,label,flujo,acum}], total}`; sin movimientos, serie vacía.
 */
export function acumuladoMensual(filas, hoyISO) {
    const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const porMes = new Map();
    for (const r of filas || []) {
        const m = /^(\d{4})-(\d{2})/.exec(String(r?.date ?? ''));
        const v = Number(r?.amount);
        if (!m || !Number.isFinite(v)) continue;
        const k = Number(m[1]) * 12 + (Number(m[2]) - 1);
        porMes.set(k, (porMes.get(k) || 0) + v);
    }
    if (!porMes.size) return { serie: [], total: 0 };
    const hoyK = Number(String(hoyISO).slice(0, 4)) * 12 + (Number(String(hoyISO).slice(5, 7)) - 1);
    const desde = Math.min(...porMes.keys());
    const hasta = Math.max(hoyK, ...porMes.keys());
    const serie = [];
    let acum = 0;
    for (let k = desde; k <= hasta; k++) {
        const flujo = porMes.get(k) || 0;
        acum += flujo;
        serie.push({ key: k, label: `${MES[k % 12]} ${String(Math.floor(k / 12)).slice(2)}`, flujo, acum });
    }
    return { serie, total: acum };
}
