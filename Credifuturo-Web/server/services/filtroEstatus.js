/**
 * Filtro de estatus del socio con selección múltiple (pedido de Vladi, 2 ene 2027). `?status=` acepta uno o varios
 * separados por coma; vacío o «Todos» significa sin filtro.
 */
function leerEstatus(valor) {
    const lista = [...new Set(String(valor || '').split(',').map((s) => s.trim()).filter(Boolean))];
    return lista.includes('Todos') ? [] : lista;
}

/** Condición de Sequelize para `Client.estatus`. El comodín va solo al final: tolera espacios de más
 * en lo importado («Activo ») sin que «Activo» deje pasar a los «Inactivo». */
function condicionEstatus(Op, lista) {
    if (!lista.length) return null;
    const c = lista.map((s) => ({ [Op.like]: `${s}%` }));
    return c.length === 1 ? c[0] : { [Op.or]: c };
}

const cumpleEstatus = (lista, estatus) => !lista.length
    || lista.some((s) => String(estatus || '').trim().toLowerCase().startsWith(s.toLowerCase()));

module.exports = { leerEstatus, condicionEstatus, cumpleEstatus };
