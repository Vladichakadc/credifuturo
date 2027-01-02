import React, { useState } from 'react';
import PageHeroRuta from '../components/ui/PageHeroRuta';
import useDrawerMovil from '../utils/useDrawerMovil';
import { motion } from 'framer-motion';
import { Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
    Users,
    CreditCard,
    PiggyBank,
    FileText,
    LayoutDashboard,
    Menu,
    X,
    UserPlus,
    List,
    DollarSign,
    ClipboardList,
    PlusCircle,
    BarChart2,
    Scale,
    AlertTriangle,
    Banknote,
    History,
    UserRound,
    Gauge,
    Wallet,
    Inbox,
    Lightbulb,
    Eye,
    Grid3x3, Coins
} from 'lucide-react';
import { cn } from '../utils/cn';
import api, { apiWithRetry } from '../config/api';
import { useUi } from '../context/UiContext';
import { Button } from '../components/ui/Button';
import MenuLateral, { BarraMovil } from '../components/layout/MenuLateral';
import useSolicitudesPorDecidir from '../utils/useSolicitudesPorDecidir';

// ——— Bottom nav items (mobile only) ———
const ADMIN_BOTTOM_NAV = [
    { icon: LayoutDashboard, label: 'Inicio', path: '/admin', exact: true },
    { icon: Users, label: 'Socios', path: '/admin/clients/list' },
    { icon: DollarSign, label: 'Préstamos', path: '/admin/loans/list' },
    { icon: PiggyBank, label: 'Ahorros', path: '/admin/savings/list' },
    { icon: Menu, label: 'Menú', action: 'menu' },
];

