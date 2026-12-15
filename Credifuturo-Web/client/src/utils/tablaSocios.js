// La tabla del módulo Socios (Lista de Socios): filas, revisión de datos, filtros y la «tabla dinámica».
// Pedido de Vladi (15 dic 2026): «valida la tabla convirtiéndola en una tabla dinámica interactiva incluyendo los
// colores corporativos». Sin React, para probarlo sin navegador (server/tests/tablaSocios.test.js).
//
// No inventa reglas: la revisión de cada campo es `validarSocio` de datosSocio.js (las mismas reglas del formulario
// «Registrar Nuevo Socio», PR 181), más dos cruces que solo se ven con toda la tabla: el fundador que no coincide con
// su fecha de ingreso y la cédula o el código repetidos.
//
// Tasa: la tabla, el filtro y el Excel usan la TASA DE PERFIL (porcentajePrestamo), la única que usan el Simulador y
// Nuevo Desembolso. La tasa del préstamo activo (porcentajeEfectivo con fuente 'loan') solo se muestra como aviso
// cuando es distinta. Antes el filtro y el Excel usaban la tasa efectiva y no cuadraban con lo que se veía.

import {
    ESTATUS, GENEROS, LIMITE_FUNDADOR, esFechaISO, fundadorPorFecha, limpiarTexto, nombrePropio, validarSocio,
} from './datosSocio.js';

