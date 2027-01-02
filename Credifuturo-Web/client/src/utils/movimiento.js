/**
 * `behavior` para scrollIntoView/scrollTo. Cuando se pide desde JavaScript, el navegador
 * ignora la regla de index.css, así que aquí se respeta «reducir movimiento».
 */
export const scrollSuave = () =>
    (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
