/**
 * Pruebas de la aritmética del abono extraordinario a capital.
 *
 *     npm test            (desde Credifuturo-Web/server)
 *
 * No tocan la base de datos: `services/amortizacion.js` es cálculo puro. Cada
 * caso reproduce un defecto visto con datos reales del fondo en la auditoría de
 * octubre de 2026, y existe para que no vuelva.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    analizarCronograma, planificarReajuste, abonosSinAplicar, ordenarCuotas,
    planificarPagoAdelantado, esPagoDeCuotasCompletas, aplicarCambiosAFilas, saldoPorPago,
    REDUCIR_CUOTA, REDUCIR_PLAZO,
} = require('../services/amortizacion');

const r2 = (n) => parseFloat(Number(n).toFixed(2));

/** Cronograma alemán recién desembolsado: capital constante, interés sobre saldo. */
function cronograma({ principal, cuotas, tasa, primerMes = 1 }) {
    const capital = principal / cuotas;
    const filas = [];
    let saldo = principal;
    for (let i = 1; i <= cuotas; i++) {
        const interes = r2(saldo * tasa);
        const saldoFinal = i === cuotas ? 0 : r2(saldo - capital);
        const mes = primerMes + i - 1;
        filas.push({
            id: i, externalId: `P${i}`, itemQuantity: i, estado: 'Pendiente', esPrepago: false,
            fechaPagoMax: `${2026 + Math.floor((mes - 1) / 12)}-${String(((mes - 1) % 12) + 1).padStart(2, '0')}-10`,
            interesMensual: tasa, saldoInicial: r2(saldo), valorInteresesAmortizados: interes,
            valorCuotaVariable: r2(saldo - saldoFinal + interes), valorCuotaPago: 0, saldoFinal,
        });
        saldo = saldoFinal;
    }
    return filas;
}

/**
 * Registra un pago como lo deja el formulario "Registro Estado Préstamo": marca
 * la cuota pagada, cambia su fecha por la del día del pago y recalcula su
 * saldoFinal como saldoInicial + interés − lo pagado, redondeado a pesos.
 */
function pagarPorFormulario(filas, numero, pagado, fecha) {
    const c = filas.find((f) => f.itemQuantity === numero);
    c.estado = 'Pago';
    c.valorCuotaPago = pagado;
    if (fecha) c.fechaPagoMax = fecha;
    c.saldoFinal = Math.max(0, Math.round(c.saldoInicial + c.valorInteresesAmortizados - pagado));
    return c;
}

/** Vuelca en las filas el resultado de un plan, como hace `aplicarPlan`. */
function aplicar(filas, plan) {
    for (const nueva of plan.filas) {
        const f = filas.find((x) => x.id === nueva.id);
        Object.assign(f, {
            saldoInicial: nueva.saldoInicial, valorInteresesAmortizados: nueva.valorInteresesAmortizados,
            valorCuotaVariable: nueva.valorCuotaVariable, saldoFinal: nueva.saldoFinal,
        });
        if (nueva.sobra) Object.assign(f, { estado: 'Pago', valorCuotaPago: 0, esPrepago: true });
    }
}

const capitalTotal = (filas) => filas.reduce((s, f) => s + (f.saldoInicial - f.saldoFinal), 0);

test('un abono en una cuota intermedia es recalculable (antes: "no amortiza con capital constante")', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016, primerMes: 7 });
    for (const n of [1, 2, 3]) pagarPorFormulario(filas, n, filas[n - 1].valorCuotaVariable);
    pagarPorFormulario(filas, 4, filas[3].valorCuotaVariable + 500000, '2026-10-04');

    const d = analizarCronograma(filas);
    assert.equal(d.capitalConstante, true);
    assert.equal(d.recalculable, true, d.motivo);
    assert.equal(abonosSinAplicar(filas).length, 1);

    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.resumen.cuotasDespues, 6);
    assert.equal(plan.resumen.ahorroInteres, 28000); // 168.000 → 140.000
    aplicar(filas, plan);
    assert.ok(Math.abs(capitalTotal(filas) - 5000000) < 1);
    assert.equal(filas[9].saldoFinal, 0);
    assert.equal(abonosSinAplicar(filas).length, 0);
});

