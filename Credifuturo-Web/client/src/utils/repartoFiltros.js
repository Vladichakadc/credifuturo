// Los filtros del Reparto de Utilidades, de selección múltiple (pedido de Vladi, 15 dic 2026).
//
// Módulo puro (sin React), para probarlo desde server/tests como los demás utils del cliente. Solo decide QUÉ
// FILAS se ven: no toca ninguna cifra del reparto. Las partes las calcula construirReparto sobre TODOS los
// socios, antes de filtrar, así que filtrar nunca cambia lo que le corresponde a nadie.
//
// Regla de combinación (la misma de MultiSelect en toda la app):
//   · dentro de un filtro, las opciones marcadas se suman (unión): «Con descuento» + «Queda en cero» = los dos;
//   · entre filtros distintos se cruzan (intersección): «Con descuento» y «Llegó tarde» = los que son las dos cosas;
//   · un filtro sin nada marcado no filtra.

/** Situación del socio en el reparto. Un socio puede estar en varias a la vez. */
export const SITUACIONES = [
    { value: 'completo', label: 'Recibe su parte completa', prueba: (f) => f.utilidad > 0 && !(f.descuento > 0) },
    { value: 'descuento', label: 'Con descuento o aporte', prueba: (f) => f.descuento > 0 },
    { value: 'cero', label: 'Queda en cero por descuento', prueba: (f) => f.base > 0 && !(f.utilidad > 0) },
    { value: 'premio', label: 'Conservó capital (premio)', prueba: (f) => f.premioPermanencia > 0 },
    { value: 'retiro', label: 'Retiró en el año', prueba: (f) => f.distribucionNoContada > 0 || f.huboRetiro === true },
    { value: 'sinBase', label: 'Sin capital que cuente', prueba: (f) => !(f.base > 0) },
];

/** Cuánto tiempo estuvo trabajando su ahorro: el peso efectivo de la tabla. */
export const TIEMPOS = [
    { value: 'todo', label: 'Todo el año (80 % o más)', prueba: (f) => peso(f) >= 0.8 },
    { value: 'mayor', label: 'Buena parte (50 a 79 %)', prueba: (f) => peso(f) >= 0.5 && peso(f) < 0.8 },
    { value: 'menor', label: 'Poco tiempo (25 a 49 %)', prueba: (f) => peso(f) >= 0.25 && peso(f) < 0.5 },
    { value: 'tarde', label: 'Llegó tarde (menos de 25 %)', prueba: (f) => peso(f) < 0.25 },
];

/** En qué cuarto del reparto está, contando de mayor a menor parte entre todos los socios. */
export const CUARTOS = [
    { value: 1, label: 'El 25 % que más recibe' },
    { value: 2, label: 'Segundo cuarto' },
    { value: 3, label: 'Tercer cuarto' },
    { value: 4, label: 'El 25 % que menos recibe' },
];

/** Cuándo entró al fondo. */
export const INGRESOS = [
    { value: 'nuevo', label: 'Ingresó este año' },
    { value: 'antiguo', label: 'Ingresó antes' },
];

const peso = (f) => Number(f.pesoEfectivo) || 0;

/** Año de ingreso del socio, o null si no está registrado. */
const anioIngreso = (f) => {
    const m = /^(\d{4})/.exec(String(f.fechaIngreso || ''));
    return m ? Number(m[1]) : null;
};

/**
 * El cuarto de cada socio, sobre la lista completa (no sobre la filtrada: si no, «el 25 % que más recibe» cambiaría
 * al buscar a alguien). Se ordena por lo que recibe, igual que la tabla. Devuelve Map id → 1..4.
 */
export function cuartosDe(filas = []) {
    const orden = [...filas].sort((a, b) => (b.utilidad || 0) - (a.utilidad || 0));
    const n = orden.length;
    const mapa = new Map();
    orden.forEach((f, i) => mapa.set(f.id, n > 0 ? Math.min(4, Math.floor((i * 4) / n) + 1) : 1));
    return mapa;
}

export const FILTROS_VACIOS = Object.freeze({ socios: [], situaciones: [], tiempos: [], cuartos: [], ingresos: [] });

/** Cuántos filtros están puestos (un filtro con algo marcado cuenta uno). */
export const contarFiltrosReparto = (filtros = FILTROS_VACIOS) =>
    Object.keys(FILTROS_VACIOS).reduce((n, k) => n + ((filtros[k] || []).length > 0 ? 1 : 0), 0);

/**
 * Las filas que dejan ver los filtros, en el mismo orden en que llegan.
 * @param {object[]} filas   reparto.filas
 * @param {object}   filtros { socios, situaciones, tiempos, cuartos, ingresos } — arreglos de valores
 * @param {object}   opciones { anio } — el año del reparto, para «Ingresó este año»
 */
export function filtrarFilas(filas = [], filtros = FILTROS_VACIOS, { anio = null } = {}) {
    const f0 = { ...FILTROS_VACIOS, ...(filtros || {}) };
    const socios = new Set(f0.socios.map(String));
    const sit = SITUACIONES.filter((s) => f0.situaciones.includes(s.value));
    const tie = TIEMPOS.filter((t) => f0.tiempos.includes(t.value));
    const cua = new Set(f0.cuartos.map(Number));
    const ing = new Set(f0.ingresos);
    const cuartos = cua.size ? cuartosDe(filas) : null;

    return filas.filter((f) => {
        if (socios.size && !socios.has(String(f.id))) return false;
        if (sit.length && !sit.some((s) => s.prueba(f))) return false;
        if (tie.length && !tie.some((t) => t.prueba(f))) return false;
        if (cuartos && !cua.has(cuartos.get(f.id))) return false;
        if (ing.size) {
            const a = anioIngreso(f);
            const nuevo = a != null && anio != null && a === Number(anio);
            if (!ing.has(nuevo ? 'nuevo' : 'antiguo')) return false;
        }
        return true;
    });
}

/**
 * Las opciones de cada filtro, con cuántos socios hay en cada una (el número va en la pista de la opción, para
 * que se vea antes de marcar si una opción deja la tabla vacía). Los conteos son sobre todos los socios.
 */
export function opcionesFiltros(filas = [], { anio = null } = {}) {
    const contar = (prueba) => filas.filter(prueba).length;
    const pista = (n) => `${n} ${n === 1 ? 'socio' : 'socios'}`;
    const cuartos = cuartosDe(filas);
    return {
        socios: [...filas]
            .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName), 'es'))
            .map((f) => ({ value: f.id, label: f.fullName, hint: f.cedula ? `C.C. ${f.cedula}` : undefined })),
        situaciones: SITUACIONES.map((s) => ({ value: s.value, label: s.label, hint: pista(contar(s.prueba)) })),
        tiempos: TIEMPOS.map((t) => ({ value: t.value, label: t.label, hint: pista(contar(t.prueba)) })),
        cuartos: CUARTOS.map((c) => ({ value: c.value, label: c.label, hint: pista(filas.filter((f) => cuartos.get(f.id) === c.value).length) })),
        ingresos: INGRESOS.map((i) => ({
            value: i.value,
            label: i.label,
            hint: pista(filtrarFilas(filas, { ingresos: [i.value] }, { anio }).length),
        })),
    };
}
