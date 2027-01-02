// Cuentas de «Gestión de Ahorros» y «Resumen Total Socio» (pedido de Vladi, 15 dic 2026: «valida si las tarjetas
// están bien… filtros inteligentes y dinámicos sincronizados con los gráficos… de selección múltiple»).
//
// Viven aquí, sin React, para que las tarjetas, los gráficos y la tabla de cada pantalla salgan de LAS MISMAS filas y
// las mismas sumas (y se puedan probar sin navegador: server/tests/gestionAhorros.test.js). Tres reglas mandan:
//
//   · El período de una fila es el de su CUOTA: `anioAbonado`/`mesAbonado`, con `year`/`monthInt` de respaldo para
//     filas viejas. Es lo que filtra la lista desde #175 («Año Pago» = año de la cuota) y lo que usa la Matriz de
//     Ahorros. Antes, las tarjetas de Gestión de Ahorros cambiaban de campo según hubiera o no un año marcado.
//   · El dinero del socio es el NETO (`valorAhorrado` = monto − penalización). `valorAhorrado || amount` estaba mal:
//     un neto de 0 (todo fue penalización) caía al bruto. Solo si la fila no trae neto se calcula monto − penalización.
//   · Comparar un año a medias con el anterior completo mide el calendario, no el ahorro: el crecimiento se mide
//     contra el MISMO tramo de cuotas del año anterior.

import { anioDeLaCuota } from './savingsCalculations.js';

export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const MESES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const TIPO_MENSUAL = 'Mensual';
export const TIPO_APORTE = 'Aporte Inicial';

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const sinTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Lo que la fila le suma (o resta, si es una devolución) al ahorro del socio. */
export function netoDeAhorro(s) {
    const v = s?.valorAhorrado;
    if (v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(parseFloat(v))) return parseFloat(v);
    return num(s?.amount) - Math.max(0, num(s?.valorAPenalizar));
}

/** Año y mes de la cuota que paga la fila (mes 1–12, o null si la fila no lo dice). */
export function periodoDeAhorro(s) {
    const anio = anioDeLaCuota(s);
    const m = parseInt(s?.mesAbonado, 10) || parseInt(s?.monthInt, 10);
    return { anio, mes: m >= 1 && m <= 12 ? m : null };
}

export const tipoDeAhorro = (s) => (String(s?.type ?? '').trim() === TIPO_APORTE ? TIPO_APORTE : TIPO_MENSUAL);
export const esDevolucion = (s) => netoDeAhorro(s) < 0;
export const estadoDe = (s) => String(s?.status ?? '').trim() || 'Sin estado';

/** El descuento de la mora que «Repartir» saca de las utilidades: su valor vive, negativo, en `amount`. */
export const esDescuentoPenalizacion = (s) => sinTildes(s?.status).trim() === 'descuento total anual penalizacion';
export const tieneRecargo = (s) => num(s?.valorAPenalizar) > 0 || esDescuentoPenalizacion(s);

/** Recargos por pagar tarde de estas filas: lo cobrado en la cuota y lo descontado de las utilidades, con su detalle. */
export function recargosDe(filas) {
    const r = { valor: 0, dias: 0, detalle: [] };
    for (const s of filas || []) {
        r.dias += parseInt(s?.diasPenalizacion, 10) || 0;
        if (!tieneRecargo(s)) continue;
        const valor = Math.max(0, num(s?.valorAPenalizar)) + (esDescuentoPenalizacion(s) ? Math.abs(num(s?.amount)) : 0);
        r.valor += valor;
        r.detalle.push({ fila: s, valor });
    }
    return r;
}

/** ¿Pasa este valor el filtro? Un filtro vacío deja pasar todo (nunca vacía la pantalla). */
const pasa = (seleccion, valor) => !seleccion?.length || seleccion.some((v) => String(v) === String(valor));

/**
 * Las filas que dejan pasar los filtros. `omitir` quita filtros concretos: un gráfico no se recorta con el filtro que
 * él mismo maneja (el de meses atenúa sus barras en vez de borrarlas, para poder tocar otro mes).
 * `busqueda` compara sin tildes contra `nombreDe(fila)` y el Id_VM.
 */
export function filtrarAhorros(filas, filtros = {}, { omitir = [], nombreDe = () => '' } = {}) {
    const { anios = [], meses = [], socios = [], estados = [], tipos = [], estatus = [], recargo = [], busqueda = '' } = filtros;
    const usa = (k) => !omitir.includes(k);
    const texto = sinTildes(busqueda).trim();
    return (filas || []).filter((s) => {
        const { anio, mes } = periodoDeAhorro(s);
        if (usa('anios') && !pasa(anios, anio)) return false;
        if (usa('meses') && !pasa(meses, mes)) return false;
        if (usa('socios') && !pasa(socios, s?.clientId)) return false;
        if (usa('estados') && !pasa(estados, estadoDe(s))) return false;
        if (usa('tipos') && !pasa(tipos, tipoDeAhorro(s))) return false;
        if (usa('estatus') && !pasa(estatus, String(s?.clientEstatus ?? '').trim())) return false;
        if (usa('recargo') && !pasa(recargo, tieneRecargo(s) ? 'SI' : 'NO')) return false;
        if (usa('busqueda') && texto) {
            const hay = `${sinTildes(nombreDe(s))} ${sinTildes(s?.externalId)}`;
            if (!hay.includes(texto)) return false;
        }
        return true;
    });
}

