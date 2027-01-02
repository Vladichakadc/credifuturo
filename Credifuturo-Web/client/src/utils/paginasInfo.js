import {
    LayoutDashboard, Landmark, BarChart3, PiggyBank, TrendingUp,
    HandCoins, CreditCard, Scale, Calculator, Lightbulb, Trophy, Gavel,
    ScrollText, FileText, Users, Wallet, Receipt, ShieldCheck, SlidersHorizontal,
    ClipboardList, Undo2, LinkIcon, FolderOpen, Coins, Grid3x3
} from 'lucide-react';

/**
 * Catálogo de la presentación de cada menú: qué es esta página y qué se
 * encuentra dentro.
 *
 * Existe porque cada pantalla explicaba (o no explicaba) su propósito a su
 * manera: unas abrían con un encabezado propio, otras con una tabla sin más, y
 * un socio que entraba por primera vez no tenía forma de saber qué estaba
 * mirando. Con un catálogo único, la presentación se escribe una vez, se ve
 * igual en todas y añadir una pantalla nueva es agregar una entrada aquí.
 *
 * Se pinta desde los DOS layouts (DashboardLayout y UserDashboardLayout) según
 * la ruta activa, no desde cada página: así una pantalla nueva la hereda sin
 * tocarla, y no hay treinta copias del mismo bloque que mantener sincronizadas.
 *
 * Es SOLO informativo por decisión de diseño: ni botones ni cifras. Los botones
 * pertenecen a la barra de acciones de cada página, junto al contenido sobre el
 * que actúan, y las cifras a las tarjetas del cuerpo. Un encabezado que además
 * hace cosas deja de leerse como presentación.
 *
 * Las claves son la ruta EXACTA (location.pathname). Una ruta sin entrada
 * simplemente no muestra encabezado — es preferible a inventar una descripción
 * genérica que no le diga nada a nadie.
 */

