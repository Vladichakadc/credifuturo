/**
 * Amortización, abonos extraordinarios a capital y reajuste de cronogramas.
 *
 * Credifuturo amortiza por SISTEMA ALEMÁN (capital constante, cuota
 * decreciente), tal como lo genera el cronograma en routes/admin.js:
 *
 *     capitalPorCuota = valorPrestado / cuotas        (constante)
 *     interés         = saldoInicial × interesMensual (sobre el saldo vivo)
 *     cuota           = capitalPorCuota + interés
 *     saldoFinal      = saldoInicial − capitalPorCuota
 *
 * y el saldo final de una cuota es el saldo inicial de la siguiente.
 *
 * ── POR QUÉ EXISTE ESTE ARCHIVO ──────────────────────────────────────
 *
 * Cuando un socio pagaba más que su cuota, el excedente no hacía nada: se
 * guardaba en `valorCuotaPago` y ahí terminaba. Su saldo no bajaba, sus cuotas
 * siguientes no cambiaban y seguía pagando los mismos intereses. El fondo
 * recibía un dinero que no reducía la deuda ni figuraba en el recaudo.
 *
 * Lo correcto es tratar ese excedente como un ABONO EXTRAORDINARIO A CAPITAL:
 * reduce el saldo y, con él, todos los intereses que aún no se han causado.
 *
 * ── LAS DOS POLÍTICAS ────────────────────────────────────────────────
 *
 * Reducido el saldo, hay dos formas de rehacer lo que queda, y son las dos que
 * el mercado colombiano reconoce (es lo que la Ley 1555 de 2012 obliga a
 * ofrecer en el crédito de consumo, dejando la elección al deudor):
 *
 *   REDUCIR_PLAZO  — se mantiene el capital por cuota; se necesitan menos
 *                    cuotas para terminar. Ahorra más intereses.
 *   REDUCIR_CUOTA  — se mantiene el número de cuotas; baja el capital de cada
 *                    una y con él la cuota. Alivia el flujo mensual.
 *
 * La elección es del socio, no del sistema: por eso ambas se implementan y el
 * llamador decide.
 *
 * ── LA GUARDA, QUE ES LO MÁS IMPORTANTE ──────────────────────────────
 *
 * Recalcular exige que el cronograma sea aritméticamente sano. Los préstamos
 * cargados por importación desde Excel NO lo son: sus filas repiten el mismo
 * saldo inicial, el interés declarado no corresponde al saldo por la tasa, y el
 * capital implícito no coincide con préstamo/cuotas. Aplicarles el sistema
 * alemán produciría cifras inventadas sobre deuda real de socios.
 *
 * Por eso `analizarCronograma` decide primero si el préstamo es recalculable, y
 * quien llame debe respetarlo: ante un cronograma incoherente se registra el
 * pago y se avisa, pero NO se reescribe nada.
 */

const REDUCIR_PLAZO = 'reducir-plazo';
const REDUCIR_CUOTA = 'reducir-cuota';

// Tolerancia en pesos al comparar cifras que vienen de columnas DECIMAL.
const TOLERANCIA = 1;

const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};

const redondear = (n) => parseFloat(num(n).toFixed(2));

/**
 * Ordena las cuotas como corren en el cronograma: por su número.
 *
 * Antes se ordenaba por `fechaPagoMax`, y esa columna no es de fiar para esto:
 * el formulario de pagos la reemplaza por el día en que se registra el pago.
 * Una cuota pagada tarde —después del vencimiento de la siguiente— quedaba
 * detrás de ella, el saldo dejaba de encadenar y el abono se rechazaba como si
 * el préstamo fuera una carga histórica. El número de cuota no lo toca nadie.
 *
 * Solo se cae a la fecha cuando la numeración no sirve (falta, se repite o no
 * es positiva), que es lo que puede pasar en un préstamo importado.
 */
function ordenarCuotas(cuotas) {
    const numeros = cuotas.map((c) => parseInt(c.itemQuantity, 10));
    const numeracionFiable = numeros.length > 0
        && numeros.every((n) => Number.isInteger(n) && n > 0)
        && new Set(numeros).size === numeros.length;
    if (numeracionFiable) {
        return [...cuotas].sort((a, b) => parseInt(a.itemQuantity, 10) - parseInt(b.itemQuantity, 10));
    }
    return [...cuotas].sort((a, b) => {
        const fa = String(a.fechaPagoMax || '');
        const fb = String(b.fechaPagoMax || '');
        if (fa !== fb) return fa < fb ? -1 : 1;
        return num(a.itemQuantity) - num(b.itemQuantity);
    });
}

/** Lo que el socio pagó por encima del valor de su cuota. Cero si pagó justo o de menos. */
function excedenteDe(cuota) {
    if (String(cuota.estado) !== 'Pago') return 0;
    const exc = num(cuota.valorCuotaPago) - num(cuota.valorCuotaVariable);
    return exc > TOLERANCIA ? redondear(exc) : 0;
}

/** Una cuota anulada por un abono que canceló el crédito: no participa del cálculo. */
const estaAnulada = (c) => Boolean(c.esPrepago) && num(c.valorCuotaVariable) === 0;

const pesosTxt = (n) => `$${Math.round(num(n)).toLocaleString('es-CO')}`;
const pctTxt = (t) => `${(num(t) * 100).toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`;

/** Cómo nombrarle una cuota a quien administra: su número en el crédito y su Id_EP. */
function etiquetaCuota(c) {
    if (!c) return '?';
    const n = parseInt(c.itemQuantity, 10);
    if (Number.isInteger(n) && n > 0) return c.externalId ? `${n} (${c.externalId})` : `${n}`;
    return String(c.externalId || '?');
}

// ── Lo que dice el pago de una cuota sobre su propio saldo ───────────────────
//
// El formulario de pagos no solo guarda lo pagado: recalcula el saldo final de
// la cuota como saldoInicial + interés − pagado, redondeado al peso y SIN BAJAR
// DE CERO. Eso es lo que deja escrito cuando alguien registra un pago —justo,
// de más, de menos o parcial— y el resto del cronograma no se entera.
//
// Para decidir si un cronograma es sano hay que saber distinguir un corte que
// nace de ahí de uno que viene de una carga histórica. Un corte se EXPLICA si la
// cuota lleva un pago anotado y su saldo final es el que ese pago produce. Sin
// esa prueba cuatro situaciones corrientes se leían como «carga histórica», y el
// préstamo quedaba sin recalcular para siempre con un mensaje que no era cierto:
//   · pagar las dos últimas cuotas de una vez: el pago supera la deuda y el
//     formulario guarda 0 en vez del saldo negativo que saldría;
//   · una cuota marcada pagada por menos de su valor;
//   · un pago parcial anotado en una cuota que sigue pendiente;
//   · un reparto de un pago entre varias cuotas (la cuota de origen conservaba
//     el saldo de antes del reparto).