/**
 * Las cifras de las tarjetas, de un solo recorrido por las filas ya filtradas.
 *   neto          — todo lo que las filas dejan en el ahorro (devoluciones restan)
 *   abonos        — lo que entró (neto de las filas positivas)
 *   devoluciones  — lo que salió, en positivo
 *   mensual / aportes — el neto que entró como cuota mensual y como aporte inicial
 *   penalidades   — recargos descontados por pagar tarde (valorAPenalizar)
 *   promedioPorSocio — cuota mensual neta por socio que ahorró en el tramo
 *   promedioMensual  — cuota mensual neta por mes con ahorro (año-mes distintos)
 */
export function resumenAhorros(filas) {
    const r = {
        neto: 0, abonos: 0, devoluciones: 0, bruto: 0, mensual: 0, aportes: 0, penalidades: 0, diasPenalizacion: 0,
        registros: 0, socios: 0, sociosConPenalidad: 0, registrosConPenalidad: 0, sociosMensual: 0,
        promedioPorSocio: 0, mesesConAhorro: 0, promedioMensual: 0,
    };
    const socios = new Set(); const conPenalidad = new Set(); const porSocio = new Map(); const meses = new Set();
    for (const s of filas || []) {
        const n = netoDeAhorro(s);
        r.registros++;
        r.neto += n;
        if (s?.clientId != null) socios.add(String(s.clientId));
        if (n < 0) { r.devoluciones += -n; continue; }
        r.abonos += n;
        r.bruto += num(s?.amount);
        const pen = Math.max(0, num(s?.valorAPenalizar));
        if (pen > 0) { r.penalidades += pen; r.registrosConPenalidad++; if (s?.clientId != null) conPenalidad.add(String(s.clientId)); }
        r.diasPenalizacion += Math.max(0, parseInt(s?.diasPenalizacion, 10) || 0);
        if (tipoDeAhorro(s) === TIPO_APORTE) { r.aportes += n; continue; }
        r.mensual += n;
        const id = String(s?.clientId ?? '');
        porSocio.set(id, (porSocio.get(id) || 0) + n);
        const { anio, mes } = periodoDeAhorro(s);
        if (anio && mes && n > 0) meses.add(anio * 12 + mes);
    }
    r.socios = socios.size;
    r.sociosConPenalidad = conPenalidad.size;
    r.sociosMensual = porSocio.size;
    r.promedioPorSocio = porSocio.size ? r.mensual / porSocio.size : 0;
    r.mesesConAhorro = meses.size;
    r.promedioMensual = meses.size ? r.mensual / meses.size : 0;
    return r;
}

/**
 * Cuotas mensuales netas de un año frente al MISMO tramo de cuotas del año anterior (enero hasta el mes de hoy si es
 * el año en curso; el año completo si ya cerró). `filas` NO debe venir recortada por año. `anio` es el año a medir
 * (por defecto el de hoy). `pct` es null cuando el año anterior no tiene nada en ese tramo: no hay con qué comparar.
 */
export function crecimientoMismoTramo(filas, hoy, anio = null) {
    const anioHoy = Number(String(hoy).slice(0, 4));
    const y = Number(anio) || anioHoy;
    const hastaMes = y < anioHoy ? 12 : Number(String(hoy).slice(5, 7)) || 12;
    let actual = 0; let previo = 0;
    for (const s of filas || []) {
        if (tipoDeAhorro(s) !== TIPO_MENSUAL) continue;
        const n = netoDeAhorro(s);
        if (!(n > 0)) continue;
        const { anio: a, mes } = periodoDeAhorro(s);
        if (!mes || mes > hastaMes) continue;
        if (a === y) actual += n; else if (a === y - 1) previo += n;
    }
    return {
        anio: y, anioPrevio: y - 1, hastaMes, actual, previo,
        tramo: hastaMes === 12 ? 'año completo' : `enero a ${MESES_NOMBRE[hastaMes - 1].toLowerCase()}`,
        // En enero no se juzga: las cuotas del mes se pagan hasta el 10 y un solo mes a medias daba «−100 %»
        // (misma regla que FRACCION_MINIMA en los indicadores del fondo).
        prematuro: y === anioHoy && hastaMes === 1,
        pct: previo > 0 && !(y === anioHoy && hastaMes === 1) ? ((actual - previo) / previo) * 100 : null,
    };
}