const texto = (v) => (v === null || v === undefined ? '' : String(v));
const sinTildes = (s) => texto(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Fecha tal como la guarda la base: 'YYYY-MM-DD', a veces con la hora pegada. */
const fechaDe = (v) => texto(v).trim().slice(0, 10);
const numero = (v) => {
    if (v === null || v === undefined || texto(v).trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

export const SIN_DATO = 'Sin dato';

/** Lo que se marca como «por revisar». Cada fila puede tener varios. */
export const REVISIONES = [
    { value: 'cedula', label: 'Cédula o Customer ID' },
    { value: 'repetido', label: 'Cédula o código repetido' },
    { value: 'nombre', label: 'Nombre o apellidos' },
    { value: 'correo', label: 'Correo' },
    { value: 'fechas', label: 'Fecha de ingreso o de baja' },
    { value: 'estatus', label: 'Estatus fuera de la lista' },
    { value: 'fundador', label: 'Fundador distinto a su fecha' },
    { value: 'genero', label: 'Género' },
    { value: 'tasa', label: 'Tasa fuera de rango' },
    { value: 'otros', label: 'Ciudad, país, cargo o referido' },
];
const REVISION_DE_CAMPO = {
    cedula: 'cedula', customerId: 'cedula', name: 'nombre', surname1: 'nombre', surname2: 'nombre', email: 'correo',
    fechaIngreso: 'fechas', fechaBaja: 'fechas', estatus: 'estatus', socioFundador: 'fundador', genero: 'genero',
    porcentajePrestamo: 'tasa', ciudad: 'otros', pais: 'otros', cargo: 'otros', referido: 'otros',
};

export const TASAS = [
    { value: 'sin', label: 'Sin tasa asignada' },
    { value: 'igual', label: 'Con tasa de perfil' },
    { value: 'distinta', label: 'Préstamo a otra tasa' },
];

/**
 * Las vistas de la tabla dinámica y los filtros comparten estas dimensiones. `valor` lee el texto que se muestra y
 * por el que se filtra.
 */
export const DIMENSIONES = [
    { value: 'estatus', label: 'Estatus', valor: (f) => f.estatus || SIN_DATO },
    { value: 'tipo', label: 'Tipo de socio', valor: (f) => f.tipo || SIN_DATO },
    { value: 'fundador', label: 'Fundador', valor: (f) => (f.fundador === 'SI' ? 'Fundador' : f.fundador === 'NO' ? 'No fundador' : SIN_DATO) },
    { value: 'ciudad', label: 'Ciudad', valor: (f) => f.ciudad || SIN_DATO },
    { value: 'genero', label: 'Género', valor: (f) => f.generoTexto || SIN_DATO },
    { value: 'anioIngreso', label: 'Año de ingreso', valor: (f) => (f.anioIngreso ? String(f.anioIngreso) : SIN_DATO) },
    { value: 'junta', label: 'Cargo en la Junta', valor: (f) => f.cargo || 'Sin cargo' },
    { value: 'tasa', label: 'Tasa de préstamo', valor: (f) => TASAS.find((t) => t.value === f.tasaEstado)?.label || SIN_DATO },
    { value: 'datos', label: 'Datos', valor: (f) => (f.revisar.length ? 'Por revisar' : 'Completos') },
];
export const dimension = (clave) => DIMENSIONES.find((d) => d.value === clave) || null;
export const valorDe = (fila, clave) => dimension(clave)?.valor(fila) ?? SIN_DATO;

/** Una fila de la tabla a partir de un socio de `GET /admin/clients/list`. */
export function filaTabla(c, { hoy = null } = {}) {
    const fechaIngreso = fechaDe(c.fechaIngreso);
    const fechaBaja = fechaDe(c.fechaBaja);
    const nombre = [c.name, c.surname1, c.surname2].map(limpiarTexto).filter(Boolean).join(' ');
    const estatus = limpiarTexto(c.estatus);
    const generoCrudo = limpiarTexto(c.genero);
    const genero = GENEROS.find((g) => g.valor === generoCrudo.toUpperCase() || sinTildes(g.etiqueta) === sinTildes(generoCrudo));
    const fundador = limpiarTexto(c.socioFundador).toUpperCase();

    const perfil = numero(c.porcentajePrestamo);
    const tasaPerfil = perfil === null ? null : Number((perfil * 100).toFixed(4));
    const efectivo = numero(c.porcentajeEfectivo);
    const tasaPrestamo = c.porcentajeFuente === 'loan' && efectivo !== null ? efectivo : null;
    let tasaEstado = tasaPerfil === null ? 'sin' : 'igual';
    if (tasaPerfil !== null && tasaPrestamo !== null && Math.abs(tasaPrestamo - tasaPerfil) > 0.001) tasaEstado = 'distinta';

    // Las mismas reglas del formulario, sobre el registro tal como está guardado.
    const registro = { ...c, fechaIngreso, fechaBaja, estatus: c.estatus == null ? c.estatus : estatus };
    const errores = validarSocio(registro, { hoy });
    const revisar = Object.entries(errores).map(([campo, mensaje]) => ({ tipo: REVISION_DE_CAMPO[campo] || 'otros', campo, mensaje }));

    const esperado = esFechaISO(fechaIngreso) ? fundadorPorFecha(fechaIngreso) : null;
    if (!errores.socioFundador && esperado && fundador && fundador !== esperado) {
        revisar.push({
            tipo: 'fundador', campo: 'socioFundador',
            mensaje: esperado === 'SI'
                ? `Ingresó hasta el ${LIMITE_FUNDADOR.split('-').reverse().join('-')} y debería ser fundador.`
                : `Ingresó después del ${LIMITE_FUNDADOR.split('-').reverse().join('-')} y no debería ser fundador.`,
        });
    }

    return {
        id: c.id,
        customerId: limpiarTexto(c.customerId),
        cedula: limpiarTexto(c.cedula),
        nombre: nombre || 'Sin nombre',
        name: limpiarTexto(c.name),
        surname1: limpiarTexto(c.surname1),
        surname2: limpiarTexto(c.surname2),
        email: limpiarTexto(c.email),
        pais: nombrePropio(c.pais),
        ciudad: nombrePropio(c.ciudad),
        tipo: limpiarTexto(c.tipoCliente),
        fundador,
        fundadorEsperado: esperado,
        genero: genero?.valor || generoCrudo,
        generoTexto: genero?.etiqueta || generoCrudo,
        cargo: nombrePropio(c.cargo),
        referido: limpiarTexto(c.referido),
        fechaIngreso,
        fechaBaja,
        anioIngreso: esFechaISO(fechaIngreso) ? Number(fechaIngreso.slice(0, 4)) : null,
        estatus,
        estado: estatus === 'Activo' ? 'activo' : estatus === 'Desactivado' ? 'desactivado' : 'otro',
        tasaPerfil,
        tasaPrestamo,
        tasaEstado,
        revisar,
    };
}

/** Todas las filas, con los cruces que piden ver la tabla entera (cédula o código repetidos). */
export function filasTabla(clientes = [], opciones = {}) {
    const filas = clientes.map((c) => filaTabla(c, opciones));
    const repetidos = (clave) => {
        const n = new Map();
        filas.forEach((f) => { if (f[clave]) n.set(f[clave], (n.get(f[clave]) || 0) + 1); });
        return n;
    };
    const cedulas = repetidos('cedula');
    const codigos = repetidos('customerId');
    filas.forEach((f) => {
        if (f.cedula && cedulas.get(f.cedula) > 1) {
            f.revisar.push({ tipo: 'repetido', campo: 'cedula', mensaje: `La cédula ${f.cedula} está en ${cedulas.get(f.cedula)} socios.` });
        }
        if (f.customerId && codigos.get(f.customerId) > 1) {
            f.revisar.push({ tipo: 'repetido', campo: 'customerId', mensaje: `El Customer ID ${f.customerId} está en ${codigos.get(f.customerId)} socios.` });
        }
    });
    return filas;
}

/** Filtros vacíos: un arreglo por dimensión, más la búsqueda y los tipos de revisión. */
export const filtrosVacios = () => ({
    busqueda: '', revisar: [], ...Object.fromEntries(DIMENSIONES.map((d) => [d.value, []])),
});

export const cuantosFiltros = (f) => (texto(f.busqueda).trim() ? 1 : 0)
    + (f.revisar?.length ? 1 : 0)
    + DIMENSIONES.reduce((n, d) => n + (f[d.value]?.length ? 1 : 0), 0);

/**
 * Filtra las filas. Dentro de un filtro basta con una opción marcada (unión); entre filtros deben cumplirse todos
 * (intersección). Un filtro vacío no filtra.
 */
export function filtrarTabla(filas, filtros = {}) {
    const termino = sinTildes(filtros.busqueda).trim();
    const activos = DIMENSIONES.filter((d) => filtros[d.value]?.length).map((d) => [d, new Set(filtros[d.value])]);
    const revisar = new Set(filtros.revisar || []);
    return filas.filter((f) => {
        if (termino) {
            const enTexto = [f.nombre, f.cedula, f.customerId, f.email, f.ciudad, f.cargo].some((v) => sinTildes(v).includes(termino));
            if (!enTexto) return false;
        }
        for (const [d, set] of activos) if (!set.has(d.valor(f))) return false;
        if (revisar.size && !f.revisar.some((r) => revisar.has(r.tipo))) return false;
        return true;
    });
}

/** Opciones de un filtro, con cuántos socios hay en cada una (sobre todas las filas, no las filtradas). */
export function opcionesDe(filas, clave) {
    const n = new Map();
    filas.forEach((f) => { const v = valorDe(f, clave); n.set(v, (n.get(v) || 0) + 1); });
    return ordenarValores([...n.keys()], clave, n).map((v) => ({ value: v, label: v, hint: `${n.get(v)} ${n.get(v) === 1 ? 'socio' : 'socios'}` }));
}

const AL_FINAL = new Set([SIN_DATO, 'Sin cargo']);
/** Años en orden; lo demás de más a menos socios; «Sin dato» siempre al final. */
export function ordenarValores(valores, clave, conteo = new Map()) {
    return [...valores].sort((a, b) => {
        if (AL_FINAL.has(a) !== AL_FINAL.has(b)) return AL_FINAL.has(a) ? 1 : -1;
        if (clave === 'anioIngreso') return Number(a) - Number(b);
        if (clave === 'tasa') return TASAS.findIndex((t) => t.label === a) - TASAS.findIndex((t) => t.label === b);
        if (clave === 'estatus') {
            const ia = ESTATUS.indexOf(a); const ib = ESTATUS.indexOf(b);
            if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        }
        return (conteo.get(b) || 0) - (conteo.get(a) || 0) || String(a).localeCompare(String(b), 'es');
    });
}

/**
 * La tabla dinámica: cuenta socios cruzando dos dimensiones. Sin columna, una sola columna «Socios».
 * Devuelve las filas y columnas en orden, cada celda con su cuenta, y los totales.
 */
export function tablaDinamica(filas, claveFila, claveColumna = '') {
    const conteoFila = new Map();
    const conteoCol = new Map();
    const celdas = new Map();
    filas.forEach((f) => {
        const vf = valorDe(f, claveFila);
        const vc = claveColumna ? valorDe(f, claveColumna) : 'Socios';
        conteoFila.set(vf, (conteoFila.get(vf) || 0) + 1);
        conteoCol.set(vc, (conteoCol.get(vc) || 0) + 1);
        const k = `${vf}\u0000${vc}`;
        celdas.set(k, (celdas.get(k) || 0) + 1);
    });
    const columnas = claveColumna ? ordenarValores([...conteoCol.keys()], claveColumna, conteoCol) : ['Socios'];
    const valoresFila = ordenarValores([...conteoFila.keys()], claveFila, conteoFila);
    let maximo = 0;
    const cuerpo = valoresFila.map((vf) => {
        const cuentas = columnas.map((vc) => celdas.get(`${vf}\u0000${vc}`) || 0);
        cuentas.forEach((n) => { if (n > maximo) maximo = n; });
        return { valor: vf, cuentas, total: conteoFila.get(vf) };
    });
    return {
        columnas,
        filas: cuerpo,
        totalesColumna: columnas.map((vc) => conteoCol.get(vc) || 0),
        total: filas.length,
        maximo,
    };
}

/** Las cifras de las tarjetas, de las mismas filas que muestra la tabla. */
export function resumenTabla(filas) {
    const r = { socios: filas.length, activos: 0, desactivados: 0, otroEstatus: 0, fundadores: 0, sinTasa: 0, tasaDistinta: 0, porRevisar: 0 };
    filas.forEach((f) => {
        if (f.estado === 'activo') r.activos += 1;
        else if (f.estado === 'desactivado') r.desactivados += 1;
        else r.otroEstatus += 1;
        if (f.fundador === 'SI') r.fundadores += 1;
        if (f.tasaEstado === 'sin') r.sinTasa += 1;
        if (f.tasaEstado === 'distinta') r.tasaDistinta += 1;
        if (f.revisar.length) r.porRevisar += 1;
    });
    return r;
}

const ddmmaaaa = (iso) => (iso ? iso.split('-').reverse().join('-') : '');

/** Una fila del Excel. Mismas columnas de siempre (Tabla_Clientes) más «Por revisar»; la tasa es la de perfil. */
export const filaExcel = (f) => ({
    'Customer_id': f.customerId,
    'Nombre': f.name,
    '1 Apellido': f.surname1,
    '2 Apellido': f.surname2,
    'Estado': f.estatus,
    'Genero': f.generoTexto,
    'Pais': f.pais,
    'Ciudad': f.ciudad,
    'Tipo de Cliente': f.tipo,
    'Concatenar': f.nombre,
    'Socio Fundador': f.fundador,
    'Referido': f.referido,
    'Cargo': f.cargo,
    'Fecha de Ingreso': ddmmaaaa(f.fechaIngreso),
    'Fecha de baja': ddmmaaaa(f.fechaBaja),
    'Cedula': f.cedula,
    'Correo': f.email,
    '% Prestamo': f.tasaPerfil === null ? '' : f.tasaPerfil,
    'Por revisar': f.revisar.map((r) => r.mensaje).join(' | '),
});