/** ¿La cuota lleva un pago anotado? Una pendiente también puede llevar uno parcial. */
const tienePago = (c) => !estaAnulada(c) && num(c.valorCuotaPago) > 0;

/** Un pago distinto de lo que valía la cuota: de más, de menos o parcial. */
const pagoAtipico = (c) => tienePago(c) && Math.abs(num(c.valorCuotaPago) - num(c.valorCuotaVariable)) > TOLERANCIA;

/** El saldo final con que el formulario deja una cuota con pago: saldoInicial + interés − pagado, sin bajar de cero. */
const saldoPorPago = (c) => Math.max(0, redondear(num(c.saldoInicial) + num(c.valorInteresesAmortizados) - num(c.valorCuotaPago)));

/** ¿El saldo final guardado es el que produjo el pago anotado en esa misma cuota? */
const saldoExplicadoPorPago = (c) => tienePago(c) && Math.abs(num(c.saldoFinal) - saldoPorPago(c)) <= TOLERANCIA;

/**
 * ¿Se puede recalcular este cronograma sin inventar cifras?
 *
 * Comprueba cuatro cosas independientes:
 *   · ENCADENADO — el saldo final de cada cuota es el saldo inicial de la
 *     siguiente. Sin esto no hay una línea de saldo que continuar.
 *   · EXTINGUE   — la última cuota deja el saldo en cero. Un cronograma cuyo
 *     saldo nunca baja también encadena consigo mismo y pasaría por sano.
 *   · CAPITAL CONSTANTE — la ley de amortización es la alemana. En el sistema
 *     francés —cuota fija— el capital crece período a período; los dos
 *     encadenan y los dos son coherentes, así que sin esta prueba un préstamo
 *     francés se recalcularía como alemán, cambiándole al socio la ley del
 *     crédito que firmó.
 *   · COHERENTE  — el interés declarado en cada cuota corresponde a su saldo
 *     inicial por la tasa. Sin esto la tasa guardada no describe el préstamo.
 *
 * Devuelve además `hallazgo`: la primera regla que falla, con la cuota y las
 * cifras que la rompen. Decir «no encadena: carga histórica» sin decir DÓNDE le
 * dejaba al administrador una alarma que no podía atender, y en la mitad de los
 * casos ni siquiera era cierta.
 */