const DashboardLayout = ({ user, onLogout }) => {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // Mismo comportamiento que el layout del socio: cierre al navegar, bloqueo
    // del scroll de fondo, Escape y arrastre — ver utils/useDrawerMovil.js.
    const { cerrar: cerrarDrawer, propsArrastre } = useDrawerMovil(sidebarOpen, setSidebarOpen);
    const [isSyncing, setIsSyncing] = useState(false);
    const [syncProgress, setSyncProgress] = useState(0);
    const [syncStats, setSyncStats] = useState(null);
    const [showSummary, setShowSummary] = useState(false);
    const [syncAttempt, setSyncAttempt] = useState(0);
    const [buscando, setBuscando] = useState(false);
    const [informesList, setInformesList] = useState([]);
    const [orphanLoansCount, setOrphanLoansCount] = useState(0);
    const location = useLocation();
    const navigate = useNavigate();
    const { toast } = useUi();
    const porDecidir = useSolicitudesPorDecidir(true);

    const runSync = React.useCallback(async () => {
        try {
            const statusRes = await api.get('/admin/sync-status');
            if (!statusRes.data?.enabled) {
                console.info('ℹ️ Excel sync deshabilitado (ENABLE_EXCEL_SYNC=false). Cargando dashboard directamente.');
                return;
            }
        } catch {
            console.warn('⚠️ No se pudo verificar sync-status. Omitiendo sincronización.');
            return;
        }

        setIsSyncing(true);
        setShowSummary(false);
        setSyncProgress(10);
        setSyncStats(null);

        try {
            const res = await apiWithRetry(
                () => api.post('/admin/sync-init'),
                3,
                1500
            );

            setSyncProgress(100);
            setSyncStats(res.data);

            setTimeout(() => {
                setIsSyncing(false);
                setShowSummary(true);
                if (res.data?.ok) {
                    toast.success('Sincronización completada');
                } else {
                    toast.error('Sincronización completada con advertencias.');
                }
            }, 600);

        } catch (error) {
            console.error('Sync Error (todos los reintentos fallaron):', error);
            setSyncProgress(0);
            setIsSyncing(false);
            setSyncStats({
                ok: false,
                summary: [{
                    table: 'Sistema',
                    status: 'ERROR',
                    message: error.message,
                    count: 0
                }]
            });
            setShowSummary(true);
        }
    }, [toast]);

    React.useEffect(() => {
        runSync();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const fetchInformes = async () => {
        try {
            const res = await api.get('/admin/informes');
            setInformesList(res.data);
        } catch (err) {
            console.error('Error fetching informes:', err);
        }
    };

    React.useEffect(() => {
        fetchInformes();
        window.addEventListener('informesUpdated', fetchInformes);
        return () => window.removeEventListener('informesUpdated', fetchInformes);
    }, []);

    // "Préstamos sin asignar" es una red de seguridad para un caso raro (solo puede
    // pasar por un script de migración manual — la importación Excel está deshabilitada
    // y "Nuevo Desembolso" siempre exige socio). En vez de un ítem de menú permanente
    // que casi siempre está vacío, se oculta hasta que realmente haya algo que resolver.
    React.useEffect(() => {
        api.get('/admin/disbursed-loans/orphans')
            .then(res => setOrphanLoansCount(res.data?.total || 0))
            .catch(() => {});
    }, []);

    const handleCloseSummary = () => setShowSummary(false);

    const navItems = [
        {
            type: 'label',
            label: 'General'
        },
        {
            type: 'link',
            icon: LayoutDashboard,
            label: 'Panel Principal',
            path: '/admin'
        },
        {
            type: 'link',
            icon: BarChart2,
            label: 'Panel Ejecutivo (beta)',
            path: '/admin/executive'
        },
        {
            type: 'label',
            label: 'Gestión del fondo'
        },
        // Supervisión de todos los socios (ahorro, préstamos, años futuros). Entrada propia, fuera de Ahorros: es un
        // módulo de administradores, no una vista de ahorro (Vladi, 15 dic 2026).
        {
            type: 'link',
            icon: ClipboardList,
            label: 'Resumen Total Socio',
            path: '/admin/resumen-socios'
        },
        // El Reparto de Utilidades es un módulo propio, fuera de «Propuestas»: no es una propuesta sino el cálculo
        // de lo que le toca a cada socio (pedido de Vladi, 15 dic 2026).
        {
            type: 'link',
            icon: Coins,
            label: 'Reparto de Utilidades',
            path: '/admin/savings/ranking'
        },
        {
            type: 'submenu',
            key: 'socios',
            icon: Users,
            label: 'Socios',
            children: [
                { icon: List, label: 'Lista de Socios', path: '/admin/clients/list' },
                { icon: UserPlus, label: 'Nuevo Socio', path: '/admin/clients' },
            ]
        },

        {
            type: 'submenu',
            key: 'prestamos',
            icon: DollarSign,
            label: 'Préstamos y Pagos',
            children: [
                { icon: List, label: 'Préstamos', path: '/admin/loans/list' },
                { icon: List, label: 'Registrar Pago', path: '/admin/payments/list' },
                { icon: Grid3x3, label: 'Matriz de Cuotas', path: '/admin/payments/matriz' },
                { icon: Scale, label: 'Analizador', path: '/admin/loans/analyzer' },
                { icon: Inbox, label: 'Aprobaciones de Préstamos', path: '/admin/loans/approvals', insignia: porDecidir, insigniaTitulo: 'por decidir' },
                ...(orphanLoansCount > 0 ? [{ icon: AlertTriangle, label: `Préstamos sin asignar (${orphanLoansCount})`, path: '/admin/loans/orphans' }] : []),
            ]
        },
        {
            type: 'submenu',
            key: 'ahorros',
            icon: PiggyBank,
            label: 'Ahorros y Aportes',
            children: [
                { icon: List, label: 'Lista de Ahorros', path: '/admin/savings/list' },
                { icon: Grid3x3, label: 'Matriz de Ahorros', path: '/admin/savings/matriz' },
                { icon: PlusCircle, label: 'Nuevo Ahorro', path: '/admin/savings?action=new' },
                // «Evolución Ahorros» salió de este menú (pedido de Vladi, 15 dic 2026): se abre y se
                // publica desde «Cambios» (menu.evolucionAhorros). La ruta sigue viva.
                { icon: Banknote, label: 'Devoluciones Ahorros', path: '/admin/savings/devoluciones' },
                { icon: List, label: 'Lista de Aportes', path: '/admin/initial-contributions/list' },
                { icon: PlusCircle, label: 'Nuevo Aporte', path: '/admin/initial-contributions/new' },
                // «Detalle de Cuenta (Visor)» salió del menú (pedido de Vladi, 15 dic 2026): repetía la
                // ficha del socio en Resumen Total Socio. /admin/account-detail redirige allá.
            ]
        },
        {
            // Un solo enlace no necesita submenú.
            type: 'link', icon: Lightbulb, label: 'Buzón de Propuestas', path: '/admin/propuestas'
        },
        {
            type: 'label',
            label: 'Como socio'
        },
        {
            type: 'submenu',
            key: 'micuenta',
            icon: UserRound,
            label: 'Mi Cuenta de Socio',
            children: [
                { icon: LayoutDashboard, label: 'Mi Panel', path: '/dashboard' },
                { icon: PiggyBank, label: 'Ahorros', path: '/dashboard/cuenta' },
                { icon: Gauge, label: 'Solicitud de Préstamos', path: '/dashboard/solicitud-prestamo' },
                { icon: CreditCard, label: 'Mis Créditos', path: '/dashboard/mis-creditos' },
                { icon: Scale, label: 'Analizador de Capacidad', path: '/dashboard/loan-capacity' },
                { icon: Wallet, label: 'Aportes', path: '/dashboard/contributions' },
            ]
        },
        {
            type: 'label',
            label: 'Sistema y reportes'
        },
        {
            type: 'submenu',
            key: 'informes',
            icon: ClipboardList,
            label: `Informes (${informesList.length})`,
            searchable: true,
            // Retirado: explicaba un abono que se revirtió. El socio ya no lo ve; aquí se conserva, marcado, como constancia.
            children: informesList.length ? informesList.map(inf => ({
                icon: FileText,
                label: inf.name.replace(/\.md$|\.txt$|\.pdf$/, '').replace(/_/g, ' ') + (inf.retirado ? ' (retirado)' : ''),
                path: `/admin/informes/${encodeURIComponent(inf.name)}`
            })) : [{ label: 'No hay informes', path: '#' }]
        },
        { type: 'link', icon: FileText, label: 'Copias de Seguridad', path: '/admin/reports' },
        { type: 'link', icon: History, label: 'Logs del Sistema', path: '/admin/logs' },
        // Control de qué secciones ven los socios (tarjetas, gráficos, menús).
        { type: 'link', icon: Eye, label: 'Cambios', path: '/admin/cambios' },
        {
            type: 'submenu',
            key: 'estatutos',
            icon: Scale,
            label: 'Estatutos',
            children: [
                { icon: Scale, label: 'Estatutos Generales', path: '/admin/statutes' },
                { icon: FileText, label: 'Resoluciones', path: '/admin/resolutions' },
            ]
        }
    ];

    return (
        <div className="min-h-[100dvh] bg-ui-background flex relative">
            {/* Sync Overlay */}
            {isSyncing && (
                <div className="fixed inset-0 bg-white/95 z-[60] flex flex-col items-center justify-center p-4">
                    <div className="w-full max-w-md space-y-6 text-center">
                        <div className="relative w-20 h-20 mx-auto">
                            <div className="absolute inset-0 border-4 border-gray-100 rounded-full" />
                            <div className="absolute inset-0 border-4 border-brand-primary rounded-full border-t-transparent animate-spin" />
                            <div className="absolute inset-0 flex items-center justify-center font-bold text-brand-primary">
                                {syncProgress}%
                            </div>
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold text-brand-dark mb-2">Sincronizando Base de Datos</h2>
                            <p className="text-gray-500 max-w-xs mx-auto">
                                Procesando archivos Excel y actualizando registros del sistema...
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Sync Summary */}
            {showSummary && syncStats && (
                <div className="fixed inset-0 bg-black/50 z-[70] flex items-center justify-center p-4 animate-fade-in">
                    <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
                        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                            <div>
                                <h3 className="text-xl font-bold text-gray-900">Resumen de Sincronización</h3>
                                <p className="text-sm text-gray-500">
                                    {syncStats.ok ? 'Proceso finalizado correctamente' : 'Se encontraron errores durante el proceso'}
                                </p>
                            </div>
                            <div className={cn("p-2 rounded-full", syncStats.ok ? "bg-green-100 text-green-600" : "bg-red-100 text-red-600")}>
                                {syncStats.ok ? <BarChart2 className="h-6 w-6" /> : <X className="h-6 w-6" />}
                            </div>
                        </div>
                        <div className="p-0 max-h-[60vh] overflow-y-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-gray-50 text-gray-600 font-medium border-b border-gray-100">
                                    <tr>
                                        <th className="px-6 py-3">Módulo / Tabla</th>
                                        <th className="px-6 py-3 text-center">Registros</th>
                                        <th className="px-6 py-3 text-right">Estado</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {syncStats.summary?.map((item, idx) => (
                                        <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                                            <td className="px-6 py-4 font-medium text-gray-900">
                                                {item.module || item.table || 'Módulo Desconocido'}
                                                {item.message && (
                                                    <div className={cn(
                                                        "text-xs mt-1 font-normal",
                                                        item.status === 'ERROR' ? "text-red-500" : "text-gray-500"
                                                    )}>
                                                        {item.message}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 text-center text-gray-600">{item.count ?? 0}</td>
                                            <td className="px-6 py-4 text-right">
                                                <span className={cn(
                                                    "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium",
                                                    (item.status === 'OK' || item.status === 'success') ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                                                )}>
                                                    {item.status || 'ERROR'}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="p-6 bg-gray-50 border-t border-gray-100 flex flex-col sm:flex-row gap-2 justify-end">
                            {!syncStats.ok && (
                                <Button variant="outline" size="lg" className="w-full sm:w-auto" onClick={runSync}>
                                    Reintentar Sincronización
                                </Button>
                            )}
                            <Button onClick={handleCloseSummary} size="lg" className="w-full sm:w-auto">
                                {syncStats.ok ? 'Continuar al Dashboard' : 'Continuar sin sincronizar'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <MenuLateral navItems={navItems} user={user} rol="Administrador" conSocios abiertosAlInicio={[]}
                abierto={sidebarOpen} onCerrar={cerrarDrawer} propsArrastre={propsArrastre} onLogout={onLogout} buscando={buscando} setBuscando={setBuscando} />

            {/* Main Content */}
            <main className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
                <BarraMovil navItems={navItems} rol="Administrador" onMenu={() => setSidebarOpen(true)} onBuscar={() => setBuscando(true)} />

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
                    {ADMIN_BOTTOM_NAV.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.exact
                            ? location.pathname === item.path
                            : item.path && location.pathname.startsWith(item.path.split('?')[0]) && item.path !== '/admin';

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
                                {/* Marca deslizante — ver el comentario equivalente
                                    en UserDashboardLayout. `layoutId` distinto para
                                    que las dos barras no compartan el elemento. */}
                                {isActive && (
                                    <motion.div
                                        layoutId="navMovilActivoAdmin"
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

export default DashboardLayout;
