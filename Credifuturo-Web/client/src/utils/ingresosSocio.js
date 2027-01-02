// «Ingresos y salidas» de la ficha del socio en Resumen Total Socio (pedido de Vladi, 30 dic 2026: «mejora el módulo
// para que muestre la tabla de ingresos ya que solo muestra el valor total de la distribución y no la del aporte anual,
// por ejemplo para el caso de Juan Carlos Tascón»).
//
// Sin React, para que la tabla, el gráfico y las tarjetas salgan de LAS MISMAS filas y se puedan probar sin navegador
// (server/tests/ingresosSocio.test.js). Reglas que mandan:
//
//   · Todo se clasifica por CONCEPTO (ahorro mensual, aporte inicial, aporte anual, distribución, devolución…), no por
//     el texto libre del estado. Un reparto con aporte anual deja DOS líneas —la «Distribución» (utilidad − aporte) y el
//     «Aporte Anual»—; sumarlas en una sola cifra escondía a dónde fue la utilidad.
//   · El valor de cada fila es el NETO (`netoDeAhorro`), el mismo que usan las demás pantallas.
//   · El período de una fila es el de su cuota (`periodoDeAhorro`). OJO: el Aporte Anual de un reparto de 2026 está
//     acreditado a 2027 (es la cuota del año siguiente); por eso `repartosDelSocio` lo vuelve a unir con su reparto
//     por el número de transacción (`AJUSTE-2026`) y no por el período.
//   · Ni la distribución ni el aporte anual ni la penalización descontada mueven caja: son asientos entre «utilidades
//     por distribuir» y el ahorro del socio. Aquí solo se muestran, no se suman a nada de la caja.

import { MESES_CORTOS, filtrarAhorros, netoDeAhorro, periodoDeAhorro, tipoDeAhorro, TIPO_APORTE } from './gestionAhorros.js';

const sinTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Los conceptos, en el orden en que se leen. `sentido`: de dónde viene el dinero (entra al ahorro) o a dónde va (sale).
 * `color` es el de la marca de datos (contraste ≥ 3:1 sobre blanco); además cada concepto lleva nombre y cifra visibles
 * en la tabla y en el gráfico, así que el color nunca es la única forma de leerlo.
 */
export const CONCEPTOS = [
    { id: 'mensual', etiqueta: 'Ahorro mensual', corto: 'Mensual', sentido: 'entra', color: '#166534', ayuda: 'Cuotas de ahorro de cada mes, netas de recargo.' },
    { id: 'aporteInicial', etiqueta: 'Aporte inicial', corto: 'Aporte inicial', sentido: 'entra', color: '#b45309', ayuda: 'Lo que el socio pagó al ingresar al fondo.' },
    { id: 'aporteAnual', etiqueta: 'Aporte anual', corto: 'Aporte anual', sentido: 'entra', color: '#0e7490', ayuda: 'El aporte de cada comienzo de año: pagado por el socio o tomado de su utilidad. Es dinero del socio.' },
    { id: 'distribucion', etiqueta: 'Distribución de utilidades', corto: 'Distribución', sentido: 'entra', color: '#4d7c0f', ayuda: 'Utilidad del reparto que quedó en su ahorro (ya sin el aporte anual).' },
    { id: 'saldoAFavor', etiqueta: 'Saldo a favor abonado', corto: 'Saldo a favor', sentido: 'entra', color: '#475569', ayuda: 'Pagos de más en préstamos que el fondo le abonó al ahorro.' },
    { id: 'devolucion', etiqueta: 'Devoluciones de ahorro', corto: 'Devoluciones', sentido: 'sale', color: '#6d28d9', ayuda: 'Ahorro o intereses que el fondo le devolvió al socio.' },
    { id: 'penalizacion', etiqueta: 'Descuento por penalización', corto: 'Penalización', sentido: 'sale', color: '#dc2626', ayuda: 'Penalización por ahorro atrasado descontada de su utilidad.' },
    { id: 'otro', etiqueta: 'Otros movimientos', corto: 'Otros', sentido: 'entra', color: '#6b7280', ayuda: 'Movimientos con un estado que no está en la lista.' },
];
export const CONCEPTO = Object.fromEntries(CONCEPTOS.map((c) => [c.id, c]));
export const SENTIDOS = [
    { id: 'entra', etiqueta: 'Entra al ahorro' },
    { id: 'sale', etiqueta: 'Sale del ahorro' },
];

/** El concepto de una fila. El estado manda sobre el tipo: un «Aporte Anual» es de tipo `Aporte Inicial` pero NO es el aporte inicial. */
export function conceptoDe(s) {
    const st = sinTildes(s?.status);
    if (st.includes('aporte anual')) return 'aporteAnual';
    if (st.includes('saldo a favor')) return 'saldoAFavor';
    if (st.includes('descuento') && st.includes('penaliz')) return 'penalizacion';
    if (st.includes('devoluc')) return 'devolucion';
    if (st.includes('distribuc')) return 'distribucion';
    if (tipoDeAhorro(s) === TIPO_APORTE) return 'aporteInicial';
    if (netoDeAhorro(s) < 0) return 'devolucion';
    return 'mensual';
}