function analizarCronograma(cuotas) {
    const filas = ordenarCuotas(cuotas);
    if (filas.length === 0) {
        return {
            recalculable: false, encadenado: false, coherente: false, extingue: false, capitalConstante: false, tasaUniforme: false,
            motivo: 'El préstamo no tiene cuotas registradas.', hallazgo: { regla: 'sin-cuotas' }, explicados: [],
        };
    }

    // ── Encadenado ───────────────────────────────────────────────────────
    let encadenado = true;
    let corte = null;
    const explicados = [];
    for (let i = 0; i < filas.length - 1; i++) {
        const desfase = num(filas[i].saldoFinal) - num(filas[i + 1].saldoInicial);
        if (Math.abs(desfase) <= TOLERANCIA) continue;
        // Un corte que vale exactamente lo que el socio pagó de más en esa misma
        // cuota no es una carga histórica incoherente: es un abono anotado en su
        // cuota y nunca propagado al resto —lo que deja el formulario de pagos,
        // que recalcula ese saldoFinal solo—. Rechazarlo dejaba el préstamo
        // marcado "sin recalcular" para siempre, que es justo el caso que hay
        // que arreglar.
        const excedente = excedenteDe(filas[i]);
        if (excedente > 0 && Math.abs(Math.abs(desfase) - excedente) <= TOLERANCIA) continue;
        // Y el resto de cortes que nacen del propio pago de la cuota: uno que
        // supera la deuda (el formulario guarda 0), uno corto, uno parcial.
        // Solo un pago ATÍPICO (distinto del valor de la cuota) puede explicar un corte:
        // en una cuota pagada exacta `saldoFinal = saldoInicial + interés − pagado` se cumple
        // siempre, y daría por buena cualquier carga histórica con el siguiente saldo roto.
        if (pagoAtipico(filas[i]) && saldoExplicadoPorPago(filas[i])) { explicados.push({ cuota: etiquetaCuota(filas[i]), desfase: redondear(desfase) }); continue; }
        encadenado = false;
        corte = { i, desfase };
        break;
    }

    // ── Coherente ────────────────────────────────────────────────────────
    let coherente = true;
    let incoherente = null;
    for (const c of filas) {
        if (estaAnulada(c)) continue;
        const esperado = num(c.saldoInicial) * num(c.interesMensual);
        if (Math.abs(esperado - num(c.valorInteresesAmortizados)) > TOLERANCIA) {
            coherente = false;
            incoherente = { cuota: c, esperado };
            break;
        }
    }

    // Un crédito tiene UNA tasa. Cuando las filas declaran tasas distintas, el
    // dato no describe un préstamo sino una corrección hecha a mano sobre
    // alguna cuota, y rehacer el cronograma impondría a todas la tasa de la
    // primera fila. Medido: en un préstamo de $8.000.000 con la cuota 1 al 1,0%
    // y el resto al 1,8%, el fondo dejaba de cobrar $367.200; con las tasas
    // invertidas, al socio se le cobraban $331.552 de más.
    const tasaRef = num(filas[0].interesMensual);
    const distinta = filas.find((c) => !estaAnulada(c) && Math.abs(num(c.interesMensual) - tasaRef) >= 1e-9);
    const tasaUniforme = !distinta && tasaRef > 0;

    const ultima = filas[filas.length - 1];
    const extingue = Math.abs(num(ultima.saldoFinal)) <= TOLERANCIA;
    const capital = revisarCapitalConstante(filas);
    const capitalConstante = capital.ok;

    let motivo = null;
    let hallazgo = null;
    if (!tasaUniforme) {
        hallazgo = { regla: 'tasa', cuota: etiquetaCuota(distinta || filas[0]) };
        motivo = tasaRef > 0
            ? `Las cuotas de este préstamo no declaran todas la misma tasa mensual: la cuota ${etiquetaCuota(filas[0])} dice ${pctTxt(tasaRef)} y la ${etiquetaCuota(distinta)} dice ${pctTxt(distinta.interesMensual)}. `
                + 'Rehacer el cronograma le impondría una sola tasa a todas y cambiaría lo cobrado. Corrige la que esté mal en la lista de pagos.'
            : 'La primera cuota de este préstamo no tiene una tasa mensual utilizable, así que no hay con qué recalcular. Corrígela en la lista de pagos.';
    } else if (!encadenado) {
        const a = filas[corte.i]; const b = filas[corte.i + 1];
        // Lo que el cronograma le pide a la cuota del corte: la diferencia entre el saldo
        // con que ella arranca y el con que arranca la siguiente, más su interés.
        const valorSegunCronograma = redondear(num(a.saldoInicial) - num(b.saldoInicial) + num(a.valorInteresesAmortizados));
        // El caso que se vio en producción (SOL26, 11 dic 2026): el administrador escribió en
        // «Valor de la cuota» lo que el socio pagó ($160.000) en vez de lo que el cronograma
        // pide ($156.571). Entonces el pago «coincide» con la cuota, el sistema no ve ningún
        // excedente, y el saldo final —que el formulario sí calculó con el pago— no empalma
        // con la cuota siguiente. El saldo final SÍ corresponde al pago; lo que no cuadra
        // es el valor anotado, y decir lo contrario manda a corregir lo que no es.
        const valorIgualAlPago = tienePago(a) && saldoExplicadoPorPago(a)
            && Math.abs(num(a.valorCuotaPago) - num(a.valorCuotaVariable)) <= TOLERANCIA
            && Math.abs(num(a.valorCuotaVariable) - valorSegunCronograma) > TOLERANCIA;
        hallazgo = {
            regla: 'encadenado', cuota: etiquetaCuota(a), siguiente: etiquetaCuota(b),
            saldoFinal: num(a.saldoFinal), saldoInicialSiguiente: num(b.saldoInicial), diferencia: redondear(corte.desfase),
            pagado: tienePago(a) ? num(a.valorCuotaPago) : null, valorCuota: num(a.valorCuotaVariable),
            valorSegunCronograma, causa: valorIgualAlPago ? 'valor-igual-al-pago' : null,
        };
        motivo = `El saldo se corta entre la cuota ${etiquetaCuota(a)} y la ${etiquetaCuota(b)}: la primera termina en ${pesosTxt(a.saldoFinal)} `
            + `y la segunda arranca en ${pesosTxt(b.saldoInicial)} (diferencia de ${pesosTxt(Math.abs(corte.desfase))}). `
            + (valorIgualAlPago
                ? `La cuota ${etiquetaCuota(a)} quedó anotada por ${pesosTxt(a.valorCuotaPago)} y con ese mismo valor, y su saldo final sí corresponde a ese pago; `
                    + `pero el cronograma le pide ${pesosTxt(valorSegunCronograma)}. `
                    + (num(a.valorCuotaPago) > valorSegunCronograma
                        ? `Si ${pesosTxt(a.valorCuotaPago)} es lo que el socio pagó, deja el valor de esa cuota en ${pesosTxt(valorSegunCronograma)} y el pago en ${pesosTxt(a.valorCuotaPago)}: `
                            + `los ${pesosTxt(num(a.valorCuotaPago) - valorSegunCronograma)} de más cuentan como abono a capital y el sistema lo aplica solo.`
                        : `Se anotó menos de lo que el cronograma pide (${pesosTxt(valorSegunCronograma)}): corrige el pago o el valor de esa cuota en la lista de pagos.`)
                : (tienePago(a)
                    ? `La cuota ${etiquetaCuota(a)} se pagó por ${pesosTxt(a.valorCuotaPago)} (valía ${pesosTxt(a.valorCuotaVariable)}) y su saldo final no corresponde a ese pago. `
                    : 'Ningún pago explica ese corte: parece una carga histórica o una cifra editada a mano. ')
                    + 'Corrige esas dos cuotas en la lista de pagos y el sistema recalcula solo.');
    } else if (!extingue) {
        hallazgo = { regla: 'extingue', cuota: etiquetaCuota(ultima), saldoFinal: num(ultima.saldoFinal) };
        motivo = `La última cuota (${etiquetaCuota(ultima)}) termina con ${pesosTxt(ultima.saldoFinal)} de saldo sin cancelar, así que no hay un plan de pagos completo sobre el cual recalcular. `
            + 'Si fue pagada por menos de su valor, regulariza ese pago; si no, corrige su saldo final.';
    } else if (!capitalConstante) {
        hallazgo = { regla: 'capital', cuota: etiquetaCuota(capital.cuota), capital: redondear(capital.capital), referencia: redondear(capital.referencia) };
        motivo = `Este préstamo no amortiza con capital constante, que es la regla con la que el fondo calcula sus cronogramas: la cuota ${etiquetaCuota(capital.cuota)} amortiza `
            + `${pesosTxt(capital.capital)} y las anteriores ${pesosTxt(capital.referencia)}, y ningún pago explica ese cambio. `
            + 'Recalcularlo con otra ley de amortización le cambiaría las condiciones al socio.';
    } else if (!coherente) {
        hallazgo = { regla: 'coherente', cuota: etiquetaCuota(incoherente.cuota), interes: num(incoherente.cuota.valorInteresesAmortizados), esperado: redondear(incoherente.esperado) };
        motivo = `El interés de la cuota ${etiquetaCuota(incoherente.cuota)} es ${pesosTxt(incoherente.cuota.valorInteresesAmortizados)}, pero ${pesosTxt(incoherente.cuota.saldoInicial)} `
            + `a ${pctTxt(incoherente.cuota.interesMensual)} dan ${pesosTxt(incoherente.esperado)}. Recalcular con esa tasa cambiaría las condiciones del crédito: corrige el interés o la tasa de esa cuota.`;
    }

    return {
        recalculable: tasaUniforme && encadenado && extingue && capitalConstante && coherente,
        encadenado, coherente, extingue, capitalConstante, tasaUniforme, motivo, hallazgo, explicados,
    };
}

/**
 * Comprueba la ley alemana ADMITIENDO los escalones que deja un pago.
 *
 * Exigir un único capital para todo el cronograma era correcto mientras nadie
 * abonaba a capital, y dejó de serlo en cuanto se aplicó el primer abono: la
 * cuota que recibió el abono amortiza más que las demás, y con la política de
 * reducir cuota las posteriores amortizan menos. El resultado es que un
 * préstamo con un abono legítimo quedaba marcado como no recalculable para
 * siempre, y un SEGUNDO abono sobre ese mismo préstamo se rechazaba.
 *
 * Lo que de verdad distingue al sistema alemán del francés no es que el capital
 * sea el mismo de la primera cuota a la última, sino que solo cambie cuando hay
 * un motivo registrado para que cambie. Así que se admite un tramo nuevo
 * únicamente DESPUÉS de una cuota cuyo pago fue distinto de su valor (de más, de
 * menos, parcial). En un cronograma francés el capital crece en cada cuota sin
 * ningún pago atípico detrás, y sigue siendo rechazado.
 *
 * Devuelve `{ ok }` y, si falla, la cuota que rompe la regla con su capital y el
 * de referencia, para poder decirlo.
 */
