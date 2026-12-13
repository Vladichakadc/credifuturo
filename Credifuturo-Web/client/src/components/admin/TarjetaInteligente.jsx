import { CheckCircle, AlertCircle, AlertTriangle, Clock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';

// ─── Tarjeta inteligente ──────────────────────────────────────────────────────
// Sacada de pages/admin/DashboardHome.jsx (13 dic 2026, pedido de Vladi: «incluye las tarjetas inteligentes en
// Nuestro Fondo») para que el Panel Principal del administrador y la página «Nuestro Fondo» de los socios pinten la
// misma tarjeta: valor, explicación, barra de avance y un semáforo con ícono y palabra, nunca sólo el color.
//
// `estado`: 'ok' | 'atencion' | 'alerta' | 'plazo-abierto'; cualquier otro valor ('sin-dato') no pinta semáforo.
// `motivo`: una línea bajo el semáforo que dice por qué la tarjeta quedó en amarillo o rojo (utils/nuestroFondo.js,
// motivoEstado). «En observación» pasó a «Por vigilar» el 13 dic 2026: los socios no entendían qué quería decir.
// `progreso`: 0 a 1, la parte de un todo que la cifra es. `onClick` sólo cuando hay algo que abrir: un clic que no
// abre nada se percibe como página rota.
const ESTADO_TARJETA = {
    ok: { texto: 'Sano', Icono: CheckCircle, clase: 'bg-emerald-100 text-emerald-700' },
    atencion: { texto: 'Por vigilar', Icono: AlertCircle, clase: 'bg-amber-100 text-amber-700' },
    alerta: { texto: 'Alerta', Icono: AlertTriangle, clase: 'bg-red-100 text-red-700' },
    'plazo-abierto': { texto: 'Plazo abierto', Icono: Clock, clase: 'bg-gray-100 text-gray-600' },
};

const TarjetaInteligente = ({
    title, value, description, icon: Icon, color, onClick, customBg, isDark = false, textColor, estado,
    progreso = null, ayuda = null, conPlazoAbierto = false, motivo = null,
}) => {
    // El Panel Principal no pinta «Plazo abierto» (ya lo dice la descripción); la página del socio sí, con
    // `conPlazoAbierto`, porque allí la tarjeta no tiene un listado al que llevar.
    const chip = estado === 'plazo-abierto' && !conPlazoAbierto ? null : ESTADO_TARJETA[estado];
    const isLoading = value === '...' || value === '…';
    const strValue = String(value ?? '');
    const valueFontClass = strValue.length > 12 ? 'text-base' : strValue.length > 9 ? 'text-xl' : 'text-2xl';
    const valueColorClass = textColor || (isDark ? 'text-white' : 'text-gray-900');
    const conClic = typeof onClick === 'function';
    return (
        <Card
            className={`transition-all duration-200 overflow-hidden relative hover:-translate-y-0.5 hover:shadow-md ${conClic ? 'cursor-pointer hover:border-brand-primary/20 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary' : ''}`}
            style={customBg ? { background: customBg, border: 'none' } : {}}
            onClick={onClick}
            {...(conClic ? {
                role: 'button',
                tabIndex: 0,
                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } },
            } : {})}
        >
            {/* Icono flotante arriba a la derecha */}
            {Icon && (
                <div className="absolute top-3 right-3 z-10 opacity-80" aria-hidden="true">
                    {typeof Icon === 'string' ? (
                        <img src={Icon} alt="" className="h-8 w-auto object-contain" />
                    ) : (
                        <Icon className={`h-7 w-7 ${color}`} />
                    )}
                </div>
            )}
            {/* pr-10 garantiza zona libre para el ícono en columnas estrechas */}
            <CardHeader className="pb-1 pt-5 relative z-10 text-center pr-10">
                <CardTitle className={`text-sm font-medium leading-snug flex items-center justify-center gap-1 ${isDark ? 'text-white/90' : 'text-gray-500'}`}>
                    {title}{ayuda}
                </CardTitle>
            </CardHeader>
            <CardContent className="relative z-10 text-center pb-5 pr-10">
                {isLoading ? (
                    <div className={`mx-auto h-7 w-24 rounded-md animate-pulse ${isDark ? 'bg-white/25' : 'bg-gray-200/80'}`} />
                ) : (
                    <div className={`${valueFontClass} font-bold leading-tight tabular-nums ${valueColorClass}`}>{value}</div>
                )}
                <p className={`text-xs mt-1 font-bold ${isDark ? 'text-white/80' : 'text-gray-500'}`}>{description}</p>
                {!isLoading && progreso != null && Number.isFinite(progreso) && (
                    <div className={`mt-2 h-1.5 rounded-full bg-gray-200/80 overflow-hidden ${color || ''}`} role="img" aria-label={`${Math.round(progreso * 100)} %`}>
                        <div className="h-full rounded-full bg-current transition-[width] duration-700 ease-out" style={{ width: `${Math.max(0, Math.min(1, progreso)) * 100}%` }} />
                    </div>
                )}
                {!isLoading && chip && (
                    <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.clase}`}>
                        <chip.Icono className="h-3 w-3" aria-hidden="true" />{chip.texto}
                    </span>
                )}
                {!isLoading && chip && motivo && (estado === 'atencion' || estado === 'alerta') && (
                    <p className={`mt-1 text-[11px] leading-snug ${isDark ? 'text-white/80' : estado === 'alerta' ? 'text-red-700' : 'text-amber-800'}`}>{motivo}</p>
                )}
            </CardContent>
        </Card>
    );
};

/**
 * Qué quiere decir cada color de las tarjetas, en palabras del socio. Va una sola vez arriba de la página, para que
 * «Por vigilar» no tenga que adivinarse. Los tres chips son los mismos de la tarjeta (ícono + palabra, no sólo color).
 */
const LEYENDA = [
    { estado: 'ok', explicacion: 'la cifra está dentro de lo esperado.' },
    { estado: 'atencion', explicacion: 'todavía no es un problema, pero se acerca al límite. Conviene estar pendientes.' },
    { estado: 'alerta', explicacion: 'pasó el límite y hay que actuar.' },
];

export const LeyendaSemaforo = ({ className = '' }) => (
    <div className={`rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm ${className}`}>
        <p className="mb-2 text-xs font-bold text-gray-500">Cómo leer los colores de las tarjetas</p>
        <ul className="grid gap-2 sm:grid-cols-3">
            {LEYENDA.map(({ estado, explicacion }) => {
                const chip = ESTADO_TARJETA[estado];
                return (
                    <li key={estado} className="flex items-start gap-2 text-xs leading-snug text-gray-600">
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.clase}`}>
                            <chip.Icono className="h-3 w-3" aria-hidden="true" />{chip.texto}
                        </span>
                        <span>{explicacion}</span>
                    </li>
                );
            })}
        </ul>
        <p className="mt-2 text-[11px] text-gray-500">Cuando una tarjeta está en «Por vigilar» o en «Alerta», debajo dice por qué.</p>
    </div>
);

export default TarjetaInteligente;
