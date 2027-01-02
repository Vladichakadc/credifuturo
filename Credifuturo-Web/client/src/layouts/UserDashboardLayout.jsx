import { useState, useEffect } from 'react';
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
    Scale,
    DollarSign,
    FileText,
    Landmark,
    Gauge,
    ShieldCheck,
    Lightbulb,
    TrendingUp,
    Vote,
    ClipboardList,
    BarChart3,
    Grid3x3, Coins
} from 'lucide-react';
import { cn } from '../utils/cn';
import MenuLateral, { BarraMovil } from '../components/layout/MenuLateral';
import useSolicitudesPorDecidir from '../utils/useSolicitudesPorDecidir';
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

const UserDashboardLayout = ({ user, onLogout }) => {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // Cierre al navegar, bloqueo del scroll de fondo, Escape y arrastre para
    // cerrar — ver utils/useDrawerMovil.js.
    const { cerrar: cerrarDrawer, propsArrastre } = useDrawerMovil(sidebarOpen, setSidebarOpen);
    const [buscando, setBuscando] = useState(false);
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

    const porDecidir = useSolicitudesPorDecidir(isJuntaMember);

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
            label: 'Finanzas'
        },
        // «Nuestro Fondo»: la página del fondo de todos los socios (antes «Inteligencia
        // Financiera», con el Panel Ejecutivo unido desde el 13 dic 2026). Va antes de
        // «Mi Panel» en el menú (pedido de Vladi, 15 dic 2026); la página de inicio del
        // socio sigue siendo Mi Panel.
        {
            type: 'link',
            icon: Landmark,
            label: 'Nuestro Fondo',
            path: '/dashboard/fondo'
        },
        {
            type: 'link',
            icon: LayoutDashboard,
            label: 'Mi Panel',
            path: '/dashboard'
        },
        // "Panel Principal" (el panel operativo del admin en solo lectura): visible para
        // el socio solo si el comité lo habilita desde admin → Cambios (menu.nuestroFondo,
        // se conserva el id para no perder lo ya guardado). El admin siempre lo ve.
        ...(user?.role === 'admin' || esVisible('menu.nuestroFondo') ? [{
            type: 'link',
            icon: BarChart3,
            label: 'Panel Principal',
            path: '/dashboard/panel-principal'
        }] : []),
        // Reparto de Utilidades: dejó de ser beta el 13 dic 2026 y está para todos los socios. Cada socio ve solo
        // su parte; la Junta ve el reparto de todos (pages/user/RankingAhorroPage.jsx decide cuál).
        {
            type: 'link',
            icon: Coins,
            label: 'Reparto de Utilidades',
            path: '/dashboard/ranking-ahorro'
        },
        {
            type: 'submenu',
            key: 'ahorros',
            icon: PiggyBank,
            label: 'Ahorros',
            children: [
                // «Mi Cuenta» y la ficha de «Resumen Total Socio» viven dentro de Mi Panel (31 dic 2026): estos
                // dos enlaces abren su botón. /dashboard/cuenta sigue funcionando y redirige al extracto.
                { icon: Wallet, label: 'Mi Ficha', path: '/dashboard?vista=ficha' },
                { icon: Wallet, label: 'Mi Extracto', path: '/dashboard?vista=extracto' },
                // La misma rejilla de control que mira la Junta, con los datos
                // del socio y de nadie más: mes a mes, cuál pagó y cuál no.
                { icon: Grid3x3, label: 'Mi Matriz de Ahorros', path: '/dashboard/mi-matriz-ahorros' },
                // Solo si el comité lo habilita desde admin → Cambios. Desde el 15 dic 2026
                // tampoco el admin lo ve sin habilitarlo: lo abre desde la tarjeta de Cambios.
                ...(esVisible('menu.evolucionAhorros') ? [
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
            label: 'Comunidad'
        },
        // El Buzón es de todos los socios: un buzón que solo pueden abrir tres
        // personas no es un buzón. (El Reparto de Utilidades colgaba aquí como
        // beta; desde el 13 dic 2026 está en FINANZAS para todos.)
        {
            type: 'link',
            icon: Lightbulb,
            label: 'Buzón de Propuestas',
            path: '/dashboard/propuestas'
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
            { type: 'label', label: 'Junta Administrativa' },
            { type: 'link', icon: Vote, label: 'Aprobación de Préstamos', path: '/dashboard/junta-prestamos', insignia: porDecidir, insigniaTitulo: 'por decidir' },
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

    return (
        <div className="min-h-[100dvh] bg-ui-background flex relative">
            <MenuLateral navItems={navItems} user={user} rol="Socio" abiertosAlInicio={['ahorros', 'prestamos']}
                abierto={sidebarOpen} onCerrar={cerrarDrawer} propsArrastre={propsArrastre} onLogout={onLogout} buscando={buscando} setBuscando={setBuscando} />

            {/* Main Content */}
            <main className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
                <BarraMovil navItems={navItems} rol="Socio" onMenu={() => setSidebarOpen(true)} onBuscar={() => setBuscando(true)} />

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