test('reducir plazo en una cuota intermedia quita una cuota y ahorra más interés', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016, primerMes: 7 });
    for (const n of [1, 2, 3]) pagarPorFormulario(filas, n, filas[n - 1].valorCuotaVariable);
    pagarPorFormulario(filas, 4, filas[3].valorCuotaVariable + 500000);

    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_PLAZO });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.resumen.cuotasDespues, 5);
    assert.equal(plan.resumen.ahorroInteres, 48000); // 168.000 → 120.000
});

test('un abono en la primera cuota sigue siendo recalculable', () => {
    const filas = cronograma({ principal: 7000000, cuotas: 12, tasa: 0.016, primerMes: 10 });
    pagarPorFormulario(filas, 1, filas[0].valorCuotaVariable + 500000);
    assert.equal(analizarCronograma(filas).recalculable, true);
});

test('un segundo abono, después de aplicar el primero en una cuota intermedia, también pasa', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016, primerMes: 7 });
    for (const n of [1, 2, 3]) pagarPorFormulario(filas, n, filas[n - 1].valorCuotaVariable);
    pagarPorFormulario(filas, 4, filas[3].valorCuotaVariable + 500000);
    aplicar(filas, planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA }));

    // Una cuota normal en medio, y luego otro abono.
    pagarPorFormulario(filas, 5, filas[4].valorCuotaVariable);
    pagarPorFormulario(filas, 6, filas[5].valorCuotaVariable + 300000);

    const d = analizarCronograma(filas);
    assert.equal(d.recalculable, true, d.motivo);
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    aplicar(filas, plan);
    assert.ok(Math.abs(capitalTotal(filas) - 5000000) < 1);
    assert.equal(abonosSinAplicar(filas).length, 0);
});

// ── Qué aplica cada reajuste ────────────────────────────────────────────────
//
// Caso real (SOL30, octubre de 2026): $8.000.000 a 12 cuotas al 1,4%. La socia
// pagó $1.000.000 en la cuota 1 ($221.333 de más) y, ya aplicado ese abono,
// $1.035.000 en la cuota 2, que valía $746.113,45 ($288.887 de más). El sistema
// le informó un abono de $510.220: la suma de los dos.

/** Lo que baja el total de las cuotas pendientes entre el cronograma guardado y el plan. */
function bajaPendiente(filas, plan) {
    return filas.reduce((s, f) => {
        if (f.estado !== 'Pendiente') return s;
        return s + (f.valorCuotaVariable - plan.filas.find((n) => n.id === f.id).valorCuotaVariable);
    }, 0);
}

test('el segundo abono informa SU excedente, no el acumulado del crédito', () => {
    const filas = cronograma({ principal: 8000000, cuotas: 12, tasa: 0.014, primerMes: 8 });
    pagarPorFormulario(filas, 1, 1000000);
    const primero = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(primero.resumen.excedente, 221333.33);
    assert.equal(primero.resumen.excedenteAcumulado, 221333.33);
    aplicar(filas, primero);
    assert.equal(filas[1].valorCuotaVariable, 746113.45);

    pagarPorFormulario(filas, 2, 1035000);
    const segundo = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(segundo.ok, true, segundo.motivo);
    assert.equal(segundo.resumen.excedente, 288886.55, 'lo que pagó de más en la cuota 2');
    assert.equal(segundo.resumen.excedenteAcumulado, 510219.88, 'lo que lleva abonado en el crédito');
    assert.equal(segundo.resumen.capitalAplicado, 288886.55);
    assert.equal(segundo.resumen.ahorroInteres, 22244.25);
    // La cuenta que el informe le enseña a la socia tiene que cerrar.
    const baja = bajaPendiente(filas, segundo);
    assert.ok(Math.abs(baja - (segundo.resumen.excedente + segundo.resumen.ahorroInteres)) < 0.05,
        `lo pendiente baja ${baja}`);
});

