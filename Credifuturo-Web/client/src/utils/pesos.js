/**
 * El único formato de dinero de la app: «$1.234.568».
 *
 * Signo $ pegado a la cifra, punto como separador de miles, sin decimales,
 * redondeado al peso más cercano. Lo pidió Vladi el 11 dic 2026: antes cada
 * pantalla traía su propio formateador y unas mostraban «$1.234.567,53», otras
 * «$ 1.234.568,00» (Intl con style currency) y otras «$-2.500».
 *
 * EL REDONDEO ES SOLO DE PRESENTACIÓN. Nada de aquí debe usarse para calcular
 * ni para guardar: saldos, intereses y reparto se calculan con el valor exacto,
 * y redondear antes de sumar descuadraría los totales. Para los campos de los
 * formularios está `leerPesos` y `components/ui/PesosInput`, que solo cambian el
 * valor cuando la persona escribe uno nuevo.
 *
 * La agrupación de miles se hace a mano y no con toLocaleString('es-CO'): el
 * resultado no depende de la versión de ICU del navegador (en algunas locales
 * «es» un número de 4 cifras sale sin punto: «5000»), y así la prueba del
 * servidor fija exactamente lo que ve la persona.
 */

const aNumero = (n) => {
    if (n === null || n === undefined || n === '') return NaN;
    if (typeof n === 'number') return n;
    return Number(n);
};

/**
 * Redondea al peso más cercano, con el medio peso hacia arriba en valor
 * absoluto (2,5 → 3 y −2,5 → −3, no −2 como haría Math.round). Antes de
 * redondear se recorta a 6 decimales para que el ruido de coma flotante
 * (1234.4999999999 que en realidad es 1234,5) no cambie el peso mostrado.
 */
export const redondearPeso = (n) => {
    const v = aNumero(n);
    if (!Number.isFinite(v)) return 0;
    const abs = Math.round(Number(Math.abs(v).toFixed(6)));
    return abs === 0 ? 0 : Math.sign(v) * abs;
};

/** «1.234.568»: el entero redondeado con punto de miles, sin signo $. */
export const miles = (n) => {
    const r = redondearPeso(n);
    const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return r < 0 ? `-${s}` : s;
};

/**
 * «$1.234.568». Negativos como «-$2.500». Vacío, null o un texto que no es
 * número se muestran como «$0», igual que hacían los formateadores que esto
 * reemplaza (`Number(n) || 0`).
 */
export const pesos = (n) => {
    const r = redondearPeso(n);
    const s = miles(Math.abs(r));
    return r < 0 ? `-$${s}` : `$${s}`;
};

/** Como `pesos`, pero sin valor devuelve «—» en vez de «$0». */
export const pesosOGuion = (n, guion = '—') => {
    const v = aNumero(n);
    return Number.isFinite(v) ? pesos(v) : guion;
};

/**
 * Lo que la persona escribió en un campo de dinero → número entero, o '' si
 * no escribió ninguna cifra. Acepta el mismo formato que se muestra
 * («$1.234.568») y también la cifra sola («1234568»): los puntos son de miles.
 * Una coma y lo que la sigue se descartan (son centavos, y la app no los pide).
 */
export const leerPesos = (texto) => {
    if (texto === null || texto === undefined) return '';
    if (typeof texto === 'number') return Number.isFinite(texto) ? redondearPeso(texto) : '';
    const sinCentavos = String(texto).split(',')[0];
    const digitos = sinCentavos.replace(/\D/g, '');
    if (digitos === '') return '';
    const n = Number(digitos);
    return /^\s*-/.test(sinCentavos.replace(/\$/g, '')) ? -n : n;
};

/** Formato de número de Excel para las columnas de dinero de los exportes. */
export const FORMATO_PESOS_EXCEL = '"$"#,##0';
