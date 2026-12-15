// Catálogo ÚNICO de las secciones que el comité puede ocultar o volver a mostrar
// a los socios, desde el menú "Cambios" del panel de administración.
//
// Por qué existe: durante la puesta a punto del Panel Ejecutivo se fueron
// ocultando tarjetas, gráficos y menús a los socios — cada uno borrando código.
// Eso hacía irreversible cada decisión: para volver a mostrar algo había que
// tocar el código otra vez. Ahora cada sección ocultable vive aquí con un
// identificador estable, y el componente que la pinta consulta si está visible.
// Ocultar y volver a mostrar deja de ser un despliegue y pasa a ser un clic.
//
// Cómo agregar una sección nueva:
//   1. Añadir una entrada a SECCIONES (id estable, nunca reutilizar uno viejo).
//   2. En el componente, envolver el bloque en `{esVisible('mi.id') && (...)}`.
//   3. Listo — aparece sola en el menú "Cambios", sin tocar esa página.
//
// El estado real vive en AppSettings, clave `visibilidadSecciones`, como un JSON
// { [id]: boolean }. Solo se guardan las decisiones EXPLÍCITAS del comité; un id
// ausente usa el `visiblePorDefecto` de aquí. Así, si mañana se agrega una
// sección nueva, no queda oculta por accidente ni exige migrar el AppSetting.

export const CLAVE_VISIBILIDAD = 'visibilidadSecciones';

