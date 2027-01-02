import { CheckCircle, AlertTriangle, ChevronRight, Clock, User } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';

// ─── Tarjeta inteligente ──────────────────────────────────────────────────────
// Sacada de pages/admin/DashboardHome.jsx (13 dic 2026, pedido de Vladi: «incluye las tarjetas inteligentes en
// Nuestro Fondo») para que el Panel Principal del administrador y la página «Nuestro Fondo» de los socios pinten la
// misma tarjeta: valor, explicación, barra de avance y un semáforo con ícono y palabra, nunca sólo el color.
//
// `estado`: 'ok' | 'atencion' | 'alerta' | 'plazo-abierto'; cualquier otro valor ('sin-dato') no pinta semáforo.
// 'atencion' (el amarillo) tampoco pinta chip: «En observación» y luego «Por vigilar» no se entendían, y Vladi pidió
// ocultarlo (13 dic 2026). El cálculo del estado no cambia; la tarjeta solo dice «Sano» o «Alerta».
// `unidades`: {hechas, total}, una figura por socio (como la fila «de cada 10» de ChikidsTV, pero exacta); hasta 40.
// `progreso`: 0 a 1, la parte de un todo que la cifra es. `onClick` sólo cuando hay algo que abrir: un clic que no
// abre nada se percibe como página rota.
const ESTADO_TARJETA = {
    ok: { texto: 'Sano', Icono: CheckCircle, clase: 'bg-emerald-100 text-emerald-700' },
    alerta: { texto: 'Alerta', Icono: AlertTriangle, clase: 'bg-red-100 text-red-700' },
    'plazo-abierto': { texto: 'Plazo abierto', Icono: Clock, clase: 'bg-gray-100 text-gray-600' },
};

const TarjetaInteligente = ({
    title, value, description, icon: Icon, color, onClick, customBg, isDark = false, textColor, estado,
    progreso = null, unidades = null, ayuda = null, conPlazoAbierto = false,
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
            className={`transition-[transform,box-shadow,border-color] duration-200 overflow-hidden relative hover:-translate-y-0.5 hover:shadow-md ${conClic ? 'cursor-pointer hover:border-brand-primary/20 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary' : ''}`}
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
                {!isLoading && unidades?.total > 0 && unidades.total <= 40 && (
                    <div className="mt-2 flex flex-wrap justify-center gap-0.5" role="img" aria-label={`${unidades.hechas} de ${unidades.total}`}>
                        {Array.from({ length: unidades.total }, (_, i) => (
                            <User key={i} aria-hidden="true" className={`h-3.5 w-3.5 ${i < unidades.hechas ? color || '' : 'text-gray-300'}`} fill={i < unidades.hechas ? 'currentColor' : 'none'} />
                        ))}
                    </div>
                )}
                {!isLoading && chip && (
                    <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.clase}`}>
                        <chip.Icono className="h-3 w-3" aria-hidden="true" />{chip.texto}
                    </span>
                )}
                {/* Que se puede abrir se dice, no se adivina: en el celular no hay cursor que lo muestre. */}
                {!isLoading && conClic && (
                    <p data-html2canvas-ignore="true" className={`mt-2 inline-flex w-full items-center justify-center gap-0.5 text-xs font-semibold ${isDark ? 'text-white' : 'text-brand-primary'}`}>
                        Ver detalle<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </p>
                )}
            </CardContent>
        </Card>
    );
};

export default TarjetaInteligente;
