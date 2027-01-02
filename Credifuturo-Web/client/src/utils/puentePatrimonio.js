/**
 * Puente del patrimonio: de cuánto había hace 12 meses a cuánto hay hoy, con lo que entró o salió en cada trimestre.
 * `puntos`: la salida de `patrimonioMensual` (savingsSeries.js), la misma serie del mini-gráfico de «Patrimonio de socios»,
 * así que la última barra es esa cifra. Una baja se dibuja con su altura y `negativo: true`; nunca se dibuja bajo cero.
 * null con menos de 4 meses: no hay un recorrido que contar.
 */
export function puentePatrimonio(puntos, meses = 12, tramo = 3) {
    const p = (puntos || []).slice(-(meses + 1));
    if (p.length < 4) return null;
    const inicio = p[0], fin = p.at(-1), resto = p.slice(1);
    const barras = [{ clave: 'inicio', etiqueta: inicio.label, base: 0, valor: Math.max(0, inicio.acumCausado), delta: inicio.acumCausado, acum: inicio.acumCausado, total: true, negativo: false }];
    let antes = inicio.acumCausado;
    for (let i = 0; i < resto.length; i += tramo) {
        const grupo = resto.slice(i, i + tramo), acum = grupo.at(-1).acumCausado, delta = acum - antes;
        const [a, b] = [grupo[0].label, grupo.at(-1).label];
        barras.push({ clave: `t${i}`, etiqueta: a === b ? a : `${a.split(' ')[0]}–${b}`, base: Math.max(0, Math.min(antes, acum)), valor: Math.abs(delta), delta, acum, total: false, negativo: delta < 0 });
        antes = acum;
    }
    barras.push({ clave: 'hoy', etiqueta: 'Hoy', base: 0, valor: Math.max(0, fin.acumCausado), delta: fin.acumCausado, acum: fin.acumCausado, total: true, negativo: false });
    const tramos = barras.filter((b) => !b.total);
    return { barras, desde: inicio, hasta: fin, cambio: fin.acumCausado - inicio.acumCausado, meses: resto.length, mejor: tramos.reduce((m, b) => (b.delta > m.delta ? b : m)) };
}
