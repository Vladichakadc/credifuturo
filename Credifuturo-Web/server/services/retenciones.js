/**
 * Lo retenido del reparto de utilidades — la parte pura, sin base de datos.
 *
 * La ruta (POST /reparto/retenciones) carga los socios, corre el reparto completo
 * con `construirReparto` y le pasa el resultado a `fotoDeRetencion`, que decide
 * qué cifras se guardan en la tabla RetencionesReparto. `totalizar` hace la suma
 * que muestra la tarjeta. Las dos viven aquí, separadas de la ruta, para poder
 * probarlas sin servidor (tests/retenciones.test.js).
 */

const { esPorSocio } = require('./reparto');

const entero = (n) => Math.max(0, Math.round(Number(n) || 0));

/**
 * Las cifras de una retención tal como quedaron al calcular el reparto.
 *
 * Lo retenido tiene dos caminos y aquí se suman los dos, porque los dos son
 * «el valor o % a descontar antes de repartir» que la Junta escribe en la misma
 * caja:
 *   · general  — sale de la bolsa antes de repartir (`resultado.retenido`).
 *   · porSocio — no sale de la bolsa: se le cobra a cada socio sobre su parte
 *                (`aporteGeneral` de cada fila). Con un valor fijo lo recaudado
 *                puede quedar por debajo de «valor × socios», así que se suma lo
 *                que de verdad se cobró, no lo teórico.
 *
 * Los descuentos INDIVIDUALES no entran: son decisiones sobre un socio concreto,
 * con su propio motivo, y no son la retención que se aplica a todos.
 */
function fotoDeRetencion(resultado, retencion) {
    const r = retencion || {};
    const ganancia = entero(resultado?.ganancia);
    const aporteDeTodos = (resultado?.filas || []).reduce((s, f) => s + entero(f.aporteGeneral), 0);
    const montoRetenido = Math.min(ganancia, entero(resultado?.retenido) + aporteDeTodos);
    return {
        tipo: r.tipo === 'valor' ? 'valor' : 'porcentaje',
        valor: Math.max(0, Number(r.valor) || 0),
        alcance: esPorSocio(r) ? 'porSocio' : 'general',
        destino: String(r.destino || '').trim().slice(0, 200),
        ganancia,
        montoRetenido,
        aRepartir: ganancia - montoRetenido,
    };
}

/**
 * ¿Es la misma decisión que la que ya está vigente? Si lo es, guardar el reparto
 * otra vez no escribe una fila nueva: el historial guardaría ruido, no decisiones.
 */
function esLaMisma(foto, vigente) {
    if (!vigente) return false;
    return foto.tipo === vigente.tipo
        && Number(foto.valor) === Number(vigente.valor)
        && foto.alcance === vigente.alcance
        && foto.destino === String(vigente.destino || '')
        && entero(foto.ganancia) === entero(vigente.ganancia)
        && entero(foto.montoRetenido) === entero(vigente.montoRetenido);
}

/**
 * La suma de lo retenido: solo las filas vigentes (una por año), para no contar
 * dos veces una decisión que se guardó más de una vez.
 */
function totalizar(filas = []) {
    const vigentes = filas.filter((f) => f.vigente !== false && f.vigente !== 0);
    const porAnio = vigentes
        .map((f) => ({
            anio: Number(f.anio),
            montoRetenido: entero(f.montoRetenido),
            ganancia: entero(f.ganancia),
            aRepartir: entero(f.aRepartir),
            destino: String(f.destino || ''),
            tipo: f.tipo,
            valor: Number(f.valor) || 0,
            alcance: f.alcance,
            fechaRegistro: f.fechaRegistro,
        }))
        .sort((a, b) => b.anio - a.anio);
    return {
        totalRetenido: porAnio.reduce((s, f) => s + f.montoRetenido, 0),
        totalGanancia: porAnio.reduce((s, f) => s + f.ganancia, 0),
        porAnio,
    };
}

/**
 * Lo retenido agrupado por destino, para las tarjetas «una por destino» de Nuestro Fondo y del Panel Principal
 * (pedido de Vladi, 13 dic 2026: «una tarjeta llamada como el nombre de destino y valor retenido»).
 *
 * Recibe `porAnio` de `totalizar` (solo filas vigentes, una por año). Los destinos se comparan sin mayúsculas ni
 * espacios de más, y conservan el nombre tal como se escribió la última vez. Un año sin destino escrito queda bajo
 * destino '' para que la pantalla lo llame «Sin destino». Los años con cero retenido no cuentan. Solo cifras del
 * fondo: ningún nombre de socio ni quién lo registró.
 */
function porDestino(porAnio = []) {
    const grupos = new Map();
    for (const f of porAnio) {
        const monto = entero(f.montoRetenido);
        if (monto <= 0) continue;
        const nombre = String(f.destino || '').trim().replace(/\s+/g, ' ');
        const clave = nombre.toLocaleLowerCase('es');
        const anio = Number(f.anio);
        let g = grupos.get(clave);
        if (!g) { g = { destino: nombre, total: 0, porAnio: [], ultimoAnio: anio }; grupos.set(clave, g); }
        g.total += monto;
        g.porAnio.push({ anio, montoRetenido: monto });
        if (anio >= g.ultimoAnio) { g.ultimoAnio = anio; g.destino = nombre; }
    }
    const destinos = [...grupos.values()].map((g) => ({
        ...g,
        porAnio: g.porAnio.sort((a, b) => b.anio - a.anio),
    }));
    // Primero el destino con más plata; a igual monto, el más reciente.
    destinos.sort((a, b) => b.total - a.total || b.ultimoAnio - a.ultimoAnio || a.destino.localeCompare(b.destino, 'es'));
    return { totalRetenido: destinos.reduce((s, g) => s + g.total, 0), destinos };
}

const SIN_RESERVA = { tipo: 'porcentaje', valor: 0, alcance: 'general', destino: '' };

/**
 * La reserva es una decisión de CADA año y se aplica al final (Vladi, 2 ene 2027: «también está prevista, pero a final
 * del año como se hizo en 2026»). Una regla guardada en un año anterior no descuenta nada: queda como `prevista` hasta
 * que el gerente la aplique (o la descarte) y guarde el reparto en el año en curso. El año va dentro de la regla (`anio`,
 * lo pone PUT /settings); las guardadas antes de existir ese dato usan el de su última actualización.
 */
function reservaDelAnio(regla, anioGuardada, anio) {
    const r = { ...SIN_RESERVA, ...(regla || {}) };
    const suAnio = Number(r.anio) || Number(anioGuardada) || anio;
    delete r.anio;
    if (suAnio >= anio) return { retencion: r, prevista: null };
    return { retencion: { ...SIN_RESERVA }, prevista: Number(r.valor) > 0 ? { ...r, anioAnterior: suAnio } : null };
}

module.exports = { reservaDelAnio, fotoDeRetencion, esLaMisma, totalizar, porDestino };