function revisarCapitalConstante(filasOrdenadas) {
    const vivas = filasOrdenadas.filter((c) => !estaAnulada(c));
    // La última cuota amortiza el residuo y casi nunca coincide al peso.
    const cuerpo = vivas.length > 1 ? vivas.slice(0, -1) : vivas;
    if (cuerpo.length === 0) return { ok: false };

    const capitalDe = (c) => num(c.saldoInicial) - num(c.saldoFinal);
    // El capital de una cuota cuyo propio pago explica su saldo no es el pactado:
    // es el que ese pago haya amortizado. No sirve de referencia ni la rompe.
    const dictadaPorSuPago = (c) => pagoAtipico(c) && saldoExplicadoPorPago(c);

    let referencia = null;
    for (let i = 0; i < cuerpo.length; i++) {
        const c = cuerpo[i];
        const capital = capitalDe(c);
        if (referencia === null) {
            if (dictadaPorSuPago(c)) continue;
            referencia = capital;
            if (!(referencia > TOLERANCIA)) return { ok: false, cuota: c, capital, referencia };
            continue;
        }
        if (Math.abs(capital - referencia) <= TOLERANCIA) continue;
        // La propia cuota abonada amortiza su capital MÁS el excedente: el
        // formulario de pagos le rebaja el saldoFinal mientras el administrador
        // escribe el importe. Sin admitir ese salto, un abono solo pasaba si
        // caía en la primera cuota del préstamo —que fija la referencia— o
        // justo después de otro abono; en cualquier cuota intermedia el
        // préstamo quedaba marcado "sin recalcular" y ni el botón ni el barrido
        // podían destrabarlo. La referencia no cambia: el tramo nuevo, si lo
        // hay, empieza en la cuota siguiente y lo admite la regla de abajo.
        const excedentePropio = excedenteDe(c);
        if (excedentePropio > 0 && Math.abs(capital - referencia - excedentePropio) <= TOLERANCIA) continue;
        if (dictadaPorSuPago(c)) continue;
        // Solo se admite el cambio si la cuota anterior recibió un pago atípico.
        if (i > 0 && pagoAtipico(cuerpo[i - 1])) {
            referencia = capital;
            if (!(referencia > TOLERANCIA)) return { ok: false, cuota: c, capital, referencia };
            continue;
        }
        return { ok: false, cuota: c, capital, referencia };
    }
    return { ok: true };
}

/**
 * Rehace el cronograma completo aplicando los pagos realmente hechos.
 *
 * ── POR QUÉ SE REHACE TODO Y NO SOLO LA COLA ─────────────────────────
 *
 * La primera versión derivaba el saldo nuevo del `saldoInicial` de la cuota
 * abonada y reencadenaba desde ahí las cuotas pendientes. Eso es correcto
 * cuando la cuota del abono es la última pagada, y catastrófico cuando no lo
 * es: si el socio pagó de más en la cuota 1 y después pagó normalmente las
 * cuotas 2 y 3, el reencadenado ignora el capital amortizado en 2 y 3 y
 * devuelve al saldo un dinero que el socio ya entregó. Medido sobre un
 * préstamo real de $8.000.000: la cuota 4 arrancaba en $7.112.000 en vez de
 * $5.778.666,67 — $1.333.333,33 de deuda inventada.
 *
 * La forma correcta es recorrer el cronograma entero desde el principio
 * aplicando la ley del crédito sobre los pagos que de verdad ocurrieron:
 *
 *     interés  = saldo × tasa
 *     capital  = lo pagado − interés          (en las cuotas ya pagadas)
 *     capital  = el que dicte la política      (en las pendientes)
 *     saldo   -= capital
 *
 * Al recalcular así, el interés de las cuotas pagadas DESPUÉS del abono baja
 * —porque se liquida sobre un saldo menor— y la diferencia que el socio pagó de
 * más se convierte en capital amortizado. Es el mismo dinero: cambia el reparto
 * entre interés y capital, a favor del socio, que es exactamente lo que habría
 * ocurrido si el abono se hubiera aplicado el día del pago.
 *
 * No toca los ejercicios cerrados: quien llama restringe el alcance al año en
 * curso antes de invocar esta función.
 */
