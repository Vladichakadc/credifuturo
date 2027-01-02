// Cuentas de la «Lista de Aportes Iniciales» (pedido de Vladi, 15 dic 2026: «Mejora el módulo de Aportes Iniciales
// validando las tarjetas inteligentes y la tabla incluye filtros inteligentes»).
//
// Viven aquí, sin React, para que las tarjetas, el gráfico y la tabla salgan de LAS MISMAS filas y se puedan probar sin
// navegador (server/tests/aportesIniciales.test.js). Lo que se corrigió al revisarlas:
//
//   · El total sumaba el valor BRUTO (`amount`). El resto del sistema (Mi Cuenta, ranking, reparto) cuenta el NETO
//     (`valorAhorrado`). Desde #184 un aporte no lleva recargo y los dos son iguales, pero un aporte viejo guardado con
//     recargo por mora tiene neto menor: la tarjeta ahora suma el neto y marca esas filas como «Recargo heredado».
//   · Los aportes desactivados salían del total sin decirlo: ahora tienen su tarjeta, y activo + desactivado = todo.
//   · Los socios se contaban por `customerId`; un socio sin ese dato se perdía. Ahora se cuentan por `clientId`.
//   · La barra de cifras repetía las tarjetas; las tarjetas ahora filtran la tabla al tocarlas.
//   · Cada fila se revisa con las reglas del formulario (datosAporte.js), y un socio con dos aportes activos del
//     mismo año se marca como repetido.
//
// Contrato de los filtros, el de MultiSelect: un arreglo vacío es «sin filtro»; dentro de un filtro se unen los
// valores, entre filtros se cruzan.

import { netoDeAhorro } from './gestionAhorros.js';
import { validarAporte, anioSugerido, conceptoSugerido, esEstadoAporteAnual, valorDelAporte } from './datosAporte.js';
import { leerPesos } from './pesos.js';

export const ACTIVO = 'Activo';
export const DESACTIVADO = 'Desactivado';
export const MESES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// «Aporte Anual» es un aporte vigente: su concepto va en otra columna.
const ACTIVOS = ['activo', 'active', 'pagado', 'vigente', 'aporte anual'];