/** ¿La fila entra o sale del ahorro del socio? Lo dice el concepto, salvo que el valor lleve el signo contrario (una devolución de una distribución). */
export const sentidoDe = (s) => (CONCEPTO[conceptoDe(s)].sentido === 'sale' || netoDeAhorro(s) < 0 ? 'sale' : 'entra');

/**
 * Los filtros de `filtrarAhorros` más los dos propios de esta pantalla: `conceptos` (ids de CONCEPTOS) y `sentidos`
 * ('entra' | 'sale'). Vacío = sin filtro. `omitir` acepta también 'conceptos' y 'sentidos'.
 */
export function filtrarIngresos(filas, filtros = {}, { omitir = [], nombreDe } = {}) {
    const { conceptos = [], sentidos = [] } = filtros;
    const base = filtrarAhorros(filas, filtros, { omitir, nombreDe });
    return base.filter((s) => {
        if (!omitir.includes('conceptos') && conceptos.length && !conceptos.includes(conceptoDe(s))) return false;
        if (!omitir.includes('sentidos') && sentidos.length && !sentidos.includes(sentidoDe(s))) return false;
        return true;
    });
}

/**
 * La tabla «concepto × año» (la tabla de ingresos). Una fila por concepto que tenga movimientos, con el neto por año de
 * cuota, el total y cuántos registros lo componen; y los totales por año: lo que entra, lo que sale y el neto.
 * Las filas sin período legible no se pierden: van a la columna `sin` («Sin fecha») y se avisa.
 */
export function tablaIngresos(filas) {
    const anios = new Set();
    const porConcepto = new Map();
    let hayIndeterminado = false;
    for (const s of filas || []) {
        const id = conceptoDe(s);
        const { anio } = periodoDeAhorro(s);
        const clave = anio ? String(anio) : 'sin';
        if (!anio) hayIndeterminado = true; else anios.add(anio);
        const f = porConcepto.get(id) || { id, porAnio: {}, total: 0, registros: 0 };
        const n = netoDeAhorro(s);
        f.porAnio[clave] = (f.porAnio[clave] || 0) + n;
        f.total += n;
        f.registros++;
        porConcepto.set(id, f);
    }
    const columnas = [...anios].sort((a, b) => a - b).map(String);
    if (hayIndeterminado) columnas.push('sin');
    const lista = CONCEPTOS.filter((c) => porConcepto.has(c.id)).map((c) => ({ ...c, ...porConcepto.get(c.id) }));
    const totalDe = (sentido) => {
        const t = { porAnio: {}, total: 0, registros: 0 };
        for (const f of lista) {
            if (f.sentido !== sentido) continue;
            for (const col of columnas) t.porAnio[col] = (t.porAnio[col] || 0) + (f.porAnio[col] || 0);
            t.total += f.total; t.registros += f.registros;
        }
        return t;
    };
    const entra = totalDe('entra');
    const sale = totalDe('sale');
    const neto = { porAnio: {}, total: entra.total + sale.total, registros: entra.registros + sale.registros };
    for (const col of columnas) neto.porAnio[col] = (entra.porAnio[col] || 0) + (sale.porAnio[col] || 0);
    return { columnas, filas: lista, entra, sale, neto, hayIndeterminado };
}

/**
 * Las barras del gráfico, con la forma `{ clave, etiqueta, anio, mes, enFiltro, valores:{concepto:neto}, entra, sale,
 * neto, registros }`. Sin año marcado: una barra por AÑO de cuota (tocarla marca ese año). Con años marcados: una barra
 * por MES de esos años; los meses fuera del filtro de mes se atenúan, no se borran, y los meses que aún no llegan solo
 * salen si ya tienen dinero (un aporte adelantado, por ejemplo). `filas` viene filtrada por todo MENOS año y mes.
 */
export function serieIngresos(filas, { anios = [], meses = [] } = {}, hoy = '') {
    const anioHoy = Number(String(hoy).slice(0, 4)) || 0;
    const mesHoy = Number(String(hoy).slice(5, 7)) || 12;
    const pasa = (sel, v) => !sel.length || sel.some((x) => String(x) === String(v));
    const vacia = (extra) => ({ valores: {}, entra: 0, sale: 0, neto: 0, registros: 0, ...extra });
    const sumar = (b, s) => {
        const n = netoDeAhorro(s);
        const id = conceptoDe(s);
        b.valores[id] = (b.valores[id] || 0) + n;
        if (sentidoDe(s) === 'sale') b.sale += n; else b.entra += n;
        b.neto += n; b.registros++;
    };
    if (!anios.length) {
        const mapa = new Map();
        for (const s of filas || []) {
            const { anio, mes } = periodoDeAhorro(s);
            if (!anio || !pasa(meses, mes)) continue;
            if (!mapa.has(anio)) mapa.set(anio, vacia({ clave: String(anio), etiqueta: String(anio), anio, mes: null, enFiltro: true }));
            sumar(mapa.get(anio), s);
        }
        return { nivel: 'anio', barras: [...mapa.values()].sort((a, b) => a.anio - b.anio) };
    }
    const marcados = [...new Set(anios.map(Number))].filter(Number.isFinite).sort((a, b) => a - b);
    const varios = marcados.length > 1;
    const mapa = new Map();
    for (const a of marcados) {
        for (let m = 1; m <= 12; m++) {
            mapa.set(`${a}-${m}`, vacia({
                clave: `${a}-${m}`, etiqueta: varios ? `${MESES_CORTOS[m - 1]} ${String(a).slice(2)}` : MESES_CORTOS[m - 1],
                anio: a, mes: m, enFiltro: pasa(meses, m), futuro: a > anioHoy || (a === anioHoy && m > mesHoy),
            }));
        }
    }
    for (const s of filas || []) {
        const { anio, mes } = periodoDeAhorro(s);
        const b = mapa.get(`${anio}-${mes}`);
        if (b) sumar(b, s);
    }
    return { nivel: 'mes', barras: [...mapa.values()].filter((b) => !b.futuro || b.registros > 0) };
}