export const SECCIONES = [
    {
        id: 'ejecutivo.heroKpis',
        titulo: 'Banda de 5 indicadores verdes',
        ubicacion: 'Panel Ejecutivo',
        detalle: 'Patrimonio de socios · Cartera pendiente · Recaudo del año · Disponible total · Apalancamiento del fondo, en la franja verde del encabezado.',
        motivo: 'Se ocultó porque tres de las cinco cifras (patrimonio, disponible y cartera) ya aparecen más abajo en "Detalle completo del fondo".',
        visiblePorDefecto: false,
        // Ruta real donde vive la sección, para la vista previa: navega ahí y
        // fuerza la sección a visible SOLO en la sesión del admin (ver
        // VisibilidadContext.activarVistaPrevia). `null` = no se previsualiza
        // navegando (ver CambiosPage para el caso especial de esa sección).
        ruta: '/admin/executive',
    },
    {
        id: 'ejecutivo.comparadorAnios',
        titulo: 'Comparar con años anteriores',
        ubicacion: 'Panel Ejecutivo',
        detalle: 'Gráfico interactivo mes a mes: permite elegir el indicador (intereses, ahorro, préstamos, mora) y qué años contrastar.',
        motivo: 'Se ocultó por decisión del comité para aligerar el panel.',
        visiblePorDefecto: false,
        ruta: '/admin/executive',
    },
    {
        id: 'ejecutivo.resultadosAnio',
        titulo: 'Resultados del año (6 tarjetas)',
        ubicacion: 'Panel Ejecutivo',
        detalle: 'Ahorro de los Socios · Préstamos Entregados · Patrimonio del Fondo · Ganancias por Intereses · Rendimiento Cuenta NU · Cobros por Pagos Tardíos, cada una con su avance frente al año anterior.',
        motivo: 'Se ocultó por decisión del comité para aligerar el panel.',
        visiblePorDefecto: false,
        ruta: '/admin/executive',
    },
    {
        id: 'miPanel.tuParteUtilidades',
        titulo: 'Tu parte de las utilidades',
        ubicacion: 'Mi Panel (cada socio)',
        detalle: 'Cuánto le correspondería a ESE socio de las utilidades del año, cómo se forma (el peso de su dinero mes a mes) y qué descuento o aporte se le aplica. Solo ve lo suyo: ninguna cifra de los demás sale del servidor.',
        motivo: 'Es una estimación al cierre del año sobre resultados parciales, no una cifra aprobada ni distribuida: hasta que la asamblea decida el reparto no es definitiva. Empieza oculta y el comité decide cuándo mostrarla. El servidor también la retiene mientras esté oculta.',
        visiblePorDefecto: false,
        ruta: '/dashboard',
    },
    {
        id: 'miPosicion.parteEstimada',
        titulo: 'Tarjeta "Mi parte estimada"',
        ubicacion: 'Mi Cuenta de Ahorros (antes también en el Panel Ejecutivo · Mi posición en el fondo)',
        detalle: 'Estimación de cuánto le correspondería a cada socio de la ganancia del año, según su ahorro mensual.',
        motivo: 'Es una estimación sobre resultados parciales, no una cifra aprobada ni distribuida — el comité decide cuándo mostrarla.',
        visiblePorDefecto: false,
        // Esta sección no aparece nunca en /admin/executive (el gerente no
        // consulta su propia posición ahí — ver ExecutivePanelPage), así que no
        // hay página a la que navegar para previsualizarla. CambiosPage la
        // previsualiza en línea, montando el componente real con los datos del
        // propio admin.
        ruta: null,
    },
    {
        id: 'menu.nuestroFondo',
        titulo: 'Menú "Panel Principal"',
        ubicacion: 'Menú lateral del socio',
        detalle: 'Enlace al Panel Principal completo. El admin siempre lo ve, independientemente de este control.',
        motivo: 'Se ocultó porque «Nuestro Fondo» (antes Panel Ejecutivo e Inteligencia Financiera) ya reemplaza su contenido para los socios.',
        visiblePorDefecto: false,
        // El admin siempre ve este enlace en su propio menú (bypass explícito en
        // UserDashboardLayout), así que no existe una página propia donde
        // comprobar el efecto real de ocultarlo. CambiosPage muestra una réplica
        // estática del enlace en su lugar.
        ruta: null,
    },
    {
        id: 'menu.evolucionAhorros',
        titulo: 'Menú "Evolución" (Ahorros)',
        ubicacion: 'Menú lateral del socio · submenú Ahorros',
        detalle: 'Enlace a Evolución de Ahorros (stock, flujo y composición del patrimonio). Ya no está en el menú del admin: se abre desde aquí.',
        motivo: 'Se ocultó por decisión del comité; "Movimiento mensual" ya se puede ver desde Nuestro Fondo. El 15 dic 2026 también salió del menú del admin.',
        visiblePorDefecto: false,
        ruta: null,
        // Atajo para el admin: la página sigue existiendo aunque ya no esté en ningún menú.
        abrirEn: { etiqueta: 'Abrir Evolución de Ahorros', ruta: '/admin/savings/evolution' },
    },
    {
        id: 'evolucion.todoElFondo',
        titulo: 'Botón "Todo el fondo" en Evolución',
        ubicacion: 'Evolución de Ahorros (vista del socio)',
        detalle: 'Alterna la página entre "Mi evolución" y la evolución agregada de todo el fondo. Sin este botón, el socio solo puede ver la suya.',
        motivo: 'Se ocultó por decisión del comité para no exponer la evolución agregada del fondo a cualquier socio desde esta página.',
        visiblePorDefecto: false,
        // El botón vive dentro de la misma página que el menú que lo lleva ahí
        // (menu.evolucionAhorros) — previsualizarlo solo tiene sentido si esa
        // sección también está visible; CambiosPage lo previsualiza en línea con
        // una réplica del botón, igual que el enlace del menú.
        ruta: null,
    },
    {
        id: 'inteligencia.indicadoresRiesgo',
        titulo: 'Indicadores de Riesgo y Rendimiento',
        ubicacion: 'Nuestro Fondo',
        detalle: 'Socios en Mora · Índice de Mora · Cobertura de Mora, las tres tarjetas de escala del tema «Crédito y cartera».',
        // Primera entrada del catálogo que nace VISIBLE. Las demás documentan una
        // decisión ya tomada de ocultar; esta se registra por adelantado, porque
        // "Nuestro Fondo" está en el menú de todos los socios y estas
        // tarjetas dicen a cuántos socios se les venció una cuota. Si algún día el
        // comité prefiere no publicarlo, que sea un clic y no un despliegue.
        motivo: 'Muestra a todos los socios cuántos están en mora. Al ocultarla, la página conserva la cartera vencida y el PAR en «El fondo hoy», que dan el tamaño de la mora sin señalar a cuántos socios corresponde.',
        visiblePorDefecto: true,
        ruta: '/dashboard/fondo',
    },
    {
        id: 'landing.encabezados',
        titulo: 'Encabezado de presentación de cada menú',
        ubicacion: 'Todas las pantallas',
        detalle: 'La banda verde al inicio de cada menú con el nombre de la sección, qué es y una lista de lo que se encuentra dentro.',
        motivo: 'Orienta a quien entra por primera vez, pero a un socio veterano puede resultarle repetitivo. Al ocultarlo, cada pantalla arranca directamente en su contenido; nada de lo que hay debajo cambia.',
        visiblePorDefecto: true,
        // Vive en todas las rutas a la vez (lo pintan los layouts), así que no
        // hay UNA página a la que llevar la vista previa: se ve en cualquiera.
        ruta: '/dashboard',
    },
    {
        id: 'misCreditos.kpis',
        titulo: 'Tarjetas principales de Mis Créditos',
        ubicacion: 'Mis Créditos (vista del socio)',
        detalle: 'Deuda vigente · Próxima cuota · Estado de pagos · Avance del capital, las cuatro tarjetas de arriba (la primera en verde).',
        motivo: 'Contestan lo que el socio busca primero (cuánto debe, cuándo paga, si está al día). Ocultarlas deja la página con los indicadores, las tarjetas por préstamo, las gráficas y la tabla de cuotas, que siguen mostrando esas cifras por crédito.',
        visiblePorDefecto: true,
        ruta: '/dashboard/mis-creditos',
    },
    {
        id: 'miCuenta.kpis',
        titulo: 'Tarjetas principales de Mi Cuenta',
        ubicacion: 'Mi Cuenta de Ahorros (vista del socio)',
        detalle: 'Patrimonio neto · Ahorro del año · Estado de mi ahorro · Puntualidad, las cuatro tarjetas de arriba (la primera en verde).',
        motivo: 'Contestan lo que el socio busca primero (cuánto tiene, cuánto lleva este año, si está al día y qué tan puntual es). Ocultarlas deja la página con los indicadores, las gráficas y el extracto, donde siguen esas cifras.',
        visiblePorDefecto: true,
        ruta: '/dashboard/cuenta',
    },
    {
        id: 'capacidad.coachScore',
        titulo: 'Tarjeta "Cómo subir tu score"',
        ubicacion: 'Solicitud de Préstamos',
        detalle: 'Lista de recomendaciones con los puntos que el socio podría recuperar en cada componente de su puntaje.',
        motivo: 'Dice a cada socio qué hacer para subir su puntaje, es decir, cómo optimizar frente a la fórmula que decide su cupo. El comité controla cuándo publicarlo.',
        visiblePorDefecto: false,
        ruta: '/dashboard/solicitud-prestamo',
    },
    {
        id: 'inteligencia.movimientoMensual',
        titulo: 'Gráfico "Movimiento mensual"',
        ubicacion: 'Nuestro Fondo',
        detalle: 'Barras de abonos y retiros del fondo mes a mes, al final de la página.',
        motivo: 'Sobra frente al resto del análisis de la página: el comparador interanual y los resultados del año ya cuentan la misma evolución con más contexto. Se conserva por si el comité lo quiere de vuelta.',
        visiblePorDefecto: false,
        ruta: '/dashboard/fondo',
    },
    {
        id: 'fondo.analisisFinanciero',
        titulo: 'Panel de análisis financiero en el Panel Principal',
        ubicacion: 'Panel Principal del socio',
        detalle: 'Alerta operativa, banda de indicadores, comparador interanual, "Resultados del Año" y diagnóstico financiero — el bloque completo.',
        motivo: 'Era exactamente el mismo bloque que pinta el menú "Nuestro Fondo": las mismas cifras en dos pantallas, con el riesgo de que una quede desactualizada frente a la otra. Se ocultó aquí y no allá porque aquel menú existe solo para este análisis, mientras que esta página ya mezcla las tarjetas operativas por área con las acciones de administración. El contenido sigue completo a un clic, en Nuestro Fondo.',
        visiblePorDefecto: false,
        ruta: '/dashboard/panel-principal',
    },
];