export const CONCEPTOS_APORTE = { anual: 'Aporte anual', ingreso: 'Ingreso al fondo' };
/** El aporte anual que se tomó de las utilidades (Ajustes de ganancias), no de un pago del socio. */
export const ORIGEN_UTILIDADES = 'AjusteGanancias';
const DESACTIVADOS = ['desactivado', 'inactivo', 'inactive', 'anulado', 'retirado', 'cancelado'];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const texto = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (s) => texto(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Estado del aporte en las dos palabras del formulario. Uno que no se reconoce se deja tal cual (y se revisa). */
export function estadoAporte(status) {
    const s = sinTildes(status);
    if (!s) return 'Sin estado';
    if (ACTIVOS.includes(s)) return ACTIVO;
    if (DESACTIVADOS.includes(s)) return DESACTIVADO;
    return texto(status);
}

/** Año al que corresponde el aporte: el campo «Año» del formulario (`year`), o `anioAbonado` en filas viejas. */
export function anioDelAporte(s) {
    const n = parseInt(s?.year, 10) || parseInt(s?.anioAbonado, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/** Lo que se revisa en cada fila, en el orden en que se muestra. */
export const REVISIONES = [
    { value: 'repetido', label: 'Aporte repetido en el año' },
    { value: 'recargo', label: 'Recargo heredado' },
    { value: 'anio', label: 'Año distinto al de la fecha' },
    { value: 'fecha', label: 'Fecha fuera de rango' },
    { value: 'valor', label: 'Valor no válido' },
    { value: 'estado', label: 'Estado no reconocido' },
    { value: 'socio', label: 'Sin socio' },
    { value: 'datos', label: 'Banco o transacción con formato raro' },
];
export const SIN_OBSERVACIONES = 'ok';
const CAMPO_A_REVISION = {
    clientId: 'socio', status: 'estado', date: 'fecha', year: 'anio', amount: 'valor',
    banco: 'datos', numeroTransaccion: 'datos', origen: 'datos',
};

/** Una fila de /admin/savings/list lista para la tabla: textos limpios, cifras en número y lo que hay por revisar. */
export function filaAporte(s, { hoy = null } = {}) {
    const fecha = texto(s?.date).slice(0, 10);
    const mesPago = /^\d{4}-\d{2}/.test(fecha) ? parseInt(fecha.slice(5, 7), 10) : null;
    const anio = anioDelAporte(s);
    const valor = num(s?.amount);
    const neto = netoDeAhorro(s);
    const recargo = valor > 0 ? Math.max(0, Math.round(valor - neto)) : 0;
    const estado = estadoAporte(s?.status);
    const socio = [texto(s?.clientName), texto(s?.clientSurname)].filter(Boolean).join(' ') || 'Socio sin nombre';

    const deUtilidades = texto(s?.origen) === ORIGEN_UTILIDADES;
    const errores = validarAporte({
        clientId: s?.clientId, status: estado, date: fecha, year: anio ?? '', amount: valor,
        banco: s?.banco ?? '', numeroTransaccion: s?.numeroTransaccion ?? '', origen: deUtilidades ? '' : (s?.origen ?? ''),
    }, { hoy, parcial: true });
    const motivos = {};
    for (const [campo, mensaje] of Object.entries(errores)) {
        const k = CAMPO_A_REVISION[campo];
        if (k) motivos[k] = motivos[k] ? `${motivos[k]} ${mensaje}` : mensaje;
    }
    if (recargo > 0) motivos.recargo = 'Se guardó con recargo por mora antes de #184: el socio ve el valor menos el recargo. Editarlo y guardarlo lo corrige.';

    return {
        id: s?.id,
        clientId: s?.clientId ?? null,
        externalId: texto(s?.externalId),
        socio,
        cedula: texto(s?.clientCedula),
        customerId: texto(s?.clientCustomerId),
        estado,
        estatusSocio: texto(s?.clientEstatus) || 'Sin dato',
        anio,
        fecha,
        mesPago,
        valor,
        neto,
        recargo,
        banco: texto(s?.banco) && !/^n\/?a$/i.test(texto(s?.banco)) ? texto(s?.banco) : '',
        transaccion: texto(s?.numeroTransaccion),
        origen: deUtilidades ? '' : texto(s?.origen),
        deUtilidades,
        concepto: esEstadoAporteAnual(s?.status) ? 'anual' : 'ingreso',
        motivos,
        revisar: REVISIONES.map((r) => r.value).filter((k) => motivos[k]),
        original: s,
    };
}

/** Todas las filas, con los aportes repetidos marcados (mismo socio, mismo año, dos o más activos). */
export function filasAportes(lista, { hoy = null } = {}) {
    const filas = (lista || []).map((s) => filaAporte(s, { hoy }));
    // Los aportes anuales de antes se guardaron como «Activo»: el concepto lo dice la historia del socio (ya tenía uno
    // de un año anterior).
    const primero = new Map();
    for (const f of filas) if (f.clientId && f.anio) primero.set(f.clientId, Math.min(f.anio, primero.get(f.clientId) ?? f.anio));
    for (const f of filas) {
        if (f.concepto === 'ingreso' && f.clientId && f.anio) f.concepto = conceptoSugerido({ tieneAportePrevio: primero.get(f.clientId) < f.anio, anio: f.anio });
    }
    const grupos = new Map();
    for (const f of filas) {
        if (f.estado !== ACTIVO || !f.clientId || !f.anio) continue;
        const k = `${f.clientId}|${f.anio}`;
        const g = grupos.get(k) || { n: 0, total: 0, esperado: valorDelAporte(f.concepto, f.anio), deUtilidades: false };
        grupos.set(k, { ...g, n: g.n + 1, total: g.total + f.valor, deUtilidades: g.deUtilidades || f.deUtilidades });
    }
    for (const f of filas) {
        const { n = 0, total = 0, esperado = 0, deUtilidades = false } = grupos.get(`${f.clientId}|${f.anio}`) || {};
        // Parte de la utilidad + parte en dinero, sin pasar del valor del aporte, es un solo aporte pagado en dos.
        const completado = deUtilidades && total <= esperado;
        if (f.estado === ACTIVO && n > 1 && !completado) {
            f.motivos.repetido = `El socio tiene ${n} aportes activos para ${f.anio}.`;
            f.revisar = REVISIONES.map((r) => r.value).filter((k) => f.motivos[k]);
        }
    }
    return filas;
}

export const filtrosVacios = () => ({
    busqueda: '', socios: [], conceptos: [], estados: [], estatusSocio: [], anios: [], bancos: [], meses: [], revisar: [],
    desde: '', hasta: '', valorMin: '', valorMax: '',
});

/** Cuántos filtros hay puestos (para el «N activos» de la barra). Un rango cuenta como uno. */
export function cuantosFiltros(f) {
    let n = 0;
    if (texto(f.busqueda)) n += 1;
    for (const k of ['socios', 'conceptos', 'estados', 'estatusSocio', 'anios', 'bancos', 'meses', 'revisar']) if (f[k]?.length) n += 1;
    if (f.desde || f.hasta) n += 1;
    if (texto(f.valorMin) || texto(f.valorMax)) n += 1;
    return n;
}

const pasa = (seleccion, valor) => !seleccion?.length || seleccion.some((v) => String(v) === String(valor));
const valorDeRevision = (f) => (f.revisar.length ? f.revisar : [SIN_OBSERVACIONES]);
const leerMonto = (v) => { const n = leerPesos(v); return n === '' ? null : n; };

/**
 * Las filas que dejan pasar los filtros. `omitir` quita filtros concretos: el gráfico por año no se recorta con el
 * filtro de años (atenúa sus barras en vez de borrarlas, para poder tocar otro año).
 */
export function filtrarAportes(filas, f = filtrosVacios(), { omitir = [] } = {}) {
    const usa = (k) => !omitir.includes(k);
    const q = sinTildes(f.busqueda);
    const min = leerMonto(f.valorMin);
    const max = leerMonto(f.valorMax);
    return (filas || []).filter((r) => {
        if (usa('socios') && !pasa(f.socios, r.clientId)) return false;
        if (usa('conceptos') && !pasa(f.conceptos, r.concepto)) return false;
        if (usa('estados') && !pasa(f.estados, r.estado)) return false;
        if (usa('estatusSocio') && !pasa(f.estatusSocio, r.estatusSocio)) return false;
        if (usa('anios') && !pasa(f.anios, r.anio ?? 'sin')) return false;
        if (usa('bancos') && !pasa(f.bancos, r.banco || 'sin')) return false;
        if (usa('meses') && !pasa(f.meses, r.mesPago ?? 'sin')) return false;
        if (usa('revisar') && f.revisar?.length && !valorDeRevision(r).some((v) => f.revisar.includes(v))) return false;
        if (usa('fechas')) {
            if (f.desde && (!r.fecha || r.fecha < f.desde)) return false;
            if (f.hasta && (!r.fecha || r.fecha > f.hasta)) return false;
        }
        if (usa('valor')) {
            if (min !== null && r.valor < min) return false;
            if (max !== null && r.valor > max) return false;
        }
        if (q) {
            const pajar = sinTildes([r.socio, r.cedula, r.customerId, r.externalId, r.banco, r.transaccion, r.origen].join(' '));
            if (!q.split(' ').every((p) => pajar.includes(p))) return false;
        }
        return true;
    });
}

const rangoEstado = (e) => (e === ACTIVO ? 0 : e === DESACTIVADO ? 1 : 2);

/** Años ordenados de más nuevo a más viejo; «sin» (sin año) al final. */
const ordenarAnios = (a, b) => (a === 'sin' ? 1 : b === 'sin' ? -1 : Number(b) - Number(a));

/**
 * Opciones de cada filtro, con cuántas filas tendría cada una con los DEMÁS filtros puestos (el número que se ve al
 * lado de cada opción). Una opción marcada se conserva aunque hoy no tenga filas, para poder desmarcarla.
 */
export function opcionesFiltros(filas, f = filtrosVacios()) {
    const cuenta = (clave, valorDe) => {
        const base = filtrarAportes(filas, f, { omitir: [clave] });
        const m = new Map();
        for (const r of base) for (const v of [].concat(valorDe(r))) m.set(String(v), (m.get(String(v)) || 0) + 1);
        return m;
    };
    const armar = (clave, todos, valorDe, etiqueta, orden) => {
        const m = cuenta(clave, valorDe);
        const valores = [...new Set([...todos.map(String), ...(f[clave] || []).map(String)])];
        if (orden) valores.sort(orden);
        return valores.map((v) => { const n = m.get(v) || 0; return { value: v, label: etiqueta(v), hint: `${n} ${n === 1 ? 'aporte' : 'aportes'}` }; });
    };
    const socios = new Map();
    for (const r of filas) if (r.clientId != null && !socios.has(String(r.clientId))) socios.set(String(r.clientId), r);
    return {
        socios: armar('socios', [...socios.keys()], (r) => r.clientId,
            (v) => { const r = socios.get(v); return r ? `${r.socio}${r.cedula ? ` · ${r.cedula}` : ''}` : `Socio ${v}`; },
            (a, b) => (socios.get(a)?.socio || '').localeCompare(socios.get(b)?.socio || '', 'es')),
        conceptos: armar('conceptos', Object.keys(CONCEPTOS_APORTE), (r) => r.concepto, (v) => CONCEPTOS_APORTE[v] || v),
        estados: armar('estados', filas.map((r) => r.estado), (r) => r.estado, (v) => v,
            (a, b) => rangoEstado(a) - rangoEstado(b) || a.localeCompare(b, 'es')),
        estatusSocio: armar('estatusSocio', filas.map((r) => r.estatusSocio), (r) => r.estatusSocio, (v) => v, (a, b) => a.localeCompare(b, 'es')),
        anios: armar('anios', filas.map((r) => r.anio ?? 'sin'), (r) => r.anio ?? 'sin', (v) => (v === 'sin' ? 'Sin año' : v), ordenarAnios),
        bancos: armar('bancos', filas.map((r) => r.banco || 'sin'), (r) => r.banco || 'sin', (v) => (v === 'sin' ? 'Sin banco' : v),
            (a, b) => (a === 'sin' ? 1 : b === 'sin' ? -1 : a.localeCompare(b, 'es'))),
        meses: armar('meses', filas.map((r) => r.mesPago ?? 'sin'), (r) => r.mesPago ?? 'sin',
            (v) => (v === 'sin' ? 'Sin fecha' : MESES_NOMBRE[Number(v) - 1]), (a, b) => (a === 'sin' ? 1 : b === 'sin' ? -1 : Number(a) - Number(b))),
        revisar: armar('revisar', [...REVISIONES.map((r) => r.value), SIN_OBSERVACIONES], valorDeRevision,
            (v) => (v === SIN_OBSERVACIONES ? 'Sin observaciones' : REVISIONES.find((r) => r.value === v)?.label || v)),
    };
}

/** Año del aporte que se está cobrando hoy: en diciembre ya se paga el del año siguiente. */
export const anioEnCurso = (hoy) => anioSugerido(hoy) ?? new Date().getFullYear();

/**
 * Socios activos que deben tener aporte de `anio`: estatus Activo e ingreso hasta ese año. `socios` es la lista de
 * /admin/clients/list. Devuelve quiénes ya tienen un aporte ACTIVO de ese año y quiénes no; desde 2026 también cuánto
 * le falta a cada uno (aporte anual, o el valor de ingreso si es nuevo), incluidos los que pagaron solo una parte.
 */
export function coberturaDelAnio(filas, socios, anio) {
    const conAporte = new Set(filas.filter((r) => r.estado === ACTIVO && r.anio === anio).map((r) => String(r.clientId)));
    const obligados = (socios || []).filter((c) => {
        if (sinTildes(c?.estatus) !== 'activo') return false;
        const ingreso = parseInt(texto(c?.fechaIngreso).slice(0, 4), 10);
        return !Number.isFinite(ingreso) || ingreso <= anio;
    });
    const nombre = (c) => [c.name, c.surname1, c.surname2].map(texto).filter(Boolean).join(' ') || 'Socio sin nombre';
    const pagaron = obligados.filter((c) => conAporte.has(String(c.id)));
    const cuenta = (c) => {
        const suyas = filas.filter((r) => r.estado === ACTIVO && String(r.clientId) === String(c.id));
        const concepto = conceptoSugerido({ tieneAportePrevio: suyas.some((r) => r.anio && r.anio < anio), fechaIngreso: c.fechaIngreso, anio });
        const pagado = suyas.filter((r) => r.anio === anio).reduce((t, r) => t + r.valor, 0);
        const falta = anio >= 2026 ? Math.max(0, valorDelAporte(concepto, anio) - pagado) : null;
        return { id: c.id, nombre: nombre(c), cedula: texto(c.cedula), concepto, pagado, falta };
    };
    const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
    const pendientes = obligados.filter((c) => !conAporte.has(String(c.id))).map(cuenta).sort(porNombre);
    const incompletos = pagaron.map(cuenta).filter((c) => c.falta > 0).sort(porNombre);
    return { anio, obligados: obligados.length, pagaron: pagaron.length, pendientes, incompletos, totalFalta: [...pendientes, ...incompletos].reduce((t, c) => t + (c.falta || 0), 0) };
}

/** Cifras de las tarjetas, siempre de las filas ya filtradas. Activo + desactivado + otros = total. */
export function resumenAportes(filas) {
    const r = {
        registros: filas.length, activos: 0, totalActivo: 0, totalBrutoActivo: 0, desactivados: 0, totalDesactivado: 0,
        otros: 0, totalOtros: 0, porRevisar: 0, recargos: 0, totalRecargo: 0, repetidos: 0, socios: 0, promedioPorSocio: 0,
    };
    const socios = new Set();
    for (const f of filas) {
        if (f.estado === ACTIVO) {
            r.activos += 1; r.totalActivo += f.neto; r.totalBrutoActivo += f.valor;
            if (f.clientId != null) socios.add(String(f.clientId));
        } else if (f.estado === DESACTIVADO) { r.desactivados += 1; r.totalDesactivado += f.neto; }
        else { r.otros += 1; r.totalOtros += f.neto; }
        if (f.revisar.length) r.porRevisar += 1;
        if (f.recargo > 0) { r.recargos += 1; r.totalRecargo += f.recargo; }
        if (f.revisar.includes('repetido')) r.repetidos += 1;
    }
    r.socios = socios.size;
    r.promedioPorSocio = r.socios ? r.totalActivo / r.socios : 0;
    return r;
}

/** Aportes activos por año (neto y número de socios) para el gráfico, de más viejo a más nuevo. */
export function porAnio(filas) {
    const m = new Map();
    for (const f of filas) {
        if (f.estado !== ACTIVO || !f.anio) continue;
        const g = m.get(f.anio) || { anio: f.anio, total: 0, registros: 0, socios: new Set() };
        g.total += f.neto; g.registros += 1; if (f.clientId != null) g.socios.add(String(f.clientId));
        m.set(f.anio, g);
    }
    return [...m.values()].sort((a, b) => a.anio - b.anio)
        .map((g) => ({ anio: g.anio, etiqueta: String(g.anio), total: g.total, registros: g.registros, socios: g.socios.size }));
}

/** Una fila para el Excel: cifras exactas (el formato de pesos lo pone darFormatoPesos). */
export function filaExcel(f) {
    return {
        'Id_AI': f.externalId,
        'Customer_id': f.customerId,
        'Socio': f.socio,
        'Cédula': f.cedula,
        'Estatus del socio': f.estatusSocio,
        'Concepto': CONCEPTOS_APORTE[f.concepto] + (f.deUtilidades ? ' (de sus utilidades)' : ''),
        'Estado del aporte': f.estado,
        'Año del aporte': f.anio ?? '',
        'Fecha de pago': f.fecha,
        'Mes de pago': f.mesPago ? MESES_NOMBRE[f.mesPago - 1] : '',
        'Valor ($)': f.valor,
        'Neto para el socio ($)': f.neto,
        'Recargo heredado ($)': f.recargo,
        'Banco': f.banco,
        '# Transacción': f.transaccion,
        'Cuenta de origen': f.origen,
        'Por revisar': f.revisar.map((k) => REVISIONES.find((r) => r.value === k)?.label || k).join('; '),
    };
}
