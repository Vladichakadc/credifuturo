import { ESTADOS_VIVOS } from './misCreditos.js';

// Con qué años abre la lista de Préstamos: los del fondo MÁS aquellos en que se desembolsó un préstamo que sigue vivo.
//
// La lista filtra por el año del DESEMBOLSO. El 2 de enero de 2027 abrió en «2027 y 2028» y mostró «0 de 38 préstamos»,
// con ocho créditos vigentes entregados en 2026: el dinero seguía en la calle y la pantalla decía $0.
export function aniosConVigentes(porDefecto = [], prestamos = []) {
    const vivos = (prestamos || [])
        .filter((p) => ESTADOS_VIVOS.includes(String(p?.estado || '').trim().toLowerCase()))
        .map((p) => parseInt(p.anioDesembolso, 10))
        .filter(Number.isInteger);
    return [...new Set([...porDefecto.map(Number), ...vivos])].sort((a, b) => a - b);
}
