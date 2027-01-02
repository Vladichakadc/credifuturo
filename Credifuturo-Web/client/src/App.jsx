import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from './pages/Login';
import ChangePasswordPage from './pages/ChangePasswordPage';
import AdminDashboard from './pages/AdminDashboard'; // Mantener por compatibilidad temporal
import DashboardLayout from './layouts/DashboardLayout';
import DashboardHome from './pages/admin/DashboardHome';
import ClientsPage from './pages/admin/ClientsPage';
import ClientListPage from './pages/admin/ClientListPage';
import ClientDetailPage from './pages/admin/ClientDetailPage';
import LoansListPage from './pages/admin/LoansListPage';
import SavingsPage from './pages/admin/SavingsPage';
import SavingsMatrixPage from './pages/admin/SavingsMatrixPage';
import LoansMatrixPage from './pages/admin/LoansMatrixPage';
import ReportsPage from './pages/admin/ReportsPage';
import PaymentsListPage from './pages/admin/PaymentsListPage';
import InitialContributionsListPage from './pages/admin/InitialContributionsListPage';
import InitialContributionsPage from './pages/admin/InitialContributionsPage'; // Added this import
import InformesViewerPage from './pages/admin/InformesViewerPage';
import ResumenSociosPage from './pages/admin/ResumenSociosPage';
import RankingAhorroPage from './pages/admin/RankingAhorroPage';
import DevolucionesAhorrosPage from './pages/admin/DevolucionesAhorrosPage';
import LoanAnalyzerPage from './pages/admin/LoanAnalyzerPage';
import LoanApprovalsPage from './pages/admin/LoanApprovalsPage';
import OrphanLoansPage from './pages/admin/OrphanLoansPage';
import AccessLogsPage from './pages/admin/AccessLogsPage';
import ExecutivePanelPage from './pages/admin/ExecutivePanelPage';
import FinancialIntelligencePage from './pages/admin/FinancialIntelligencePage';
import CambiosPage from './pages/admin/CambiosPage';
import { VisibilidadProvider } from './context/VisibilidadContext';
import VistaPreviaBanner from './components/admin/VistaPreviaBanner';
import SavingsEvolutionPage from './pages/admin/SavingsEvolutionPage';
import PropuestasPage from './pages/admin/PropuestasPage';

// User Pages
import UserDashboardLayout from './layouts/UserDashboardLayout';
import UserDashboardHome from './pages/user/UserDashboardHome';
import MiPanelPage from './pages/user/MiPanelPage';
import MisCreditosPage from './pages/user/MisCreditosPage';
import UserContributionsListPage from './pages/user/UserContributionsListPage';
import UserAccountDetailsPage from './pages/user/UserAccountDetailsPage';
import UserStatutesPage from './pages/user/UserStatutesPage';
import UserResolutionsPage from './pages/user/UserResolutionsPage';
import MisInformesPage from './pages/user/MisInformesPage';
import UserLoanAnalyzerPage from './pages/user/UserLoanAnalyzerPage';
import SolicitudPrestamoPage from './pages/user/SolicitudPrestamoPage';
import UserRankingAhorroPage from './pages/user/RankingAhorroPage';
import JuntaAprobacionesPage from './pages/user/JuntaAprobacionesPage';

import Navbar from './components/Navbar';
import { useState } from 'react';
import {
    Users,
    LayoutDashboard,
    HandCoins,
    Wallet,
    Settings,
    FileText,
    TrendingUp,
    PiggyBank
} from 'lucide-react';

// Lee el usuario de localStorage de forma síncrona en la inicialización del
// estado (no en un useEffect): un useEffect corre DESPUÉS del primer render,
// así que en una recarga completa de una ruta /admin/* o /dashboard/* el
// primer render veía `user === null`, ProtectedRoute redirigía a /login, y
// para cuando el efecto poblaba `user` la ruta ya había cambiado — la sesión
// seguía en localStorage pero la URL quedaba varada en /login.
function getStoredUser() {
    try {
        const storedUser = localStorage.getItem('user');
        return storedUser ? JSON.parse(storedUser) : null;
    } catch {
        return null;
    }
}

// «Lista de Ahorros» se unió a Gestión de Ahorros (2 ene 2027). Los enlaces viejos llegan con sus filtros, y con
// ?tipo=Mensual porque aquella lista no traía los aportes.
const AhorrosUnidos = () => {
    const p = new URLSearchParams(useLocation().search);
    if (!p.has('tipo')) p.set('tipo', 'Mensual');
    return <Navigate to={`/admin/savings?${p}`} replace />;
};

