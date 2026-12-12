import React, { useState, useEffect } from 'react';
import PageHeroRuta from '../components/ui/PageHeroRuta';
import useDrawerMovil from '../utils/useDrawerMovil';
import { motion } from 'framer-motion';
import { Outlet, useLocation, Link } from 'react-router-dom';
import {
    CreditCard,
    Wallet,
    PiggyBank,
    LayoutDashboard,
    Menu,
    X,
    LogOut,
    ChevronDown,
    Scale,
    DollarSign,
    FileText,
    Landmark,
    Gauge,
    ShieldCheck,
    Lightbulb,
    TrendingUp,
    MessageSquareMore,
    Vote,
    Activity,
    ClipboardList,
    BarChart3,
    Grid3x3, Coins
} from 'lucide-react';
import { cn } from '../utils/cn';
import { Button } from '../components/ui/Button';
import NotificationBell from '../components/NotificationBell';
import logo from '../assets/logo.jpg';
import api from '../config/api';
import { useVisibilidad } from '../context/VisibilidadContext';

// ——— Bottom nav items (mobile only) ———
const USER_BOTTOM_NAV = [
    { icon: LayoutDashboard, label: 'Inicio', path: '/dashboard', exact: true },
    { icon: DollarSign, label: 'Préstamos', path: '/dashboard/loans' },
    { icon: PiggyBank, label: 'Ahorros', path: '/dashboard/cuenta' },
    { icon: Wallet, label: 'Aportes', path: '/dashboard/contributions' },
    { icon: Menu, label: 'Menú', action: 'menu' },
];

