import RepartoUtilidadesPage from '../shared/RepartoUtilidadesPage';
import MiRepartoPage from './MiRepartoPage';
import { JUNTA_CEDULAS_NO_ADMIN } from '../../utils/juntaAccess';

/**
 * Reparto de Utilidades en el menú del socio (/dashboard/ranking-ahorro).
 *
 * Dejó de ser beta el 13 dic 2026 (pedido de Vladi: «Vamos a pasar a producción el Reparto de Utilidades y va dejar
 * de ser Beta. Solo se mostrará los datos de rentabilidad del socio, no de todos; esto es solo para la junta.»):
 *   · La Junta (el gerente y quienes están en JUNTA_CEDULAS_NO_ADMIN) ve el reparto de todos, con vista="socio" para
 *     que su propia parte salga arriba. El servidor exige lo mismo: GET /admin/savings/ranking es de la Junta.
 *   · Cualquier otro socio ve MiRepartoPage: solo su parte y cifras del fondo en conjunto, de GET /admin/my/reparto.
 *
 * Se decide de forma síncrona con el usuario guardado al entrar: useJuntaAccess arranca en `false` y haría parpadear
 * la pantalla del socio antes de la de la Junta.
 */
const esJunta = () => {
    try {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        return u.role === 'admin' || JUNTA_CEDULAS_NO_ADMIN.includes(String(u.cedula || ''));
    } catch {
        return false;
    }
};

const RankingAhorroPage = () => (esJunta()
    ? <div className="min-h-screen p-4 sm:p-6"><RepartoUtilidadesPage vista="socio" /></div>
    : <MiRepartoPage />);

export default RankingAhorroPage;