test('con cuotas pagadas después del abono, el excedente sigue siendo lo pagado de más', () => {
    // El abono quedó sin aplicar (no pasó por el formulario) y la socia pagó
    // después dos cuotas por su valor. Al aplicarlo, el interés que se le cobró
    // de más en esas dos se le reconoce como capital: el saldo baja MÁS que el
    // excedente, y esa diferencia no puede presentarse como dinero que pagó.
    const filas = cronograma({ principal: 8000000, cuotas: 12, tasa: 0.014 });
    filas[0].estado = 'Pago';
    filas[0].valorCuotaPago = 1000000;
    for (const n of [2, 3]) { filas[n - 1].estado = 'Pago'; filas[n - 1].valorCuotaPago = filas[n - 1].valorCuotaVariable; }

    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    assert.ok(Math.abs(plan.resumen.excedente - 221333.33) < 0.05, `excedente ${plan.resumen.excedente}`);
    assert.ok(plan.resumen.interesReintegrado > 6000, `reintegrado ${plan.resumen.interesReintegrado}`);
    assert.ok(Math.abs(plan.resumen.capitalAplicado - (plan.resumen.excedente + plan.resumen.interesReintegrado)) < 0.05);
    const baja = bajaPendiente(filas, plan);
    assert.ok(Math.abs(baja - (plan.resumen.capitalAplicado + plan.resumen.ahorroInteres)) < 0.05, `lo pendiente baja ${baja}`);
});

test('un pago que supera toda la deuda: el excedente es lo pagado de más y el resto es sobrante', () => {
    const filas = cronograma({ principal: 1200000, cuotas: 12, tasa: 0.014 });
    pagarPorFormulario(filas, 1, filas[0].valorCuotaVariable + 1300000);
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.cancelaElCredito, true);
    assert.equal(plan.resumen.excedente, 1300000);
    assert.equal(plan.resumen.sobrante, 200000);
    assert.equal(plan.resumen.capitalAplicado, 1100000); // lo que quedaba de capital
});

test('un pago registrado tarde no desordena el cronograma', () => {
    const filas = cronograma({ principal: 7000000, cuotas: 12, tasa: 0.016, primerMes: 10 });
    // La cuota 1 vencía el 10 de octubre; se registra el 21 de noviembre, con
    // la cuota 2 (10 de noviembre) todavía pendiente.
    pagarPorFormulario(filas, 1, filas[0].valorCuotaVariable + 500000, '2026-11-21');

    assert.deepEqual(ordenarCuotas(filas).map((f) => f.itemQuantity), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const d = analizarCronograma(filas);
    assert.equal(d.encadenado, true);
    assert.equal(d.recalculable, true, d.motivo);
});

test('sin numeración fiable se sigue ordenando por fecha', () => {
    const filas = cronograma({ principal: 1000000, cuotas: 3, tasa: 0.016 });
    filas[0].itemQuantity = 2; // dos cuotas con el mismo número: importación defectuosa
    const orden = ordenarCuotas([filas[2], filas[0], filas[1]]).map((f) => f.id);
    assert.deepEqual(orden, [1, 2, 3]);
});

test('un cronograma francés (cuota fija) se sigue rechazando', () => {
    const tasa = 0.016; const n = 6; const principal = 3000000;
    const cuota = principal * tasa / (1 - Math.pow(1 + tasa, -n));
    const filas = []; let saldo = principal;
    for (let i = 1; i <= n; i++) {
        const interes = r2(saldo * tasa);
        const saldoFinal = i === n ? 0 : r2(saldo - (cuota - interes));
        filas.push({
            id: i, itemQuantity: i, estado: 'Pendiente', fechaPagoMax: `2026-${String(i).padStart(2, '0')}-10`,
            interesMensual: tasa, saldoInicial: r2(saldo), valorInteresesAmortizados: interes,
            valorCuotaVariable: r2(cuota), valorCuotaPago: 0, saldoFinal,
        });
        saldo = saldoFinal;
    }
    const d = analizarCronograma(filas);
    assert.equal(d.capitalConstante, false);
    assert.equal(d.recalculable, false);
});

test('un salto de capital que no corresponde al excedente se sigue rechazando', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    for (const n of [1, 2, 3]) pagarPorFormulario(filas, n, filas[n - 1].valorCuotaVariable);
    // La cuota 4 se paga con $500.000 de más, pero su saldo final se rebaja en
    // $900.000: las cifras no cuentan la misma historia.
    const c = pagarPorFormulario(filas, 4, filas[3].valorCuotaVariable + 500000);
    c.saldoFinal -= 400000;
    assert.equal(analizarCronograma(filas).recalculable, false);
});

