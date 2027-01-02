/**
 * Los repartos de utilidades YA REGISTRADOS en los ahorros de los socios, de todos los años (pedido de Vladi, 31 dic 2026).
 *
 * Qué cuenta como reparto registrado, y de qué año es:
 *   · «utilidad»     la línea de distribución que dejó «Repartir» o el ajuste de ganancias, o una distribución histórica
 *                    importada («Distribucion Intereses Ahorros Mensuales», p. ej. la de 2025).
 *   · «aporteAnual»  la parte de la utilidad que el socio llevó al aporte anual (estado «Aporte Anual» con marca AJUSTE-<año>; el que paga con su dinero no es reparto).
 *   · «penalizacion» el «Descuento Total Anual Penalizacion» que se saca de la utilidad (importe negativo).
 *   El año es el del reparto: lo dice el número de transacción (REPARTO-/AJUSTE-/PENALIZACION-<año>); en las líneas
 *   importadas, el período que acreditan (anioAbonado, luego year, luego la fecha).
 *
 * Esas líneas están en el patrimonio de los socios (son ahorro), pero la utilidad que reparten ya cuenta como ganancia
 * del fondo: mostrarlas dentro del patrimonio la contaría dos veces. `total` es lo que hay que restar del patrimonio.
 * Puro, sin base de datos: la ruta carga las filas.
 */
const ahorros = require('./ahorros');
const ajustes = require('./ajustesGanancias');

const ORIGEN_REPARTIR = 'Repartir';
const MARCA = /^(REPARTO|AJUSTE|PENALIZACION)-(\d{4})$/;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** 'utilidad' | 'aporteAnual' | 'penalizacion' | null (no es un reparto). */
function tipoDeReparto(fila) {
    const origen = String(fila?.origen || '');
    const status = fila?.status;
    if (origen === ajustes.ORIGEN_PENALIZACION) return 'penalizacion';
    if (origen === ajustes.ORIGEN_AJUSTE) return ajustes.esAporteAnual(status) ? 'aporteAnual' : 'utilidad';
    if (origen === ORIGEN_REPARTIR) return 'utilidad';
    // Un aporte anual que el socio pagó de su bolsillo NO es reparto: solo cuenta el que lleva la marca del ajuste.
    if (ajustes.esAporteAnual(status)) return /^AJUSTE-\d{4}$/.test(String(fila?.numeroTransaccion || '')) ? 'aporteAnual' : null;
    if (ahorros.esDistribucionDeUtilidades(status)) return 'utilidad';
    if (norm(status).includes('descuento total anual')) return 'penalizacion';
    return null;
}

/** El año del reparto al que pertenece la fila, o null si no se puede leer. */
function anioDeReparto(fila) {
    const m = MARCA.exec(String(fila?.numeroTransaccion || ''));
    if (m) return Number(m[2]);
    const y = Number(fila?.anioAbonado) || Number(fila?.year) || Number(String(fila?.date || '').slice(0, 4));
    return Number.isInteger(y) && y > 1999 ? y : null;
}

const redondear = (n) => Math.round(Number(n) || 0);

/**
 * @param {Array} filas  Savings con `clientId`, `amount`, `status`, `origen`, `numeroTransaccion`, `anioAbonado`, `year`, `date`
 * @returns {{total:number, porTipo:{utilidad,aporteAnual,penalizacion}, porAnio:Array<{anio,utilidad,aporteAnual,penalizacion,neto,socios}>}}
 *   `total` = suma de todo lo registrado, de todos los años (lo que el patrimonio trae de reparto).
 */
function resumirRepartos(filas) {
    const porAnio = new Map();
    let total = 0;
    // Lo mismo por tipo, de todos los años y de las filas sin año legible también: es lo que cada tarjeta del panel
    // debe restar para no mostrar la utilidad repartida dentro de «Ahorros mensuales» / «Base patrimonial».
    const porTipo = { utilidad: 0, aporteAnual: 0, penalizacion: 0 };
    for (const f of filas || []) {
        const tipo = tipoDeReparto(f);
        if (!tipo) continue;
        const anio = anioDeReparto(f);
        const v = Number(f.amount) || 0;
        total += v;
        porTipo[tipo] += v;
        if (anio == null) continue;
        const a = porAnio.get(anio) || { anio, utilidad: 0, aporteAnual: 0, penalizacion: 0, neto: 0, _socios: new Set() };
        a[tipo] += v;
        a.neto += v;
        a._socios.add(f.clientId);
        porAnio.set(anio, a);
    }
    const lista = [...porAnio.values()].sort((x, y) => y.anio - x.anio).map(({ _socios, ...a }) => ({
        ...a, utilidad: redondear(a.utilidad), aporteAnual: redondear(a.aporteAnual),
        penalizacion: redondear(a.penalizacion), neto: redondear(a.neto), socios: _socios.size,
    }));
    return { total: redondear(total), porAnio: lista, porTipo: { utilidad: redondear(porTipo.utilidad), aporteAnual: redondear(porTipo.aporteAnual), penalizacion: redondear(porTipo.penalizacion) } };
}

/** El detalle de un año: una fila por socio con lo que se le registró. */
function repartoDelAnioPorSocio(filas, anio, nombres = new Map()) {
    const porSocio = new Map();
    for (const f of filas || []) {
        const tipo = tipoDeReparto(f);
        if (!tipo || anioDeReparto(f) !== Number(anio)) continue;
        const s = porSocio.get(f.clientId) || { clientId: f.clientId, nombre: nombres.get(f.clientId) || `Socio ${f.clientId}`, utilidad: 0, aporteAnual: 0, penalizacion: 0, neto: 0 };
        const v = Number(f.amount) || 0;
        s[tipo] += v; s.neto += v;
        porSocio.set(f.clientId, s);
    }
    return [...porSocio.values()].map((s) => ({
        ...s, utilidad: redondear(s.utilidad), aporteAnual: redondear(s.aporteAnual),
        penalizacion: redondear(s.penalizacion), neto: redondear(s.neto),
    })).sort((a, b) => b.neto - a.neto || a.nombre.localeCompare(b.nombre));
}

module.exports = { tipoDeReparto, anioDeReparto, resumirRepartos, repartoDelAnioPorSocio };
