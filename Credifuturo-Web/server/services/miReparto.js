// ─── «Tu reparto»: lo que sale hacia el socio que no es de la Junta ─────────────
//
// Pedido de Vladi (13 dic 2026): el Reparto de Utilidades sale de beta para todos los socios, pero cada uno ve SOLO su
// rentabilidad; el reparto de todos es de la Junta. El reparto se sigue calculando completo en el servidor (hacen falta
// las bases de todos para el redondeo exacto y para la participación de cada uno), y de aquí sale únicamente:
//
//   · la fila del propio socio, con sus movimientos;
//   · cifras agregadas del fondo, que no dejan reconstruir la de nadie: cuánto ganó, cuánto se reparte, entre cuántos,
//     el promedio, el capital total y su rendimiento.
//
// Ni nombres, ni cédulas, ni la fila, el capital ni el descuento de ningún otro socio. Módulo puro, sin base de datos,
// para poder probarlo.

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
const suma = (filas, campo) => filas.reduce((t, f) => t + num(f[campo]), 0);

// Los campos de la fila propia que necesita la pantalla. Una lista cerrada y no `...fila`: si mañana la fila trae algo
// nuevo, no sale hacia el socio hasta que alguien decida que debe salir.
const CAMPOS_YO = [
    'id', 'participacion', 'utilidadBruta', 'aporteGeneral', 'descuentoIndividual', 'descuento', 'utilidad',
    'base', 'premioPermanencia', 'capitalApertura', 'capitalCierre', 'capitalBase', 'capitalPonderado', 'pesoEfectivo',
    'aperturaPermanente', 'ahorroPeriodo', 'fondoPeriodo', 'huboRetiro', 'distribucionNoContada', 'porMes', 'movimientos',
];

/**
 * La parte del socio y los agregados del fondo, a partir de un reparto completo (services/reparto.construirReparto).
 * @returns {{yo: object, fondo: object}|null}  null si el socio no participa del reparto (retirado o inactivo).
 */
function resumenMiReparto(r, userId) {
    const filas = r?.filas || [];
    const mi = filas.find((f) => f.id === userId);
    if (!mi) return null;

    const yo = Object.fromEntries(CAMPOS_YO.map((c) => [c, mi[c] === undefined ? null : mi[c]]));
    yo.premioPermanencia = Math.round(num(mi.premioPermanencia));
    yo.base = num(mi.base);
    yo.descuentoMotivo = mi.descuentoRegla?.motivo || '';

    const totalCapitalPonderado = num(r.totalCapitalPonderado);
    const totalCapitalBase = suma(filas, 'capitalBase');
    const totalRepartido = num(r.totalRepartido);
    const receptores = filas.filter((f) => num(f.utilidad) > 0).length;
    const fondo = {
        ganancia: num(r.ganancia),
        retenido: num(r.retenido),
        aRepartir: num(r.aRepartir),
        totalDescuentos: num(r.totalDescuentos),
        totalRepartido,
        // Lo que se queda en el fondo: la retención general más los descuentos.
        totalRetenido: num(r.retenido) + num(r.totalDescuentos),
        totalCapitalPonderado,
        totalCapitalBase,
        // Suma de las bases de reparto: el simulador la necesita para saber cuánto cambia la participación con un abono.
        totalBase: suma(filas, 'base'),
        socios: filas.length,
        receptores,
        sinParte: filas.filter((f) => num(f.base) > 0 && !(num(f.utilidad) > 0)).length,
        promedio: receptores > 0 ? totalRepartido / receptores : 0,
        rentabilidad: totalCapitalPonderado > 0 ? num(r.ganancia) / totalCapitalPonderado : null,
        rentabilidadSocios: totalCapitalPonderado > 0 ? totalRepartido / totalCapitalPonderado : null,
        // Lo que llega a los socios sobre lo que AHORRARON (no lo ponderado): es la vara con que se mide «Te rindió»,
        // así que es la única comparación justa entre el socio y el fondo.
        rendimientoSobreAhorro: totalCapitalBase > 0 ? totalRepartido / totalCapitalBase : null,
        cuadra: !!r.cuadra,
    };
    return { yo, fondo };
}

/**
 * El capital de un año, para el comparativo de rendimiento: lo que ahorró el socio y lo que ahorraron todos.
 * Se calcula sobre los socios cargados para ese año (cargarSociosParaReparto), sin repartir nada.
 */
function capitalDelAnio(socios, userId, anio) {
    const lista = socios || [];
    const mi = lista.find((s) => s.id === userId);
    return {
        anio: Number(anio),
        capitalBase: mi ? num(mi.capitalBase) : 0,
        capitalPonderado: mi ? num(mi.capitalPonderado) : 0,
        totalCapitalBase: suma(lista, 'capitalBase'),
        totalCapitalPonderado: suma(lista, 'capitalPonderado'),
    };
}

module.exports = { resumenMiReparto, capitalDelAnio, CAMPOS_YO };