/**
 * Barras del gráfico «Ahorro por período», que baja de nivel con el filtro de año:
 *   · sin año marcado: una barra por AÑO de cuota (tocar una marca ese año);
 *   · con años marcados: una barra por MES de cada año marcado (tocar una marca o desmarca ese mes). Los meses no
 *     marcados no se borran, se atenúan (`enFiltro: false`), y los meses que aún no llegan solo salen si tienen dinero.
 * `filas`: ya filtradas por todo MENOS año y mes. Cada barra: `ahorro` (lo que entró, neto), `penalidad`,
 * `devoluciones`, `registros`.
 */
export function serieAhorro(filas, { anios = [], meses = [] } = {}, hoy = '') {
    const anioHoy = Number(String(hoy).slice(0, 4)) || 0;
    const mesHoy = Number(String(hoy).slice(5, 7)) || 12;
    const vacia = (extra) => ({ ahorro: 0, penalidad: 0, devoluciones: 0, registros: 0, ...extra });
    const sumar = (b, s) => {
        const n = netoDeAhorro(s);
        b.registros++;
        if (n < 0) b.devoluciones += -n; else { b.ahorro += n; b.penalidad += Math.max(0, num(s?.valorAPenalizar)); }
    };
    if (!anios.length) {
        const porAnio = new Map();
        for (const s of filas || []) {
            const { anio, mes } = periodoDeAhorro(s);
            if (!anio || !pasa(meses, mes)) continue;
            if (!porAnio.has(anio)) porAnio.set(anio, vacia({ clave: String(anio), etiqueta: String(anio), anio, mes: null, enFiltro: true }));
            sumar(porAnio.get(anio), s);
        }
        return { nivel: 'anio', barras: [...porAnio.values()].sort((a, b) => a.anio - b.anio) };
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

/** Neto por estado, de mayor a menor; lo que pase de `max` partes se junta en «Otros». */
export function ahorroPorEstado(filas, max = 6) {
    const mapa = new Map();
    for (const s of filas || []) {
        const e = estadoDe(s);
        const f = mapa.get(e) || { estado: e, neto: 0, registros: 0 };
        f.neto += netoDeAhorro(s); f.registros++;
        mapa.set(e, f);
    }
    const lista = [...mapa.values()].sort((a, b) => Math.abs(b.neto) - Math.abs(a.neto));
    if (lista.length <= max) return lista;
    const resto = lista.slice(max - 1);
    return [...lista.slice(0, max - 1), {
        estado: 'Otros', neto: resto.reduce((t, f) => t + f.neto, 0), registros: resto.reduce((t, f) => t + f.registros, 0),
        incluye: resto.map((f) => f.estado),
    }];
}

/** Los `n` socios que más ahorro neto dejan en las filas, con su nombre. */
export function topSocios(filas, { nombreDe = () => '', n = 10 } = {}) {
    const mapa = new Map();
    for (const s of filas || []) {
        if (s?.clientId == null) continue;
        const id = String(s.clientId);
        const f = mapa.get(id) || { clientId: s.clientId, nombre: nombreDe(s) || `Socio ${id}`, neto: 0, registros: 0 };
        f.neto += netoDeAhorro(s); f.registros++;
        mapa.set(id, f);
    }
    return [...mapa.values()].sort((a, b) => b.neto - a.neto).slice(0, n);
}

/**
 * Tendencia mensual de UN socio por año de cuota, con la forma que espera `MonthlySavingsTrendChart`:
 * `[{ name:'Ene', monthInt:1, monto, [anio]: neto }]`. Solo cuotas mensuales (el aporte inicial no es un mes de
 * ahorro). Las devoluciones restan, como en el extracto.
 */
export function tendenciaMensualSocio(filas, anios = []) {
    const lista = (anios || []).map(String);
    const serie = MESES_CORTOS.map((name, i) => {
        const base = { name, monthInt: i + 1, monto: 0 };
        lista.forEach((y) => { base[y] = 0; });
        return base;
    });
    for (const s of filas || []) {
        if (tipoDeAhorro(s) !== TIPO_MENSUAL) continue;
        const { anio, mes } = periodoDeAhorro(s);
        if (!mes) continue;
        const n = netoDeAhorro(s);
        serie[mes - 1].monto += n;
        if (anio && serie[mes - 1][String(anio)] !== undefined) serie[mes - 1][String(anio)] += n;
    }
    return serie;
}

/** Años de cuota presentes en las filas, del más reciente al más antiguo. */
export function aniosDeAhorros(filas) {
    return [...new Set((filas || []).map((s) => periodoDeAhorro(s).anio).filter(Boolean))].sort((a, b) => b - a);
}
