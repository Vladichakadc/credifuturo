import { fechaCorta as fechaDeTodos } from './fechas.js';

/** «13 dic 2026», o vacío si no hay fecha. */
export const fechaCorta = (iso) => fechaDeTodos(iso, null, '');