// ——— Simple sidebar link (no children) ———
const SidebarItem = ({ icon: Icon, label, path, isActive, collapsed }) => {
    return (
        <Link
            to={path}
            className={cn(
                "flex items-center px-3 py-2.5 rounded-lg transition-all duration-200 group mr-2 min-h-[44px]",
                isActive
                    ? "bg-white/15 text-white font-semibold"
                    : "text-white/70 hover:bg-white/10 hover:text-white"
            )}
            title={collapsed ? label : undefined}
        >
            <Icon className={cn("h-5 w-5 flex-shrink-0", isActive ? "text-white" : "text-white/60 group-hover:text-white")} />
            {!collapsed && <span className="ml-3 whitespace-normal leading-tight">{label}</span>}
            {isActive && !collapsed && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-light opacity-80" />}
        </Link>
    );
};

// ——— Expandable sidebar group with dynamic children ———
const SidebarSubmenu = ({ icon: Icon, label, children, isOpen, onToggle, location, collapsed }) => {
    const hasActiveChild = children.some(child => location.pathname === child.path.split('?')[0]);

    return (
        <div className="mr-2">
            <button
                onClick={onToggle}
                className={cn(
                    "flex items-center w-full px-3 py-2.5 rounded-lg transition-all duration-200 group text-left min-h-[44px]",
                    hasActiveChild
                        ? "bg-white/15 text-white font-semibold"
                        : "text-white/70 hover:bg-white/10 hover:text-white"
                )}
                title={collapsed ? label : undefined}
            >
                <Icon className={cn("h-5 w-5 flex-shrink-0", hasActiveChild ? "text-white" : "text-white/60 group-hover:text-white")} />
                {!collapsed && (
                    <>
                        <span className="ml-3 whitespace-normal leading-tight flex-1">{label}</span>
                        <ChevronDown
                            className={cn(
                                "h-4 w-4 text-white/40 transition-transform duration-200 ease-in-out",
                                isOpen && "rotate-180"
                            )}
                        />
                    </>
                )}
            </button>

            {!collapsed && (
                <div
                    className={cn(
                        "transition-all duration-200 ease-in-out",
                        isOpen ? "max-h-[70vh] opacity-100 mt-0.5 overflow-y-auto" : "max-h-0 opacity-0 overflow-hidden"
                    )}
                >
                    <div className="ml-4 pl-3 border-l-2 border-white/15 space-y-0.5 py-1">
                        {children.map(child => {
                            const childBasePath = child.path.split('?')[0];
                            const childQuery = child.path.includes('?') ? '?' + child.path.split('?')[1] : null;
                            const isChildActive = childQuery
                                ? location.pathname === childBasePath && location.search === childQuery
                                : location.pathname === childBasePath && !location.search;
                            const ChildIcon = child.icon;
                            return (
                                <Link
                                    key={child.path}
                                    to={child.path}
                                    title={child.label}
                                    className={cn(
                                        "flex items-center px-3 py-2 rounded-lg text-sm transition-all duration-150 group min-h-[40px]",
                                        isChildActive
                                            ? "bg-white/15 text-white font-semibold"
                                            : "text-white/55 hover:bg-white/10 hover:text-white"
                                    )}
                                >
                                    {ChildIcon && (
                                        <ChildIcon className={cn(
                                            "h-4 w-4 mr-2.5 flex-shrink-0",
                                            isChildActive ? "text-white" : "text-white/40 group-hover:text-white/80"
                                        )} />
                                    )}
                                    <span className="whitespace-normal leading-tight">{child.label}</span>
                                    {isChildActive && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-light opacity-80" />}
                                </Link>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

const UserDashboardLayout = ({ user, onLogout }) => {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // Cierre al navegar, bloqueo del scroll de fondo, Escape y arrastre para
    // cerrar — ver utils/useDrawerMovil.js.
    const { cerrar: cerrarDrawer, propsArrastre } = useDrawerMovil(sidebarOpen, setSidebarOpen);
    const [openSubmenus, setOpenSubmenus] = useState({ ahorros: true, estatutos: true, prestamos: true, propuestas: true });
    const [propuestasEnabled, setPropuestasEnabled] = useState(false);
    const [informesList, setInformesList] = useState([]);
    // Los que llevan SU nombre. El filtro por cédula no sobra: a un miembro de la
    // Junta el servidor le manda los informes personales de todos —los necesita
    // para gobernar—, y sin esto el submenú "Informes" de COMUNIDAD le mostraba
    // el de otra socia como si fuera suyo. Ahí la separación importa más que en
    // ningún otro sitio: ese menú dice "lo mío".
    const informesPersonales = informesList.filter(
        // Sin los retirados: a un socio el servidor ya no se los manda, pero a
        // quien además es Junta o gerente sí, y este menú es el de su cuenta.
        (i) => i.personal && !i.retirado && String(i.cedula || '') === String(user?.cedula || '')
    );
    const location = useLocation();
    const { esVisible } = useVisibilidad();

    useEffect(() => {
        // Fetch config
        api.get('/admin/settings/propuestas_enabled')
           .then(res => setPropuestasEnabled(res.data.value === 'true'))
           .catch(err => console.error(err));
    }, []);

    const betaUsers = ["LADY TORRES", "XIOMARA ROJAS", "LEONARDO ROJAS"];
    const userFullName = `${user?.name || ''} ${user?.surname1 || ''}`.trim().toUpperCase();
    const isBetaTester = betaUsers.includes(userFullName) || user?.role === 'admin';

    // Junta Administrativa: gerente (admin) + subgerente + tesorera. Mismo criterio
    // que JUNTA_CEDULAS en server/routes/admin.js.
    const JUNTA_CEDULAS_NO_ADMIN = ['79863805', '52496873']; // Leonardo Rojas, Xiomara Rojas
    const isJuntaMember = user?.role === 'admin' || JUNTA_CEDULAS_NO_ADMIN.includes(user?.cedula);

    // Se pide para TODOS: el endpoint ya no es exclusivo de la Junta. Devuelve a
    // cada quien lo que le corresponde —los institucionales a la Junta, y a cada
    // socio los suyos—, así que un socio raso recibe su propia lista en vez de
    // un 403. Quién ve qué lo decide el servidor, que es donde está el dato.
    useEffect(() => {
        api.get('/admin/informes')
           .then(res => setInformesList(res.data || []))
           .catch(err => console.error(err));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isJuntaMember]);

    const toggleSubmenu = (key) => {
        setOpenSubmenus(prev => ({ ...prev, [key]: !prev[key] }));
    };

    const navItems = [
        // Cuando el admin navega su vista de socio, tiene un regreso directo
        ...(user?.role === 'admin' ? [{
            type: 'link',
            icon: ShieldCheck,
            label: 'Panel de Administración',
            path: '/admin'
        }] : []),
        {
            type: 'label',
            label: 'FINANZAS'
        },
        {
            type: 'link',
            icon: LayoutDashboard,
            label: 'Mi Panel',
            path: '/dashboard'
        },
        // "Nuestro Fondo" (Panel Principal): visible para el socio solo si el
        // comité lo habilita desde admin → Cambios. El admin siempre lo ve, sin
        // importar ese interruptor, porque es la única pantalla desde donde puede
        // editar la meta anual y el valor de NU (el Panel Ejecutivo es de solo
        // lectura para todos). La ruta /dashboard/fondo existe siempre; esto solo
        // gobierna el enlace del menú.
        ...(user?.role === 'admin' || esVisible('menu.nuestroFondo') ? [{
            type: 'link',
            icon: Landmark,
            label: 'Nuestro Fondo',
            path: '/dashboard/fondo'
        }] : []),
        {
            type: 'link',
            icon: Activity,
            label: 'Panel Ejecutivo',
            path: '/dashboard/panel-ejecutivo'
        },
        {
            type: 'link',
            icon: BarChart3,
            label: 'Inteligencia Financiera',
            path: '/dashboard/inteligencia-financiera'
        },
        {
            type: 'submenu',
            key: 'ahorros',
            icon: PiggyBank,
            label: 'Ahorros',
            children: [
                { icon: Wallet, label: 'Mi Cuenta', path: '/dashboard/cuenta' },
                // La misma rejilla de control que mira la Junta, con los datos
                // del socio y de nadie más: mes a mes, cuál pagó y cuál no.
                { icon: Grid3x3, label: 'Mi Matriz de Ahorros', path: '/dashboard/mi-matriz-ahorros' },
                // Visible para el socio solo si el comité lo habilita desde admin →
                // Cambios, mismo patrón que "Nuestro Fondo": el admin siempre lo ve.
                ...(user?.role === 'admin' || esVisible('menu.evolucionAhorros') ? [
                    { icon: TrendingUp, label: 'Evolución', path: '/dashboard/savings-evolution' }
                ] : []),
            ]
        },
        {
            type: 'link',
            icon: Wallet,
            label: 'Aportes',
            path: '/dashboard/contributions'
        },
        {
            type: 'submenu',
            key: 'prestamos',
            icon: DollarSign,
            label: 'Préstamos y Pagos',
            children: [
                { icon: CreditCard, label: 'Mis Créditos', path: '/dashboard/mis-creditos' },
                { icon: Grid3x3, label: 'Mi Matriz de Cuotas', path: '/dashboard/mi-matriz-cuotas' },
                { icon: Scale, label: 'Analizador de Capacidad', path: '/dashboard/loan-capacity' },
                { icon: Gauge, label: 'Solicitud de Préstamos', path: '/dashboard/solicitud-prestamo' }
            ]
        },
        {
            type: 'label',
            label: 'COMUNIDAD'
        },
        // El Buzón es de todos los socios: un buzón que solo pueden abrir tres
        // personas no es un buzón. Lo que sigue en beta es el Reparto de
        // Utilidades, que muestra cifras personales y no es lo mismo que una
        // idea escrita — por eso el submenú solo aparece cuando hay algo beta
        // que mostrar, y el Buzón cuelga siempre.
        {
            type: 'submenu',
            key: 'propuestas',
            icon: Lightbulb,
            label: 'Propuestas',
            children: [
                { icon: MessageSquareMore, label: 'Buzón de Propuestas', path: '/dashboard/propuestas' },
                ...((propuestasEnabled && isBetaTester) || user?.role === 'admin' ? [
                    { icon: Coins, label: 'Reparto de Utilidades (BETA)', path: '/dashboard/ranking-ahorro' }
                ] : []),
            ]
        },
        // Informes: los documentos que el fondo prepara A NOMBRE del socio —hoy,
        // el detalle de un abono a capital que le bajó las cuotas—.
        //
        // Cuelga siempre, para todos los socios, aunque todavía no tenga ninguno.
        // Antes solo aparecía cuando había alguno, y eso lo volvía invisible justo
        // para quien más falta le hace saber que existe: el socio que aún no ha
        // abonado de más y no sabe que el fondo se lo explicaría por escrito si lo
        // hiciera. Un menú que aparece y desaparece tampoco se aprende.
        //
        // Va en COMUNIDAD, al lado del Buzón, porque es la sección de lo que el
        // socio tiene COMO socio, no de lo que consulta del fondo.
        {
            type: 'submenu',
            key: 'informesSocio',
            icon: ClipboardList,
            label: informesPersonales.length > 0 ? `Informes (${informesPersonales.length})` : 'Informes',
            children: informesPersonales.length > 0
                ? [
                    ...informesPersonales.map((inf) => ({
                        icon: FileText,
                        label: inf.titulo || inf.name.replace(/\.md$|\.txt$|\.pdf$/, '').replace(/_/g, ' '),
                        path: `/dashboard/informes/${encodeURIComponent(inf.name)}`,
                    })),
                    { icon: ClipboardList, label: 'Ver todos', path: '/dashboard/mis-informes' },
                ]
                // Sin informes, el submenú lleva a la página, que explica cuándo
                // aparecerá uno. Un "no hay nada" muerto no enseña nada.
                : [{ icon: ClipboardList, label: 'Mis informes', path: '/dashboard/mis-informes' }],
        },
        ...(isJuntaMember ? [
            { type: 'label', label: 'JUNTA ADMINISTRATIVA' },
            { type: 'link', icon: Vote, label: 'Aprobación de Préstamos', path: '/dashboard/junta-prestamos' },
            // Las dos matrices de control. La Junta aprueba créditos y responde
            // por la cartera: necesita ver quién ahorra al día y quién lleva
            // cuotas en descubierto, no solo el caso que está votando.
            { type: 'link', icon: Grid3x3, label: 'Matriz de Ahorros', path: '/dashboard/junta-matriz-ahorros' },
            { type: 'link', icon: Grid3x3, label: 'Matriz de Cuotas', path: '/dashboard/junta-matriz-cuotas' },
            {
                type: 'submenu',
                key: 'informesJunta',
                icon: ClipboardList,
                // "Informes del Fondo" y no "Informes" a secas: un miembro de la
                // Junta es también socio y tiene el suyo en COMUNIDAD. Dos
                // entradas con el mismo nombre para la misma persona obligan a
                // abrir las dos para saber cuál es cuál.
                label: `Informes del Fondo (${informesList.length})`,
                children: informesList.length > 0
                    ? informesList.map(inf => ({
                        icon: FileText,
                        label: inf.name.replace(/\.md$|\.txt$|\.pdf$/, '').replace(/_/g, ' '),
                        path: `/dashboard/informes/${encodeURIComponent(inf.name)}`
                    }))
                    : [{ icon: FileText, label: 'No hay informes', path: '#' }]
            }
        ] : []),
        {
            type: 'submenu',
            key: 'estatutos',
            icon: Scale,
            label: 'Estatutos',
            children: [
                { icon: Scale, label: 'Estatutos Generales', path: '/dashboard/statutes' },
                { icon: FileText, label: 'Resoluciones', path: '/dashboard/resolutions' }
            ]
        }
    ];

    // Abre automáticamente el submenú que contiene la ruta activa,
    // para que el socio siempre vea dónde está dentro del menú.
    useEffect(() => {
        navItems.forEach(item => {
            if (item.type !== 'submenu') return;
            const hasActive = item.children.some(c => location.pathname === c.path.split('?')[0]);
            if (hasActive) {
                setOpenSubmenus(prev => (prev[item.key] ? prev : { ...prev, [item.key]: true }));
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.pathname]);

    const userInitial = user?.name?.charAt(0)?.toUpperCase() || 'S';
    const userName = `${user?.name || 'Socio'} ${user?.surname1 || ''}`.trim();

    return (
        <div className="min-h-[100dvh] bg-ui-background flex relative">
            {/* Velo del menú móvil. Montado siempre y conmutado por opacidad, no
                por montaje: al montarlo y desmontarlo aparecía y desaparecía de
                golpe, que es parte de lo que hacía sentir la navegación tosca.
                `pointer-events-none` cuando está cerrado para que no intercepte
                toques sobre la página. */}
            <div
                onClick={cerrarDrawer}
                aria-hidden="true"
                className={cn(
                    "fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-blur-[2px] transition-opacity duration-300 ease-out",
                    sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                )}
            />

            {/* Sidebar — dark brand */}
            {/* Cerrado, el panel solo estaba desplazado fuera de la pantalla: sus
                enlaces seguían siendo alcanzables con el tabulador y los leía un
                lector de pantalla. `invisible` los saca del orden de foco sin
                romper la animación (a diferencia de `hidden`), y en pantalla
                grande se fuerza `visible` porque ahí siempre está. */}
            <aside
                {...propsArrastre}
                id="menu-lateral"
                aria-label="Menú principal"
                className={cn(
                    "fixed lg:sticky top-0 left-0 z-50 h-[100dvh] w-64 flex flex-col lg:translate-x-0 lg:visible",
                    "bg-brand-dark shadow-sidebar will-change-transform",
                    // Curva propia: sale rápido y frena al final, como un panel
                    // con inercia. `ease-in-out` repartía el tiempo por igual y
                    // por eso se sentía plano.
                    "transition-[transform,visibility] duration-[380ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]",
                    sidebarOpen ? "translate-x-0 visible" : "-translate-x-full invisible"
                )}>
                {/* Logo header */}
                <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
                    <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-sm overflow-hidden flex-shrink-0">
                        <img src={logo} alt="Credifuturo" className="w-full h-full object-contain" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-white font-bold text-base leading-tight truncate">Credifuturo</p>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/20 mt-0.5">
                            SOCIO
                        </span>
                    </div>
                    <button
                        onClick={() => setSidebarOpen(false)}
                        className="lg:hidden p-1.5 text-white/50 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Navigation */}
                <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
                    {navItems.map((item, idx) => {
                        if (item.type === 'label') {
                            return (
                                <div key={`label-${idx}`} className={`px-3 pb-2 pt-4 ${idx === 0 ? 'pt-0' : ''}`}>
                                    <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">{item.label}</p>
                                </div>
                            );
                        }
                        return item.type === 'submenu' ? (
                            <SidebarSubmenu
                                key={item.key}
                                {...item}
                                isOpen={openSubmenus[item.key]}
                                onToggle={() => toggleSubmenu(item.key)}
                                location={location}
                                collapsed={false}
                            />
                        ) : (
                            <SidebarItem
                                key={item.path}
                                {...item}
                                isActive={location.pathname === item.path}
                                collapsed={false}
                            />
                        );
                    })}
                </nav>

                {/* User footer */}
                <div className="px-4 py-4 border-t border-white/10">
                    <div className="flex items-center gap-3 mb-3">
                        <div className="h-9 w-9 rounded-full bg-brand-primary flex items-center justify-center font-bold text-sm text-white flex-shrink-0 overflow-hidden">
                            {user?.profilePicture ? (
                                <img src={user.profilePicture} alt={user.name || 'Avatar'} className="w-full h-full object-cover" />
                            ) : userInitial}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{userName}</p>
                            {/* Aquí solo va con qué sesión se está entrando. La
                                cédula, el ID y la fecha de ingreso viven en la
                                ficha de Mi Panel: repetirlos en todas las
                                pantallas es duplicar el mismo dato. */}
                            <p className="text-xs text-white/40 truncate">Socio</p>
                        </div>
                        <NotificationBell variant="sidebar" />
                    </div>
                    <button
                        onClick={onLogout}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors min-h-[40px]"
                    >
                        <LogOut className="h-4 w-4" />
                        Cerrar Sesión
                    </button>
                </div>
            </aside>

            {/* Main Content */}
            <main className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
                {/* Mobile Header */}
                <header className="sticky top-0 z-30 flex items-center h-14 bg-white border-b border-gray-200 px-4 lg:hidden shadow-mobile-header">
                    <button
                        onClick={() => setSidebarOpen(true)}
                        className="p-2 -ml-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                        aria-label="Abrir menú"
                    >
                        <Menu className="h-5 w-5" />
                    </button>
                    <div className="flex-1 flex justify-center">
                        <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full overflow-hidden">
                                <img src={logo} alt="Credifuturo" className="w-full h-full object-contain" />
                            </div>
                            <span className="font-bold text-brand-primary text-base">Credifuturo</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-1">
                        <NotificationBell variant="mobile" />
                        <div className="w-9 h-9 rounded-full bg-brand-primary flex items-center justify-center font-bold text-sm text-white flex-shrink-0">
                            {userInitial}
                        </div>
                    </div>
                </header>

                {/* Page Content */}
                <div className="flex-1 p-4 lg:p-8 overflow-x-hidden pb-20 lg:pb-8">
                    {/* Presentación de la pantalla, resuelta por ruta desde
                        utils/paginasInfo.js. Va aquí y no dentro de cada página
                        para que una pantalla nueva la herede sin tocarla. */}
                    <PageHeroRuta />
                    <Outlet />
                </div>
            </main>

            {/* Mobile Bottom Navigation */}
            <nav className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-200 shadow-bottom-nav lg:hidden pb-safe">
                <div className="flex h-14">
                    {USER_BOTTOM_NAV.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.exact
                            ? location.pathname === item.path
                            : item.path && location.pathname.startsWith(item.path) && item.path !== '/dashboard';

                        if (item.action === 'menu') {
                            // Sin aria-label: el botón ya tiene el texto visible
                            // "Menú"; ponerle uno lo pisaría y dejaría dos
                            // controles con el mismo nombre accesible que el del
                            // encabezado.
                            return (
                                <button
                                    key="menu"
                                    onClick={() => setSidebarOpen(true)}
                                    aria-expanded={sidebarOpen}
                                    aria-controls="menu-lateral"
                                    className={cn(
                                        "flex-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 active:scale-90 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]",
                                        sidebarOpen ? "text-brand-primary" : "text-gray-400"
                                    )}
                                >
                                    <Icon className="h-5 w-5" />
                                    <span className="text-[10px] font-medium">{item.label}</span>
                                </button>
                            );
                        }

                        return (
                            <Link
                                key={item.path}
                                to={item.path}
                                aria-current={isActive ? 'page' : undefined}
                                className={cn(
                                    "flex-1 flex flex-col items-center justify-center gap-0.5 relative active:scale-90",
                                    "transition-[color,transform] duration-200 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]",
                                    isActive ? "text-brand-primary" : "text-gray-400"
                                )}
                            >
                                {/* La marca del apartado activo se DESLIZA de una
                                    pestaña a otra en vez de apagarse aquí y
                                    encenderse allá: `layoutId` la trata como el
                                    mismo elemento entre renders, así que el cambio
                                    de sección se ve como un movimiento y no como un
                                    parpadeo. */}
                                {isActive && (
                                    <motion.div
                                        layoutId="navMovilActivo"
                                        className="absolute top-0 left-1/2 -translate-x-1/2 w-9 h-[3px] bg-brand-primary rounded-b-full"
                                        transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                                    />
                                )}
                                <Icon className={cn("h-5 w-5 transition-transform duration-200", isActive && "-translate-y-px scale-110")} />
                                <span className="text-[10px] font-medium">{item.label}</span>
                            </Link>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};

export default UserDashboardLayout;
