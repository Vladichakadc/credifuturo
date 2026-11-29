/**
 * Analítica de la lista de pagos — una sola definición para tarjetas y gráficos.
 *
 * Antes la mora se calculaba en línea dentro de `stats`, en la página. Un gráfico
 * que la calculara por su cuenta habría acabado diciendo una cosa mientras la
 * tarjeta de al lado dice otra, que es exactamente el defecto que ya hubo que
 * corregir en el Panel de Inteligencia Financiera. Aquí vive la regla; la página
 * y los gráficos la llaman, y `server/tests/pagosAnalitica.test.js` comprueba que
 * da exactamente las cifras de la cuenta original.
 *
 * Sin React y sin acceso a datos: recibe filas y devuelve números. La fecha se
 * interpreta con la función que se le pasa (`parseFecha`) porque las cuotas
 * importadas guardan `fechaPagoMax` como YYYY-DD-MM y solo `mesPago` desambigua;
 * esa corrección ya vive en la página y no se duplica aquí.
 */

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
    'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Las cuatro situaciones en que puede estar una cuota. Son disjuntas: cada fila
 * cae en exactamente una, de modo que sus partes suman el total.
 *
 *   pagada — estado «Pago».
 *   alDia  — «Pendiente» que todavía no venció (o que ya tiene un pago/abono
 *            registrado para ese mismo socio, préstamo y mes).
 *   mora   — «Pendiente», vencida y sin ningún pago registrado: la definición de
 *            "mora EP" que usa también el servidor para negar desembolsos.
 *   otra   — cualquier otro estado (cancelada, etc.).
 */
export const SITUACIONES = ['pagada', 'alDia', 'mora', 'otra'];

const norm = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/** Clave socio|préstamo|mes con la que se detecta que una cuota ya tiene pago. */
export const claveCuota = (p) => `${p.clientId}|${norm(p.idVm)}|${norm(p.mesPago)}`;

/** Claves de las cuotas que ya tienen un pago o abono registrado (sobre TODAS las filas). */
export function clavesConPago(payments) {
    return new Set(
        payments
            .filter((p) => ['pago', 'abono'].includes(norm(p.estado)))
            .map(claveCuota)
    );
}

/** Situación de una cuota. `hoy` es medianoche local; `conPago` sale de clavesConPago. */
export function situacionDeCuota(p, { hoy, conPago, parseFecha }) {
    const estado = norm(p.estado);
    if (estado === 'pago') return 'pagada';
    if (estado !== 'pendiente') return 'otra';
    if (conPago.has(claveCuota(p))) return 'alDia';
    const vence = parseFecha(p.fechaPagoMax, p.mesPago);
    return vence && vence < hoy ? 'mora' : 'alDia';
}

/** Lo que vale la cuota para la cifra: lo pagado si está pagada, lo que se debe en otro caso. */
export const valorDeCuota = (p, situacion) =>
    situacion === 'pagada' ? num(p.valorCuotaPago) : num(p.valorCuotaVariable);

const vacio = () => ({ n: 0, valor: 0 });

/** Totales (cuántas y cuánto) por situación, más el total general. */
export function totalesPorSituacion(rows, ctx) {
    const t = { pagada: vacio(), alDia: vacio(), mora: vacio(), otra: vacio(), total: vacio() };
    for (const p of rows) {
        const s = situacionDeCuota(p, ctx);
        const v = valorDeCuota(p, s);
        t[s].n++; t[s].valor += v;
        t.total.n++; t.total.valor += v;
    }
    return t;
}

/** Índice 0..11 del mes de la cuota: manda `mesPago`; si no se entiende, el de la fecha. */
function indiceDeMes(p, parseFecha) {
    const i = MESES.findIndex((m) => norm(m) === norm(p.mesPago));
    if (i >= 0) return i;
    const f = parseFecha(p.fechaPagoMax, p.mesPago);
    return f && !Number.isNaN(f.getTime()) ? f.getMonth() : -1;
}

/**
 * Serie por mes calendario (año + mes), en orden cronológico.
 *
 * Se agrupa por año Y mes, no solo por mes: con el filtro de años por defecto
 * (el actual y el siguiente) los dos eneros son meses distintos, y sumarlos en una
 * barra mezclaría cuotas de dos ejercicios. Lo que no se pueda ubicar no se
 * esconde: se devuelve contado en `sinUbicar`, porque una barra que falta por una
 * fecha dañada se confunde con un mes sin cuotas.
 */
export function serieMensual(rows, ctx) {
    const porClave = new Map();
    let sinUbicar = 0;

    for (const p of rows) {
        const mes = indiceDeMes(p, ctx.parseFecha);
        const f = ctx.parseFecha(p.fechaPagoMax, p.mesPago);
        const anio = f && !Number.isNaN(f.getTime()) ? f.getFullYear() : NaN;
        if (mes < 0 || !Number.isFinite(anio)) { sinUbicar++; continue; }

        const clave = `${anio}-${String(mes + 1).padStart(2, '0')}`;
        if (!porClave.has(clave)) {
            porClave.set(clave, {
                clave, anio, mes: MESES[mes], mesIndice: mes,
                etiqueta: `${MESES_CORTOS[mes]} ${String(anio).slice(2)}`,
                pagada: vacio(), alDia: vacio(), mora: vacio(), otra: vacio(),
            });
        }
        const s = situacionDeCuota(p, ctx);
        const fila = porClave.get(clave);
        fila[s].n++; fila[s].valor += valorDeCuota(p, s);
    }

    const meses = [...porClave.values()].sort((a, b) => a.clave.localeCompare(b.clave));
    return { meses, sinUbicar };
}

/** Días de mora de una cuota vencida (0 si no ha vencido). */
export function diasDeMora(vence, hoy) {
    if (!vence) return 0;
    return Math.max(0, Math.round((hoy.getTime() - vence.getTime()) / 86400000));
}

/** Días que faltan para el vencimiento (0 si ya venció o es hoy). */
export function diasParaVencer(vence, hoy) {
    if (!vence) return 0;
    return Math.max(0, Math.round((vence.getTime() - hoy.getTime()) / 86400000));
}
