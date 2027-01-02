// Lectura del reparto para la vista de administración (pedido de Vladi, 13 dic 2026: «Incluye en reparto de
// utilidades del administrador más tarjetas gráficas informativas que recomiendes basado en tu experiencia en bancos y
// fondos de inversión»).
//
// Son las preguntas con que un comité de un fondo revisa una distribución antes de aprobarla:
//
//   · concentracion  — ¿se reparte entre muchos o se lo llevan pocos? (índice Herfindahl, el que usan los bancos para
//                      medir concentración de cartera, y su traducción a «equivale a N socios con partes iguales»).
//   · rentabilidades — ¿cuánto le rindió a un socio típico cada peso ahorrado, y qué tan lejos están el que más y el
//                      que menos? (mediana y rango, no promedio: un solo socio grande no mueve la mediana).
//   · aprovechamiento — ¿cuánto del ahorro de verdad trabajó el año? (capital ponderado ÷ capital, el «saldo
//                      promedio» de un extracto bancario), y qué parte viene del saldo de años anteriores.
//   · permanencia    — ¿se quedó el dinero con que abrimos el año? (tasa de retención de saldos).
//   · puente         — de la ganancia del fondo a lo que llega a los socios, paso por paso (la conciliación de un acta).
//   · capitalPorMes  — de qué meses salió el capital que trabajó.
//   · tramos         — cuántos socios hay en cada tramo de lo que reciben (la segmentación de un banco por saldo).
//
// Todas reciben las FILAS que la pantalla está mostrando (después de la búsqueda) y el reparto completo, así que
// siguen el filtro Año (que vuelve a pedir el reparto al servidor), la búsqueda y la retención o los descuentos que la
// Junta esté simulando. Módulo puro, sin React, para probarlo desde server/tests como los demás utils del cliente.

import { NOMBRE_MES } from './reparto.js';
import { ticksBonitos } from './graficos.js';

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