function planificarReajuste({ cuotas, capitalPactado = null, politica = REDUCIR_CUOTA }) {
    const filas = ordenarCuotas(cuotas);
    if (filas.length === 0) return { ok: false, motivo: 'El préstamo no tiene cuotas registradas.' };

    const tasa = num(filas[0].interesMensual);
    if (!(tasa > 0)) return { ok: false, motivo: 'El préstamo no tiene una tasa utilizable.' };

    // Una cuota en mora causó intereses por el tiempo que lleva vencida.
    // Recalcularla sobre el saldo nuevo se los condonaría, y una mora se cobra
    // o se negocia aparte, no se borra porque el socio haya abonado a otra.
    if (filas.some((c) => String(c.estado) === 'Mora')) {
        return { ok: false, motivo: 'El préstamo tiene cuotas en mora. El interés de una mora ya se causó y no se recalcula automáticamente.' };
    }

    // Una cuota marcada como pagada pero con un importe por debajo de su valor
    // deja al préstamo con más saldo del que dice el cronograma. Rehacerlo sobre
    // ese dato no es aplicar un abono: es repartir una deuda mayor entre las
    // cuotas que quedan, subiéndolas. Medido: la cuota del socio pasaba de
    // $750.666 a $794.421 y el aviso le anunciaba un ahorro NEGATIVO. Un pago
    // incompleto se resuelve con una persona, no con un barrido nocturno.
    const incompleta = filas.find((c) => String(c.estado) === 'Pago' && !estaAnulada(c)
        && num(c.valorCuotaPago) + TOLERANCIA < num(c.valorCuotaVariable));
    if (incompleta) {
        return {
            ok: false,
            motivo: `La cuota ${incompleta.externalId || incompleta.itemQuantity} figura como pagada por debajo de su valor. `
                + 'Un pago incompleto requiere revisión manual antes de recalcular.',
        };
    }

    const excedenteTotal = filas.reduce((s, c) => s + excedenteDe(c), 0);
    if (excedenteTotal <= 0) return { ok: false, motivo: 'Ninguna cuota se pagó por encima de su valor.' };

    const pendientes = filas.filter((c) => String(c.estado) === 'Pendiente' && !estaAnulada(c));
    if (pendientes.length === 0) {
        // Sin cuotas por pagar no hay nada que rehacer, pero lo que sobre NO es
        // un dato menor: es dinero del socio en poder del fondo. Se nombra, en
        // vez de decir «no hay nada» y dejar que se pierda.
        const aFavor = abonosSinAplicar(filas).reduce((t, x) => t + x.excedente, 0);
        return {
            ok: false, sinPendientes: true, aFavorDelSocio: redondear(aFavor),
            motivo: aFavor > TOLERANCIA
                ? `El crédito ya no tiene cuotas pendientes, así que no hay nada que recalcular. Lo que el socio pagó de más (${pesosTxt(aFavor)}) es suyo: hay que devolvérselo.`
                : 'No quedan cuotas pendientes que recalcular.',
        };
    }

    const interesAntes = filas.reduce((s, c) => s + num(c.valorInteresesAmortizados), 0);
    const interesPendienteAntes = pendientes.reduce((s, c) => s + num(c.valorInteresesAmortizados), 0);

    // Con la política de reducir cuota, el capital se reparte entre las cuotas
    // que siguen pendientes; con la de reducir plazo se conserva el pactado y
    // sobran cuotas al final.
    let saldo = num(filas[0].saldoInicial);
    // El capital por cuota se lee del cronograma vigente, no de
    // DisbursedLoan.cuotas: cuando ese campo no coincide con el número de filas
    // —préstamos migrados, retanqueos mal cerrados— el capital sale al doble y
    // el reajuste anula cuotas que el socio sí debía. Medido: un préstamo de 12
    // filas cuyo DisbursedLoan declaraba 6 cuotas perdía 5 cuotas enteras.
    let capitalObjetivo = num(capitalPactado);
    if (!(capitalObjetivo > 0)) {
        const referencia = pendientes[0] || filas[0];
        capitalObjetivo = num(referencia.saldoInicial) - num(referencia.saldoFinal);
    }
    if (politica === REDUCIR_CUOTA) {
        // Se necesita el saldo que quedará cuando empiecen las pendientes, y
        // eso exige una primera pasada sobre las ya pagadas.
        let s = saldo;
        for (const c of filas) {
            if (String(c.estado) !== 'Pago' || estaAnulada(c)) break;
            const interes = redondear(s * tasa);
            s = redondear(s - (num(c.valorCuotaPago) - interes));
        }
        capitalObjetivo = Math.max(0, s) / pendientes.length;
    }

    const nuevas = [];
    let indicePendiente = 0;
    let interesCobradoDeMas = 0;
    let sobrante = 0;

    for (const c of filas) {
        if (estaAnulada(c)) {
            nuevas.push({ id: c.id, saldoInicial: 0, valorInteresesAmortizados: 0, valorCuotaVariable: 0, saldoFinal: 0, anulada: true });
            continue;
        }

        const interes = redondear(Math.max(0, saldo) * tasa);

        if (String(c.estado) === 'Pago') {
            const pagado = num(c.valorCuotaPago);
            // Un pago que ni siquiera cubre el interés del período dejaría
            // capital negativo, es decir deuda creciente. No se automatiza.
            if (pagado + TOLERANCIA < interes) {
                return { ok: false, motivo: `La cuota ${c.externalId || c.itemQuantity} pagó menos que el interés del período; el reajuste requiere revisión manual.` };
            }
            const capitalPagado = redondear(pagado - interes);
            // Si el pago supera lo que quedaba de deuda, el resto no amortiza
            // nada: es dinero del socio en poder del fondo. Se contabiliza
            // aparte para que alguien se lo devuelva; el saldo no baja de cero.
            const capital = Math.min(capitalPagado, saldo);
            sobrante += Math.max(0, redondear(capitalPagado - saldo));
            const saldoFin = Math.max(0, redondear(saldo - capital));
            interesCobradoDeMas += num(c.valorInteresesAmortizados) - interes;
            nuevas.push({
                id: c.id,
                saldoInicial: redondear(saldo),
                valorInteresesAmortizados: interes,
                // El valor nominal de una cuota ya pagada no se reescribe: es lo
                // que se le cobró y lo que él pagó. Lo que cambia es el reparto
                // interno entre interés y capital, que va en las otras columnas.
                valorCuotaVariable: redondear(num(c.valorCuotaVariable)),
                saldoFinal: saldoFin,
                yaPagada: true,
            });
            saldo = saldoFin;
            continue;
        }

        // Cuota pendiente.
        if (saldo <= TOLERANCIA) {
            nuevas.push({ id: c.id, saldoInicial: 0, valorInteresesAmortizados: 0, valorCuotaVariable: 0, saldoFinal: 0, sobra: true });
            indicePendiente++;
            continue;
        }
        const esUltimaPendiente = indicePendiente === pendientes.length - 1;
        // La última cuota amortiza lo que quede, para que el saldo cierre en
        // cero exacto y no en un residuo de centavos.
        const capital = esUltimaPendiente ? saldo : Math.min(capitalObjetivo, saldo);
        const saldoFin = Math.max(0, redondear(saldo - capital));
        nuevas.push({
            id: c.id,
            saldoInicial: redondear(saldo),
            valorInteresesAmortizados: interes,
            valorCuotaVariable: redondear(capital + interes),
            saldoFinal: saldoFin,
            sobra: false,
        });
        saldo = saldoFin;
        indicePendiente++;
    }

    const vigentes = nuevas.filter((f) => !f.sobra && !f.anulada);
    const pendientesDespues = nuevas.filter((f) => !f.sobra && !f.anulada && !f.yaPagada);
    const interesDespues = vigentes.reduce((s, f) => s + num(f.valorInteresesAmortizados), 0);
    const interesPendienteDespues = pendientesDespues.reduce((s, f) => s + num(f.valorInteresesAmortizados), 0);

    // ── Qué aplica ESTE reajuste ─────────────────────────────────────────
    //
    // `excedenteTotal` suma todo lo que el socio ha pagado de más en la vida
    // del crédito, incluidos los abonos que ya se aplicaron antes. Se usaba
    // como "el excedente" del reajuste, y el segundo abono de un préstamo salía
    // con el acumulado: a una socia que pagó $288.887 sobre su cuota 2 se le
    // informó un abono de $510.220 —ese más el de la cuota 1—, y la cuenta de
    // su informe ("$510.220 + $22.244 = $311.131") no cerraba, porque todas las
    // demás cifras sí eran solo las de ese pago.
    //
    // Lo que el reajuste aplica se lee donde ocurre: en cuánto baja el saldo
    // con el que arrancan las cuotas pendientes. De esa rebaja, una parte puede
    // ser interés ya cobrado que se reintegra como capital, y si el pago supera
    // la deuda el resto es un sobrante por devolver; lo demás es el excedente.
    // Leerlo del saldo, y no de sumar excesos cuota por cuota, hace que también
    // cuadre cuando se le sube el valor a un pago que ya tenía su abono
    // aplicado: ahí lo nuevo es solo la diferencia.
    //
    // Se busca por posición: `nuevas` lleva una fila por cada una de `filas`,
    // en el mismo orden.
    const rehecha = nuevas[filas.indexOf(pendientes[0])];
    const capitalAplicado = redondear(num(pendientes[0].saldoInicial) - num(rehecha.saldoInicial));
    const excedenteAplicado = Math.max(0, redondear(capitalAplicado - interesCobradoDeMas + sobrante));

    return {
        ok: true,
        filas: nuevas,
        cancelaElCredito: pendientesDespues.length === 0,
        resumen: {
            // El de ESTE reajuste. Es lo que se le dice al socio que abonó y lo
            // que queda en el registro de auditoría.
            excedente: excedenteAplicado,
            // Todo lo que lleva pagado de más en el crédito, este incluido.
            // Sirve de contexto ("llevas abonado…"), nunca como el del pago.
            excedenteAcumulado: redondear(excedenteTotal),
            // Cuánto baja el saldo de las cuotas pendientes:
            // excedente + interesReintegrado − sobrante.
            capitalAplicado,
            politica,
            cuotasAntes: pendientes.length,
            cuotasDespues: pendientesDespues.length,
            interesAntes: redondear(interesPendienteAntes),
            interesDespues: redondear(interesPendienteDespues),
            ahorroInteres: redondear(interesPendienteAntes - interesPendienteDespues),
            // Dinero del socio que ya no amortiza nada porque la deuda quedó en
            // cero. No se le devuelve solo: se informa para que alguien lo haga.
            sobrante: redondear(sobrante),
            // Interés que ya se le cobró al socio sobre capital que él ya había
            // entregado, y que este reajuste le devuelve en forma de capital.
            interesReintegrado: redondear(Math.max(0, interesCobradoDeMas)),
            interesTotalAntes: redondear(interesAntes),
            interesTotalDespues: redondear(interesDespues),
        },
    };
}


