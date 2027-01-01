/**
 * El rendimiento de la cuenta NU, año por año (1 ene 2027).
 *
 * El administrador edita UN solo número (`rentabilidadCajaNU`): lo que NU ha rendido en el año. Nada lo cerraba al
 * cambiar de año, así que el 1 de enero el acumulado de 2026 aparecía como ganancia de 2027 —que debe empezar en $0— y
 * 2026 quedaba sin cierre contra el cual comparar.
 *
 * Regla: el número vivo es del año en que se escribió por última vez (`updatedAt`, en hora de Colombia). Si ese año ya
 * terminó, ese número ES su cierre y el año en curso empieza en 0 hasta que el administrador escriba el primero. Un
 * cierre guardado a mano (`rentabilidadCajaNUCierre<año>`) siempre manda. No hace falta que nadie pulse nada ni que
 * corra una tarea el 31 de diciembre.
 *
 * `acumulado` es lo que NU ha dejado en la cuenta desde que la caja se lleva con esta fórmula (ANIO_INICIO_CAJA): la
 * ganancia vuelve a cero con el año, el dinero no. Es lo que se suma al «Disponible total».
 */
const { aISOFondo, anioFondo } = require('./fechaFondo');

const CLAVE_VIVA = 'rentabilidadCajaNU';
const claveCierre = (anio) => `rentabilidadCajaNUCierre${anio}`;
/** La caja (saldoEnBanco) cuenta préstamos y cuotas desde este año: lo anterior se migró del Excel ya liquidado. */
const ANIO_INICIO_CAJA = 2026;
// Semillas de cuando no hay nada guardado (las mismas que ya traía el panel).
const SEMILLA_VIVA = { valor: 543815, anio: 2026 };
const SEMILLA_CIERRES = { 2025: 1029139 };

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Pura. `ajustes`: filas `{key, value, updatedAt}` de AppSettings que empiezan por `rentabilidadCajaNU`.
 * @returns {{actual:number, actualizado:any, acumulado:number, deAnio:(a:number)=>number, tieneCierre:(a:number)=>boolean, porCerrar:null|{anio:number,valor:number}}}
 */
function resolverNU(ajustes, anioActual) {
    const cierres = new Map(Object.entries(SEMILLA_CIERRES).map(([a, v]) => [Number(a), v]));
    for (const s of ajustes || []) {
        const m = /^rentabilidadCajaNUCierre(\d{4})$/.exec(String(s.key));
        if (m) cierres.set(Number(m[1]), num(s.value));
    }
    const fila = (ajustes || []).find((s) => s.key === CLAVE_VIVA);
    const vivo = fila ? num(fila.value) : SEMILLA_VIVA.valor;
    const anioVivo = fila ? (fila.updatedAt ? Number(aISOFondo(fila.updatedAt).slice(0, 4)) : anioActual) : SEMILLA_VIVA.anio;

    const esDeEsteAnio = anioVivo >= anioActual;
    const porCerrar = !esDeEsteAnio && !cierres.has(anioVivo) ? { anio: anioVivo, valor: vivo } : null;
    if (porCerrar) cierres.set(anioVivo, vivo);
    const actual = esDeEsteAnio ? vivo : 0;

    let acumulado = actual;
    for (const [a, v] of cierres) if (a >= ANIO_INICIO_CAJA && a < anioActual) acumulado += v;

    return {
        actual,
        actualizado: esDeEsteAnio && fila ? fila.updatedAt || null : null,
        acumulado,
        deAnio: (a) => (Number(a) === anioActual ? actual : cierres.get(Number(a)) || 0),
        tieneCierre: (a) => cierres.has(Number(a)),
        porCerrar,
    };
}

async function leerNU(anioActual = anioFondo()) {
    const AppSetting = require('../models/AppSetting');
    const { Op } = require('sequelize');
    return resolverNU(await AppSetting.findAll({ where: { key: { [Op.like]: `${CLAVE_VIVA}%` } } }), anioActual);
}

/** Antes de escribir el primer NU del año nuevo: deja guardado el cierre del año que ese número tapaba. */
async function cerrarAnioAnterior(anioActual = anioFondo()) {
    const { porCerrar } = await leerNU(anioActual);
    if (!porCerrar) return null;
    const AppSetting = require('../models/AppSetting');
    await AppSetting.upsert({ key: claveCierre(porCerrar.anio), value: String(porCerrar.valor) });
    console.log(`[nu] cierre de ${porCerrar.anio} guardado: ${porCerrar.valor}`);
    return porCerrar;
}

module.exports = { resolverNU, leerNU, cerrarAnioAnterior, CLAVE_VIVA, claveCierre, ANIO_INICIO_CAJA };
