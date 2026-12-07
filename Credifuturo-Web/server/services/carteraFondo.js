/**
 * Dos lecturas de la cartera viva del fondo, para el Panel Principal. Puras (sin datos) para probarlas.
 *
 *   · `recaudoPorMes` — lo que SE ESPERA cobrar en los próximos meses: las cuotas sin pagar de préstamos
 *     vigentes, repartidas por el mes en que vencen y partidas en capital e intereses. Lo ya vencido va aparte
 *     (`vencido`): no es «recaudo de enero», es plata que debió llegar antes, y mezclarlo en el primer mes
 *     inflaría ese mes y escondería la mora. Lo que cae más allá del horizonte va en `masAdelante`, para que
 *     la suma de todo cuadre con la cartera pendiente en vez de desaparecer sin explicación.
 *   · `capitalEnLaCalle` — el capital que los socios deben hoy: la misma definición que «Deuda vigente»
 *     (`deuda.js`), sumada sobre los préstamos vivos. Un préstamo sin cuotas cargadas cuenta por lo prestado
 *     y se reporta en `estimados`, para que una suposición no se disfrace de dato.
 *
 * El mes de cada cuota llega YA resuelto (`anio`, `mes`): corregir el `YYYY-DD-MM` de las filas importadas
 * necesita `safeParseDateAdmin`, que vive en la ruta; aquí solo se agrupa.
 */
const { pendienteDePrestamo } = require('./deuda');

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/**
 * @param {Array<{anio:number, mes:number, valor:number, interes:number}>} cuotas  Cuotas SIN PAGAR de préstamos vivos;
 *        `valor` = lo que falta de la cuota (ya sin lo abonado), `interes` = su parte de intereses.
 * @param {string} hoyISO  `YYYY-MM-DD` (hoy en Colombia).
 * @param {number} meses   Horizonte, incluyendo el mes en curso.
 */
function recaudoPorMes(cuotas, hoyISO, meses = 6) {
    const anioHoy = Number(hoyISO.slice(0, 4));
    const mesHoy = Number(hoyISO.slice(5, 7));
    const base = anioHoy * 12 + (mesHoy - 1);
    const vacio = () => ({ capital: 0, interes: 0, total: 0, n: 0 });
    const meses_ = Array.from({ length: meses }, (_, i) => {
        const k = base + i;
        return { anio: Math.floor(k / 12), mes: (k % 12) + 1, ...vacio() };
    });
    const vencido = vacio();
    const masAdelante = vacio();
    let sinUbicar = 0;

    for (const c of cuotas || []) {
        const anio = Number(c.anio), mes = Number(c.mes);
        const valor = Math.max(0, num(c.valor));
        if (!Number.isFinite(anio) || !(mes >= 1 && mes <= 12)) { sinUbicar++; continue; }
        const interes = Math.min(valor, Math.max(0, num(c.interes)));
        const k = anio * 12 + (mes - 1);
        const destino = k < base ? vencido : k >= base + meses ? masAdelante : meses_[k - base];
        destino.capital += valor - interes;
        destino.interes += interes;
        destino.total += valor;
        destino.n += 1;
    }
    const redondear = (o) => ({ ...o, capital: Math.round(o.capital), interes: Math.round(o.interes), total: Math.round(o.total) });
    return { meses: meses_.map(redondear), vencido: redondear(vencido), masAdelante: redondear(masAdelante), sinUbicar };
}

/** Capital que los socios deben hoy, sumando la definición de «Deuda vigente» sobre cada préstamo vivo. */
function capitalEnLaCalle(prestamos) {
    let capital = 0, estimados = 0;
    for (const p of prestamos || []) {
        const d = pendienteDePrestamo(p.cuotas);
        if (d === null) { capital += num(p.valorPrestado); estimados++; } else capital += d.capital;
    }
    return { capital: Math.round(capital), prestamos: (prestamos || []).length, estimados };
}

module.exports = { recaudoPorMes, capitalEnLaCalle };
