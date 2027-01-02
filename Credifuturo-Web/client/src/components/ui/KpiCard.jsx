import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from './Card';
import { cn } from '../../utils/cn';

/**
 * Tarjeta de indicador (KPI) — la única del sistema.
 *
 * Había dos copias de `StatCard`, una en Pagos y otra en Préstamos, con el mismo
 * aspecto y ninguna capacidad: una tarjeta que dice "$746.113 en mora" y no deja
 * hacer nada con esa cifra obliga a ir a buscar los filtros a mano. Esta es un
 * superconjunto exacto de las dos (mismas props), de modo que sustituirlas no
 * obliga a tocar ningún uso, y suma lo que faltaba:
 *
 *   · `onClick` + `active`: la tarjeta es un botón de verdad (teclado, aria-pressed)
 *     y, cuando el filtro que representa está aplicado, lo dice con un anillo y
 *     una marca — color y texto, nunca el color solo.
 *   · `progress`: una barra de 0 a 1 para la parte de un todo que la cifra es.
 *   · `numero` + `formato`: la cifra cuenta hasta su valor nuevo en vez de
 *     saltar, para que se vea qué cambió al tocar un filtro. Respeta
 *     prefers-reduced-motion.
 */
function useCuentaHasta(objetivo, ms = 450) {
    const [valor, setValor] = useState(objetivo);
    const previo = useRef(objetivo);

    useEffect(() => {
        const desde = previo.current;
        previo.current = objetivo;
        const sinAnimar = typeof window === 'undefined'
            || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            || !Number.isFinite(desde) || !Number.isFinite(objetivo) || desde === objetivo;
        if (sinAnimar) { setValor(objetivo); return undefined; }

        let raf; let t0;
        const paso = (t) => {
            if (t0 === undefined) t0 = t;
            const k = Math.min(1, (t - t0) / ms);
            setValor(desde + (objetivo - desde) * (1 - Math.pow(1 - k, 3)));
            if (k < 1) raf = requestAnimationFrame(paso);
        };
        raf = requestAnimationFrame(paso);
        return () => cancelAnimationFrame(raf);
    }, [objetivo, ms]);

    return valor;
}

const KpiCard = ({
    title, value, description, icon: Icon, color, customBg, isDark = false, textColor,
    onClick, active = false, progress = null, progressColor = 'bg-brand-primary',
    numero, formato, accion, className,
}) => {
    const animado = useCuentaHasta(Number.isFinite(numero) ? numero : NaN);
    const mostrado = Number.isFinite(numero) && formato ? formato(animado) : value;
    const clicable = typeof onClick === 'function';

    const alTeclear = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); }
    };

    return (
        <Card
            className={cn(
                'relative overflow-hidden transition-[transform,box-shadow] duration-200',
                clicable && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40',
                active && 'ring-2 ring-brand-primary shadow-md',
                className
            )}
            style={customBg ? { background: customBg, border: 'none' } : {}}
            onClick={clicable ? onClick : undefined}
            {...(clicable ? {
                role: 'button', tabIndex: 0, 'aria-pressed': active, onKeyDown: alTeclear,
                'aria-label': accion ? `${title}: ${accion}` : undefined,
            } : {})}
        >
            <CardHeader className="relative z-10 flex flex-row items-center justify-between space-y-0 p-3 pb-1 sm:p-6 sm:pb-2">
                <CardTitle className={cn('text-xs font-medium sm:text-sm', isDark ? 'text-white/90' : 'text-gray-500')}>{title}</CardTitle>
                {Icon && <Icon className={cn('h-4 w-4', color)} />}
            </CardHeader>
            <CardContent className="relative z-10 p-3 pt-0 sm:p-6 sm:pt-0">
                <div className={cn('text-lg font-bold tabular-nums sm:text-2xl', textColor || (isDark ? 'text-white' : 'text-gray-900'))}>
                    {mostrado}
                </div>
                <p className={cn('mt-0.5 line-clamp-2 text-[11px] sm:mt-1 sm:text-xs', isDark ? 'text-white/80' : 'text-gray-500')}>{description}</p>

                {Number.isFinite(progress) && (
                    <div
                        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-100"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(Math.max(0, Math.min(1, progress)) * 100)}
                    >
                        <div
                            className={cn('h-full rounded-full transition-[width] duration-500', progressColor)}
                            style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%` }}
                        />
                    </div>
                )}

                {clicable && (
                    // La invitación a tocar sobra en un teléfono (una tarjeta con relieve ya se
                    // toca); el estado «activo» sí se dice siempre.
                    <p className={cn(
                        'mt-2 items-center gap-1 text-[11px] font-semibold',
                        active ? 'flex text-brand-primary' : 'hidden text-gray-400 sm:flex'
                    )}>
                        {active ? <><Check className="h-3 w-3" /> Filtro activo — toca para quitarlo</> : (accion || 'Toca para filtrar')}
                    </p>
                )}
            </CardContent>
        </Card>
    );
};

export default KpiCard;
