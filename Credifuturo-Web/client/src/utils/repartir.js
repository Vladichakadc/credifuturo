const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «2026-12-13» → «13 dic 2026», sin pasar por Date (evita el corrimiento de zona horaria). */
export function fechaCorta(iso) {
    const [a, m, d] = String(iso || '').slice(0, 10).split('-').map((x) => parseInt(x, 10));
    if (!a || !m || !d) return '';
    return `${d} ${MESES[m - 1]} ${a}`;
}
