// Las vistas de «Mi Panel» (pedido de Vladi, 31 dic 2026): Mi Panel y la ficha de «Resumen Total Socio» —que hasta ahora
// solo tenía el administrador— quedan en una sola entrada del menú del socio, con botones, igual que el Reparto de
// Utilidades. Qué hay en cada botón:
//   · resumen  — lo que el socio mira a diario: patrimonio, próxima cuota, cupo, salud financiera, préstamos en curso.
//   · ficha    — la ficha de «Resumen Total Socio» con SUS datos: ingresos y salidas por concepto, gráfico, tarjetas,
//                préstamos y cuotas. Solo lee rutas /my/*; no puede ver a otro socio.
//   · extracto — el extracto con saldo corrido, el soporte de cada pago y la puntualidad (antes «Mi Cuenta»).
// Pura, sin React: la prueba (tests/miPanelVistas.test.js) fija los botones y el respaldo de una ?vista= ajena.

export const VISTAS_MI_PANEL = [
    { id: 'resumen', etiqueta: 'Resumen', descripcion: 'Tu patrimonio, tu próxima cuota, tu cupo y tu salud financiera' },
    { id: 'ficha', etiqueta: 'Mi ficha', descripcion: 'Ingresos y salidas por concepto, gráficos y tus préstamos' },
    { id: 'extracto', etiqueta: 'Mi extracto', descripcion: 'Cada movimiento con saldo corrido, soporte y puntualidad' },
];

export const vistasMiPanel = () => VISTAS_MI_PANEL;

/** La vista pedida en la dirección (?vista=) si existe; si no, la primera. */
export function vistaMiPanelValida(pedida) {
    return VISTAS_MI_PANEL.some((v) => v.id === pedida) ? pedida : VISTAS_MI_PANEL[0].id;
}

export const idPestanaMiPanel = (id) => `mipanel-pestana-${id}`;
export const idPanelMiPanel = (id) => `mipanel-panel-${id}`;