/**
 * Por debajo de este resto —en pesos— un pago se considera «de cuotas completas»:
 * lo que sobra es el redondeo de quien consigna $293.000 por $292.571,43, no un
 * abono a capital. Por encima, el resto es una decisión de otra clase.
 */
const UMBRAL_REDONDEO = 1000;

/**
 * Reparte lo que se pagó de más en una cuota entre las cuotas que de verdad cubre.
 *
 * ── QUÉ CORRIGE ──────────────────────────────────────────────────────
 *
 * Un socio paga tres cuotas de una vez y el administrador anota el importe
 * entero contra una sola: esa cuota queda con un excedente enorme y las otras
 * dos siguen figurando como pendientes, aunque el dinero ya entró. Visto en
 * producción: un pago de $1.250.000 sobre cuotas de unos $410.000, con los dos
 * meses siguientes en descubierto.
 *
 * Esto NO es un abono a capital y no debe tratarse como tal. En un abono el
 * socio entrega dinero para deber menos y ahorrar intereses; aquí simplemente
 * pagó por adelantado unas cuotas que ya existían, con su interés y todo. Son
 * dos intenciones distintas y confundirlas le cambia las cifras al socio.
 *
 * Lo que hace la función es un reparto: mueve el excedente de la cuota donde se
 * anotó a las cuotas que de verdad cubre, dejando cada una saldada por su
 * valor. El dinero total es el mismo, el cronograma no se toca y no hay
 * intereses que recalcular — solo se corrige a qué cuota se imputó cada peso.
 *
 * ── EN QUÉ ORDEN ─────────────────────────────────────────────────────
 *
 *   1. Lo que se debía antes. Si una cuota ANTERIOR quedó pagada por menos de su
 *      valor, o pendiente, el dinero de más la completa primero: es lo que hace
 *      cualquier entidad (se paga lo más antiguo), y es lo que convierte un «pagué
 *      $14.143 de más» en lo que realmente era, el faltante del mes pasado. Sin
 *      esto, un pago corto seguido de uno de más dejaba el préstamo bloqueado
 *      para siempre: la corta se rechazaba y la de más no tenía a qué aplicarse.
 *   2. Las cuotas siguientes, cada una entera.
 *   3. Lo que no alcance para una cuota entera se queda donde estaba, y ESO sí es
 *      un abono a capital, que aplicará quien corresponde.
 *
 * ── LA CUOTA DE ORIGEN ───────────────────────────────────────────────
 *
 * Es la primera cuya sobrante NO se ha aplicado todavía —no la primera con
 * sobrante a secas: una cuyo abono ya se aplicó sigue mostrando su pago de más y
 * se confundía con el origen, repartiendo dos veces el mismo dinero—. Al quitarle
 * lo repartido se le rehace también el saldo final, con el pago que le queda: el
 * formulario lo había calculado con el pago ENTERO, y dejarlo así cortaba el
 * cronograma entre esa cuota y la siguiente, de modo que el préstamo se
 * bloqueaba como una «carga histórica» y el resto no podía abonarse nunca.
 */
