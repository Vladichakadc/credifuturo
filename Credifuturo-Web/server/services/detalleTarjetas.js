'use strict';
// Detalle por socio de las tarjetas del Panel Principal (Vladi, 31 dic 2026: «al darle enter a cada tarjeta debe
// generar una ventana con el detalle con el valor de cada socio y la sumaria total»).
//
// Puro, sin base de datos: la ruta trae las filas con los MISMOS filtros que /dashboard-stats y esto las junta por
// socio. El total sale de sumar las filas SIN redondear y redondear una vez, igual que cada tarjeta, para que la
// ventana diga lo mismo que la tarjeta al peso (redondear fila por fila puede descuadrar unos pesos).

const nombreDe = (c) => [c?.name, c?.surname1, c?.surname2].filter(Boolean).join(' ').trim() || 'Sin nombre';

// filas: [{ clientId, Client:{name,surname1,surname2,cedula,estatus}, valor, n? }]
function agruparPorSocio(filas) {
    const mapa = new Map();
    for (const f of filas || []) {
        const id = f.clientId;
        if (id == null) continue;
        if (!mapa.has(id)) {
            mapa.set(id, {
                clientId: id, nombre: nombreDe(f.Client), cedula: f.Client?.cedula || '', estatus: f.Client?.estatus || '',
                valorBruto: 0, n: 0,
            });
        }
        const r = mapa.get(id);
        r.valorBruto += Number(f.valor) || 0;
        r.n += Number(f.n ?? 1);
    }
    return [...mapa.values()];
}

function armarDetalle(filas, { tipo = 'pesos', minimoPesos = true } = {}) {
    const socios = agruparPorSocio(filas)
        .filter((r) => !minimoPesos || Math.abs(r.valorBruto) > 0 || tipo !== 'pesos')
        .sort((a, b) => b.valorBruto - a.valorBruto || a.nombre.localeCompare(b.nombre, 'es'))
        .map((r) => ({ clientId: r.clientId, nombre: r.nombre, cedula: r.cedula, estatus: r.estatus, valor: Math.round(r.valorBruto), n: r.n }));
    const total = Math.round(agruparPorSocio(filas).reduce((t, r) => t + r.valorBruto, 0));
    return { tipo, socios, total, cantidad: socios.length };
}

module.exports = { nombreDe, agruparPorSocio, armarDetalle };
