/**
 * Un valor de texto libre que, si es un número, se lee como porcentaje.
 *
 * Nace del campo «Observaciones» de la Lista de Ahorros: es TEXTO LIBRE, y a veces
 * trae un número (la tasa o la proporción de algo) que se leía mejor como porcentaje.
 * Se resuelve solo al MOSTRAR: el dato guardado no se toca, porque reescribir filas
 * para cambiar cómo se ven es justo lo que no hay que hacer.
 *
 * Reglas, pensadas para no inventar nada:
 *   · Solo se convierte un texto que sea EXACTAMENTE un número («0,014», «0.014», «1,4»).
 *     «Pagó con retraso», «1.5 meses» o «0,014 mensual» se devuelven como null y la
 *     pantalla los deja como están.
 *   · Un texto que ya trae «%» tampoco se toca.
 *   · Un importe con separador de miles («5.000») tampoco: ver la guarda más abajo.
 *   · Una FRACCIÓN (|n| ≤ 1, como 0,014) se multiplica por 100 — es como el sistema
 *     guarda las tasas (`interesMensual` vale 0,014). Un número mayor que 1 (como 1,4)
 *     ya es un porcentaje y se muestra tal cual. El 1 exacto es ambiguo (¿100 % o 1 %?);
 *     se lee como fracción, igual que en el resto del sistema.
 *
 * Devuelve el texto ya formateado en es-CO («1,4%») o null si no aplica.
 */
export function comoPorcentaje(valor) {
    if (valor === null || valor === undefined) return null;
    const texto = String(valor).trim();
    if (!/^-?\d+([.,]\d+)?$/.test(texto)) return null;

    // «5.000» o «50,000» es un importe con separador de miles, no 5 ni 50 por ciento. Un
    // número con exactamente tres decimales y parte entera distinta de cero se deja como
    // texto: preferible no convertir que mostrar un importe como si fuera una tasa. («0,014»
    // sí: su parte entera es cero, es una fracción.)
    if (/^-?[1-9]\d*[.,]\d{3}$/.test(texto)) return null;

    const n = parseFloat(texto.replace(',', '.'));
    if (!Number.isFinite(n)) return null;

    const porcentaje = Math.abs(n) <= 1 ? n * 100 : n;
    // Hasta dos decimales y sin ceros de relleno: 1,4% y no 1,40%.
    return `${porcentaje.toLocaleString('es-CO', { maximumFractionDigits: 2 })}%`;
}