test('una cadena rota sin ningún sobrepago se sigue rechazando', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    filas[4].saldoInicial += 50000;
    assert.equal(analizarCronograma(filas).encadenado, false);
});


// ── El pago de cuotas con dinero de más ─────────────────────────────────────────
//
// Caso real (diciembre de 2026): una socia pagó las dos últimas cuotas de su
// préstamo y el sistema no recalculó nada. La pantalla decía «el saldo no
// encadena: carga histórica», la última cuota seguía pendiente aunque ya estaba
// pagada y el préstamo seguía vigente. Eran cuatro defectos distintos con el mismo
// síntoma, y cada prueba de aquí reproduce uno.

const valor = (filas, n) => filas.find((f) => f.itemQuantity === n).valorCuotaVariable;
const alDia = (filas, hasta) => { for (let n = 1; n <= hasta; n++) pagarPorFormulario(filas, n, valor(filas, n)); };

test('pagar las dos últimas cuotas juntas: el formulario guarda 0 y el cronograma sigue siendo sano', () => {
    const filas = cronograma({ principal: 3000000, cuotas: 6, tasa: 0.014 });
    alDia(filas, 4);
    const c = pagarPorFormulario(filas, 5, valor(filas, 5) + valor(filas, 6));
    // El pago supera la deuda: el saldo que saldría es negativo y el formulario guarda cero.
    assert.equal(c.saldoFinal, 0);
    const d = analizarCronograma(filas);
    assert.equal(d.encadenado, true, d.motivo);
    assert.equal(d.capitalConstante, true, d.motivo);
    assert.equal(d.recalculable, true, d.motivo);
});

test('un pago que supera toda la deuda en una cuota intermedia también es recalculable', () => {
    const filas = cronograma({ principal: 8000000, cuotas: 10, tasa: 0.016 });
    alDia(filas, 2);
    pagarPorFormulario(filas, 3, filas[2].saldoInicial + filas[2].valorInteresesAmortizados + 30000);
    assert.equal(analizarCronograma(filas).recalculable, true);
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.cancelaElCredito, true);
    assert.equal(plan.resumen.sobrante, 30000);
});

test('el caso SOL26: $286.000 sobre una cuota de $147.428,57 deja la última en poco más de $4.000', () => {
    const filas = cronograma({ principal: 2000000, cuotas: 14, tasa: 0.016 });
    alDia(filas, 12);
    const c = pagarPorFormulario(filas, 13, 286000);
    assert.equal(c.saldoFinal, 4286);
    assert.equal(analizarCronograma(filas).recalculable, true);
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    const ultima = plan.filas.find((f) => f.id === 14);
    assert.ok(ultima.valorCuotaVariable > 4000 && ultima.valorCuotaVariable < 4500, `la última vale ${ultima.valorCuotaVariable}`);
});

test('dos cuotas que suman lo pagado son un pago de cuotas, no un abono a capital', () => {
    const filas = cronograma({ principal: 3000000, cuotas: 6, tasa: 0.014 });
    alDia(filas, 4);
    pagarPorFormulario(filas, 5, valor(filas, 5) + valor(filas, 6));
    const plan = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.saldadas.length, 1);
    assert.equal(plan.resumen.cancelaElCredito, true);
    assert.equal(plan.resumen.sobranteADevolver, 0);
    assert.equal(esPagoDeCuotasCompletas(plan), true);
});