/** Mediana de una lista de números (null si está vacía). */
export function mediana(valores) {
    const v = (valores || []).filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Concentración del reparto entre quienes reciben algo.
 * `hhi` = Σ (parte de cada socio)², entre 1/n (todos iguales) y 1 (uno se lo lleva todo). `efectivos` = 1/hhi: con
 * cuántos socios de partes iguales se obtendría la misma concentración. Umbrales del índice (los de la regulación de
 * competencia de EE. UU., los más citados): menos de 0,15 diversificado, hasta 0,25 moderado, más concentrado.
 * `top` = el 20 % de los socios que más recibe (redondeando hacia arriba, mínimo uno), con su parte conjunta y quiénes
 * son. Se mide sobre una fracción y no sobre «los cinco primeros» para que siga diciendo algo cuando la búsqueda deja
 * pocos socios: los cinco primeros de cuatro son todos.
 */
export function concentracion(filas) {
    const receptores = (filas || []).filter(f => n(f.utilidad) > 0).sort((a, b) => n(b.utilidad) - n(a.utilidad));
    const total = receptores.reduce((s, f) => s + n(f.utilidad), 0);
    if (!(total > 0)) return null;
    const partes = receptores.map(f => n(f.utilidad) / total);
    const hhi = partes.reduce((s, p) => s + p * p, 0);
    const cuantosTop = Math.max(1, Math.ceil(receptores.length * 0.2));
    const suma = (k) => partes.slice(0, k).reduce((s, p) => s + p, 0);
    return {
        receptores: receptores.length,
        total,
        hhi,
        efectivos: hhi > 0 ? 1 / hhi : 0,
        nivel: hhi < 0.15 ? 'diversificado' : hhi <= 0.25 ? 'moderado' : 'concentrado',
        top: { cuantos: cuantosTop, parte: suma(cuantosTop), socios: receptores.slice(0, cuantosTop).map((f, i) => ({ id: f.id, nombre: f.fullName, utilidad: n(f.utilidad), parte: partes[i] })) },
    };
}

/**
 * Lo que le rindió a cada socio su ahorro: lo que recibe ÷ lo que ahorró (capitalBase). Solo socios con ahorro y con
 * algo que recibir. Devuelve la mediana, el rango (con quién está en cada punta) y cuántos quedan por debajo de la
 * mitad de la mediana: suelen ser quienes ahorraron tarde en el año, y es lo primero que se pregunta en una asamblea.
 */
export function rentabilidades(filas) {
    const lista = (filas || [])
        .filter(f => n(f.capitalBase) > 0 && n(f.utilidad) > 0)
        .map(f => ({ id: f.id, nombre: f.fullName, tasa: n(f.utilidad) / n(f.capitalBase) }))
        .sort((a, b) => a.tasa - b.tasa);
    if (!lista.length) return null;
    const med = mediana(lista.map(x => x.tasa));
    return {
        socios: lista.length,
        mediana: med,
        minima: lista[0],
        maxima: lista[lista.length - 1],
        bajoMitad: lista.filter(x => x.tasa < med / 2).length,
    };
}

/**
 * Qué tanto del ahorro trabajó el año: capital ponderado ÷ capital (100 % si todo estuvo desde el 1 de enero). Y qué
 * parte de lo que trabajó viene del saldo con que se abrió el año (el renglón «Anterior» de cada socio).
 */
export function aprovechamiento(filas) {
    const base = (filas || []).reduce((s, f) => s + n(f.capitalBase), 0);
    const ponderado = (filas || []).reduce((s, f) => s + n(f.capitalPonderado), 0);
    const deApertura = (filas || []).reduce((s, f) => s + Math.max(0, n(f.porMes?.[0]?.ponderado)), 0);
    return {
        capital: base,
        ponderado,
        tasa: base > 0 ? ponderado / base : null,
        parteApertura: ponderado > 0 ? Math.min(1, deApertura / ponderado) : null,
    };
}

/**
 * Permanencia del saldo de apertura: de lo que los socios tenían al empezar el año, cuánto siguió hasta el corte
 * (aperturaPermanente ÷ capitalApertura). Más cuántos socios retiraron durante el año y el premio de permanencia que
 * se está pagando (si la Junta lo fijó).
 */
export function permanencia(filas) {
    const apertura = (filas || []).reduce((s, f) => s + Math.max(0, n(f.capitalApertura)), 0);
    const permanente = (filas || []).reduce((s, f) => s + Math.max(0, n(f.aperturaPermanente)), 0);
    return {
        apertura,
        permanente,
        tasa: apertura > 0 ? Math.min(1, permanente / apertura) : null,
        conRetiro: (filas || []).filter(f => f.huboRetiro).length,
        socios: (filas || []).length,
        premio: (filas || []).reduce((s, f) => s + n(f.premioPermanencia), 0),
    };
}

/**
 * Puente de la ganancia a lo repartido, para las filas mostradas. La retención general no es de ningún socio, así que
 * a un grupo le toca la porción de su participación; aporte general y descuentos propios sí son de cada socio. El
 * primer paso se arma con la suma de los demás, para que el puente cuadre peso a peso (con todo el fondo da la
 * ganancia del fondo, porque construirReparto ya cuadra).
 * Devuelve `{pasos:[{clave, etiqueta, valor, base, acum, total}], ganancia, repartido, seQueda}`.
 */
export function puenteGanancia(filas, reparto, { destino = '' } = {}) {
    const lista = filas || [];
    const todas = lista === reparto?.filas;
    const retencion = todas
        ? n(reparto?.retenido)
        : Math.round(lista.reduce((s, f) => s + n(f.participacion), 0) * n(reparto?.retenido));
    const aporte = lista.reduce((s, f) => s + n(f.aporteGeneral), 0);
    const propios = lista.reduce((s, f) => s + n(f.descuentoIndividual), 0);
    const repartido = lista.reduce((s, f) => s + n(f.utilidad), 0);
    const ganancia = repartido + retencion + aporte + propios;

    const pasos = [];
    let acum = ganancia;
    pasos.push({ clave: 'ganancia', etiqueta: 'Ganancia', valor: ganancia, base: 0, acum, total: true });
    const restar = (clave, etiqueta, valor) => {
        if (!(valor > 0)) return;
        acum -= valor;
        pasos.push({ clave, etiqueta, valor, base: acum, acum, total: false });
    };
    restar('retencion', destino ? `Reserva · ${destino}` : 'Reserva del fondo', retencion);
    restar('aporte', destino ? `Reserva · ${destino}` : 'Reserva del fondo', aporte);
    restar('propios', 'Descuentos propios', propios);
    pasos.push({ clave: 'repartido', etiqueta: 'Se reparte', valor: repartido, base: 0, acum: repartido, total: true });
    return { pasos, ganancia, repartido, seQueda: ganancia - repartido };
}

/**
 * El capital de las filas mostradas, mes a mes: lo que entró (ahorro + movimientos del fondo, neto) y lo que de eso
 * cuenta para el reparto (ponderado). El renglón 0 es el saldo de años anteriores. En un año en curso los meses
 * después del corte no se pintan (todavía no han pasado). `mesCorte`: 1–12.
 */
export function capitalPorMes(filas, { mesCorte = 12 } = {}) {
    const meses = Array.from({ length: 13 }, (_, mes) => ({ mes, nombre: NOMBRE_MES[mes], entro: 0, cuenta: 0, movimientos: 0 }));
    for (const f of filas || []) {
        for (const m of f.porMes || []) {
            const fila = meses[m.mes];
            if (!fila) continue;
            fila.entro += n(m.ahorro) + n(m.fondo);
            fila.cuenta += n(m.ponderado);
            fila.movimientos += n(m.n);
        }
    }
    const hasta = Math.min(12, Math.max(1, Math.round(n(mesCorte)) || 12));
    const serie = meses.filter(m => m.mes <= hasta && (m.mes > 0 || m.movimientos > 0));
    const totalCuenta = serie.reduce((s, m) => s + m.cuenta, 0);
    return {
        serie: serie.map(m => ({ ...m, parte: totalCuenta > 0 ? m.cuenta / totalCuenta : 0 })),
        totalEntro: serie.reduce((s, m) => s + m.entro, 0),
        totalCuenta,
    };
}

/**
 * Cuántos socios hay en cada tramo de lo que reciben. Los cortes son números redondos (los mismos del eje de los
 * gráficos), con unos cinco tramos. Los socios en cero (un descuento se llevó su parte) van en su propio tramo.
 * Devuelve `[{desde, hasta, socios, suma, ceros?}]`.
 */
export function tramos(filas, cuantos = 5) {
    const lista = filas || [];
    const conParte = lista.filter(f => n(f.utilidad) > 0);
    const enCero = lista.filter(f => n(f.base) > 0 && !(n(f.utilidad) > 0));
    const salida = [];
    if (enCero.length) salida.push({ desde: 0, hasta: 0, socios: enCero.length, suma: 0, ceros: true });
    if (!conParte.length) return salida;
    const max = Math.max(...conParte.map(f => n(f.utilidad)));
    const { ticks } = ticksBonitos(max, cuantos);
    for (let i = 0; i < ticks.length - 1; i++) {
        const desde = ticks[i], hasta = ticks[i + 1];
        const ultimo = i === ticks.length - 2;
        const dentro = conParte.filter(f => n(f.utilidad) > desde && (n(f.utilidad) <= hasta || ultimo));
        salida.push({ desde, hasta, socios: dentro.length, suma: dentro.reduce((s, f) => s + n(f.utilidad), 0) });
    }
    return salida;
}
