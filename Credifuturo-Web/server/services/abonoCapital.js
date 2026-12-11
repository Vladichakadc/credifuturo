/**
 * Aplicación de abonos extraordinarios a capital sobre cronogramas ya
 * registrados: detección, reajuste, auditoría y reversión.
 *
 * ── EL PROBLEMA QUE RESUELVE ─────────────────────────────────────────
 *
 * Que un socio pague por encima de su cuota es un hecho que queda en la base
 * el día del pago, pero hasta ahora el recálculo solo se disparaba si alguien
 * volvía a guardar esa cuota desde la pantalla de pagos. Los pagos ya
 * registrados —los que se hicieron antes de que la función existiera, o los
 * que entraron por otra ruta— quedaban con su excedente sin aplicar: el socio
 * había entregado capital y seguía pagando intereses sobre él.
 *
 * Este servicio cierra ese hueco. Interroga las propias cifras del cronograma
 * para saber qué abonos siguen sin aplicar, rehace el plan de pagos completo
 * con la ley del crédito y deja registrado el estado anterior de cada fila que
 * toca, de modo que la operación sea reversible.
 *
 * ── POR QUÉ GUARDA EL ESTADO ANTERIOR ────────────────────────────────
 *
 * Reescribe la deuda registrada de personas reales, y en producción no existe
 * hoy una ruta de restauración: los respaldos son exportes .xlsx y los
 * endpoints de mantenimiento no están montados por falta de SETUP_KEY. Sin un
 * punto de retorno, un error en este código sería definitivo. Con él, cada
 * reajuste se puede deshacer fila por fila.
 */

const { Op } = require('sequelize');
const sequelize = require('../config/database');
const LoanPayment = require('../models/LoanPayment');
const AbonoAplicado = require('../models/AbonoAplicado');
// Se registra arriba, no dentro de las funciones: el modelo tiene que estar
// definido antes de que corra sequelize.sync(), o su tabla no se crea.
const AppSetting = require('../models/AppSetting');
const DisbursedLoan = require('../models/DisbursedLoan');
const {
    REDUCIR_PLAZO, REDUCIR_CUOTA, TOLERANCIA,
    analizarCronograma, planificarReajuste, planificarPagoAdelantado,
    esPagoDeCuotasCompletas, aplicarCambiosAFilas, saldoPorPago,
    abonosSinAplicar, ordenarCuotas,
} = require('./amortizacion');

// Columnas que el reajuste puede tocar. Todo lo demás —estado, lo que el socio
// pagó, la fecha— es un hecho registrado y no se reescribe.
const COLUMNAS = ['saldoInicial', 'valorInteresesAmortizados', 'valorCuotaVariable', 'saldoFinal'];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const redondear = (n) => parseFloat(num(n).toFixed(2));
const pesos = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;

/**
 * Una cuota como objeto plano. Las filas que devuelve Sequelize son instancias
 * con captadores: copiarlas con `{ ...fila }` se lleva sus tripas internas y no
 * sus columnas, así que lo que se simula sobre copias tiene que partir de aquí.
 */
const aPlano = (fila) => (fila && typeof fila.toJSON === 'function' ? fila.toJSON() : fila);

// Por debajo de este importe el abono se aplica igual —la deuda tiene que
// quedar exacta—, pero no se le publica un informe al socio. Quien consigna
// $160.000 sobre una cuota de $154.286 está redondeando, no abonando a capital,
// y un informe mensual por cada redondeo entierra los que sí importan.
const UMBRAL_INFORME = 20000;

// La nota que `aplicarPlan` antepone a las observaciones de la cuota abonada.
// Se necesita reconocerla para retirarla cuando el reajuste se revierte.
const NOTA_ABONO = /^Abono extraordinario de \$[\d.]+ a capital · reducción de (?:cuota|plazo)\.\s*/;

/**
 * La nota de una cuota abonada. Lleva lo que se pagó de más EN ESA CUOTA, no lo
 * que aplicó el reajuste entero: está escrita sobre la cuota y se lee junto a
 * su valor y a lo pagado, así que tiene que ser la resta de esos dos.
 */
const notaDeAbono = (importe, politica) => `Abono extraordinario de ${pesos(importe)} a capital · `
    + `${politica === REDUCIR_CUOTA ? 'reducción de cuota' : 'reducción de plazo'}.`;

/** El resumen que guardó un reajuste, o un objeto vacío si no se puede leer. */
function resumenDe(registro) {
    try { return JSON.parse((registro && registro.resumen) || '{}') || {}; } catch { return {}; }
}

/**
 * Lo que aplicó un reajuste y lo que el préstamo llevaba abonado al aplicarlo.
 *
 * Cada reajuste guarda en `excedente` lo que ÉL aplicó y en
 * `resumen.excedenteAcumulado` el total del crédito. Los anteriores a octubre de
 * 2026 guardaban el acumulado en `excedente` y no llevan esa marca; su parte se
 * obtiene restando lo que ya llevaba aplicado el reajuste que seguía vigente
 * cuando se crearon. `corregirExcedentesAcumulados` los reescribe al arrancar;
 * esto existe para que la lectura sea la misma aunque esa pasada no haya corrido.
 *
 * `delPrestamo` son todos los reajustes del mismo préstamo, en cualquier estado.
 */
function cifrasDeRegistro(registro, delPrestamo = []) {
    const propioGuardado = num(registro.excedente);
    if (registro.politica === 'pago-adelantado') return { propio: propioGuardado, acumulado: propioGuardado, legado: false };

    const resumen = resumenDe(registro);
    if (resumen.excedenteAcumulado !== undefined && resumen.excedenteAcumulado !== null) {
        return { propio: propioGuardado, acumulado: num(resumen.excedenteAcumulado), legado: false };
    }

    const creado = new Date(registro.createdAt).getTime();
    const previo = delPrestamo
        .filter((r) => r.id < registro.id && r.politica !== 'pago-adelantado'
            && (!r.revertidoEn || new Date(r.revertidoEn).getTime() > creado))
        .sort((a, b) => b.id - a.id)[0];
    const yaAplicado = previo ? cifrasDeRegistro(previo, delPrestamo).acumulado : 0;
    const propio = redondear(propioGuardado - yaAplicado);
    return { propio: propio > 0 ? propio : propioGuardado, acumulado: propioGuardado, legado: true };
}

/**
 * El año en Colombia, no el del reloj del servidor.
 *
 * El contenedor de producción corre en UTC mientras el fondo opera en
 * America/Bogota. Entre las 19:00 del 31 de diciembre y la medianoche, el
 * servidor ya cree que es enero: un barrido lanzado en esa franja daría por
 * cerrado el ejercicio que aún está corriendo y no aplicaría nada.
 */
