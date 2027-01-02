import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import { Scale, Calendar } from 'lucide-react';
import { cn } from '../../utils/cn';

const articles = [
    {
        num: 'I',
        text: 'Inicialmente El ingreso al fondo será de familiares (Tíos, Primos, Padres, Hermanos, Cuñados, Novios).'
    },
    {
        num: 'II',
        text: 'Para el ingreso de un tercero no familiar al fondo se deberá poner a consideración de los socios actuales y se someterá a votación por los mismos si se aprueba el ingreso, solamente podrán votar los socios que se encuentren al día en el aporte mensual y al día en el pago de los intereses si tiene algún préstamo.'
    },
    {
        num: 'III',
        text: 'Para la creación del fondo o el ingreso de un nuevo socio se debe abonar el equivalente a $ 500.000 pesos colombianos, Este en adelante se llamará APORTE INICIAL el cual será parte de su ahorro y capital de trabajo.'
    },
    {
        num: 'IV',
        text: 'Se abrirá una cuenta de ahorros de alta rentabilidad de preferencia en NUBANK el cual no tiene manejo de tarjeta a nombre de DORIS PASCUAS el cual será administrado por LEONARDO ROJAS quien en ausencia de la titular tendrá la potestad de hacer uso de esta cuenta para lo correspondiente es decir para el objeto que fue creado el fondo.'
    },
    {
        num: 'V',
        text: 'Los Futuros Socios Fundadores se estable un plazo máximo de pago del APORTE INICIAL hasta el 31 de Diciembre 2024.'
    },
    {
        num: 'VI',
        text: 'Se establece una cuota llamada APORTE MENSUAL el cual será mínimo de $20.000 Pesos colombianos estos se deben abonar los primeros 10 días de cada mes a partir del 1 de enero del 2025.'
    },
    {
        num: 'VII',
        text: 'A partir del Dia 11 del Mes se procederá a cobrar intereses por mora, Estos serán de $1.000 pesos colombianos diarios independientemente del APORTE MENSUAL que se vaya a ahorrar.',
        reforma: 'Desde el 1 de enero de 2027 la mora es de $1.500 diarios (ver Reformas).'
    },
    {
        num: 'VIII',
        text: 'Dicho APORTE MENSUAL no tendrá límite de ahorro el valor mínimo serán los 20.000 ya Mencionados anteriormente.'
    },
    {
        num: 'IX',
        text: 'Inicialmente se establece un valor máximo a prestar por parte del FONDO FAMILIAR que será de $1.000.000 pesos colombianos con un interés del 1,5% Mes vencido.'
    },
    {
        num: 'X',
        text: 'Para prestamos a terceros que tengan relación con algún socio fundador el interés será de 2% Mes vencido, el socio que recomiende a este responderá con su capital invertido en caso de incumplimiento de pago.'
    },
    {
        num: 'XI',
        text: 'Cualquier decisión o duda que se tenga en el fondo será puesta a consideración y votación, No se podrá tomar alguna acción si no se cuenta con los votos de la mitad +1 de los Socios.'
    }
];

// Reformas aprobadas después de la fundación. El texto original de cada artículo
// no se toca: es lo que firmaron los socios fundadores. Lo que cambió va aquí, con
// la votación que lo aprobó.
const reformas = [
    {
        titulo: 'Mora de $1.500 diarios en el ahorro y en las cuotas de préstamo',
        vigencia: 'Rige desde el 1 de enero de 2027',
        origen: 'Tercer informe 2026',
        puntos: [
            'Artículo VII: desde el día 11 del mes, la mora del APORTE MENSUAL es de $1.500 pesos colombianos diarios (antes $1.000). Votación del valor: $1.500, 10 votos; $2.000, 6 votos.',
            'Cuotas de préstamo: cada cuota que se pague después de su fecha máxima de pago tiene una penalización de $1.500 pesos colombianos por cada día de atraso, contada desde el día siguiente a esa fecha. Pagar el mismo día de la fecha máxima no tiene penalización. Votación: aprobada 15 a 0.',
            'La penalización de una cuota se cobra aparte: del pago del socio se cubre primero la cuota, después la penalización, y solo lo que sobre se abona a capital.',
            'Los días de atraso anteriores al 1 de enero de 2027 se siguen cobrando a $1.000 en el ahorro y no tienen penalización en los préstamos.',
        ],
    },
];

const UserStatutesPage = () => {
    const submenu = useSubmenu('estatutos');
    const user = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); }
        catch { return {}; }
    })();

    return (
        <div className="max-w-3xl mx-auto space-y-6">
            {/* Header */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
                <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-brand-primary/10 rounded-lg">
                        <Scale className="h-6 w-6 text-brand-primary" />
                    </div>
                    <div>
                        <div className="flex items-center gap-1.5 mt-1 text-sm text-gray-500">
                            <Calendar className="h-4 w-4" />
                            <span>Estatutos Iniciales — Fecha de Fundación: 01/12/2024</span>
                        </div>
                    </div>
                </div>
                <p className="text-sm text-gray-600 leading-relaxed">
                    A continuación se presentan las reglas y condiciones de ingreso y funcionamiento del{' '}
                    <span className="font-semibold text-gray-800">FONDO FAMILIAR CREDIFUTURO</span>,
                    acordadas por los socios fundadores en la fecha de constitución.
                </p>
            </div>

            <SubmenuPagina sub={submenu} />

            <PanelTema sub={submenu} id="articulos">
            {/* Articles */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 bg-gray-50">
                    <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
                        Estatutos o Reglas de Ingreso al Fondo Familiar
                    </h2>
                </div>
                <ol className="divide-y divide-gray-100">
                    {articles.map((article, index) => (
                        <li key={article.num} className="flex gap-4 px-6 py-4 hover:bg-gray-50 transition-colors">
                            <span className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-primary/10 text-brand-primary text-sm font-bold flex items-center justify-center mt-0.5">
                                {article.num}
                            </span>
                            <div>
                                <p className={cn(
                                    "text-sm leading-relaxed",
                                    index >= 4 && index < 8
                                        ? "text-gray-900 font-medium"
                                        : "text-gray-700"
                                )}>{article.text}</p>
                                {article.reforma && (
                                    <p className="mt-1 text-xs font-semibold text-amber-800">{article.reforma}</p>
                                )}
                            </div>
                        </li>
                    ))}
                </ol>
            </div>
            </PanelTema>

            <PanelTema sub={submenu} id="reformas">
            {/* Reformas */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 bg-gray-50">
                    <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Reformas</h2>
                </div>
                {reformas.map((r) => (
                    <div key={r.titulo} className="px-6 py-4">
                        <p className="text-sm font-semibold text-gray-900">{r.titulo}</p>
                        <p className="mt-0.5 text-xs text-gray-500">{r.vigencia} · Aprobada en el {r.origen}</p>
                        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-gray-700">
                            {r.puntos.map((t) => <li key={t}>{t}</li>)}
                        </ul>
                    </div>
                ))}
            </div>
            </PanelTema>

            {/* Footer note */}
            <p className="text-xs text-center text-gray-400 pb-4">
                Estos estatutos fueron aprobados por los socios fundadores el 01 de diciembre de 2024.
            </p>
        </div>
    );
};

export default UserStatutesPage;