test('el redondeo de quien consigna de más no vuelve el pago un abono, pero un resto grande sí', () => {
    const base = () => { const f = cronograma({ principal: 3000000, cuotas: 6, tasa: 0.014 }); alDia(f, 4); return f; };
    const redondeado = base();
    pagarPorFormulario(redondeado, 5, valor(redondeado, 5) + valor(redondeado, 6) + 400);
    assert.equal(esPagoDeCuotasCompletas(planificarPagoAdelantado({ cuotas: redondeado })), true, 'un resto de $400 es redondeo');
    const conResto = base();
    pagarPorFormulario(conResto, 4, valor(conResto, 4) + valor(conResto, 5) + 50000);
    assert.equal(esPagoDeCuotasCompletas(planificarPagoAdelantado({ cuotas: conResto })), false, 'un resto de $50.000 es otra decisión');
});

test('el reparto rehace el saldo final de la cuota de origen: el cronograma no queda cortado', () => {
    // Antes solo se tocaba el pago. La cuota de origen conservaba el saldo final de
    // cuando tenía el pago ENTERO, el cronograma se cortaba entre ella y la
    // siguiente, y el préstamo quedaba «sin recalcular» para siempre.
    const filas = cronograma({ principal: 2000000, cuotas: 14, tasa: 0.016 });
    alDia(filas, 2);
    pagarPorFormulario(filas, 3, valor(filas, 3) + valor(filas, 4) + valor(filas, 5) + 14143);
    const plan = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.saldadas.length, 2);
    assert.ok(Math.abs(plan.resumen.sobrante - 14143) < 0.05);

    const despues = aplicarCambiosAFilas(filas, plan.cambios);
    const origen = despues.find((f) => f.id === 3);
    assert.ok(Math.abs(origen.saldoFinal - saldoPorPago(origen)) < 1, 'el saldo final corresponde al pago que le queda');
    const d = analizarCronograma(despues);
    assert.equal(d.encadenado, true, d.motivo);
    assert.equal(d.recalculable, true, d.motivo);
    // Y el resto de $14.143 es un abono que se puede aplicar.
    const abono = planificarReajuste({ cuotas: despues, politica: REDUCIR_CUOTA });
    assert.equal(abono.ok, true, abono.motivo);
    assert.ok(Math.abs(abono.resumen.excedente - 14143) < 1, `abono de ${abono.resumen.excedente}`);
});

test('lo más antiguo se paga primero: el dinero de más completa la cuota que quedó corta', () => {
    const filas = cronograma({ principal: 4000000, cuotas: 12, tasa: 0.014 });
    alDia(filas, 3);
    pagarPorFormulario(filas, 4, valor(filas, 4) - 14143);                // pagó de menos y se dio por pagada
    for (const n of [5, 6]) pagarPorFormulario(filas, n, valor(filas, n));
    pagarPorFormulario(filas, 7, valor(filas, 7) + 14143);                // y al mes siguiente lo compensó
    const plan = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.anteriores.length, 1);
    assert.equal(plan.anteriores[0].numero, 4);
    assert.ok(Math.abs(plan.anteriores[0].falta - 14143) < 0.05);
    assert.equal(plan.saldadas.length, 0);
    assert.equal(esPagoDeCuotasCompletas(plan), true);

    const despues = aplicarCambiosAFilas(filas, plan.cambios);
    assert.equal(abonosSinAplicar(despues).length, 0);
    assert.equal(analizarCronograma(despues).recalculable, true);
    for (const n of [4, 7]) {
        const c = despues.find((f) => f.itemQuantity === n);
        assert.ok(Math.abs(c.valorCuotaPago - c.valorCuotaVariable) < 0.05, `la cuota ${n} queda pagada por su valor`);
    }
});