function planificarPagoAdelantado({ cuotas, origenId = null, atrasoValido = null }) {
    const filas = ordenarCuotas(cuotas);
    if (filas.length === 0) return { ok: false, motivo: 'El préstamo no tiene cuotas registradas.' };

    const sinAplicar = abonosSinAplicar(filas, { atrasoValido });
    const elegido = origenId != null ? sinAplicar.find((x) => x.cuota.id === origenId) : sinAplicar[0];
    if (!elegido) return { ok: false, motivo: 'Ninguna cuota se pagó por encima de su valor.' };

    const origen = elegido.cuota;
    const posicion = filas.indexOf(origen);
    let disponible = excedenteDe(origen);
    const anteriores = [];
    const saldadas = [];

    // 1) Lo que se debía antes, de la más antigua a la más nueva y solo faltantes enteros.
    for (let i = 0; i < posicion; i++) {
        const c = filas[i];
        if (estaAnulada(c)) continue;
        // Un faltante de un ejercicio ya cerrado (cargas históricas pagadas de menos) no se
        // completa con dinero de hoy: se lo llevaría un abono genuino.
        if (atrasoValido && !atrasoValido(c)) continue;
        const estado = String(c.estado);
        // Una cuota en mora causó intereses que este reparto no sabe liquidar.
        if (estado !== 'Pago' && estado !== 'Pendiente') continue;
        const valor = num(c.valorCuotaVariable);
        const falta = redondear(valor - num(c.valorCuotaPago));
        if (valor <= 0 || falta <= TOLERANCIA) continue;
        if (falta > disponible + TOLERANCIA) break;
        anteriores.push({
            id: c.id, cuota: c.externalId || c.itemQuantity, numero: c.itemQuantity, valor: redondear(valor), falta,
            estadoAntes: c.estado, pagadoAntes: num(c.valorCuotaPago),
        });
        disponible = redondear(disponible - falta);
    }

    // 2) Las cuotas siguientes que el resto cubre enteras. Solo se saldan cuotas
    // completas: dejar una a medias la convertiría en un pago incompleto, que es
    // precisamente lo que el reajuste rechaza.
    for (let i = posicion + 1; i < filas.length && disponible > TOLERANCIA; i++) {
        const c = filas[i];
        if (String(c.estado) !== 'Pendiente' || estaAnulada(c)) continue;
        const valor = num(c.valorCuotaVariable);
        // Un pago parcial ya anotado en esa cuota cuenta: solo falta el resto.
        const falta = Math.max(0, redondear(valor - num(c.valorCuotaPago)));
        if (valor <= 0 || falta > disponible + TOLERANCIA) break;
        saldadas.push({
            id: c.id, cuota: c.externalId || c.itemQuantity, numero: c.itemQuantity, valor: redondear(valor), falta,
            pagadoAntes: num(c.valorCuotaPago),
        });
        disponible = redondear(disponible - falta);
    }

    if (anteriores.length === 0 && saldadas.length === 0) {
        return {
            ok: false,
            motivo: 'El excedente no alcanza para saldar la siguiente cuota completa; corresponde aplicarlo a capital.',
        };
    }

    const excedente = redondear(excedenteDe(origen));
    // Lo que queda anotado en la cuota de origen: su propio valor más lo que sobró
    // y no alcanzó para otra cuota entera.
    const pagoOrigen = redondear(num(origen.valorCuotaVariable) + disponible);
    const saldoFinalDe = (c, pago) => Math.max(0, redondear(num(c.saldoInicial) + num(c.valorInteresesAmortizados) - pago));

    // Qué se escribe en cada fila y cómo estaba antes, para poder deshacerlo.
    const cambios = [];
    const foto = (c) => ({ estado: c.estado, valorCuotaPago: num(c.valorCuotaPago), saldoFinal: num(c.saldoFinal), observaciones: c.observaciones == null ? null : String(c.observaciones) });
    const diferente = (a, b) => Math.abs(num(a) - num(b)) > 0.005;
    // La nota del reparto se antepone a lo que el administrador ya hubiera escrito en la cuota
    // (un «abono parcial el 5 de noviembre», por ejemplo) en vez de pisarlo.
    const conNota = (nota, previas) => (previas && String(previas).trim() ? `${nota} ${String(previas).trim()}` : nota);
    const ficha = (c) => ({ id: c.id, antes: foto(c) });

    {
        const despues = { valorCuotaPago: pagoOrigen };
        const sf = saldoFinalDe(origen, pagoOrigen);
        if (diferente(sf, origen.saldoFinal)) despues.saldoFinal = sf;
        cambios.push({ ...ficha(origen), rol: 'origen', despues });
    }
    for (const a of anteriores) {
        const c = filas.find((x) => x.id === a.id);
        const despues = { estado: 'Pago', valorCuotaPago: a.valor, observaciones: conNota(`Completada con el pago adelantado registrado en la cuota ${origen.externalId || origen.itemQuantity}.`, c.observaciones) };
        const sf = saldoFinalDe(c, a.valor);
        if (diferente(sf, c.saldoFinal)) despues.saldoFinal = sf;
        cambios.push({ ...ficha(c), rol: 'completada', despues });
    }
    for (const sd of saldadas) {
        const c = filas.find((x) => x.id === sd.id);
        const despues = { estado: 'Pago', valorCuotaPago: sd.valor, observaciones: conNota(`Cubierta por el pago adelantado registrado en la cuota ${origen.externalId || origen.itemQuantity}.`, c.observaciones) };
        const sf = saldoFinalDe(c, sd.valor);
        if (diferente(sf, c.saldoFinal)) despues.saldoFinal = sf;
        cambios.push({ ...ficha(c), rol: 'saldada', despues });
    }

    // ¿Queda algo por pagar después del reparto? Si no, lo que sobre es dinero del
    // socio que ya no tiene a qué aplicarse.
    const tocadas = new Set([...anteriores, ...saldadas].map((x) => x.id));
    const quedanPendientes = filas.some((c) => !estaAnulada(c) && String(c.estado) !== 'Pago' && !tocadas.has(c.id));

    return {
        ok: true,
        origen: { id: origen.id, cuota: origen.externalId || origen.itemQuantity, numero: origen.itemQuantity },
        pagoOrigen,
        // Las cuotas siguientes que se saldan. Se llaman como siempre, y las
        // anteriores que se completan viajan aparte.
        saldadas,
        anteriores,
        cambios,
        resumen: {
            excedente,
            cuotasSaldadas: saldadas.length + anteriores.length,
            cuotasCompletadas: anteriores.length,
            repartido: redondear(excedente - disponible),
            sobrante: redondear(disponible),
            // Sin cuotas pendientes, el resto no es un abono: es de quien pagó.
            cancelaElCredito: !quedanPendientes,
            sobranteADevolver: quedanPendientes ? 0 : redondear(disponible),
        },
    };
}

/**
 * ¿Lo que se pagó equivale a cuotas completas?
 *
 * Es lo que separa un pago de varias cuotas de un abono a capital sin que el
 * administrador tenga que decirlo: quien paga $1.021.000 por dos cuotas que suman
 * $1.021.000 no está abonando a capital, está pagando esas cuotas. Que el resto
 * sea pequeño tolera el redondeo ($293.000 por $292.571,43); uno grande es otra
 * decisión y se trata como abono.
 */
const esPagoDeCuotasCompletas = (plan) => Boolean(plan && plan.ok && plan.resumen.sobrante <= Math.max(TOLERANCIA, UMBRAL_REDONDEO));

