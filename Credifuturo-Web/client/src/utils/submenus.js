// El submenú de cada página, ordenado por temas (pedido de Vladi, 2 ene 2027: «submenús en las páginas ordenando por
// temas, así como ChikidsTV»). Un solo catálogo: qué botones tiene cada página, en qué orden y con qué color. Lo dibuja
// components/layout/SubmenuPagina.jsx. Puro, sin React, para poder probarlo (server/tests/submenus.test.js).
//
//   · `icono` y `color` son claves de MenuVistas (el mismo menú del Reparto de Utilidades y de Mi Panel).
//   · `anclas`: los `id` que viven dentro del tema. Un enlace con #ancla (los de «Cambios») abre ese tema.
//   · El tema abierto queda en la dirección (?tema=), así se puede compartir o volver atrás. Una página que ya usaba
//     ?vista= la conserva (`param`).
//   · Solo se divide la página que tiene varios temas: una lista con sus tarjetas y su tabla es un solo tema.

export const SUBMENUS = {
    panelPrincipal: {
        nav: 'Temas del panel',
        vistas: [
            { id: 'resumen', etiqueta: 'Resumen', icono: 'resumen', color: 'verde' },
            { id: 'socios', etiqueta: 'Socios y ahorro', icono: 'ahorro', color: 'lima' },
            { id: 'liquidez', etiqueta: 'Liquidez', icono: 'liquidez', color: 'azul' },
            { id: 'cartera', etiqueta: 'Cartera de créditos', icono: 'credito', color: 'verde' },
            { id: 'riesgo', etiqueta: 'Calidad de la cartera', icono: 'riesgo', color: 'dorado' },
            { id: 'rentabilidad', etiqueta: 'Rentabilidad', icono: 'ganancia', color: 'oscuro' },
            { id: 'analisis', etiqueta: 'Análisis completo', icono: 'analisis', color: 'azul', anclas: ['fondo.analisisFinanciero'] },
        ],
    },
    panelEjecutivo: {
        nav: 'Temas del Panel Ejecutivo',
        vistas: [
            { id: 'resumen', etiqueta: 'Resumen', icono: 'resumen', color: 'verde', anclas: ['ejecutivo.heroKpis'] },
            { id: 'detalle', etiqueta: 'El fondo en detalle', icono: 'tabla', color: 'azul' },
            { id: 'evolucion', etiqueta: 'Cómo va el año', icono: 'evolucion', color: 'lima', anclas: ['ejecutivo.comparadorAnios', 'ejecutivo.resultadosAnio'] },
            { id: 'rentabilidad', etiqueta: 'Rentabilidad', icono: 'ganancia', color: 'oscuro' },
            { id: 'riesgo', etiqueta: 'Riesgo y flujo de caja', icono: 'riesgo', color: 'dorado' },
        ],
    },
    nuestroFondo: {
        nav: 'Temas del fondo',
        vistas: [
            { id: 'hoy', etiqueta: 'El fondo hoy', icono: 'resumen', color: 'verde' },
            { id: 'ahorro', etiqueta: 'Ahorro y movimiento', icono: 'ahorro', color: 'lima', anclas: ['tema-ahorro', 'fi-resumen', 'fi-movimiento', 'inteligencia.movimientoMensual'] },
            { id: 'credito', etiqueta: 'Crédito y cartera', icono: 'credito', color: 'azul', anclas: ['tema-credito', 'fi-riesgo', 'inteligencia.indicadoresRiesgo'] },
            { id: 'rentabilidad', etiqueta: 'Rentabilidad', icono: 'ganancia', color: 'oscuro', anclas: ['tema-rentabilidad'] },
            { id: 'anio', etiqueta: 'Cómo va el año', icono: 'evolucion', color: 'verde', anclas: ['tema-anio', 'fi-comparador'] },
            { id: 'diagnostico', etiqueta: 'Diagnóstico y alertas', icono: 'riesgo', color: 'dorado', anclas: ['tema-diagnostico', 'fi-diagnostico'] },
        ],
    },
    pagos: {
        nav: 'Temas de Pagos',
        vistas: [
            { id: 'cuotas', etiqueta: 'Cuotas', icono: 'tabla', color: 'verde' },
            { id: 'analisis', etiqueta: 'Análisis de pagos', icono: 'analisis', color: 'azul' },
            { id: 'abonos', etiqueta: 'Abonos a capital', icono: 'credito', color: 'dorado' },
        ],
    },
    prestamos: {
        nav: 'Temas de Préstamos',
        vistas: [
            { id: 'lista', etiqueta: 'Préstamos', icono: 'tabla', color: 'verde' },
            { id: 'analisis', etiqueta: 'Análisis de préstamos', icono: 'analisis', color: 'azul' },
        ],
    },
    ahorros: {
        nav: 'Temas de Ahorros',
        vistas: [
            { id: 'registros', etiqueta: 'Registros', icono: 'tabla', color: 'verde' },
            { id: 'graficos', etiqueta: 'Análisis de ahorros', icono: 'analisis', color: 'azul' },
        ],
    },
    aportes: {
        nav: 'Temas de Aportes',
        vistas: [
            { id: 'lista', etiqueta: 'Aportes', icono: 'tabla', color: 'verde' },
            { id: 'pendientes', etiqueta: 'Quién falta', icono: 'riesgo', color: 'dorado' },
            { id: 'anios', etiqueta: 'Año por año', icono: 'analisis', color: 'azul' },
        ],
    },
    listaSocios: {
        nav: 'Vistas de la lista de socios',
        param: 'vista',
        vistas: [
            { id: 'tabla', etiqueta: 'Tabla', icono: 'tabla', color: 'verde' },
            { id: 'dinamica', etiqueta: 'Tabla dinámica', icono: 'analisis', color: 'azul' },
        ],
    },
    fichaAdmin: {
        nav: 'Temas del socio',
        vistas: [
            { id: 'resumen', etiqueta: 'Su ahorro', icono: 'ahorro', color: 'verde' },
            { id: 'prestamos', etiqueta: 'Préstamos', icono: 'credito', color: 'azul' },
            { id: 'movimientos', etiqueta: 'Últimos ahorros', icono: 'extracto', color: 'dorado' },
        ],
    },
    resumenSocios: {
        nav: 'Temas del resumen de socios',
        vistas: [
            { id: 'socios', etiqueta: 'Socios', icono: 'tabla', color: 'verde' },
            { id: 'anios', etiqueta: 'Año por año', icono: 'analisis', color: 'azul' },
        ],
    },
    fichaSocio: {
        nav: 'Temas de la ficha',
        vistas: [
            { id: 'resumen', etiqueta: 'Resumen', icono: 'resumen', color: 'verde' },
            { id: 'ingresos', etiqueta: 'Ingresos y salidas', icono: 'evolucion', color: 'lima' },
            { id: 'prestamos', etiqueta: 'Préstamos y cuotas', icono: 'credito', color: 'azul' },
        ],
    },
    extracto: {
        nav: 'Temas del extracto',
        vistas: [
            { id: 'movimientos', etiqueta: 'Movimientos', icono: 'extracto', color: 'verde' },
            { id: 'graficas', etiqueta: 'Gráficas', icono: 'analisis', color: 'azul' },
        ],
    },
    misCreditos: {
        nav: 'Temas de mis créditos',
        vistas: [
            { id: 'creditos', etiqueta: 'Mis préstamos', icono: 'credito', color: 'verde' },
            { id: 'proximos', etiqueta: 'Próximos pagos', icono: 'calendario', color: 'azul' },
            { id: 'cuotas', etiqueta: 'Estado de cuotas', icono: 'tabla', color: 'dorado' },
        ],
    },
    misAportes: {
        nav: 'Temas de mis aportes',
        vistas: [
            { id: 'lista', etiqueta: 'Mis aportes', icono: 'tabla', color: 'verde' },
            { id: 'anios', etiqueta: 'Año por año', icono: 'analisis', color: 'azul' },
        ],
    },
    solicitud: {
        nav: 'Temas de la solicitud',
        vistas: [
            { id: 'pedir', etiqueta: 'Simular y pedir', icono: 'credito', color: 'verde' },
            { id: 'puntaje', etiqueta: 'Mejorar mi puntaje', icono: 'ganancia', color: 'dorado', anclas: ['capacidad.coachScore'] },
        ],
    },
    aprobaciones: {
        nav: 'Solicitudes de préstamo',
        vistas: [
            { id: 'pending', etiqueta: 'Por decidir', icono: 'calendario', color: 'dorado' },
            { id: 'history', etiqueta: 'Historial', icono: 'tabla', color: 'verde' },
        ],
    },
    accesos: {
        nav: 'Registros de acceso',
        vistas: [
            { id: 'acceso', etiqueta: 'Registros de acceso', icono: 'tabla', color: 'verde' },
            { id: 'ataques', etiqueta: 'Eventos de seguridad', icono: 'riesgo', color: 'dorado' },
        ],
    },
    reportes: {
        nav: 'Temas de reportes',
        vistas: [
            { id: 'descargas', etiqueta: 'Reportes en Excel', icono: 'tabla', color: 'verde' },
            { id: 'copias', etiqueta: 'Copias de seguridad', icono: 'registrados', color: 'azul' },
            { id: 'diagnostico', etiqueta: 'Diagnóstico de fechas', icono: 'calendario', color: 'dorado' },
        ],
    },
    resoluciones: {
        nav: 'Resoluciones por informe',
        vistas: [
            { id: 'tercero2026', etiqueta: 'Tercer informe 2026', icono: 'calculo', color: 'verde' },
            { id: 'primero2026', etiqueta: 'Primer informe 2026', icono: 'calculo', color: 'azul' },
            { id: 'aprobaciones2025', etiqueta: 'Aprobaciones 2025', icono: 'calculo', color: 'dorado' },
        ],
    },
    estatutos: {
        nav: 'Estatutos',
        vistas: [
            { id: 'articulos', etiqueta: 'Artículos', icono: 'calculo', color: 'verde' },
            { id: 'reformas', etiqueta: 'Reformas', icono: 'decisiones', color: 'dorado' },
        ],
    },
};

/** Los botones de una página. `ocultas`: ids que hoy no se pueden mostrar (una sección apagada en «Cambios»). */
export function vistasDe(pagina, ocultas = []) {
    const s = SUBMENUS[pagina];
    if (!s) throw new Error(`Submenú desconocido: ${pagina}`);
    return s.vistas.filter((v) => !ocultas.includes(v.id));
}

/** Qué tema abre la página: el de la dirección, si existe; si no, el que contiene el #ancla; si no, el primero. */
export function temaInicial(vistas, { pedida, ancla } = {}) {
    if (vistas.some((v) => v.id === pedida)) return pedida;
    const a = String(ancla || '').replace(/^#/, '');
    const conAncla = a && vistas.find((v) => v.anclas?.includes(a));
    return (conAncla || vistas[0])?.id ?? null;
}
