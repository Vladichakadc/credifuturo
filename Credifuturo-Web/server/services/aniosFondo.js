/**
 * Qué años existen para el fondo y cuáles mira el Panel Principal por defecto. Puro (sin base de datos) para
 * probarlo; la ruta `GET /admin/anios-fondo` y `/dashboard-stats` le pasan los años que leyeron.
 *
 * Por qué existe: el filtro de años del Panel Principal tenía la lista fija («año pasado, este, el próximo y el
 * siguiente») y por defecto miraba solo este año y el próximo. Hay préstamos con cuotas hasta 2028, así que la
 * tarjeta «Cartera Activa» y los intereses por cobrar dejaban fuera todo lo que vence en 2028 sin decirlo.
 *
 *   · Las opciones salen de los datos: del primer año con un movimiento al último año con una cuota programada.
 *   · El período por defecto va del año en curso al último año con una cuota SIN PAGAR, para que la cartera
 *     viva se vea completa. Si ya no quedara nada después de este año, es solo este año.
 *   · Varios años marcados son una UNIÓN de años, no un rango: marcar 2026 y 2028 no mete 2027.
 */

const esAnio = (a) => Number.isInteger(a) && a > 1990 && a < 2100;

/**
 * @param {object} p
 * @param {number[]} p.aniosConDatos         Años con algún movimiento (ahorros, desembolsos o cuotas).
 * @param {number|null} p.ultimoAnioPendiente  Último año con una cuota sin pagar (null si no queda ninguna).
 * @param {number} p.anioActual               Año en curso en Colombia.
 */
function aniosDelFondo({ aniosConDatos = [], ultimoAnioPendiente = null, anioActual }) {
    const validos = [...new Set((aniosConDatos || []).map(Number).filter(esAnio))];
    const ultimoPendiente = esAnio(Number(ultimoAnioPendiente)) ? Number(ultimoAnioPendiente) : null;
    const primero = Math.min(anioActual, ...validos);
    const ultimo = Math.max(anioActual, ...validos);
    // Seguida, sin huecos: un año sin movimientos en medio sigue siendo un año que se puede elegir.
    const anios = [];
    for (let a = primero; a <= ultimo; a++) anios.push(a);
    const hasta = ultimoPendiente && ultimoPendiente > anioActual ? ultimoPendiente : anioActual;
    const porDefecto = [];
    for (let a = anioActual; a <= hasta; a++) porDefecto.push(a);
    return { anios, anioActual, ultimoAnioPendiente: ultimoPendiente, porDefecto };
}

/**
 * Lee `?years=2026,2028` y devuelve los años válidos ordenados y sin repetir. Vacío o inválido → `porDefecto`.
 */
function leerAnios(param, porDefecto) {
    const lista = String(param ?? '')
        .split(',')
        .map((v) => parseInt(String(v).trim(), 10))
        .filter(esAnio);
    const unicos = [...new Set(lista)].sort((a, b) => a - b);
    return unicos.length ? unicos : [...porDefecto].sort((a, b) => a - b);
}

/**
 * Agrupa años en tramos seguidos: [2024, 2026, 2027, 2028] → [[2024, 2024], [2026, 2028]].
 * Con eso la consulta es un `BETWEEN` por tramo y no uno por año.
 */
function tramosDeAnios(anios) {
    const orden = [...new Set((anios || []).map(Number).filter(esAnio))].sort((a, b) => a - b);
    const tramos = [];
    for (const a of orden) {
        const ult = tramos[tramos.length - 1];
        if (ult && a === ult[1] + 1) ult[1] = a;
        else tramos.push([a, a]);
    }
    return tramos;
}

/**
 * Condición Sequelize para una columna de fecha (`YYYY-MM-DD`) dentro de los años marcados.
 * Las cuotas importadas guardan `YYYY-DD-MM`: el año sigue siendo lo primero, así que comparar
 * por texto entre `YYYY-01-01` y `YYYY-12-31` las incluye igual.
 */
function condicionAnios(Op, anios) {
    const tramos = tramosDeAnios(anios);
    if (!tramos.length) return undefined;
    const rangos = tramos.map(([de, a]) => ({ [Op.between]: [`${de}-01-01`, `${a}-12-31`] }));
    return rangos.length === 1 ? rangos[0] : { [Op.or]: rangos };
}

module.exports = { aniosDelFondo, leerAnios, tramosDeAnios, condicionAnios };