test('un pago corto ya no se lee como «carga histórica», y sigue sin recalcularse automáticamente', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 12, tasa: 0.014 });
    alDia(filas, 1);
    pagarPorFormulario(filas, 2, valor(filas, 2) - 7000);                 // marcada pagada por menos de su valor
    pagarPorFormulario(filas, 4, valor(filas, 4) + 120000);
    const d = analizarCronograma(filas);
    assert.equal(d.encadenado, true, 'el corte lo explica el pago de la cuota 2');
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, false);
    assert.match(plan.motivo, /por debajo de su valor/);
});

test('un pago anotado en la última fila cubre la penúltima, que seguía pendiente', () => {
    const filas = cronograma({ principal: 3000000, cuotas: 6, tasa: 0.014 });
    alDia(filas, 4);
    pagarPorFormulario(filas, 6, valor(filas, 5) + valor(filas, 6));
    const sin = abonosSinAplicar(filas);
    assert.equal(sin.length, 1, 'el excedente de la última fila no puede darse por aplicado: hay una cuota en descubierto');
    assert.equal(sin[0].cubreAtrasos, true);
    const plan = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.anteriores.length, 1);
    assert.equal(plan.anteriores[0].numero, 5);
    assert.equal(plan.resumen.cancelaElCredito, true);
});

test('una cuota cuyo abono ya se aplicó no se toma como origen de un reparto', () => {
    // Su excedente sigue a la vista, pero ese dinero ya amortizó capital: repartirlo
    // contaría lo mismo dos veces.
    const filas = cronograma({ principal: 8000000, cuotas: 12, tasa: 0.014 });
    pagarPorFormulario(filas, 1, valor(filas, 1) + 500000);
    aplicar(filas, planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA }));
    assert.equal(abonosSinAplicar(filas).length, 0);
    assert.equal(planificarPagoAdelantado({ cuotas: filas }).ok, false);

    // Un pago posterior que sí cubre cuotas se reparte aunque la cuota 1 siga mostrando su excedente.
    pagarPorFormulario(filas, 2, filas[1].valorCuotaVariable + filas[2].valorCuotaVariable + filas[3].valorCuotaVariable);
    const plan = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.origen.numero, 2);
    assert.equal(plan.saldadas.length, 2);
});

test('un corte que ningún pago explica se sigue rechazando, y el mensaje dice dónde está', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    alDia(filas, 2);
    filas[3].saldoInicial += 50000;                                       // la cuota 4 arranca 50.000 más arriba de lo que termina la 3
    const d = analizarCronograma(filas);
    assert.equal(d.recalculable, false);
    assert.equal(d.hallazgo.regla, 'encadenado');
    assert.match(d.motivo, /entre la cuota 3 \(P3\) y la 4 \(P4\)/);
    assert.match(d.motivo, /diferencia de \$50\.000/);
    assert.match(d.motivo, /Ningún pago explica ese corte/);
    assert.equal(d.hallazgo.cuota, '3 (P3)');
});

test('el mensaje de un interés incoherente nombra la cuota y las cifras', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    filas[2].valorInteresesAmortizados += 9000;
    const d = analizarCronograma(filas);
    assert.equal(d.coherente, false);
    assert.equal(d.hallazgo.regla, 'coherente');
    assert.match(d.motivo, /cuota 3 \(P3\)/);
    assert.match(d.motivo, /1,6 %/);
});

test('sin cuotas pendientes lo que sobra es del socio y el mensaje lo dice', () => {
    const filas = cronograma({ principal: 1000000, cuotas: 2, tasa: 0.014 });
    pagarPorFormulario(filas, 1, valor(filas, 1));
    // Las dos pagadas y la última con $20.000 de más: no hay nada que recalcular, pero ese dinero no es del fondo.
    pagarPorFormulario(filas, 2, valor(filas, 2) + 20000);
    filas[0].valorCuotaPago = valor(filas, 1) + 20000;                    // el excedente quedó en la primera, ya no hay una «siguiente» pendiente
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, false);
    assert.equal(plan.sinPendientes, true);
});

