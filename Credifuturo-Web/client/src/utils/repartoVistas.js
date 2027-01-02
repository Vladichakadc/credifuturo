// ─── Reparto de Utilidades: las vistas del menú de botones ─────────────────────
// Pedido de Vladi (15 dic 2026): «Analiza el módulo Reparto de Utilidades y organiza el contenido por vistas, es decir,
// crear un menú dentro del módulo por botones donde debe aparecer el contenido de acuerdo al botón que se seleccione».
//
// La página era una sola columna larga: cabecera, «Cómo va el año del fondo», la gráfica y la tabla de todos los socios,
// la retención, «Lectura del reparto», el panel de la Junta y «Cómo se calcula». Ahora los filtros y la cabecera con las
// tres cifras quedan arriba (mandan sobre todo y dicen el efecto de lo que se simule) y lo demás se reparte en vistas.
//
// Aquí vive solo lo que se decide con datos: qué vistas tiene cada pantalla, cuál se abre y si hay algo simulado sin
// guardar. Los íconos y el dibujo están en components/reparto/MenuVistas.jsx. Ningún cálculo del reparto pasa por aquí.

/** Todas las vistas posibles, en el orden en que aparecen en el menú. */
export const VISTAS_REPARTO = {
    mio: { id: 'mio', etiqueta: 'Lo tuyo', descripcion: 'Tu parte del reparto y el peso de cada mes de tu ahorro.' },
    reparto: { id: 'reparto', etiqueta: 'Reparto por socio', descripcion: 'La gráfica y la tabla con la parte de cada socio.' },
    lectura: { id: 'lectura', etiqueta: 'Lectura del reparto', descripcion: 'Lo que revisa el comité de un fondo antes de aprobar una distribución.' },
    fondo: { id: 'fondo', etiqueta: 'Cómo va el año', descripcion: 'Comparativo, fuentes de la ganancia y riesgo del año del fondo.' },
    registrados: { id: 'registrados', etiqueta: 'Repartos registrados', descripcion: 'Lo que ya quedó registrado en los ahorros como reparto, año por año (también 2025).' },
    decisiones: { id: 'decisiones', etiqueta: 'Decisiones de la Junta', descripcion: 'Reserva del fondo, premio por permanencia, comprobaciones, Guardar y Repartir.' },
    ajustes: { id: 'ajustes', etiqueta: 'Ajustes de ganancias', descripcion: 'Parte de la utilidad de un socio al aporte anual del año siguiente.' },
    calculo: { id: 'calculo', etiqueta: 'Cómo se calcula', descripcion: 'El método del reparto explicado.' },
};

/**
 * Las vistas de cada pantalla, en orden. La primera es la que se abre.
 *
 *   · vista="admin" (la herramienta de gobierno): Reparto por socio, Lectura del reparto, Cómo va el año,
 *     Decisiones de la Junta y Ajustes de ganancias (solo si quien mira puede ver el panel) y Cómo se calcula. Sin «Lo tuyo»: una cifra
 *     personal no va en la pantalla con la que se gobierna el reparto de todos.
 *   · vista="socio" de la Junta: Lo tuyo primero, luego el reparto de todos, las decisiones (solo la Junta que no es
 *     admin, que no tiene otra ruta) y Cómo se calcula. «Lectura» y «Cómo va el año» siguen siendo solo del admin.
 */
export function vistasDelReparto({ esVistaAdmin = false, mostrarPanelJunta = false } = {}) {
    const ids = esVistaAdmin
        ? ['reparto', 'lectura', 'fondo', 'registrados', mostrarPanelJunta ? 'decisiones' : null, mostrarPanelJunta ? 'ajustes' : null, 'calculo']
        : ['mio', 'reparto', mostrarPanelJunta ? 'decisiones' : null, 'calculo'];
    return ids.filter(Boolean).map((id) => (
        // En la vista personal la tabla es «la de todos», para no confundirla con lo propio.
        id === 'reparto' && !esVistaAdmin ? { ...VISTAS_REPARTO.reparto, etiqueta: 'Reparto de todos' } : VISTAS_REPARTO[id]
    ));
}

/** Los id del botón y de su panel, para unirlos con aria-controls / aria-labelledby. */
export const idPestana = (id) => `reparto-pestana-${id}`;
export const idPanel = (id) => `reparto-panel-${id}`;

/** La vista pedida (p. ej. ?vista= en la dirección) si existe en esta pantalla; si no, la primera. */
export function vistaValida(pedida, vistas = []) {
    if (!vistas.length) return null;
    const ids = vistas.map((v) => (typeof v === 'string' ? v : v.id));
    return ids.includes(pedida) ? pedida : ids[0];
}

// ── ¿Hay algo simulado que no se ha guardado? ──────────────────────────────────
// Antes la retención y el editor de descuentos estaban en la misma página que «Guardar reparto». Con vistas, un
// descuento se edita en «Reparto por socio» y se guarda en «Decisiones de la Junta»: el menú tiene que avisar que
// hay algo pendiente, o se pierde al salir. Se compara normalizado, igual que lo guarda el servidor (PUT /settings
// descarta las reglas en cero), para no avisar de cambios que no lo son.

const normRetencion = (r) => {
    const valor = Number(r?.valor) || 0;
    if (valor <= 0) return 'sin-retencion|' + String(r?.destino || '').trim();
    return [r?.tipo === 'valor' ? 'valor' : 'porcentaje', valor, r?.alcance === 'porSocio' ? 'porSocio' : 'general', String(r?.destino || '').trim()].join('|');
};

const normDescuentos = (d) => Object.entries(d || {})
    .filter(([, regla]) => regla && (Number(regla.valor) || 0) > 0)
    .map(([id, regla]) => [String(id), regla.tipo === 'valor' ? 'valor' : 'porcentaje', Number(regla.valor), String(regla.motivo || '').trim()].join('|'))
    .sort()
    .join(';');

/** true si la retención o los descuentos que se ven en pantalla difieren de los guardados. */
export function cambiosSinGuardar({ retencion, descuentos, guardado } = {}) {
    if (!guardado) return false;
    return normRetencion(retencion) !== normRetencion(guardado.retencion)
        || normDescuentos(descuentos) !== normDescuentos(guardado.descuentos);
}
