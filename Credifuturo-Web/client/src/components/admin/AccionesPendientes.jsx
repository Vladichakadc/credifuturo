import { useNavigate } from 'react-router-dom';
import { Bell, ClipboardList, KeyRound, UserX, ChevronRight } from 'lucide-react';

// «Acciones pendientes»: las colas que la Junta y el gerente tienen que resolver.
// Extraído de pages/admin/ExecutivePanelPage.jsx el 13 dic 2026 para que la página
// unificada «Inteligencia financiera» lo muestre igual dentro de «Diagnóstico y alertas»
// (la Junta no puede perder de vista las solicitudes que debe votar al quitarse el
// Panel ejecutivo del menú de los socios).
//
// Se abre a la JUNTA completa (`esJunta`), no solo al gerente: los miembros sin rol
// admin votan las solicitudes de préstamo. Restablecer contraseñas y reasignar
// préstamos sin socio son tareas operativas del gerente (`isAdmin`). Un socio raso no
// gestiona nada aquí: quien llama no lo pinta.
//
// `pending` = { loanRequests, passwordResets, orphanLoans }, contados por quien llama.

const Tarjeta = ({ activa, icono: Icono, titulo, detalle, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        className={`text-left rounded-xl border p-4 flex items-center gap-3 transition-[transform,box-shadow,border-color] duration-200 hover:shadow-md active:scale-[0.98] ${
            activa ? 'bg-amber-50 border-amber-200 hover:border-amber-300' : 'bg-white border-gray-200 hover:border-brand-primary/20'
        }`}
    >
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${activa ? 'bg-amber-100' : 'bg-gray-100'}`}>
            <Icono className={`h-5 w-5 ${activa ? 'text-amber-600' : 'text-gray-400'}`} />
        </div>
        <div className="flex-1 min-w-0">
            <p className="text-sm font-extrabold text-gray-900">{titulo}</p>
            <p className="text-[11px] text-gray-500">{detalle}</p>
        </div>
        <ChevronRight className="h-4 w-4 text-gray-300 flex-shrink-0" />
    </button>
);

const AccionesPendientes = ({ pending = {}, isAdmin = false, conTitulo = true }) => {
    const navigate = useNavigate();
    const { loanRequests = 0, passwordResets = 0, orphanLoans = 0 } = pending;
    return (
        <div className="space-y-2">
            {conTitulo && (
                <h2 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                    <Bell className="h-4 w-4 text-brand-primary" />
                    Acciones Pendientes
                </h2>
            )}
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                {/* Cada rol va a SU pantalla de votación: el gerente a la vista admin, los
                    miembros de Junta sin rol admin a /dashboard/junta-prestamos. */}
                <Tarjeta
                    activa={loanRequests > 0}
                    icono={ClipboardList}
                    titulo={loanRequests > 0 ? `${loanRequests} solicitud${loanRequests > 1 ? 'es' : ''} de préstamo` : 'Sin solicitudes pendientes'}
                    detalle={loanRequests > 0 ? 'Esperando aprobación de la Junta Administrativa' : 'Solicitudes de préstamo al día'}
                    onClick={() => navigate(isAdmin ? '/admin/loans/approvals' : '/dashboard/junta-prestamos')}
                />
                {isAdmin && (
                    <Tarjeta
                        activa={passwordResets > 0}
                        icono={KeyRound}
                        titulo={passwordResets > 0 ? `${passwordResets} solicitud${passwordResets > 1 ? 'es' : ''} de contraseña` : 'Sin solicitudes pendientes'}
                        detalle={passwordResets > 0 ? 'Socios esperando restablecimiento de acceso' : 'Restablecimientos de contraseña al día'}
                        onClick={() => navigate('/admin/clients')}
                    />
                )}
                {/* Caso raro (solo por un script de migración manual): aparece solo si hay algo que resolver. */}
                {isAdmin && orphanLoans > 0 && (
                    <Tarjeta
                        activa
                        icono={UserX}
                        titulo={`${orphanLoans} préstamo${orphanLoans > 1 ? 's' : ''} sin socio asignado`}
                        detalle="Quedaron sin cliente vinculado — asígnalos para incluirlos en el análisis"
                        onClick={() => navigate('/admin/loans/orphans')}
                    />
                )}
            </div>
        </div>
    );
};

export default AccionesPendientes;