/** Las filas tal como quedarían tras un conjunto de cambios, sin tocar las originales. */
function aplicarCambiosAFilas(filas, cambios) {
    const porId = new Map(cambios.map((c) => [c.id, c.despues]));
    return filas.map((f) => (porId.has(f.id) ? { ...f, ...porId.get(f.id) } : { ...f }));
}

/**
 * ¿El cronograma ya refleja los abonos que registran sus cuotas?
 *
 * No se pregunta a las observaciones —que un administrador puede editar o
 * borrar desde la UI— sino a las propias cifras: si el saldo final de la cuota
 * abonada ya descuenta lo que el socio pagó de más, el abono está aplicado.
 * Es una marca que no se puede perder ni falsificar por accidente, y hace que
 * volver a pasar el barrido sea inofensivo.
 */
function abonosSinAplicar(cuotas, { atrasoValido = null } = {}) {
    const filas = ordenarCuotas(cuotas);
    const tasa = num(filas[0] && filas[0].interesMensual);
    const sinAplicar = [];
    for (let i = 0; i < filas.length; i++) {
        const c = filas[i];
        const exc = excedenteDe(c);
        if (exc <= 0) continue;
        const interes = redondear(num(c.saldoInicial) * tasa);
        // El saldo no baja de cero: cuando el pago supera la deuda, el sobrante
        // no amortiza nada. Sin este tope, un crédito ya cancelado por un abono
        // seguiría apareciendo como pendiente en cada barrido nocturno.
        const saldoEsperado = Math.max(0, redondear(num(c.saldoInicial) - (num(c.valorCuotaPago) - interes)));
        if (Math.abs(num(c.saldoFinal) - saldoEsperado) > TOLERANCIA) {
            sinAplicar.push({ cuota: c, excedente: exc });
            continue;
        }
        // Que la cuota abonada muestre el saldo ya rebajado NO significa que el
        // abono esté aplicado. El formulario de pagos calcula ese saldoFinal por
        // su cuenta mientras el administrador escribe el importe, así que la
        // cuota queda rebajada aunque el resto del cronograma no se haya tocado
        // nunca. Visto en producción: la cuota 1 cerraba en $7.112.000 y la
        // cuota 2 seguía arrancando en $7.333.333. El abono está aplicado solo
        // si la rebaja continúa en la cuota siguiente.
        const siguiente = filas[i + 1];
        if (siguiente && Math.abs(num(siguiente.saldoInicial) - saldoEsperado) > TOLERANCIA) {
            sinAplicar.push({ cuota: c, excedente: exc, soloEnLaCuota: true });
            continue;
        }
        // Con las cifras al día, ese excedente puede seguir sin destino: si una
        // cuota ANTERIOR quedó debiendo dinero, es de ella. Pasa cuando el socio
        // paga varias cuotas juntas y se anotan contra la última: ahí no hay una
        // «siguiente» cuyo saldo delate nada, y la penúltima seguía en descubierto
        // con su dinero ya en caja.
        if (adeudaAntes(filas, i, atrasoValido)) sinAplicar.push({ cuota: c, excedente: exc, cubreAtrasos: true });
    }
    return sinAplicar;
}

/** ¿Alguna cuota anterior a la i sigue debiendo dinero (sin pagar, parcial o pagada de menos)? */
function adeudaAntes(filas, i, atrasoValido = null) {
    for (let j = 0; j < i; j++) {
        const c = filas[j];
        if (estaAnulada(c)) continue;
        if (atrasoValido && !atrasoValido(c)) continue;
        const estado = String(c.estado);
        if (estado !== 'Pago' && estado !== 'Pendiente') continue;
        const valor = num(c.valorCuotaVariable);
        if (valor > 0 && valor - num(c.valorCuotaPago) > TOLERANCIA) return true;
    }
    return false;
}

/**
 * Cronograma que tendría un préstamo con estas condiciones, cuota por cuota.
 *
 * Reproduce exactamente la ley que aplica `POST /disbursed-loans` al desembolsar:
 * capital constante, interés sobre el saldo que va quedando, y la ÚLTIMA cuota
 * amortizando lo que reste para que el saldo cierre en cero — repartir en partes
 * iguales deja céntimos sueltos cuando la división no es exacta.
 *
 * Sirve para enseñarle a la Junta las cuotas de una solicitud antes de aprobarla.
 * Va aquí, junto al resto de la aritmética del crédito y sin tocar la base, para
 * que la proyección y el cronograma real no puedan contar cosas distintas.
 *
 * `tasaMensual` se acepta en fracción (0.014) o en porcentaje (1.4): la solicitud
 * guarda el porcentaje y el préstamo la fracción, y confundirlos multiplicaría el
 * interés por cien.
 */
function proyectarCronograma({ capital, cuotas, tasaMensual }) {
    const P = num(capital);
    const n = parseInt(cuotas, 10);
    let i = num(tasaMensual);
    if (i > 1) i = i / 100; // llegó en porcentaje

    if (!(P > 0) || !(n > 0) || i < 0) return { filas: [], totalInteres: 0, totalAPagar: 0 };

    const capitalPorCuota = P / n;
    const filas = [];
    let saldo = P;
    let totalInteres = 0;

    for (let k = 1; k <= n; k++) {
        const interes = redondear(saldo * i);
        const esUltima = k === n;
        const capitalCuota = redondear(esUltima ? saldo : capitalPorCuota);
        const saldoFinal = esUltima ? 0 : redondear(saldo - capitalCuota);
        filas.push({
            n: k,
            saldoInicial: redondear(saldo),
            capital: capitalCuota,
            interes,
            cuota: redondear(capitalCuota + interes),
            saldoFinal,
        });
        totalInteres = redondear(totalInteres + interes);
        saldo = saldoFinal;
    }

    return {
        filas,
        totalInteres,
        totalAPagar: redondear(P + totalInteres),
        primeraCuota: filas.length ? filas[0].cuota : 0,
        ultimaCuota: filas.length ? filas[filas.length - 1].cuota : 0,
    };
}

module.exports = {
    REDUCIR_PLAZO,
    REDUCIR_CUOTA,
    TOLERANCIA,
    UMBRAL_REDONDEO,
    analizarCronograma,
    planificarReajuste,
    planificarPagoAdelantado,
    esPagoDeCuotasCompletas,
    aplicarCambiosAFilas,
    abonosSinAplicar,
    proyectarCronograma,
    excedenteDe,
    ordenarCuotas,
    etiquetaCuota,
    saldoPorPago,
    tienePago,
    pagoAtipico,
};
