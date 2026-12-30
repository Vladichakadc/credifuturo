// ─── «Repartir» socio a socio y «Ajustes de ganancias» (pedido de Vladi, 30 dic 2026) ───────────────────────────────
// Lo que decide la pantalla, sin React: en qué estado está cada socio frente al reparto, cuánto suma lo marcado y si el
// aporte anual que se escribió vale. Las reglas de fondo viven en el servidor (server/services/ajustesGanancias.js);
// `validarAporte` es su espejo para avisar al escribir, y el servidor vuelve a validar al guardar.

/**
 * El estado de cada socio con utilidad.
 *   · con-ajuste: parte de su utilidad fue al aporte anual; su línea de ahorro la mantiene el ajuste.
 *   · con-deuda:  tiene una penalización por ahorro atrasado sin descontar: va primero.
 *   · repartido:  ya tiene su línea de ahorro del reparto.
 *   · pendiente:  nadie ha decidido todavía qué pasa con su utilidad.
 *
 * @param {{filas:Array, deudas:object|null, ajustes:object|null}} p
 */
export function estadoDelSocio({ filas = [], deudas = null, ajustes = null } = {}) {
    const pendientes = new Map((deudas?.pendientes || []).map((d) => [d.clientId, d]));
    const descontadoPor = new Map();
    for (const d of deudas?.descontadas || []) descontadoPor.set(d.clientId, (descontadoPor.get(d.clientId) || 0) + (Number(d.monto) || 0));
    const conAjuste = new Map((ajustes?.conAjuste || []).map((a) => [a.clientId, a]));
    const repartido = new Map((ajustes?.repartido || []).map((r) => [r.clientId, r.monto]));

    return filas.map((f) => {
        const utilidad = Math.round(Number(f.utilidad) || 0);
        const ajuste = conAjuste.get(f.id);
        const deuda = pendientes.get(f.id);
        const descontado = descontadoPor.get(f.id) || 0;
        let estado = 'pendiente';
        if (ajuste) estado = 'con-ajuste';
        else if (deuda) estado = 'con-deuda';
        else if (repartido.has(f.id)) estado = 'repartido';
        return {
            id: f.id,
            nombre: f.fullName || f.nombre || `Socio ${f.id}`,
            utilidad,
            estado,
            penalizacionPendiente: deuda ? deuda.penalizacion : 0,
            descontado,
            // Lo que puede ir al aporte anual tiene que ser MENOR que esto.
            disponible: utilidad - descontado,
            aporteAnual: ajuste ? ajuste.aporteAnual : 0,
            repartido: repartido.has(f.id) ? repartido.get(f.id) : null,
            // Un socio con ajuste o con penalización sin descontar no se reparte «tal cual».
            puedeMarcarse: estado !== 'con-ajuste' && estado !== 'con-deuda',
        };
    });
}

/** Cuántos socios hay marcados (entre los que se pueden marcar) y cuánto suman sus utilidades. */
export function resumenDeSeleccion(porSocio = [], marcados = new Set()) {
    const elegidos = porSocio.filter((s) => s.puedeMarcarse && marcados.has(s.id));
    return { cuantos: elegidos.length, total: elegidos.reduce((t, s) => t + s.utilidad, 0) };
}

/**
 * Espejo de `validarAporte` del servidor. Devuelve el aporte en pesos enteros o el motivo por el que no vale.
 * @returns {{ok:true, aporte:number}|{ok:false, error:string}}
 */
export function validarAporte(texto, disponible) {
    const crudo = typeof texto === 'string' ? texto.trim() : texto;
    if (crudo === '' || crudo === null || crudo === undefined) return { ok: false, error: 'Escribe el valor del aporte anual.' };
    const n = Number(crudo);
    if (!Number.isFinite(n)) return { ok: false, error: 'El aporte anual no es un número válido.' };
    if (!Number.isInteger(n)) return { ok: false, error: 'El aporte anual va en pesos enteros, sin decimales.' };
    if (n <= 0) return { ok: false, error: 'El aporte anual debe ser mayor que cero.' };
    if (n > 99999999) return { ok: false, error: 'El aporte anual no puede superar $99.999.999.' };
    const tope = Math.floor(Number(disponible) || 0);
    if (!(n < tope)) return { ok: false, error: 'Debe ser menor que su utilidad disponible.' };
    return { ok: true, aporte: n };
}

/** Lo que queda del socio si se aplica el aporte: la línea de ahorro y lo que realmente le queda tras la penalización. */
export function efectoDelAporte({ utilidad, descontado = 0, aporte }) {
    const u = Math.round(Number(utilidad) || 0);
    const a = Math.max(0, Math.round(Number(aporte) || 0));
    const pen = Math.max(0, Math.round(Number(descontado) || 0));
    return { ahorro: u - a, aporte: a, neto: u - a - pen };
}

/**
 * El cuadre de los socios con ajuste: ahorro + aporte anual = su utilidad, y la diferencia tiene que ser cero.
 * @param {Array<{utilidad:number, aporteAnual:number, repartido:number|null}>} ajustados
 */
export function cuadreDeAjustes(ajustados = []) {
    const utilidad = ajustados.reduce((t, s) => t + s.utilidad, 0);
    const aporte = ajustados.reduce((t, s) => t + s.aporteAnual, 0);
    const ahorro = ajustados.reduce((t, s) => t + (s.repartido ?? 0), 0);
    return { utilidad, aporte, ahorro, diferencia: utilidad - aporte - ahorro };
}

/** Los filtros de estado de la pantalla de ajustes. */
export const FILTROS_AJUSTES = [
    { id: 'todos', etiqueta: 'Todos' },
    { id: 'pendiente', etiqueta: 'Pendientes' },
    { id: 'con-ajuste', etiqueta: 'Con ajuste' },
    { id: 'repartido', etiqueta: 'Repartidos' },
    { id: 'con-deuda', etiqueta: 'Con penalización' },
];

export const filtrarPorEstado = (porSocio, filtro) => (filtro === 'todos' ? porSocio : porSocio.filter((s) => s.estado === filtro));

/**
 * El cuadre de todo el reparto, el asiento doble que pidió el gerente: lo que se asigna a los socios (sus utilidades)
 * es igual a lo que ya entró a sus ahorros, más lo que fue a aporte anual, más lo que todavía no se acredita. La
 * diferencia debe ser cero; si no lo es, hay socios cuya línea quedó desactualizada (la ganancia cambió después de
 * repartir) y basta repartirlos de nuevo.
 * @param {Array} porSocio salida de estadoDelSocio
 */
export function cuadreDelReparto(porSocio = []) {
    let utilidades = 0; let ahorro = 0; let aporte = 0; let pendiente = 0;
    for (const s of porSocio) {
        utilidades += s.utilidad;
        aporte += s.aporteAnual || 0;
        if (s.estado === 'repartido' || s.estado === 'con-ajuste') ahorro += s.repartido ?? 0;
        else pendiente += s.utilidad;
    }
    const diferencia = utilidades - ahorro - aporte - pendiente;
    const desactualizados = porSocio.filter((s) => (s.estado === 'repartido' && s.repartido !== s.utilidad)
        || (s.estado === 'con-ajuste' && (s.repartido ?? 0) + (s.aporteAnual || 0) !== s.utilidad)).length;
    return { utilidades, ahorro, aporte, pendiente, diferencia, desactualizados };
}