function anioBogota(fecha = new Date()) {
    return parseInt(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric' }).format(fecha), 10);
}

const anioDe = (cuota) => parseInt(String(cuota.fechaPagoMax || '').slice(0, 4), 10);

/**
 * ¿Un faltante en esta cuota todavía se puede completar con dinero de hoy?
 * Los ejercicios cerrados ya repartieron sus intereses, y las cargas históricas
 * traen cuotas «pagadas» de menos que nadie va a cobrar: si contaran como atrasos,
 * el primer pago de más del socio se iría a «completarlas» en vez de abonar a capital.
 * Una fecha ilegible no excluye (no se inventa un cierre).
 */
const atrasoDelPeriodo = (anio) => (cuota) => {
    const a = anioDe(cuota);
    return !Number.isFinite(a) || a >= anio;
};

const CLAVE_POLITICA = (idVm) => `abono.politica.${idVm}`;

const politicaValida = (v) => (v === REDUCIR_PLAZO || v === REDUCIR_CUOTA ? v : null);

/**
 * Qué se hace con el excedente de ESTE préstamo: bajar la cuota o acortar el plazo.
 *
 * La elección es del socio —así lo reconoce la Ley 1555 de 2012 para el crédito
 * de consumo—, pero un pago que ya está registrado no la lleva escrita. Sin
 * consultarla en algún sitio, el barrido automático le impondría a todo el
 * mundo la opción por defecto, que es justamente la que menos le ahorra.
 *
 * Se resuelve por orden de cuánto sabemos de la voluntad del socio:
 *   1. Lo que se pide en esta operación (el administrador acaba de elegirlo).
 *   2. La preferencia guardada para el préstamo, si alguien la fijó.
 *   3. La política del último reajuste que sí se aplicó a este préstamo: si el
 *      socio ya eligió una vez, no se le cambia a mitad del crédito.
 *   4. Reducir cuota, que es el defecto del fondo.
 */
async function resolverPolitica(idVm, pedida) {
    const explicita = politicaValida(pedida);
    if (explicita) return { politica: explicita, origen: 'pedida' };

    const guardada = await AppSetting.findOne({ where: { key: CLAVE_POLITICA(idVm) } });
    const preferida = politicaValida(guardada && guardada.value);
    if (preferida) return { politica: preferida, origen: 'preferencia' };

    const previo = await AbonoAplicado.findOne({
        where: { idVm, revertidoEn: null },
        order: [['createdAt', 'DESC']],
    });
    const heredada = politicaValida(previo && previo.politica);
    if (heredada) return { politica: heredada, origen: 'abono-anterior' };

    return { politica: REDUCIR_CUOTA, origen: 'defecto' };
}

/** Deja registrada la elección del socio para los abonos siguientes del préstamo. */
async function guardarPolitica(idVm, politica) {
    const elegida = politicaValida(politica);
    if (!elegida || !idVm) return null;
    const [fila] = await AppSetting.findOrCreate({
        where: { key: CLAVE_POLITICA(idVm) },
        defaults: { value: elegida },
    });
    if (fila.value !== elegida) await fila.update({ value: elegida });
    return elegida;
}

/**
 * Analiza un préstamo y devuelve qué haría el reajuste, SIN escribir nada.
 *
 * Es el mismo cálculo que usa la aplicación real, así que lo que muestra el
 * diagnóstico es exactamente lo que quedará registrado si se confirma.
 */
async function planificarPrestamo({ idVm, politica, anio = anioBogota(), cuotas = null, respetarReversion = true, intencion = null }) {
    const filas = ordenarCuotas((cuotas || await LoanPayment.findAll({ where: { idVm } })).map(aPlano));
    if (filas.length === 0) return { idVm, aplicable: false, motivo: 'El préstamo no tiene cuotas registradas.' };

    const atrasoValido = atrasoDelPeriodo(anio);
    let sinAplicar = abonosSinAplicar(filas, { atrasoValido });
    // Una cuota cuyo abono YA se aplicó sigue mostrando su pago de más; si una cuota
    // anterior sigue debiendo, `cubreAtrasos` la volvería a marcar cada noche. Si hay
    // un reajuste vigente que la consumió, no hay nada pendiente en ella.
    if (sinAplicar.some((x) => x.cubreAtrasos)) {
        const vigentes = await AbonoAplicado.findAll({ where: { idVm, revertidoEn: null, politica: { [Op.ne]: 'pago-adelantado' } } });
        const consumidas = new Set();
        for (const r of vigentes) {
            if (r.loanPaymentId) consumidas.add(r.loanPaymentId);
            for (const a of (resumenDe(r).abonos || [])) if (a && a.id) consumidas.add(a.id);
        }
        sinAplicar = sinAplicar.filter((x) => !(x.cubreAtrasos && consumidas.has(x.cuota.id)));
    }
    if (sinAplicar.length === 0) {
        return { idVm, aplicable: false, yaAlDia: true, motivo: 'No hay abonos pendientes de aplicar en este préstamo.' };
    }

    // Los ejercicios cerrados ya repartieron sus intereses entre los socios y
    // se rindieron a la Junta. Un abono viejo no se reescribe hacia atrás.
    const primerAbono = sinAplicar[0];
    const anioAbono = anioDe(primerAbono.cuota);
    if (Number.isFinite(anioAbono) && anioAbono < anio) {
        return {
            idVm, aplicable: false, fueraDePeriodo: true,
            excedente: sinAplicar.reduce((s, x) => s + x.excedente, 0),
            motivo: `El abono más antiguo sin aplicar es de ${anioAbono} y el ajuste solo opera sobre ${anio} en adelante. `
                + 'Los ejercicios cerrados ya repartieron sus intereses entre los socios.',
        };
    }

    // Si un administrador revirtió un reajuste sobre esta misma cuota, fue
    // porque el resultado no le servía. El barrido nocturno no puede
    // deshacerle la decisión cada noche: solo vuelve a aplicarlo quien lo pida
    // expresamente desde la pantalla.
    if (respetarReversion) {
        const revertido = await AbonoAplicado.findOne({
            where: { idVm, revertidoEn: { [Op.ne]: null } },
            order: [['revertidoEn', 'DESC']],
        });
        if (revertido) {
            return {
                idVm, aplicable: false, revertido: true,
                excedente: sinAplicar.reduce((s, x) => s + x.excedente, 0),
                motivo: `Un administrador revirtió el reajuste de este préstamo el ${new Date(revertido.revertidoEn).toLocaleDateString('es-CO')}. `
                    + 'No se vuelve a aplicar solo; hay que pedirlo desde la pantalla de pagos.',
            };
        }
    }

    // Un pago que equivale a cuotas completas no es un abono a capital: es el pago
    // adelantado de esas cuotas, y tratarlo como abono le cambia las cifras al
    // socio (le devuelve como «sobrante» el interés de cuotas que SÍ pagó). Lo
    // decide una persona —desde «Cubrir cuotas»— y no el barrido nocturno, que no
    // sabe qué quiso decir quien consignó. `intencion: 'abonar-capital'` es esa
    // persona diciendo que sí fue un abono.
    //
    // Lo mismo si el dinero de más completa lo que una cuota ANTERIOR seguía
    // debiendo: lo primero que se paga es lo más antiguo. Reajustar con una
    // cuota anterior en descubierto convertía ese dinero en un «abono» y le
    // inventaba al socio un saldo a favor que en realidad era el faltante.
    if (intencion !== 'abonar-capital') {
        const reparto = planificarPagoAdelantado({ cuotas: filas, atrasoValido });
        if (reparto.ok && (esPagoDeCuotasCompletas(reparto) || reparto.anteriores.length > 0)) {
            const n = reparto.resumen.cuotasSaldadas;
            const atrasadas = reparto.anteriores.map((a) => a.numero || a.cuota).join(', ');
            return {
                idVm, aplicable: false, sugiereReparto: true,
                excedente: sinAplicar.reduce((t, x) => t + x.excedente, 0),
                resumenReparto: reparto.resumen,
                motivo: (reparto.anteriores.length > 0
                    ? `Lo que se pagó de más en la cuota ${reparto.origen.numero || reparto.origen.cuota} completa lo que seguía debiéndose en la${reparto.anteriores.length === 1 ? '' : 's'} cuota${reparto.anteriores.length === 1 ? '' : 's'} ${atrasadas}`
                        + (n > reparto.anteriores.length ? ` y cubre ${n - reparto.anteriores.length} cuota${n - reparto.anteriores.length === 1 ? '' : 's'} más`  : '') + ': '
                    : `Este pago cubre ${n} cuota${n === 1 ? '' : 's'} completa${n === 1 ? '' : 's'} (${pesos(reparto.resumen.repartido)}): `)
                    + 'corresponde «Cubrir cuotas», no un abono a capital. '
                    + 'Si de verdad fue un abono, aplícalo a capital desde esta lista.',
            };
        }
    }

    const diagnostico = analizarCronograma(filas);
    if (!diagnostico.recalculable) {
        return {
            idVm, aplicable: false, diagnostico,
            excedente: sinAplicar.reduce((s, x) => s + x.excedente, 0),
            motivo: diagnostico.motivo,
        };
    }

    const elegida = await resolverPolitica(idVm, politica);

    // El capital por cuota lo dicta el cronograma vigente, no DisbursedLoan:
    // ese registro puede declarar un número de cuotas distinto del de filas
    // reales, y dividir por él anula cuotas que el socio sí debe.
    const plan = planificarReajuste({ cuotas: filas, politica: elegida.politica });
    if (!plan.ok) {
        return {
            idVm, aplicable: false, motivo: plan.motivo,
            excedente: sinAplicar.reduce((t, x) => t + x.excedente, 0),
            ...(plan.sinPendientes ? { sinPendientes: true, aFavorDelSocio: plan.aFavorDelSocio } : {}),
        };
    }

    // Salvaguarda: nada anterior al primer abono puede moverse. Si el plan
    // cambia una cuota previa, es que el cronograma no era el que dice ser y
    // se prefiere no tocarlo a escribir cifras que no cuadran.
    const idsPrevios = new Set();
    for (const f of filas) {
        if (f.id === primerAbono.cuota.id) break;
        idsPrevios.add(f.id);
    }
    for (const nueva of plan.filas) {
        if (!idsPrevios.has(nueva.id)) continue;
        const original = filas.find((f) => f.id === nueva.id);
        for (const col of COLUMNAS) {
            if (Math.abs(num(nueva[col]) - num(original[col])) > TOLERANCIA) {
                return {
                    idVm, aplicable: false,
                    motivo: 'El reajuste alteraría cuotas anteriores al abono, lo que indica que el cronograma guardado no corresponde a sus condiciones. Requiere revisión manual.',
                };
            }
        }
    }

    const cambios = plan.filas
        .filter((nueva) => !idsPrevios.has(nueva.id))
        .map((nueva) => {
            const original = filas.find((f) => f.id === nueva.id);
            const antes = {}; const despues = {};
            let difiere = false;
            for (const col of COLUMNAS) {
                antes[col] = num(original[col]);
                despues[col] = num(nueva[col]);
                if (Math.abs(antes[col] - despues[col]) > 0.005) difiere = true;
            }
            return {
                id: nueva.id, cuota: original.externalId || original.itemQuantity,
                itemQuantity: original.itemQuantity, estado: original.estado,
                antes, despues, difiere,
                cancelar: Boolean(nueva.sobra) && !original.esPrepago,
            };
        })
        .filter((c) => c.difiere || c.cancelar);

    if (cambios.length === 0) {
        return { idVm, aplicable: false, yaAlDia: true, motivo: 'El cronograma ya refleja el abono.' };
    }

    return {
        idVm,
        aplicable: true,
        clientId: filas[0].clientId,
        politica: plan.resumen.politica,
        // De dónde salió la política, para que la pantalla pueda decir si es la
        // que eligió el socio o simplemente la que el fondo aplica por defecto.
        origenPolitica: elegida.origen,
        cuotaAbonada: primerAbono.cuota.externalId || primerAbono.cuota.itemQuantity,
        loanPaymentId: primerAbono.cuota.id,
        // Cada cuota pagada por encima de su valor que este reajuste recoge, con
        // lo que se pagó y lo que valía: es lo que el socio reconoce ("pagué
        // $1.035.000 y la cuota era de $746.113") y lo que va en su informe.
        abonos: sinAplicar.map((x) => ({
            id: x.cuota.id,
            cuota: x.cuota.externalId || x.cuota.itemQuantity,
            numero: x.cuota.itemQuantity,
            pagado: num(x.cuota.valorCuotaPago),
            valorCuota: num(x.cuota.valorCuotaVariable),
            excedente: x.excedente,
        })),
        resumen: plan.resumen,
        cancelaElCredito: plan.cancelaElCredito,
        cambios,
    };
}

/**
 * Cierra el préstamo si el reajuste dejó todas sus cuotas pagadas. Devuelve el
 * estado que tenía —para poder reabrirlo— o null si no cerró nada. No lanza: el
 * reajuste ya está confirmado y un préstamo sin cerrar se cierra en la próxima
 * revisión, que es lo que pasaba siempre antes.
 */
async function cerrarSiQuedoPagado(cancela, idVm) {
    if (!cancela) return null;
    try {
        const antes = await require('./revisionBase').cerrarPrestamoSiPagado(idVm);
        if (antes) return antes;
        // La revisión global de préstamos pagados del guardado ANTERIOR corre sin
        // esperar y puede haberlo cerrado en este mismo instante: el préstamo está
        // cancelado igual, y quien pregunta quiere saber eso, no quién fue primero.
        const prestamo = await DisbursedLoan.findOne({ where: { idVm }, attributes: ['estado'] });
        if (prestamo && String(prestamo.estado || '').trim() === 'Cancelado') {
            const porPagar = await LoanPayment.count({ where: { idVm, estado: { [Op.ne]: 'Pago' } } });
            if (porPagar === 0) return 'Vigente';
        }
        return null;
    } catch (e) {
        console.warn('[ABONOS] %s: el reajuste cancela el crédito pero no se pudo cerrar el préstamo:', idVm, e.message);
        return null;
    }
}

/** Vuelve a abrir un préstamo que un reajuste había cerrado, al revertirse ese reajuste. */
async function reabrirPrestamo(idVm, estado, transaction) {
    const opc = transaction ? { transaction } : {};
    const vivo = estado || 'Vigente';
    await DisbursedLoan.update({ estado: vivo }, { where: { idVm }, ...opc });
    await LoanPayment.update({ estadoPrestamo: vivo }, { where: { idVm }, ...opc });
}

/**
 * Abre la transacción de escritura, reintentando un par de veces si la base está ocupada.
 *
 * SQLite admite una sola escritura a la vez, y `IMMEDIATE` pide ese turno desde el
 * principio: si otra escritura lo tiene en ese instante —el barrido de la noche, un
 * respaldo, la revisión de préstamos pagados— devuelve SQLITE_BUSY tras esperar un
 * segundo. Quien guarda un pago no tiene por qué enterarse de un choque de milisegundos:
 * reintentar cubre el caso corriente, y el que persista sí se cuenta.
 */
async function abrirTransaccion() {
    for (let intento = 1; ; intento++) {
        try {
            return await sequelize.transaction({ type: 'IMMEDIATE' });
        } catch (err) {
            const ocupada = /SQLITE_BUSY|database is locked/i.test(String(err && err.message));
            if (!ocupada || intento >= 4) throw err;
            await new Promise((r) => setTimeout(r, 300 * intento));
        }
    }
}

/**
 * Persiste un plan ya calculado, dejando registro de cómo estaba antes.
 *
 * Toma una transacción IMMEDIATE: en SQLite una transacción diferida que
 * primero lee y después escribe falla con SQLITE_BUSY al subir el bloqueo, sin
 * respetar el busy timeout. Pedir el bloqueo de escritura desde el principio
 * hace que, si hay contención, falle limpio y de inmediato en vez de a mitad.
 */
async function aplicarPlan(plan, { origen = 'barrido', aplicadoPor = 'sistema' } = {}) {
    if (!plan.aplicable) return { ...plan, aplicado: false };

    // Si la política vino pedida en esta operación, es una elección deliberada:
    // se guarda para que el barrido nocturno la respete en los abonos que
    // vengan después, en vez de volver al defecto del fondo.
    if (plan.origenPolitica === 'pedida') await guardarPolitica(plan.idVm, plan.politica);

    const t = await abrirTransaccion();
    try {
        for (const cambio of plan.cambios) {
            const destino = await LoanPayment.findByPk(cambio.id, { transaction: t });
            if (!destino) continue;
            const datos = { ...cambio.despues };
            if (cambio.cancelar) {
                // Las cuotas que sobran tras un abono grande se marcan canceladas
                // por prepago: es el mismo tratamiento que ya usa la
                // refinanciación, y las deja fuera del cálculo de rentabilidad.
                datos.estado = 'Pago';
                datos.valorCuotaPago = 0;
                datos.esPrepago = true;
                datos.observaciones = `Cancelada por abono extraordinario a capital de ${pesos(plan.resumen.excedente)}.`;
            }
            await destino.update(datos, { transaction: t });
        }

        // La nota queda en cada cuota que traía un abono, antepuesta a lo que
        // hubiera escrito el administrador. Es informativa: la marca de que el
        // abono está aplicado son las cifras, no este texto. Si la cuota ya
        // tenía una —se le subió el valor a un pago ya abonado— se reemplaza:
        // la anterior hablaría de un importe que ya no es el de esa cuota.
        const abonadas = (plan.abonos && plan.abonos.length > 0)
            ? plan.abonos
            : [{ id: plan.loanPaymentId, excedente: plan.resumen.excedente }];
        for (const a of abonadas) {
            const cuota = a.id ? await LoanPayment.findByPk(a.id, { transaction: t }) : null;
            if (!cuota) continue;
            const nota = notaDeAbono(a.excedente, plan.politica);
            const previas = sinNotaDeAbono(cuota.observaciones);
            await cuota.update({ observaciones: previas ? `${nota} ${previas}` : nota }, { transaction: t });
        }

        // Con el resumen viaja a qué cuotas correspondía el excedente: al
        // revertir hay que quitarles la nota a todas, no solo a la primera.
        const resumenGuardado = { ...plan.resumen, abonos: plan.abonos || [] };
        const registro = await AbonoAplicado.create({
            idVm: plan.idVm,
            clientId: plan.clientId,
            loanPaymentId: plan.loanPaymentId,
            excedente: plan.resumen.excedente,
            politica: plan.politica,
            origen,
            aplicadoPor: String(aplicadoPor || 'sistema'),
            estadoAnterior: JSON.stringify(plan.cambios.map((c) => ({ id: c.id, antes: c.antes, estado: c.estado, cancelada: c.cancelar }))),
            resumen: JSON.stringify(resumenGuardado),
        }, { transaction: t });

        await t.commit();

        // Un abono que cancela el crédito deja todas sus cuotas pagadas: el
        // préstamo se cierra ahora y no cuando alguien vuelva a guardar otra
        // cuota —que podía no ser nunca, y mientras tanto el socio que ya había
        // pagado todo seguía figurando con un préstamo vigente—. Queda anotado
        // para que, si el reajuste se revierte, el préstamo se vuelva a abrir.
        let resumenFinal = resumenGuardado;
        const cerrado = await cerrarSiQuedoPagado(plan.cancelaElCredito, plan.idVm);
        if (cerrado) {
            resumenFinal = { ...resumenGuardado, cerroElPrestamo: true, estadoPrestamoAnterior: cerrado };
            await registro.update({ resumen: JSON.stringify(resumenFinal) });
        }

        // ── El informe para el socio ────────────────────────────────────────
        //
        // Va DESPUÉS del commit y con su propio try/catch: el abono ya está
        // aplicado y es lo que importa. Un informe que no se pudo escribir es un
        // documento que falta, no una razón para deshacer la reducción de la
        // cuota de alguien.
        //
        // Solo con reducción de cuota: es el caso donde hay algo que explicar mes
        // a mes. Con reducción de plazo lo que cambia es cuándo termina el
        // crédito, y eso pide otro documento, no este.
        let informe = null;
        if (plan.politica === REDUCIR_CUOTA && num(plan.resumen.excedente) >= UMBRAL_INFORME) {
            try {
                const Client = require('../models/Client');
                const { publicarInforme } = require('./informeAbono');
                const socio = await Client.findByPk(plan.clientId);
                informe = await publicarInforme({ plan, socio, idVm: plan.idVm });
                // El reajuste anota qué informe publicó: si un día se
                // revierte, hay que saber cuál retirar sin adivinarlo.
                if (informe) await registro.update({ resumen: JSON.stringify({ ...resumenFinal, informe }) });
            } catch (e) {
                console.warn('[INFORME] No se pudo publicar el informe del abono:', e.message);
            }
        }

        return { ...plan, aplicado: true, registroId: registro.id, informe, prestamoCerrado: Boolean(cerrado) };
    } catch (err) {
        await t.rollback();
        throw err;
    }
}


// ─────────────────────────────────────────────────────────────────────
// PAGO ADELANTADO DE CUOTAS
// ─────────────────────────────────────────────────────────────────────

/**
 * Qué cuotas quedarían saldadas al repartir un pago que cubre varias.
 *
 * No escribe nada. Es el previo del reparto, y se lee igual que el del abono:
 * lo que muestra es exactamente lo que quedará registrado si se confirma.
 *
 * `cuotas` permite preguntarlo sobre filas que aún no se han guardado: es lo que
 * hace la vista previa del formulario de pagos, que enseña el resultado ANTES de
 * que el administrador pulse guardar.
 */
async function planificarReparto({ idVm, anio = anioBogota(), cuotas = null }) {
    const filas = ordenarCuotas((cuotas || await LoanPayment.findAll({ where: { idVm } })).map(aPlano));
    if (filas.length === 0) return { idVm, aplicable: false, motivo: 'El préstamo no tiene cuotas registradas.' };

    const plan = planificarPagoAdelantado({ cuotas: filas, atrasoValido: atrasoDelPeriodo(anio) });
    if (!plan.ok) {
        // Sin excedente que repartir, ¿es porque ya se aplicó a capital? Entonces
        // repartirlo contaría dos veces el mismo dinero, y lo que corresponde es
        // revertir ese reajuste primero. Antes se negaba el reparto en cuanto el
        // préstamo tuviera CUALQUIER reajuste vigente, aunque fuera de otra cuota;
        // ahora solo cuenta si no queda ningún excedente por repartir.
        if (/Ninguna cuota se pagó por encima/.test(plan.motivo || '')) {
            const aplicado = await AbonoAplicado.findOne({
                where: { idVm, revertidoEn: null, politica: { [Op.ne]: 'pago-adelantado' } },
                order: [['createdAt', 'DESC']],
            });
            if (aplicado) {
                return {
                    idVm, aplicable: false, requiereRevertir: true, registroId: aplicado.id,
                    motivo: `El excedente de este préstamo ya se aplicó a capital el ${new Date(aplicado.createdAt).toLocaleDateString('es-CO')}. `
                        + 'Para repartirlo entre las cuotas siguientes hay que revertir antes ese reajuste.',
                };
            }
        }
        return { idVm, aplicable: false, motivo: plan.motivo };
    }

    // Mirar solo las cifras no basta cuando el excedente cubre atrasos: un abono
    // ya aplicado deja sus números al día y se vería como «sin destino». Si el
    // reajuste que lo consumió sigue vigente, repartirlo contaría el dinero dos veces.
    const vigentes = await AbonoAplicado.findAll({ where: { idVm, revertidoEn: null, politica: { [Op.ne]: 'pago-adelantado' } } });
    const consumido = vigentes.find((r) => r.loanPaymentId === plan.origen.id
        || (resumenDe(r).abonos || []).some((a) => a.id === plan.origen.id));
    if (consumido) {
        return {
            idVm, aplicable: false, requiereRevertir: true, registroId: consumido.id,
            motivo: `El excedente de esa cuota ya se aplicó a capital el ${new Date(consumido.createdAt).toLocaleDateString('es-CO')}. `
                + 'Para repartirlo entre las cuotas hay que revertir antes ese reajuste.',
        };
    }

    const origen = filas.find((c) => c.id === plan.origen.id);
    const anioCuota = anioDe(origen);
    if (Number.isFinite(anioCuota) && anioCuota < anio) {
        return {
            idVm, aplicable: false, fueraDePeriodo: true,
            motivo: `El pago es de ${anioCuota} y el ajuste solo opera sobre ${anio} en adelante.`,
        };
    }

    return {
        idVm, aplicable: true, clientId: filas[0].clientId,
        ...plan,
    };
}

/**
 * Persiste el reparto, guardando cómo estaba cada cuota antes.
 *
 * Escribe, además del pago de cada cuota, el SALDO FINAL de la cuota de origen y
 * el de las que se completan: el formulario de pagos los había calculado con el
 * pago entero, y si el reparto no los rehace el cronograma queda cortado entre la
 * cuota de origen y la siguiente. Ese corte bloqueaba el préstamo con un «no
 * encadena: carga histórica» para siempre, y con él cualquier abono posterior.
 * El estado anterior incluye ese saldo, así que revertir devuelve todo tal cual.
 */
async function aplicarReparto(plan, { origen = 'manual', aplicadoPor = 'sistema' } = {}) {
    if (!plan.aplicable) return { ...plan, aplicado: false };

    const t = await abrirTransaccion();
    try {
        const antes = [];
        for (const cambio of plan.cambios) {
            const c = await LoanPayment.findByPk(cambio.id, { transaction: t });
            if (!c) continue;
            antes.push({
                id: c.id,
                // Lo que de verdad había en la base, no lo que el plan creía: es lo que se restaura.
                antes: {
                    valorCuotaPago: num(c.valorCuotaPago), saldoFinal: num(c.saldoFinal),
                    observaciones: c.observaciones == null ? null : String(c.observaciones),
                },
                estado: c.estado,
            });
            await c.update(cambio.despues, { transaction: t });
        }

        const registro = await AbonoAplicado.create({
            idVm: plan.idVm,
            clientId: plan.clientId,
            loanPaymentId: plan.origen.id,
            excedente: plan.resumen.excedente,
            politica: 'pago-adelantado',
            origen,
            aplicadoPor: String(aplicadoPor || 'sistema'),
            estadoAnterior: JSON.stringify(antes),
            resumen: JSON.stringify(plan.resumen),
        }, { transaction: t });

        await t.commit();

        // Si el reparto dejó todas las cuotas pagadas, el préstamo se cierra.
        const cerrado = await cerrarSiQuedoPagado(plan.resumen.cancelaElCredito, plan.idVm);
        if (cerrado) {
            await registro.update({ resumen: JSON.stringify({ ...plan.resumen, cerroElPrestamo: true, estadoPrestamoAnterior: cerrado }) });
        }
        return { ...plan, aplicado: true, registroId: registro.id, prestamoCerrado: Boolean(cerrado) };
    } catch (err) {
        await t.rollback();
        throw err;
    }
}

// ─────────────────────────────────────────────────────────────────────
// QUÉ HACER CON UN PAGO QUE TRAE DINERO DE MÁS
// ─────────────────────────────────────────────────────────────────────

/**
 * Decide —y, salvo que sea una simulación, aplica— lo que corresponde a un pago
 * recién anotado que supera su cuota.
 *
 * Dos cosas distintas pueden esconderse detrás de «pagó de más», y confundirlas
 * le cambia las cifras al socio:
 *
 *   · REPARTO. Pagó cuotas completas (las dos últimas, tres seguidas) o completó
 *     lo que una anterior seguía debiendo. El dinero va a esas cuotas, cada una
 *     por su valor; el cronograma no se toca y no hay intereses que recalcular.
 *   · ABONO. Entregó capital para deber menos. Rebaja los intereses que aún no se
 *     han causado y se recalcula lo que queda.
 *
 * Se reparte primero —lo más antiguo se paga antes— y lo que sobre, si es más que
 * un redondeo, se abona. `intencion` es el administrador diciendo cuál era:
 * `'cubrir-cuotas'` fuerza el reparto aunque sobre algo; `'abonar-capital'` lo
 * omite y trata todo como abono. Sin decirlo manda el criterio de arriba: un pago
 * que equivale a cuotas completas es un reparto.
 *
 * Con `cuotas` se decide sobre filas hipotéticas y `simular: true` no escribe
 * nada: es lo que usa la vista previa del formulario, que muestra el resultado
 * con EL MISMO código que lo va a aplicar, no con una copia que pueda diferir.
 */
async function resolverPagoConExcedente({
    idVm, politica = null, intencion = null, origen = 'edicion', aplicadoPor = 'sistema',
    respetarReversion = true, cuotas = null, simular = false, anio = anioBogota(),
}) {
    let filas = ordenarCuotas((cuotas || await LoanPayment.findAll({ where: { idVm } })).map(aPlano));
    const salida = { idVm, repartoPlan: null, reparto: null, abono: null, abonoAplicado: null };

    if (intencion !== 'abonar-capital') {
        const rep = await planificarReparto({ idVm, anio, cuotas: filas });
        salida.repartoPlan = rep;
        const reparte = rep.aplicable
            && (intencion === 'cubrir-cuotas' || esPagoDeCuotasCompletas(rep) || rep.anteriores.length > 0);
        if (reparte) {
            if (simular) {
                salida.reparto = { ...rep, aplicado: false };
                filas = aplicarCambiosAFilas(filas, rep.cambios);
            } else {
                salida.reparto = await aplicarReparto(rep, { origen, aplicadoPor });
                filas = ordenarCuotas((await LoanPayment.findAll({ where: { idVm } })).map(aPlano));
            }
        }
    }

    // Lo que quede, si queda algo, es un abono a capital: con el reparto ya hecho,
    // `planificarPrestamo` solo ve el resto.
    try {
        const plan = await planificarPrestamo({ idVm, politica, anio, cuotas: filas, respetarReversion, intencion: 'abonar-capital' });
        salida.abono = plan;
        if (plan.aplicable && !simular) salida.abonoAplicado = await aplicarPlan(plan, { origen, aplicadoPor });
    } catch (err) {
        // Con el reparto YA confirmado, un fallo del abono del resto no puede borrar lo
        // que sí se hizo: se devuelve el reparto y se marca que el resto quedó pendiente.
        // Sin reparto hecho, el llamador cuenta el fallo entero.
        if (simular || !salida.reparto || !salida.reparto.aplicado) throw err;
        console.error('[ABONOS] %s: el reparto se aplicó, pero el abono del resto falló:', idVm, err.message);
        salida.abonoFallo = true;
    }
    return salida;
}

/** Lo que se le enseña al administrador de una resolución: sin planes completos, solo lo que decide. */
function resumirResolucion(r) {
    const salida = { reparto: null, abono: null, bloqueo: null };
    const rep = r.reparto;
    if (rep) {
        salida.reparto = {
            cuotasSaldadas: rep.resumen.cuotasSaldadas,
            cuotasCompletadas: rep.resumen.cuotasCompletadas,
            repartido: rep.resumen.repartido,
            sobrante: rep.resumen.sobrante,
            cancelaElCredito: rep.resumen.cancelaElCredito,
            sobranteADevolver: rep.resumen.sobranteADevolver,
            cuotas: [
                ...rep.anteriores.map((a) => ({ numero: a.numero, cuota: a.cuota, valor: a.valor, completa: true })),
                ...rep.saldadas.map((a) => ({ numero: a.numero, cuota: a.cuota, valor: a.valor, completa: false })),
            ],
        };
    }
    const ab = r.abono;
    if (ab) {
        if (ab.aplicable) {
            const primera = ab.cambios.find((c) => c.estado === 'Pendiente' && !c.cancelar && c.despues.valorCuotaVariable > 0);
            salida.abono = {
                excedente: ab.resumen.excedente,
                politica: ab.politica,
                ahorroInteres: ab.resumen.ahorroInteres,
                interesReintegrado: ab.resumen.interesReintegrado,
                cuotasAntes: ab.resumen.cuotasAntes,
                cuotasDespues: ab.resumen.cuotasDespues,
                sobrante: ab.resumen.sobrante,
                cancelaElCredito: ab.cancelaElCredito,
                nuevaCuota: primera ? { numero: primera.itemQuantity, antes: primera.antes.valorCuotaVariable, despues: primera.despues.valorCuotaVariable } : null,
                // Cómo quedan los intereses y el valor de cada cuota que cambia: lo que el administrador
                // quiere ver ANTES de guardar. Las ya pagadas figuran porque su interés también se
                // recalcula —sobre el saldo real—; las que sobran, como canceladas.
                cuotas: ab.cambios
                    .filter((c) => c.cancelar || Math.abs(c.antes.valorInteresesAmortizados - c.despues.valorInteresesAmortizados) > 0.5
                        || Math.abs(c.antes.valorCuotaVariable - c.despues.valorCuotaVariable) > 0.5)
                    .map((c) => ({
                        numero: c.itemQuantity, cuota: c.cuota, pagada: c.estado === 'Pago' && !c.cancelar, cancelada: Boolean(c.cancelar),
                        interesAntes: c.antes.valorInteresesAmortizados, interesDespues: c.despues.valorInteresesAmortizados,
                        valorAntes: c.antes.valorCuotaVariable, valorDespues: c.despues.valorCuotaVariable,
                        saldoFinalDespues: c.despues.saldoFinal,
                    })),
            };
        } else if (!ab.yaAlDia) {
            salida.bloqueo = {
                motivo: ab.motivo,
                hallazgo: (ab.diagnostico && ab.diagnostico.hallazgo) || null,
                fueraDePeriodo: Boolean(ab.fueraDePeriodo),
                revertido: Boolean(ab.revertido),
                aFavorDelSocio: ab.aFavorDelSocio || 0,
            };
        }
    }
    return salida;
}

/**
 * Qué pasaría al guardar este pago, sin guardarlo.
 *
 * Toma las cuotas del préstamo, anota el pago como lo dejaría el formulario
 * (cuota pagada, saldo final recalculado y con tope en cero) y pregunta al mismo
 * código que lo aplicará de verdad. Devuelve el resultado según cada intención
 * posible, para que el formulario muestre la que el servidor aplicaría por su
 * cuenta y deje al administrador elegir la otra cuando hay dos.
 */
async function previsualizarPago({ idVm, cuotaId, valorCuotaPago, fechaPagoMax = null, politica = null }) {
    const filas = (await LoanPayment.findAll({ where: { idVm } })).map(aPlano);
    const objetivo = filas.find((c) => c.id === cuotaId);
    if (!objetivo) return { ok: false, motivo: 'No encuentro esa cuota en el préstamo.' };

    const pagado = num(valorCuotaPago);
    const valor = num(objetivo.valorCuotaVariable);
    const hipotetica = { ...objetivo, estado: 'Pago', valorCuotaPago: pagado, ...(fechaPagoMax ? { fechaPagoMax } : {}) };
    hipotetica.saldoFinal = saldoPorPago(hipotetica);
    const hipotesis = filas.map((c) => (c.id === cuotaId ? hipotetica : c));

    const excedente = redondear(pagado - valor);
    // Lo que hacía falta para cancelar el crédito entero en esta cuota.
    const hastaCancelar = redondear(num(objetivo.saldoInicial) + num(objetivo.valorInteresesAmortizados));
    const base = {
        ok: true, valorCuota: valor, pagado,
        excedente: excedente > TOLERANCIA ? excedente : 0,
        sobreLaDeuda: pagado > hastaCancelar + TOLERANCIA ? redondear(pagado - hastaCancelar) : 0,
    };
    if (!(excedente > TOLERANCIA)) return { ...base, decision: 'nada' };

    // Una reversión anterior frena al barrido, no a quien registra el pago ahora:
    // al guardar, una cuota que pasa a «Pago» lo pide expresamente.
    const respetarReversion = String(objetivo.estado) === 'Pago';
    const comun = { idVm, politica, cuotas: hipotesis, simular: true, respetarReversion };
    const automatica = await resolverPagoConExcedente({ ...comun });
    const cubrir = await resolverPagoConExcedente({ ...comun, intencion: 'cubrir-cuotas' });
    const abonar = await resolverPagoConExcedente({ ...comun, intencion: 'abonar-capital' });

    const puedeCubrir = Boolean(cubrir.reparto);
    return {
        ...base,
        // Lo que el servidor haría si el administrador no dice nada.
        decision: automatica.reparto ? 'cubrir-cuotas' : 'abonar-capital',
        opciones: { puedeCubrir, puedeAbonar: true },
        cubrir: puedeCubrir ? resumirResolucion(cubrir) : null,
        abonar: resumirResolucion(abonar),
        automatica: resumirResolucion(automatica),
    };
}

/** Una observación sin la nota que el reajuste le antepone a la cuota abonada. */
const sinNotaDeAbono = (texto) => String(texto || '').replace(NOTA_ABONO, '').trim() || null;

/**
 * Deshace un reajuste devolviendo cada cuota a como estaba.
 *
 * Con `transaction` corre dentro de una transacción ajena y no la confirma ni
 * la deshace: así quien desmarca una cuota abonada puede revertir y guardar el
 * cambio como una sola operación, en vez de quedarse con el reajuste deshecho
 * y la cuota a medio cambiar si lo segundo falla. En ese caso también se LEE
 * por ella — al revertir dos reajustes seguidos, el segundo tiene que ver que
 * el primero ya no está vigente, y eso todavía no está confirmado.
 *
 * Al terminar retira el informe y avisa al socio (`despuesDeRevertir`). Con una
 * transacción ajena NO lo hace: eso escribe por la conexión normal, que se
 * quedaría esperando el bloqueo que la propia transacción tiene tomado. Le toca
 * a quien la abrió, una vez confirmada.
 */
async function revertir(registroId, { revertidoPor = 'sistema', transaction: externa = null, notificar = true } = {}) {
    const lectura = externa ? { transaction: externa } : {};
    const registro = await AbonoAplicado.findByPk(registroId, lectura);
    if (!registro) return { ok: false, motivo: 'No existe ese registro de abono.' };
    if (registro.revertidoEn) return { ok: false, motivo: 'Ese reajuste ya se revirtió.' };

    // Cada reajuste guarda el cronograma tal como lo encontró. Si después hubo
    // otro sobre el mismo préstamo, restaurar el primero pisaría con cifras
    // viejas lo que el segundo calculó encima. Se deshacen en orden inverso.
    const posterior = await AbonoAplicado.findOne({
        where: { idVm: registro.idVm, revertidoEn: null, id: { [Op.gt]: registro.id } },
        ...lectura,
    });
    if (posterior) {
        return { ok: false, motivo: 'Este préstamo tiene un reajuste más reciente. Revierte primero ese y después este.' };
    }

    const filas = JSON.parse(registro.estadoAnterior || '[]');
    const t = externa || await abrirTransaccion();
    try {
        for (const fila of filas) {
            const destino = await LoanPayment.findByPk(fila.id, { transaction: t });
            if (!destino) continue;
            const datos = { ...fila.antes };
            if (fila.cancelada) {
                datos.estado = fila.estado;
                datos.esPrepago = false;
                datos.observaciones = null;
            } else if (registro.politica === 'pago-adelantado') {
                // Un reparto no cancela cuotas: las salda. Al revertirlo hay que
                // devolverlas al estado que tenían, o quedarían pagadas sin dinero.
                datos.estado = fila.estado;
                // Los repartos nuevos guardan las observaciones que había; los
                // antiguos no, y a esas se les quita la nota del reparto.
                if (!Object.prototype.hasOwnProperty.call(fila.antes || {}, 'observaciones')) datos.observaciones = null;
            }
            await destino.update(datos, { transaction: t });
        }
        // La cuota abonada conserva lo que el socio pagó —eso no se revierte—,
        // pero deja de decir que el abono redujo la cuota o el plazo. La lista
        // de pagos lee esa nota para contar qué se hizo con el excedente, y sin
        // retirarla seguía mostrando "reduce la cuota" sobre un reajuste deshecho.
        if (registro.politica !== 'pago-adelantado') {
            // Todas las cuotas que traían el excedente, no solo la primera: un
            // mismo reajuste puede recoger el de varias.
            const abonadas = new Set([registro.loanPaymentId, ...(resumenDe(registro).abonos || []).map((a) => a.id)].filter(Boolean));
            for (const id of abonadas) {
                const abonada = await LoanPayment.findByPk(id, { transaction: t });
                const obs = String((abonada && abonada.observaciones) || '');
                if (abonada && NOTA_ABONO.test(obs)) {
                    await abonada.update({ observaciones: sinNotaDeAbono(obs) }, { transaction: t });
                }
            }
        }
        // Un préstamo cancelado con cuotas otra vez pendientes es una contradicción:
        // si el reajuste que se deshace fue el que lo cerró, se reabre. No se mira
        // solo la marca que dejó el reajuste, porque otra revisión pudo cerrarlo
        // antes y entonces la marca no existe; «cancelado con cuotas por pagar» no
        // puede ser el estado de nadie, así que basta con eso.
        const anotado = resumenDe(registro);
        const prestamo = await DisbursedLoan.findOne({ where: { idVm: registro.idVm }, transaction: t });
        if (prestamo && String(prestamo.estado || '').trim() === 'Cancelado') {
            const porPagar = await LoanPayment.count({ where: { idVm: registro.idVm, estado: { [Op.ne]: 'Pago' } }, transaction: t });
            // Un préstamo cancelado por refinanciación NO se reabre aquí: reabrirlo dejaría
            // al socio con dos créditos vivos. Deshacer un retanqueo es otra operación.
            const refinanciado = await LoanPayment.count({
                where: { idVm: registro.idVm, observaciones: { [Op.like]: '%refinanciación %' } }, transaction: t,
            });
            if (porPagar > 0 && refinanciado === 0) await reabrirPrestamo(registro.idVm, anotado.estadoPrestamoAnterior, t);
        }
        await registro.update({ revertidoEn: new Date(), revertidoPor: String(revertidoPor) }, { transaction: t });
        if (!externa) await t.commit();
    } catch (err) {
        if (!externa) await t.rollback();
        throw err;
    }
    const despues = externa ? {} : await despuesDeRevertir(registro.id, { notificar });
    return { ok: true, cuotas: filas.length, idVm: registro.idVm, ...despues };
}

/**
 * Lo que este reajuste aplicó por su cuenta, y si quedan otros en pie.
 *
 * Decirle al socio "se revirtió tu abono de $510.220" cuando lo que se deshizo
 * fueron $288.887 y los otros $221.333 siguen aplicados sería avisarle de algo
 * que no pasó. La cifra sale de `cifrasDeRegistro`, que entiende también los
 * reajustes antiguos que guardaban el acumulado.
 */
async function excedentePropio(registro) {
    const delPrestamo = await AbonoAplicado.findAll({ where: { idVm: registro.idVm } });
    const { propio, acumulado } = cifrasDeRegistro(registro, delPrestamo);
    const quedanAnteriores = delPrestamo.some((r) => r.id < registro.id && !r.revertidoEn && r.politica !== 'pago-adelantado');
    return { importe: propio, acumulado, quedanAnteriores };
}

/**
 * Le cuenta al socio que un reajuste suyo se deshizo.
 *
 * Cuando se aplicó se le avisó que sus cuotas bajaban; si vuelven a subir sin
 * una palabra, lo siguiente que ve es una cuota más alta que la que el fondo le
 * anunció. Nunca lanza: la reversión ya está confirmada.
 */
async function avisarReversion(registroId, { informeRetirado = false, pagoIntacto = true } = {}) {
    try {
        const registro = await AbonoAplicado.findByPk(registroId);
        if (!registro || !registro.clientId) return false;
        const { createNotification } = require('./NotificationService');

        if (registro.politica === 'pago-adelantado') {
            await createNotification({
                clientId: registro.clientId,
                type: 'pago_adelantado',
                title: 'Se deshizo el reparto de tu pago adelantado',
                message: `En tu crédito ${registro.idVm}, las cuotas que se habían dado por pagadas con tu pago adelantado `
                    + 'vuelven a estar pendientes. Lo que pagaste sigue registrado en la cuota original.',
                link: '/dashboard/mis-creditos?tab=cuotas',
            });
            return true;
        }

        const { importe, quedanAnteriores } = await excedentePropio(registro);
        await createNotification({
            clientId: registro.clientId,
            type: 'abono_capital',
            title: 'Se revirtió un abono a capital de tu crédito',
            message: `El fondo deshizo el reajuste hecho con los ${pesos(importe)} que pagaste de más en tu crédito ${registro.idVm}: `
                + 'tus cuotas siguientes volvieron al valor que tenían antes de ese abono.'
                + (pagoIntacto ? ' Lo que pagaste sigue registrado.' : '')
                + (quedanAnteriores ? ' Tus abonos anteriores siguen aplicados.' : '')
                + (informeRetirado ? ' El informe que lo explicaba ya no está vigente y se retiró de tus informes.' : ''),
            link: '/dashboard/mis-creditos?tab=cuotas',
        });
        return true;
    } catch (err) {
        console.warn('[ABONOS] Reajuste revertido, pero no se pudo avisar al socio:', err.message);
        return false;
    }
}

/**
 * Lo que sigue a una reversión ya confirmada: retirar el informe que explicaba
 * ese abono y avisar al socio. Va fuera de la transacción y nunca lanza — un
 * aviso que no salió no es motivo para dejar la reversión en duda.
 */
async function despuesDeRevertir(registroId, { notificar = true, pagoIntacto = true } = {}) {
    const hecho = { informesRetirados: [], avisado: false };
    try {
        const registro = await AbonoAplicado.findByPk(registroId);
        if (!registro || !registro.revertidoEn) return hecho;
        if (registro.politica !== 'pago-adelantado') {
            const { retirarInformesDeAbono } = require('./informeAbono');
            const { importe, acumulado } = await excedentePropio(registro);
            hecho.informesRetirados = await retirarInformesDeAbono({
                idVm: registro.idVm, excedente: importe, acumulado, nombre: resumenDe(registro).informe || null,
            });
        }
    } catch (err) {
        console.warn('[INFORME] Reajuste revertido, pero no se pudo retirar su informe:', err.message);
    }
    if (notificar) {
        hecho.avisado = await avisarReversion(registroId, {
            informeRetirado: hecho.informesRetirados.length > 0, pagoIntacto,
        });
    }
    return hecho;
}

/**
 * Recorre la cartera buscando abonos sin aplicar.
 *
 * En modo diagnóstico (`aplicar: false`) no escribe una sola fila: calcula lo
 * que haría y lo devuelve, que es como conviene mirarlo la primera vez.
 */
async function barrer({ anio = anioBogota(), aplicar = false, origen = 'barrido', aplicadoPor = 'sistema', limite = 500 } = {}) {
    // Solo entran préstamos con al menos una cuota pagada por encima de su
    // valor: el resto de la cartera ni se carga en memoria.
    const candidatos = await LoanPayment.findAll({
        attributes: ['idVm'],
        where: {
            estado: 'Pago',
            idVm: { [Op.ne]: null },
            valorCuotaPago: { [Op.gt]: sequelize.literal('COALESCE(valor_cuota_variable, 0) + ' + TOLERANCIA) },
        },
        group: ['idVm'],
        raw: true,
    });

    const resultado = {
        anio, aplicar, revisados: candidatos.length,
        aplicados: [], pendientes: [], bloqueados: [], alDia: 0, errores: [],
    };

    for (const { idVm } of candidatos.slice(0, limite)) {
        try {
            const plan = await planificarPrestamo({ idVm, anio });
            if (!plan.aplicable) {
                if (plan.yaAlDia) resultado.alDia++;
                // `revertido` viaja aparte del motivo: esos no están bloqueados por
                // sus cifras sino por una decisión, y la pantalla ofrece volver a
                // aplicarlos en vez de solo listarlos.
                else {
                    // «Cubrir cuotas» es la salida de un pago de cuotas completas o que
                    // completa atrasos; se ofrece también a los bloqueados por otro
                    // motivo si el reparto sí se puede hacer, que es lo que de verdad
                    // los destraba.
                    const rep = plan.sugiereReparto ? null : await planificarReparto({ idVm, anio }).catch(() => null);
                    resultado.bloqueados.push({
                        idVm, motivo: plan.motivo, excedente: plan.excedente || 0, revertido: Boolean(plan.revertido),
                        sugiereReparto: Boolean(plan.sugiereReparto),
                        repartible: Boolean(plan.sugiereReparto || (rep && rep.aplicable)),
                        hallazgo: (plan.diagnostico && plan.diagnostico.hallazgo) || null,
                        aFavorDelSocio: plan.aFavorDelSocio || 0,
                    });
                }
                continue;
            }
            if (!aplicar) { resultado.pendientes.push(plan); continue; }
            resultado.aplicados.push(await aplicarPlan(plan, { origen, aplicadoPor }));
        } catch (err) {
            resultado.errores.push({ idVm, error: err.message });
        }
    }

    return resultado;
}

// ─────────────────────────────────────────────────────────────────────
// BARRIDO PROGRAMADO
// ─────────────────────────────────────────────────────────────────────

const CLAVE_LOCK = 'barridoAbonos.lock';
const LOCK_TTL_MS = 15 * 60 * 1000;

/**
 * Toma un cerrojo persistente para que dos ejecuciones no se pisen.
 *
 * Una variable de módulo no serviría: el vector real no es otro hilo sino otro
 * proceso —un reinicio en bucle tras un fallo, o un segundo contenedor si
 * alguien sube las réplicas—. La transacción IMMEDIATE hace que la lectura y la
 * escritura del cerrojo sean atómicas también entre procesos.
 */
async function tomarCerrojo(instancia) {
    const t = await sequelize.transaction({ type: 'IMMEDIATE' });
    try {
        const fila = await AppSetting.findOne({ where: { key: CLAVE_LOCK }, transaction: t });
        const ahora = Date.now();
        if (fila) {
            let previo = {};
            try { previo = JSON.parse(fila.value || '{}'); } catch { previo = {}; }
            // Un cerrojo huérfano —el proceso murió sin soltarlo— caduca solo.
            if (previo.hasta && previo.hasta > ahora) { await t.rollback(); return false; }
            await fila.update({ value: JSON.stringify({ instancia, desde: ahora, hasta: ahora + LOCK_TTL_MS }) }, { transaction: t });
        } else {
            await AppSetting.create({ key: CLAVE_LOCK, value: JSON.stringify({ instancia, desde: ahora, hasta: ahora + LOCK_TTL_MS }) }, { transaction: t });
        }
        await t.commit();
        return true;
    } catch (err) {
        await t.rollback();
        throw err;
    }
}

async function soltarCerrojo() {
    await AppSetting.update({ value: JSON.stringify({ hasta: 0 }) }, { where: { key: CLAVE_LOCK } }).catch(() => { });
}

/**
 * Copia el archivo de la base antes de tocar nada.
 *
 * Los respaldos diarios son exportes .xlsx: sirven para consultar, no para
 * restaurar. Y en producción los endpoints de mantenimiento no están montados,
 * así que no hay forma remota de subir una base recuperada. Una copia byte a
 * byte del .sqlite es barata y es la única red real que existe hoy.
 */
function copiaDeSeguridad() {
    const fs = require('fs');
    const path = require('path');
    const origen = sequelize.options.storage;
    if (!origen || !fs.existsSync(origen)) return null;
    const carpeta = path.join(path.dirname(origen), 'Backups');
    fs.mkdirSync(carpeta, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    const destino = path.join(carpeta, `pre-abonos-${sello}.sqlite`);
    fs.copyFileSync(origen, destino);
    // Se conservan las tres últimas: el volumen de producción es pequeño.
    const viejas = fs.readdirSync(carpeta).filter((f) => f.startsWith('pre-abonos-')).sort().reverse().slice(3);
    for (const f of viejas) { try { fs.unlinkSync(path.join(carpeta, f)); } catch { /* da igual */ } }
    return destino;
}

/**
 * Lo que se le cuenta al socio. El ahorro solo se menciona cuando lo hay: un
 * aviso que anuncie un ahorro negativo es peor que no decir nada.
 */
function mensajeParaElSocio(plan) {
    const monto = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;
    const abonado = `Los ${monto(plan.resumen.excedente)} que pagaste por encima de tu cuota abonaron a capital`;
    if (plan.cancelaElCredito) {
        return plan.resumen.sobrante > 0
            ? `${abonado} y cancelaron tu crédito. Quedaron ${monto(plan.resumen.sobrante)} a tu favor: el fondo se comunicará contigo para devolvértelos.`
            : `${abonado} y cancelaron tu crédito.`;
    }
    return plan.resumen.ahorroInteres > 0
        ? `${abonado} y te ahorran ${monto(plan.resumen.ahorroInteres)} en intereses.`
        : `${abonado} y tus cuotas siguientes ya se recalcularon sobre el saldo nuevo.`;
}

/**
 * La pasada automática: revisa, aplica lo que sea inequívoco y avisa.
 *
 * Lo que no es inequívoco —cronogramas importados, préstamos en mora, abonos de
 * ejercicios cerrados— no se toca: queda listado para que un administrador lo
 * mire. Cada reajuste guarda su estado anterior, así que cualquiera de ellos se
 * puede deshacer desde la pantalla de pagos.
 *
 * `origen` y `aplicadoPor` quedan en el registro de auditoría: la misma pasada la
 * lanza el cron ('barrido' / 'sistema') y el gerente desde el botón del panel
 * ('manual' / su cédula), y el historial tiene que distinguir quién fue.
 */
async function barridoProgramado({ anio = anioBogota(), origen = 'barrido', aplicadoPor = 'sistema' } = {}) {
    const instancia = `${process.pid}@${new Date().toISOString()}`;
    if (!await tomarCerrojo(instancia)) {
        console.log('[ABONOS] Otro proceso está corriendo el barrido; esta pasada se omite.');
        return { omitido: true };
    }

    try {
        const previo = await barrer({ anio, aplicar: false });
        // Los bloqueados se nombran, uno por línea, con su motivo y el dinero en
        // juego. Decir "6 requieren revisión manual" sin decir CUÁLES deja al
        // administrador con una alarma que no puede atender: hay que abrir la
        // pantalla y comparar préstamo por préstamo para dar con ellos. Y como
        // este mismo aviso se repite idéntico cada noche, sin los nombres no hay
        // forma de ver si son siempre los mismos seis o si entró uno nuevo.
        const detalle = (previo.bloqueados || [])
            .map((b) => `    · ${b.idVm} — excedente $${Math.round(num(b.excedente)).toLocaleString('es-CO')} — ${b.motivo}`)
            .join('\n');
        if (previo.pendientes.length === 0) {
            console.log(`[ABONOS] Sin abonos pendientes de aplicar (${previo.revisados} préstamo(s) con sobrepago revisados, ${previo.bloqueados.length} requieren revisión manual).`);
            if (detalle) console.log(`[ABONOS] Requieren revisión manual:\n${detalle}`);
            return { ...previo, aplicados: [] };
        }
        if (detalle) console.log(`[ABONOS] Requieren revisión manual:\n${detalle}`);

        const copia = copiaDeSeguridad();
        console.log(`[ABONOS] ${previo.pendientes.length} préstamo(s) con abono sin aplicar. Copia previa: ${copia || 'no disponible'}`);

        const informe = await barrer({ anio, aplicar: true, origen, aplicadoPor });

        const { createNotification, notifyAdmins } = require('./NotificationService');
        const pesosDe = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;
        for (const plan of informe.aplicados) {
            if (!plan.clientId) continue;
            await createNotification({
                clientId: plan.clientId,
                type: 'abono_capital',
                title: 'Se aplicó a capital lo que pagaste de más',
                message: mensajeParaElSocio(plan),
                link: '/dashboard/mis-creditos?tab=cuotas',
            }).catch((e) => console.warn('[ABONOS] Aviso al socio no enviado:', e.message));
        }

        if (informe.aplicados.length > 0) {
            const capital = informe.aplicados.reduce((s, p) => s + num(p.resumen.excedente), 0);
            await notifyAdmins({
                type: 'abono_capital',
                title: 'Se aplicaron abonos a capital',
                message: `Se recalcularon ${informe.aplicados.length} préstamo(s) por pagos sobre la cuota, `
                    + `${pesosDe(capital)} abonados a capital.`
                    + (informe.bloqueados.length ? ` Quedan ${informe.bloqueados.length} que requieren revisión manual.` : ''),
                link: '/admin/payments',
            }).catch((e) => console.warn('[ABONOS] Aviso a administradores no enviado:', e.message));
        }

        console.log(`[ABONOS] Barrido terminado: ${informe.aplicados.length} aplicados, ${informe.bloqueados.length} bloqueados, ${informe.errores.length} con error.`);
        return { ...informe, copia };
    } finally {
        await soltarCerrojo();
    }
}

module.exports = {
    anioBogota,
    planificarReparto,
    aplicarReparto,
    resolverPagoConExcedente,
    previsualizarPago,
    mensajeParaElSocio,
    copiaDeSeguridad,
    resolverPolitica,
    guardarPolitica,
    planificarPrestamo,
    aplicarPlan,
    revertir,
    despuesDeRevertir,
    avisarReversion,
    sinNotaDeAbono,
    notaDeAbono,
    resumenDe,
    cifrasDeRegistro,
    NOTA_ABONO,
    COLUMNAS,
    barrer,
    barridoProgramado,
    REDUCIR_CUOTA,
    REDUCIR_PLAZO,
};
