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
    LogOut,
    ChevronDown,
    UserPlus,
    List,
    DollarSign,
    ClipboardList,
    PlusCircle,
    BarChart2,
    Search,
    Scale,
    AlertTriangle,
    Banknote,
    History,
    UserRound,
    Gauge,
    Wallet,
    Inbox,
    Lightbulb,
    MessageSquareMore,
    Eye,
    Grid3x3, Coins
} from 'lucide-react';
import { cn } from '../utils/cn';
import api, { apiWithRetry } from '../config/api';
import { useUi } from '../context/UiContext';
import { Button } from '../components/ui/Button';
import NotificationBell from '../components/NotificationBell';
import logo from '../assets/logo.jpg';

// ——— Bottom nav items (mobile only) ———
const ADMIN_BOTTOM_NAV = [
    { icon: LayoutDashboard, label: 'Inicio', path: '/admin', exact: true },
    { icon: Users, label: 'Socios', path: '/admin/clients/list' },
    { icon: DollarSign, label: 'Préstamos', path: '/admin/loans/list' },
    { icon: PiggyBank, label: 'Ahorros', path: '/admin/savings/list' },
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
            {!collapsed && <span className="ml-3 truncate">{label}</span>}
            {isActive && !collapsed && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-light opacity-80" />}
        </Link>
    );
};

// ——— Expandable sidebar group with dynamic children ———
// `items` (antes `children`): son los enlaces del submenú como DATOS, no
// hijos de React. Pasarlos por la prop `children` hacía que React los tratara
// como contenido anidado y confundía a quien leyera el componente.
const SidebarSubmenu = ({ icon: Icon, label, items, isOpen, onToggle, location, collapsed, searchValue, onSearch }) => {
    const hasActiveChild = items.some(child => location.pathname === child.path.split('?')[0]);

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
                        <span className="ml-3 truncate flex-1">{label}</span>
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
                    {isOpen && searchValue !== undefined && (
                        <div className="ml-4 pl-3 pr-1 pt-1.5 pb-1">
                            <div className="relative">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-white/40" />
                                <input
                                    type="text"
                                    aria-label="Buscar informe"
                                    value={searchValue}
                                    onChange={(e) => onSearch?.(e.target.value)}
                                    placeholder="Buscar informe..."
                                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white/10 border border-white/20 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-light/40 focus:border-brand-light/40 placeholder:text-white/30 text-white transition-all"
                                />
                            </div>
                        </div>
                    )}
                    <div className="ml-4 pl-3 border-l-2 border-white/15 space-y-0.5 py-1">
                        {items.map(child => {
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
                                    <span className="truncate">{child.label}</span>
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
    const [openSubmenus, setOpenSubmenus] = useState({ inicio: true, estatutos: false, socios: false, prestamos: false, ahorros: false, aportes: false, informes: false, micuenta: false, propuestas: false });
    const [informesList, setInformesList] = useState([]);
    const [informesSearch, setInformesSearch] = useState('');
    const [orphanLoansCount, setOrphanLoansCount] = useState(0);
    const location = useLocation();
    const navigate = useNavigate();
    const { toast } = useUi();

    const toggleSubmenu = (key) => {
        setOpenSubmenus(prev => ({ ...prev, [key]: !prev[key] }));
    };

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
            label: 'GENERAL'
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
            label: 'GESTIÓN PRINCIPAL'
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
                { icon: Inbox, label: 'Aprobaciones de Préstamos', path: '/admin/loans/approvals' },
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
            type: 'submenu',
            key: 'propuestas',
            icon: Lightbulb,
            label: 'Propuestas',
            children: [
                { icon: MessageSquareMore,  label: 'Buzón de Propuestas', path: '/admin/propuestas' },
            ]
        },
        {
            type: 'label',
            label: 'MI CUENTA DE SOCIO'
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
            label: 'SISTEMA & REPORTES'
        },
        {
            type: 'submenu',
            key: 'informes',
            icon: ClipboardList,
            label: `Informes (${informesList.length})`,
            searchable: true,
            searchValue: informesSearch,
            onSearch: setInformesSearch,
            children: (() => {
                const filtered = informesList.filter(inf => {
                    if (!informesSearch.trim()) return true;
                    return inf.name.toLowerCase().includes(informesSearch.toLowerCase());
                });
                if (filtered.length > 0) return filtered.map(inf => ({
                    icon: FileText,
                    // Retirado: explicaba un abono que se revirtió. El socio ya no
                    // lo ve; aquí se conserva, marcado, como constancia.
                    label: inf.name.replace(/\.md$|\.txt$|\.pdf$/, '').replace(/_/g, ' ') + (inf.retirado ? ' (retirado)' : ''),
                    path: `/admin/informes/${encodeURIComponent(inf.name)}`
                }));
                if (informesSearch.trim()) return [{ icon: Search, label: 'Sin resultados', path: '#' }];
                return [{ icon: FileText, label: 'No hay informes', path: '#' }];
            })()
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

    const userInitial = user?.name?.charAt(0)?.toUpperCase() || 'A';
    const userName = `${user?.name || 'Admin'} ${user?.surname1 || ''}`.trim();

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

            {/* Mobile Sidebar Overlay */}
            {/* Velo conmutado por opacidad, no por montaje — ver el comentario
                equivalente en UserDashboardLayout. */}
            <div
                onClick={cerrarDrawer}
                aria-hidden="true"
                className={cn(
                    "fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-blur-[2px] transition-opacity duration-300 ease-out",
                    sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                )}
            />

            {/* Sidebar — dark brand */}
            <aside
                {...propsArrastre}
                id="menu-lateral"
                aria-label="Menú principal"
                className={cn(
                "fixed lg:sticky top-0 left-0 z-50 h-[100dvh] w-64 flex flex-col lg:translate-x-0 lg:visible",
                "bg-brand-dark shadow-sidebar will-change-transform",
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
                        <p className="text-white/40 text-xs">Panel Admin</p>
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
                        if (item.type === 'submenu') {
                            return (
                                <SidebarSubmenu
                                    key={item.key}
                                    icon={item.icon}
                                    label={item.label}
                                    items={item.children}
                                    isOpen={!!openSubmenus[item.key]}
                                    onToggle={() => toggleSubmenu(item.key)}
                                    location={location}
                                    collapsed={false}
                                    searchValue={item.searchValue}
                                    onSearch={item.onSearch}
                                />
                            );
                        }
                        return (
                            <SidebarItem
                                key={item.path}
                                {...item}
                                isActive={location.pathname === item.path}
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
                            <p className="text-xs text-white/40 truncate">{user?.cedula ? `C.C. ${user.cedula}` : 'Administrador'}</p>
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
