/**
 * Concentración de cartera con la MISMA base que la cartera total del Panel.
 *
 * La consulta de deudores suma todas las cuotas en 'Pendiente', incluidas las de préstamos que ya no existen
 * (huérfanas) y las que siguen en 'Pendiente' aunque ya se pagaron. La cartera total del panel las descarta.
 * Dividir una suma con esas filas entre una cartera sin ellas inflaba el «% en los 3 mayores deudores».
 *
 * @param {Array<{clientId:any, saldo?:number}>} deudores  filas de la consulta (clientId, cedula, nombre…)
 * @param {Map<any, number>} saldoPorSocio  saldo de cada socio tras los descartes de la cartera
 * @returns {Array} los mismos deudores con `saldo` corregido, sin saldo cero, de mayor a menor
 */
function rehacerConcentracion(deudores, saldoPorSocio) {
    return (deudores || [])
        .map(d => ({ ...d, saldo: Math.round(Number(saldoPorSocio.get(String(d.clientId))) || 0) }))
        .filter(d => d.saldo > 0)
        .sort((a, b) => b.saldo - a.saldo);
}

/** Suma de los N mayores saldos y su peso sobre la cartera (en %, un decimal). */
function pesoMayores(deudores, carteraTotal, n = 3) {
    const suma = (deudores || []).slice(0, n).reduce((s, d) => s + (Number(d.saldo) || 0), 0);
    return { suma, pct: carteraTotal > 0 ? +((suma / carteraTotal) * 100).toFixed(1) : 0 };
}

module.exports = { rehacerConcentracion, pesoMayores };