export const PAGINAS_INFO = {
    // ── Socio ────────────────────────────────────────────────────────────
    '/dashboard': {
        icono: LayoutDashboard,
        titulo: 'Mi Panel',
        descripcion: 'Tu resumen personal como socio de Credifuturo: cuánto has construido, qué te toca pagar y de cuánto crédito dispones.',
        encontraras: [
            'Tu patrimonio en el fondo y cómo ha crecido mes a mes',
            'La próxima cuota que vence y tu racha de ahorro',
            'Tu capacidad de crédito y el estado de tus préstamos',
            'Con los botones de arriba: tu ficha (ingresos y salidas por concepto) y tu extracto con saldo corrido',
        ],
    },
    '/dashboard/fondo': {
        icono: Landmark,
        titulo: 'Nuestro Fondo',
        descripcion: 'Cómo está el fondo hoy y cómo va el año, en una sola página ordenada por temas.',
        // Antes «Inteligencia Financiera»; desde el 13 dic 2026 reúne también el Panel Ejecutivo.
        encontraras: [
            'El veredicto del fondo, sus saldos de hoy y tarjetas que avisan si cada cifra está sana',
            'Ahorro, crédito y cartera: lo prestado, los vencimientos y qué tan repartida está la cartera',
            'Rentabilidad: de dónde sale la ganancia, el comparador interanual y los resultados del año',
            // No menciona "movimiento mensual": ese gráfico está oculto por
            // defecto (inteligencia.movimientoMensual en Cambios) y la
            // presentación no debe prometer algo que no está en la página.
            'Diagnóstico financiero y alertas del fondo',
        ],
    },
    '/dashboard/panel-principal': {
        icono: BarChart3,
        titulo: 'Panel Principal',
        descripcion: 'El panel operativo del fondo, el mismo que usa la administración, en solo lectura.',
        encontraras: [
            'Un resumen con el patrimonio, la caja, la cartera vencida y la ganancia del año',
            'Los indicadores por tema: socios y ahorro, liquidez, cartera, calidad de la cartera y rentabilidad',
            'Un índice para ir directo a cada tema',
        ],
    },
    '/dashboard/cuenta': {
        icono: PiggyBank,
        titulo: 'Mi Cuenta de Ahorros',
        descripcion: 'El detalle de tu ahorro en el fondo, mes a mes, desde que entraste.',
        encontraras: [
            'Cuánto tienes, cuánto llevas este año y si estás al día',
            'Cómo creció tu saldo y tu puntualidad mes a mes',
            'Cada movimiento con su saldo y su soporte',
        ],
    },
    '/dashboard/savings-evolution': {
        icono: TrendingUp,
        titulo: 'Evolución de Ahorros',
        descripcion: 'Cómo ha crecido el ahorro en el tiempo: el stock acumulado, el flujo de cada mes y de qué se compone.',
        encontraras: [
            'Tu evolución acumulada mes a mes',
            'Composición del patrimonio entre aportes y ahorro recurrente',
        ],
    },
    '/dashboard/contributions': {
        icono: HandCoins,
        titulo: 'Mis Aportes',
        descripcion: 'El aporte con el que entraste y los aportes anuales ($100.000 antes del 10 de enero). Este dinero es tuyo, no del fondo: se suma a tu ahorro.',
        encontraras: [
            'Cada aporte con su fecha y su valor',
            'El total aportado y su peso dentro de tu patrimonio',
        ],
    },
    '/dashboard/mis-creditos': {
        icono: CreditCard,
        titulo: 'Mis Créditos',
        descripcion: 'Tus préstamos con el fondo y el estado de cada cuota, en un solo lugar.',
        encontraras: [
            'Cuánto debes hoy, tu próxima cuota y si estás al día',
            'Cada préstamo con su avance y los intereses pagados y por pagar',
            'Tus próximos pagos mes a mes y el estado de cada cuota, con su comprobante',
        ],
    },
    '/dashboard/loan-capacity': {
        icono: Scale,
        titulo: 'Analizador de Capacidad',
        descripcion: 'Cuánto crédito puedes pedir hoy según tu ahorro y tu historial de pago.',
        encontraras: [
            'Tu puntaje de crédito y qué lo compone',
            'El cupo disponible y la regla que lo determina',
            'Qué mejorar para ampliarlo',
        ],
    },
    '/dashboard/solicitud-prestamo': {
        icono: Calculator,
        // Antes «Simulador de Préstamo» (beta, en /dashboard/loan-capacity-beta,
        // que ahora redirige aquí). El título coincide con el menú.
        titulo: 'Solicitud de Préstamos',
        descripcion: 'Simula tu crédito, revisa cada cuota y envía tu solicitud al comité.',
        encontraras: [
            'Cuánto puedes pedir sin votación',
            'La cuota de cada mes, con su abono a capital y su interés',
            'El formulario para enviar tu solicitud',
        ],
    },
    '/dashboard/simulador': {
        icono: Calculator,
        titulo: 'Simulador de Préstamo',
        descripcion: 'Calcula la cuota antes de pedir: cuánto pagarías al mes y cuánto costaría en intereses.',
        encontraras: [
            'Cuota mensual según monto, plazo y tasa',
            'El total de intereses sobre la vida del crédito',
        ],
    },
    '/dashboard/account-details': {
        icono: Wallet,
        titulo: 'Detalle de la Cuenta',
        descripcion: 'Todo tu movimiento con el fondo reunido: ahorros, aportes y pagos.',
        encontraras: [
            'El detalle de cada ahorro y cada aporte',
            'Tu capital acumulado y su composición',
            'La descarga del extracto en PDF',
        ],
    },
    '/dashboard/mi-matriz-ahorros': {
        icono: Grid3x3,
        titulo: 'Mi Matriz de Ahorros',
        descripcion: 'Tu año mes a mes: en cuáles ahorraste y en cuáles no. Es la misma rejilla de control con la que la Junta mira el fondo, con tus datos.',
        encontraras: [
            'Verde donde hay abono, rojo donde falta y vencido',
            'Cada casilla abre los movimientos que la componen',
            'Tu acumulado de toda la vida en el fondo',
        ],
    },
    '/dashboard/mi-matriz-cuotas': {
        icono: Grid3x3,
        titulo: 'Mi Matriz de Cuotas',
        descripcion: 'Tus créditos mes a mes: qué cuota cayó en cada uno, cuál está pagada y cuál sigue pendiente.',
        encontraras: [
            'Una fila por crédito, no una por año',
            'Lo pagado y lo programado, con el saldo de cada uno',
            'La próxima cuota por pagar, señalada',
        ],
    },
    '/dashboard/mis-informes': {
        icono: ClipboardList,
        titulo: 'Mis Informes',
        descripcion: 'Los documentos que el fondo prepara a tu nombre, con el detalle de lo que pasó con tu dinero.',
        encontraras: [
            'Qué pasó cuando abonaste por encima de tu cuota',
            'Cuánto bajó cada cuota y cuánto te ahorraste',
            'La cuenta completa, para comprobarla tú mismo',
        ],
    },
    '/dashboard/propuestas': {
        icono: Lightbulb,
        titulo: 'Buzón de Propuestas',
        descripcion: 'El espacio para proponer mejoras al fondo y votar las de los demás socios.',
        encontraras: [
            'Las propuestas abiertas y su estado',
            'Tu voto sobre cada una',
        ],
    },
    '/dashboard/ranking-ahorro': {
        icono: Coins,
        titulo: 'Reparto de Utilidades',
        descripcion: 'Cómo se divide la ganancia del fondo: en proporción al capital que cada socio puso a trabajar y a los meses que estuvo.',
        encontraras: [
            'Cuánto te correspondería y cuánto te rindió lo que ahorraste',
            'Tus ganancias del fondo año a año, con el total de todos los años',
            'Tu rendimiento frente al promedio del fondo, año por año',
            'El peso de cada mes de tu ahorro y un simulador para abonar antes',
        ],
    },
    '/dashboard/junta-prestamos': {
        icono: Gavel,
        titulo: 'Aprobación de Préstamos',
        descripcion: 'Las solicitudes de crédito que esperan el voto de la Junta Administrativa.',
        encontraras: [
            'Cada solicitud con el puntaje y la capacidad del socio',
            'El voto de cada miembro de la Junta',
            'La aprobación requiere unanimidad',
            'En el Historial, toca el nombre del socio para ver las cuotas de su préstamo',
        ],
    },
    '/dashboard/statutes': {
        icono: ScrollText,
        titulo: 'Estatutos Generales',
        descripcion: 'Las reglas que rigen el fondo y la relación entre los socios.',
        encontraras: ['El texto vigente de los estatutos'],
    },
    '/dashboard/resolutions': {
        icono: FileText,
        titulo: 'Resoluciones',
        descripcion: 'Las decisiones aprobadas por la Junta que complementan los estatutos.',
        encontraras: ['Cada resolución con su número y su alcance'],
    },

    // ── Administración ───────────────────────────────────────────────────
    '/admin': {
        icono: LayoutDashboard,
        titulo: 'Panel de Administración',
        descripcion: 'La vista operativa del fondo: el estado de cada área y los accesos a su gestión.',
        encontraras: [
            'El resumen del fondo y sus indicadores por tema, igual que en «Nuestro Fondo»',
            'El detalle de la mora, los recargos y los socios en mora',
            'Los accesos a cada módulo de gestión',
        ],
    },
    '/admin/clients/list': {
        icono: Users,
        titulo: 'Socios',
        descripcion: 'El registro de socios del fondo y la gestión de sus datos.',
        encontraras: [
            'La lista completa con filtros por estado y cargo',
            'La ficha de cada socio con su historial',
            'Alta, edición y cambio de estado',
        ],
    },
    '/admin/loans/list': {
        icono: CreditCard,
        titulo: 'Préstamos',
        descripcion: 'Los créditos desembolsados por el fondo y su estado de recuperación.',
        encontraras: [
            'Cada préstamo con su saldo y sus cuotas',
            'Filtros por estado y año de desembolso',
            'El registro de nuevos desembolsos',
        ],
    },
    '/admin/loans/approvals': {
        icono: Gavel,
        titulo: 'Aprobación de Préstamos',
        descripcion: 'Las solicitudes que esperan el voto de la Junta Administrativa y el historial de las ya decididas.',
        encontraras: [
            'Cada solicitud con el puntaje y la capacidad del socio',
            'El voto de cada miembro y el resultado agregado',
            'Un resumen por decisión que también filtra el Historial',
            'En el Historial, toca el nombre del socio para ver las cuotas de su préstamo: pagadas, por pagar y en mora',
        ],
    },
    '/admin/loans/orphans': {
        icono: LinkIcon,
        titulo: 'Préstamos sin Vincular',
        descripcion: 'Créditos cuyas cuotas no encuentran un préstamo asociado, para revisarlos y corregirlos.',
        encontraras: ['Las inconsistencias detectadas entre cuotas y préstamos'],
    },
    '/admin/savings': {
        icono: PiggyBank,
        titulo: 'Gestión de Ahorros',
        descripcion: 'Todos los ahorros y aportes de los socios: registrar, corregir, revisar quién debe y ver cómo va el año.',
        encontraras: [
            'Registros: las tarjetas y la lista, con el soporte de cada pago',
            'Análisis de ahorros: gráficos por período, estado y socio',
            'Tocar una tarjeta o una barra aplica ese filtro',
            'Quién debe su ahorro y qué recargos se cobraron',
        ],
    },
    '/admin/resumen-socios': {
        icono: Users,
        // Módulo de supervisión de los administradores: todos los socios de un vistazo y, al tocar uno, su ficha
        // completa (antes «Resumen Total Socio» dentro de Ahorros, un socio a la vez).
        titulo: 'Resumen Total Socio',
        descripcion: 'El estado de todos los socios: quién está al día, quién debe meses de ahorro o cuotas de préstamo, y lo que falta por cobrar cada año, también en los años que vienen.',
        encontraras: [
            'Tarjetas de socios al día, con meses vencidos, ahorro de los años elegidos, deuda y cuotas por cobrar',
            'Ahorro y cuotas por cobrar de cada año del fondo, futuros incluidos',
            'La tabla de socios, primero los que tienen algo vencido; tocar uno abre su ficha completa',
            'En la ficha: ahorros, aportes, préstamos, cuotas y la versión imprimible del estado de cuenta',
        ],
    },
    '/admin/savings/ranking': {
        icono: Coins,
        titulo: 'Reparto de Utilidades',
        descripcion: 'Cómo se divide la ganancia del fondo entre los socios, en proporción al capital que cada uno puso a trabajar y a los meses que estuvo.',
        encontraras: [
            'La participación y la parte de cada socio',
            'Los parámetros del reparto, con el efecto de cada ajuste antes de guardarlo',
            'La calidad de las fechas sobre las que se calcula',
        ],
    },
    '/admin/savings/evolution': {
        icono: TrendingUp,
        titulo: 'Evolución de Ahorros',
        descripcion: 'Cómo ha crecido el ahorro en el tiempo: stock, flujo mensual y composición.',
        encontraras: [
            'La evolución acumulada del fondo o de un socio',
            'Composición entre aportes iniciales y ahorro recurrente',
            'Ya no está en el menú: se abre desde Cambios',
        ],
    },
    '/admin/savings/devoluciones': {
        icono: Undo2,
        titulo: 'Devoluciones de Ahorros',
        descripcion: 'Los retiros de ahorro entregados a socios que dejaron el fondo.',
        encontraras: ['Cada devolución con su fecha y su valor'],
    },
    '/admin/initial-contributions/list': {
        icono: HandCoins,
        titulo: 'Aportes de los socios',
        descripcion: 'El aporte de ingreso y el aporte anual de cada socio, separados del ahorro mensual. Este dinero es de cada socio.',
        encontraras: ['Cada aporte con su fecha y su socio', 'El registro de nuevos aportes'],
    },
    '/admin/payments/list': {
        icono: Receipt,
        titulo: 'Control de Pagos',
        descripcion: 'Las cuotas de todos los créditos y su estado de pago.',
        encontraras: [
            'Cada cuota con su vencimiento y su estado',
            'La gestión de mora y el registro de pagos',
            'Los soportes de pago cargados por los socios',
        ],
    },
    '/admin/reports': {
        icono: ClipboardList,
        titulo: 'Reportes',
        descripcion: 'Las descargas y respaldos de la información del fondo.',
        encontraras: ['La exportación de cada tabla a Excel', 'El respaldo de la base de datos'],
    },
    '/admin/logs': {
        icono: ShieldCheck,
        titulo: 'Registros de Acceso',
        descripcion: 'Quién entra al sistema y los eventos de seguridad detectados.',
        encontraras: [
            'La última conexión de cada socio',
            'Los intentos de acceso fallidos y alertas de fuerza bruta',
        ],
    },
    '/admin/cambios': {
        icono: SlidersHorizontal,
        titulo: 'Cambios',
        descripcion: 'El control de qué secciones ven los socios. Cada decisión es reversible con un clic, sin pasar por desarrollo.',
        encontraras: [
            'Cada sección ocultable con su interruptor',
            'La vista previa de cómo se vería antes de decidir',
        ],
    },
    '/admin/propuestas': {
        icono: Lightbulb,
        titulo: 'Buzón de Propuestas',
        descripcion: 'Las propuestas de mejora enviadas por los socios y su votación.',
        encontraras: ['Cada propuesta con sus votos', 'El cambio de estado de cada una'],
    },
    '/admin/informes': {
        icono: FolderOpen,
        titulo: 'Informes',
        descripcion: 'Los informes compartidos con la Junta Administrativa.',
        encontraras: ['Los documentos publicados y su lectura en el navegador'],
    },
};

/** Devuelve la ficha de una ruta, o `null` si esa pantalla no tiene presentación. */
export function infoDePagina(pathname) {
    if (!pathname) return null;
    // Se normaliza la barra final para que '/admin/' y '/admin' resuelvan igual.
    const limpia = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    return PAGINAS_INFO[limpia] || null;
}