function App() {
    const [user, setUser] = useState(getStoredUser);

    const ProtectedRoute = ({ children, role, roles }) => {
        if (!user) return <Navigate to="/login" />;
        if (user.mustChangePassword) return <Navigate to="/change-password" />;
        const permitidos = roles || (role ? [role] : null);
        if (permitidos && !permitidos.includes(user.role)) return <Navigate to="/" />;
        return children;
    };

    const handleLogout = () => {
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        setUser(null);
    };

    return (
        <VisibilidadProvider user={user}>
        <Router>
            <VistaPreviaBanner />
            <Routes>
                <Route path="/login" element={<Login setUser={setUser} />} />
                <Route path="/change-password" element={<ChangePasswordPage user={user} setUser={setUser} />} />

                {/* Rutas de Administrador con Nuevo Layout */}
                <Route path="/admin" element={
                    <ProtectedRoute role="admin">
                        <DashboardLayout user={user} onLogout={handleLogout} />
                    </ProtectedRoute>
                }>
                    <Route index element={<DashboardHome />} />
                    {/* Panel Ejecutivo (beta): propuesta del plan de mejora, en evaluación */}
                    <Route path="executive" element={<ExecutivePanelPage />} />
                    {/* Placeholder para futuras páginas - Redirige a inicio por ahora o al legacy dashboard si se requiere */}
                    <Route path="clients" element={<ClientsPage />} />
                    <Route path="clients/list" element={<ClientListPage />} />
                    <Route path="clients/:id" element={<ClientDetailPage />} />
                    <Route path="loans" element={<LoansListPage />} />
                    <Route path="loans/list" element={<LoansListPage />} />
                    <Route path="loans/analyzer" element={<LoanAnalyzerPage />} />
                    <Route path="loans/approvals" element={<LoanApprovalsPage />} />
                    <Route path="loans/orphans" element={<OrphanLoansPage />} />
                    <Route path="savings" element={<SavingsPage />} />
                    <Route path="savings/list" element={<AhorrosUnidos />} />
                    <Route path="savings/matriz" element={<SavingsMatrixPage />} />
                    <Route path="payments/matriz" element={<LoansMatrixPage />} />
                    {/* Resumen de Socios: módulo propio de supervisión, solo administradores (antes «Resumen Total Socio»
                        dentro de Ahorros). La dirección vieja lleva a la nueva para no romper enlaces guardados. */}
                    <Route path="resumen-socios" element={<ResumenSociosPage />} />
                    <Route path="savings/summary" element={<Navigate to="/admin/resumen-socios" replace />} />
                    <Route path="savings/ranking" element={<RankingAhorroPage />} />
                    {/* Evolución de Ahorros (beta): tríada stock/flujo/composición con negativos visibles */}
                    <Route path="savings/evolution" element={<SavingsEvolutionPage />} />
                    <Route path="savings/devoluciones" element={<DevolucionesAhorrosPage />} />
                    {/* Aportes Module */}
                    <Route path="initial-contributions/list" element={<InitialContributionsListPage />} />
                    <Route path="initial-contributions/new" element={<InitialContributionsPage />} />
                    <Route path="initial-contributions/edit/:id" element={<InitialContributionsPage />} />
                    <Route path="payments" element={<PaymentsListPage />} />
                    <Route path="payments/list" element={<PaymentsListPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="informes/:filename" element={<InformesViewerPage />} />
                    {/* El Visor se quitó: repetía la ficha del socio en Resumen Total Socio. */}
                    <Route path="account-detail" element={<Navigate to="/admin/resumen-socios" replace />} />
                    <Route path="statutes" element={<UserStatutesPage />} />
                    <Route path="resolutions" element={<UserResolutionsPage />} />
                    <Route path="logs" element={<AccessLogsPage />} />
                    {/* Cambios: control de qué secciones ven los socios. Solo admin
                        (vive bajo /admin, que ya exige role="admin"). */}
                    <Route path="cambios" element={<CambiosPage />} />
                    <Route path="propuestas" element={<PropuestasPage />} />

                    {/* Ruta Legacy para acceder al dashboard antiguo si es necesario durante la migración */}
                    <Route path="legacy" element={<AdminDashboard />} />
                </Route>

                {/* El módulo del socio también es accesible para el admin (vistas de
                    lectura auto-referidas: ve SUS propios datos como socio del fondo) */}
                <Route path="/dashboard" element={
                    <ProtectedRoute roles={['user', 'admin']}>
                        <UserDashboardLayout user={user} onLogout={handleLogout} />
                    </ProtectedRoute>
                }>
                    {/* Inicio del socio: Mi Panel (información personal primero) */}
                    <Route index element={<MiPanelPage />} />
                    {/* «Nuestro Fondo» (pedido de Vladi, 13 dic 2026): la página unificada del fondo para los
                        socios, que antes se llamaba Inteligencia Financiera y ya reunía el Panel Ejecutivo.
                        Las rutas antiguas quedan como redirección para no romper enlaces guardados;
                        /admin y /admin/executive siguen siendo las vistas del administrador. */}
                    <Route path="fondo" element={<FinancialIntelligencePage />} />
                    <Route path="inteligencia-financiera" element={<Navigate to="/dashboard/fondo" replace />} />
                    <Route path="panel-ejecutivo" element={<Navigate to="/dashboard/fondo" replace />} />
                    {/* El Panel Principal operativo (el mismo de /admin, en solo lectura para el socio) se
                        movió de /dashboard/fondo a esta ruta; el comité decide en Cambios si sale en el menú. */}
                    <Route path="panel-principal" element={<DashboardHome />} />
                    {/* UserDashboardHome queda accesible en /dashboard/mi-resumen */}
                    <Route path="mi-resumen" element={<UserDashboardHome />} />
                    <Route path="mis-creditos" element={<MisCreditosPage />} />
                    {/* Rutas antiguas: redirigen a la vista unificada Mis Créditos */}
                    <Route path="loans" element={<Navigate to="/dashboard/mis-creditos" replace />} />
                    <Route path="savings" element={<Navigate to="/dashboard/cuenta" replace />} />
                    <Route path="contributions" element={<UserContributionsListPage />} />
                    <Route path="payments" element={<Navigate to="/dashboard/mis-creditos?tab=cuotas" replace />} />
                    <Route path="account-details" element={<UserAccountDetailsPage />} />
                    <Route path="statutes" element={<UserStatutesPage />} />
                    <Route path="resolutions" element={<UserResolutionsPage />} />
                    <Route path="loan-capacity" element={<UserLoanAnalyzerPage />} />
                    {/* Detalle de la Cuenta unificado (fusiona la vista clásica y la beta) */}
                    <Route path="cuenta" element={<Navigate to="/dashboard?vista=extracto" replace />} />
                    {/* Rutas antiguas: redirigen a la vista unificada */}
                    <Route path="savings/summary" element={<Navigate to="/dashboard/cuenta" replace />} />
                    <Route path="account-statement" element={<Navigate to="/dashboard/cuenta" replace />} />
                    <Route path="solicitud-prestamo" element={<SolicitudPrestamoPage />} />
                    {/* Ruta vieja del simulador beta: enlaces y notificaciones antiguas */}
                    <Route path="loan-capacity-beta" element={<Navigate to="/dashboard/solicitud-prestamo" replace />} />
                    <Route path="propuestas" element={<PropuestasPage />} />
                    <Route path="ranking-ahorro" element={<UserRankingAhorroPage />} />
                    <Route path="savings-evolution" element={<SavingsEvolutionPage user={user} />} />
                    <Route path="junta-prestamos" element={<JuntaAprobacionesPage />} />
                    {/* Las matrices de control son las mismas páginas del panel
                        de administración: la Junta ve exactamente lo que ve el
                        gerente, sin una copia que se pueda desincronizar. El
                        backend las restringe por su cuenta (JUNTA_ROUTES). */}
                    <Route path="junta-matriz-ahorros" element={<SavingsMatrixPage />} />
                    <Route path="junta-matriz-cuotas" element={<LoansMatrixPage />} />
                    {/* Las mismas dos rejillas, acotadas al socio autenticado
                        (`mio`), que es lo que hace que el socio vea su propio
                        historial mes a mes con el mismo criterio de control con
                        el que lo mira la Junta — y no una versión distinta. El
                        backend las acota por el id del token, no por la URL. */}
                    <Route path="mi-matriz-ahorros" element={<SavingsMatrixPage mio />} />
                    <Route path="mi-matriz-cuotas" element={<LoansMatrixPage mio />} />
                    {/* Informes: misma página que /admin/informes/:filename, reutilizada para
                        la Junta Administrativa (gerente/subgerente/tesorera). El backend ya
                        restringe /admin/informes a admin + Junta (ver JUNTA_ROUTES). */}
                    <Route path="informes/:filename" element={<InformesViewerPage />} />
                    {/* Los documentos que el fondo genera a nombre del socio. El
                        visor de arriba ya sabe abrirlos; esto es la lista. */}
                    <Route path="mis-informes" element={<MisInformesPage />} />
                </Route>

                <Route path="/" element={<Navigate to={user ? (user.role === 'admin' ? '/admin' : '/dashboard') : '/login'} />} />
            </Routes>
        </Router>
        </VisibilidadProvider>
    );
}

export default App;