// Una simulación con semilla fija: préstamos al azar y, cuota a cuota, lo que hace el
// formulario de pagos. Ninguno de los flujos corrientes del administrador puede dejar
// al préstamo bloqueado por la guarda: si el motor se niega, tiene que ser por una
// razón que nombre la cuota, no por una «carga histórica» que nunca existió.
test('simulación: los flujos corrientes del administrador no bloquean un préstamo sano', () => {
    let semilla = 20261211;
    const azar = () => { semilla = (semilla * 1664525 + 1013904223) % 4294967296; return semilla / 4294967296; };
    const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
    const elegir = (xs) => xs[Math.floor(azar() * xs.length)];
    const flujos = {
        'las dos últimas juntas': (f, n) => { alDia(f, n - 2); pagarPorFormulario(f, n - 1, valor(f, n - 1) + valor(f, n)); },
        'las tres últimas juntas': (f, n) => { alDia(f, n - 3); pagarPorFormulario(f, n - 2, valor(f, n - 2) + valor(f, n - 1) + valor(f, n)); },
        'casi toda la deuda': (f, n) => { alDia(f, n - 2); const c = f[n - 2]; pagarPorFormulario(f, n - 1, Math.round((c.saldoInicial + c.valorInteresesAmortizados) * 0.985 / 1000) * 1000); },
        'toda la deuda en una cuota intermedia': (f, n) => { const k = Math.floor(n / 2); alDia(f, k - 1); const c = f[k - 1]; pagarPorFormulario(f, k, c.saldoInicial + c.valorInteresesAmortizados); },
        'más que toda la deuda': (f, n) => { const k = Math.floor(n / 2); alDia(f, k - 1); const c = f[k - 1]; pagarPorFormulario(f, k, c.saldoInicial + c.valorInteresesAmortizados + 30000); },
        'un abono moderado': (f, n) => { const k = Math.floor(n / 2); alDia(f, k - 1); pagarPorFormulario(f, k, valor(f, k) + f[k - 1].saldoFinal * (0.1 + azar() * 0.5)); },
    };
    let casos = 0;
    for (let t = 0; t < 120; t++) {
        const principal = elegir([1000000, 2000000, 3000000, 5000000, 8000000]);
        const n = elegir([6, 7, 10, 12, 14, 18, 24]);
        const tasa = elegir([0.014, 0.016]);
        for (const [nombre, aplicarFlujo] of Object.entries(flujos)) {
            const filas = cronograma({ principal, cuotas: n, tasa });
            aplicarFlujo(filas, n);
            const d = analizarCronograma(filas);
            assert.equal(d.recalculable, true, `${nombre} ($${principal} a ${n} cuotas al ${tasa * 100} %): ${d.motivo}`);
            casos++;
        }
    }
    assert.ok(casos >= 700);
});

test('un corte tras una cuota pagada EXACTA no lo explica su pago: se sigue rechazando', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    alDia(filas, 3);                                                      // cuotas 1-3 pagadas por su valor
    filas[3].saldoInicial += 50000;                                       // la 4 arranca 50.000 más arriba de lo que termina la 3
    const d = analizarCronograma(filas);
    assert.equal(d.recalculable, false);
    assert.equal(d.hallazgo.regla, 'encadenado');
});