const NUM_TX = /(REPARTO|AJUSTE|PENALIZACION)-(\d{4})/i;

/**
 * Cómo se repartió la utilidad de cada año para este socio, juntando las líneas que dejó (aunque estén acreditadas a
 * años distintos):
 *   penalizacion   — lo descontado de su utilidad por ahorro atrasado (positivo)
 *   distribucion   — lo que quedó en su ahorro como distribución
 *   aporteAnual    — lo que dejó como aporte del año siguiente
 *   utilidad       — la utilidad total del socio = penalización + distribución + aporte anual
 * El reparto se reconoce por el número de transacción (`REPARTO-2026`, `AJUSTE-2026`, `PENALIZACION-2026`); una
 * distribución histórica sin ese número se asigna al año de su período. Un aporte anual sin él lo
 * pagó el socio con su dinero y no es parte de ningún reparto. `cuadra` es true si las partes suman la utilidad.
 */
export function repartosDelSocio(filas) {
    const mapa = new Map();
    const dar = (anio) => {
        if (!mapa.has(anio)) mapa.set(anio, { anio, distribucion: 0, aporteAnual: 0, penalizacion: 0, utilidad: 0, lineas: 0, conAporteAnual: false });
        return mapa.get(anio);
    };
    for (const s of filas || []) {
        const id = conceptoDe(s);
        if (id !== 'distribucion' && id !== 'aporteAnual' && id !== 'penalizacion') continue;
        const m = NUM_TX.exec(String(s?.numeroTransaccion ?? ''));
        if (id === 'aporteAnual' && !m) continue; // lo pagó de su bolsillo: no salió de la utilidad
        const anio = m ? Number(m[2]) : periodoDeAhorro(s).anio;
        if (!anio) continue;
        const f = dar(anio);
        const n = netoDeAhorro(s);
        if (id === 'distribucion') f.distribucion += n;
        else if (id === 'aporteAnual') { f.aporteAnual += n; f.conAporteAnual = true; }
        else f.penalizacion += -n;
        f.lineas++;
    }
    const lista = [...mapa.values()].sort((a, b) => a.anio - b.anio);
    for (const f of lista) {
        f.utilidad = f.distribucion + f.aporteAnual + f.penalizacion;
        f.pctAporte = f.utilidad > 0 ? f.aporteAnual / f.utilidad : 0;
        f.cuadra = Math.abs(f.utilidad - (f.distribucion + f.aporteAnual + f.penalizacion)) < 1;
    }
    return lista;
}

/**
 * Lo que dicen las tarjetas, de la misma tabla que ve el socio (así no pueden discrepar):
 *   ingresos / salidas / neto — del período filtrado
 *   mayorFuente — el concepto que más aporta a lo que entra, con su parte (null si no hay ingresos)
 *   ultimoReparto — el reparto más reciente (de `repartosDelSocio`) o null
 *   penalizacion — lo descontado a su utilidad + los días de retraso de las cuotas
 */
export function resumenIngresos(filas) {
    const t = tablaIngresos(filas);
    let mayor = null;
    for (const f of t.filas) if (f.sentido === 'entra' && f.total > 0 && (!mayor || f.total > mayor.total)) mayor = f;
    const repartos = repartosDelSocio(filas);
    let dias = 0; let recargos = 0;
    for (const s of filas || []) {
        dias += Math.max(0, parseInt(s?.diasPenalizacion, 10) || 0);
        recargos += Math.max(0, parseFloat(s?.valorAPenalizar) || 0);
    }
    return {
        ingresos: t.entra.total, salidas: t.sale.total, neto: t.neto.total, registros: t.neto.registros,
        mayorFuente: mayor ? { id: mayor.id, etiqueta: mayor.etiqueta, total: mayor.total, parte: t.entra.total > 0 ? mayor.total / t.entra.total : 0 } : null,
        repartos, ultimoReparto: repartos.length ? repartos[repartos.length - 1] : null,
        penalizacion: { recargos, dias },
    };
}