/** Mapa id → definición, para consultas puntuales. */
export const SECCIONES_POR_ID = Object.fromEntries(SECCIONES.map(s => [s.id, s]));

/**
 * Resuelve si una sección debe mostrarse.
 *
 * @param {object|null} mapa  Overrides guardados por el comité ({ id: boolean }).
 *                            `null` significa "aún no cargó" — en ese caso se usa
 *                            el default, nunca se asume oculto: un fallo de red no
 *                            debe hacer desaparecer contenido que sí está aprobado.
 * @param {string} id         Identificador de la sección.
 */
export function esSeccionVisible(mapa, id) {
    const def = SECCIONES_POR_ID[id];
    // Un id desconocido se muestra: es preferible que una sección nueva aparezca
    // sin registrar a que desaparezca en silencio por un typo en el identificador.
    const porDefecto = def ? def.visiblePorDefecto : true;
    if (!mapa || typeof mapa[id] !== 'boolean') return porDefecto;
    return mapa[id];
}

/** Parsea el valor crudo del AppSetting, tolerando null/JSON inválido. */
export function parsearVisibilidad(valorCrudo) {
    if (!valorCrudo) return {};
    try {
        const parsed = JSON.parse(valorCrudo);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        // Un JSON corrupto no debe tumbar la app ni ocultar todo: se ignora y se
        // cae a los defaults del catálogo.
        return {};
    }
}