test('un faltante de un ejercicio cerrado no se completa con dinero de hoy', () => {
    const filas = cronograma({ principal: 4000000, cuotas: 12, tasa: 0.014 });
    alDia(filas, 3);
    pagarPorFormulario(filas, 4, valor(filas, 4) - 14143);                // se dio por pagada de menos…
    filas.find((f) => f.itemQuantity === 4).fechaPagoMax = '2025-06-10';  // …en un año ya cerrado
    for (const n of [5, 6]) pagarPorFormulario(filas, n, valor(filas, n));
    pagarPorFormulario(filas, 7, valor(filas, 7) + 14143);
    const cerrado = (c) => !Number.isFinite(parseInt(String(c.fechaPagoMax).slice(0, 4), 10)) || parseInt(String(c.fechaPagoMax).slice(0, 4), 10) >= 2026;

    const conFiltro = planificarPagoAdelantado({ cuotas: filas, atrasoValido: cerrado });
    assert.equal(conFiltro.ok, false, 'sin atrasos vigentes, el dinero de más es un abono a capital');
    assert.equal(abonosSinAplicar(filas, { atrasoValido: cerrado }).some((x) => x.cubreAtrasos), false);

    const sinFiltro = planificarPagoAdelantado({ cuotas: filas });
    assert.equal(sinFiltro.ok, true);
    assert.equal(sinFiltro.anteriores.length, 1, 'sin el filtro se seguía comportando como antes');
});

/** SOL26 tal como lo dejó producción el 11 dic 2026: $1.000.000 a 7 cuotas al 1,6 %, con la cuota 2 anotada por lo que se pagó. */
function sol26ConValorSobrescrito() {
    const filas = cronograma({ principal: 1000000, cuotas: 7, tasa: 0.016 });
    pagarPorFormulario(filas, 1, valor(filas, 1));
    filas[1].valorCuotaVariable = 160000;                                 // «Valor de la cuota» = lo que pagó el socio
    pagarPorFormulario(filas, 2, 160000);                                 // el formulario calcula el saldo final con ese pago
    pagarPorFormulario(filas, 3, valor(filas, 3));
    pagarPorFormulario(filas, 4, valor(filas, 4) + 14143);
    pagarPorFormulario(filas, 5, valor(filas, 5));
    pagarPorFormulario(filas, 6, 286000);                                 // las dos últimas, casi
    return filas;
}

test('SOL26: el corte de la cuota 2 se explica con su causa y con lo que el cronograma le pide', () => {
    const filas = sol26ConValorSobrescrito();
    const d = analizarCronograma(filas);
    assert.equal(d.recalculable, false);
    assert.equal(d.hallazgo.regla, 'encadenado');
    assert.equal(d.hallazgo.causa, 'valor-igual-al-pago');
    assert.equal(d.hallazgo.valorSegunCronograma, 156571.43);
    assert.match(d.motivo, /sí corresponde a ese pago/);
    assert.match(d.motivo, /el cronograma le pide \$156\.571/);
    assert.match(d.motivo, /los \$3\.429 de más cuentan como abono/);
    assert.doesNotMatch(d.motivo, /no corresponde a ese pago/);
});

test('SOL26: con el valor de la cuota 2 en lo que pide el cronograma, el préstamo se recalcula y se cancela', () => {
    const filas = sol26ConValorSobrescrito();
    filas[1].valorCuotaVariable = 156571.43;                              // la corrección que pide el mensaje
    assert.equal(analizarCronograma(filas).recalculable, true);
    const exc = abonosSinAplicar(filas).map((x) => r2(x.excedente));
    assert.deepEqual(exc, [3428.57, 14143, 138571.43]);                   // los tres pagos de más que el valor escrito escondía
    const plan = planificarReajuste({ cuotas: filas, politica: REDUCIR_CUOTA });
    assert.equal(plan.ok, true, plan.motivo);
    assert.equal(plan.cancelaElCredito, true);
    assert.ok(Math.abs(plan.resumen.excedente - 156143) < 2);
    assert.ok(Math.abs(plan.resumen.sobrante - 13966.79) < 3, `sobrante ${plan.resumen.sobrante}`);
});

test('un corte tras una cuota con pago atípico o sin pago conserva su mensaje de siempre', () => {
    const filas = cronograma({ principal: 5000000, cuotas: 10, tasa: 0.016 });
    alDia(filas, 2);
    filas[3].saldoInicial += 50000;
    const d = analizarCronograma(filas);
    assert.equal(d.hallazgo.causa, null);
    assert.match(d.motivo, /Ningún pago explica ese corte/);
});
