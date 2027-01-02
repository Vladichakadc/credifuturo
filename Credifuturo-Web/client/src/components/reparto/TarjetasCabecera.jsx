import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Coins, HandCoins, TrendingUp, Users } from 'lucide-react';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { pctCo } from '../../utils/repartoIndicadores';
import { destinoGanancia, frenteAlFondo, porMillon, porSituacion, porTiempo } from '../../utils/repartoTarjetas';

// Las tarjetas de la cabecera del Reparto de Utilidades, interactivas (pedido de Vladi, 15 dic 2026).
//
// · Cada tarjeta es un botón: al tocarla se abre debajo su desglose, y al tocarla otra vez se cierra.
// · Las cifras cuentan hasta su valor cuando cambian (un filtro, el año, una retención que se simula), para que se
//   note qué se movió. Quien tiene activado «reducir movimiento» en su equipo las ve cambiar sin animación.
// · Los renglones del desglose que corresponden a un filtro («Llegó tarde», «Con descuento») son botones: aplican ese
//   filtro a toda la pantalla. Así se pasa de «hay 3 socios en cero» a ver quiénes son con un toque.
//
// Las cifras grandes son las de siempre (indicadoresCabecera). Los desgloses salen de utils/repartoTarjetas.js.

const reducirMovimiento = () =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Cuenta desde el valor anterior hasta el nuevo en ~0,6 s. */
function useContador(valor) {
    const [mostrado, setMostrado] = useState(valor);
    const desde = useRef(valor);
    useEffect(() => {
        const objetivo = Number(valor);
        if (!Number.isFinite(objetivo) || reducirMovimiento()) { desde.current = valor; setMostrado(valor); return undefined; }
        const inicio = Number(desde.current) || 0;
        if (inicio === objetivo) { setMostrado(objetivo); return undefined; }
        let raf;
        const t0 = performance.now();
        const paso = (t) => {
            const k = Math.min(1, (t - t0) / 600);
            const suave = 1 - (1 - k) ** 3;
            setMostrado(inicio + (objetivo - inicio) * suave);
            if (k < 1) raf = requestAnimationFrame(paso);
            else desde.current = objetivo;
        };
        raf = requestAnimationFrame(paso);
        return () => { cancelAnimationFrame(raf); desde.current = objetivo; };
    }, [valor]);
    return mostrado;
}

const Cifra = ({ valor, formato }) => {
    const v = useContador(valor);
    return <>{valor == null ? formato(null) : formato(v)}</>;
};

const COLOR_TRAMO = {
    repartido: 'bg-brand-light',
    retencion: 'bg-brand-gold',
    aportes: 'bg-sky-300',
    propios: 'bg-white/50',
};

/** Un renglón del desglose; si aplica un filtro, es un botón. */
function Renglon({ etiqueta, valor, detalle, barra, marcado, onClick, deshabilitado }) {
    const contenido = (
        <>
            <span className="flex min-w-0 items-center gap-2">
                {marcado && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-brand-gold" aria-hidden="true" />}
                <span className="truncate">{etiqueta}</span>
            </span>
            <span className="text-right tabular-nums">
                <span className="font-black">{valor}</span>
                {detalle && <span className="block text-[10px] text-white/60">{detalle}</span>}
            </span>
            {barra != null && (
                <span className="col-span-2 mt-1 block h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                    <span className="block h-full rounded-full bg-brand-light transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, barra * 100))}%` }} />
                </span>
            )}
        </>
    );
    const clase = 'grid w-full grid-cols-[1fr_auto] items-center gap-x-3 rounded-lg px-2.5 py-1.5 text-left text-xs';
    if (!onClick) return <div className={clase}>{contenido}</div>;
    return (
        <button type="button" onClick={onClick} disabled={deshabilitado} aria-pressed={!!marcado}
            title={deshabilitado ? 'Ningún socio en este grupo' : marcado ? 'Quitar este filtro' : 'Ver solo estos socios'}
            className={`${clase} transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${marcado ? 'bg-white/10' : ''}`}>
            {contenido}
        </button>
    );
}

export default function TarjetasCabecera({ cab, cabFondo, reparto, filas, periodo, hayFiltro, filtros, onFiltro }) {
    const [abierta, setAbierta] = useState(null);

    const destino = useMemo(() => destinoGanancia(filas, reparto, { hayFiltro }), [filas, reparto, hayFiltro]);
    const tiempos = useMemo(() => porTiempo(filas), [filas]);
    const situaciones = useMemo(() => porSituacion(filas), [filas]);
    const frente = useMemo(() => frenteAlFondo(filas, cabFondo.rentabilidadSocios), [filas, cabFondo.rentabilidadSocios]);
    const millon = porMillon(cab.rentabilidadSocios);
    const parteQueLlega = cab.ganancia > 0 ? cab.repartido / cab.ganancia : null;

    const marcado = (clave, valor) => (filtros?.[clave] || []).includes(valor);

    const tarjetas = [
        {
            id: 'ganancia', icono: Coins,
            etiqueta: hayFiltro ? 'Su parte de la ganancia' : 'Ganancia del fondo',
            valor: cab.ganancia, formato: fmtCorto,
            ayuda: 'Intereses cobrados + rendimiento de la cuenta NU + recargos por mora, tal como los muestra el Panel de Administración.',
            pies: [
                // La ganancia del panel es siempre la del año en curso; decir «en 2025» sobre ella sería repartir un
                // año con la ganancia de otro sin avisarlo.
                periodo.esAnioActual === false
                    ? { texto: `⚠ es la del año en curso, no la de ${periodo.anio}`, aviso: true }
                    : { texto: `${fmt(cab.ganancia)} ${periodo.cerrado ? `en ${periodo.anio}` : `en ${periodo.anio} hasta hoy`}` },
                hayFiltro ? { texto: `de ${fmt(cabFondo.ganancia)} de todo el fondo` } : null,
            ],
        },
        {
            id: 'llega', icono: HandCoins,
            etiqueta: hayFiltro ? 'Les llega' : 'Llega a los socios',
            valor: cab.repartido, formato: fmtCorto,
            ayuda: 'Lo que de verdad reciben los socios: la ganancia menos la reserva del fondo y los descuentos.',
            pies: [
                { texto: parteQueLlega == null ? 'todavía no hay ganancia' : `${pctCo(parteQueLlega, 1)} de la ganancia` },
                cab.retenido > 0 ? { texto: `se quedan ${fmt(cab.retenido)} en el fondo` } : null,
            ],
        },
        {
            id: 'rinde', icono: TrendingUp,
            etiqueta: hayFiltro ? 'Les rindió' : 'Rindió el fondo',
            valor: cab.rentabilidad, formato: (x) => pctCo(x),
            ayuda: 'Ganancia del fondo dividida entre el capital ponderado: lo que rindió cada peso por los días que estuvo trabajando.',
            pies: [
                { texto: cab.rentabilidad == null ? 'todavía no hay capital que haya trabajado' : hayFiltro ? 'sobre su capital que trabajó' : 'sobre el capital que trabajó' },
                cab.retenido > 0 && cab.rentabilidadSocios != null ? { texto: `a los socios les llega ${pctCo(cab.rentabilidadSocios)}` } : null,
            ],
        },
        {
            id: 'socios', icono: Users,
            etiqueta: hayFiltro ? 'Socios filtrados que reciben' : 'Se reparte entre',
            valor: cab.receptores, formato: (x) => { const r = Math.round(x); return `${r} ${r === 1 ? 'socio' : 'socios'}`; },
            ayuda: 'Socios que reciben algo en este reparto. El promedio es lo repartido entre ellos, la misma línea de promedio del gráfico.',
            pies: [
                { texto: `promedio ${fmt(cab.promedio)} por socio` },
                cab.sinParte > 0 ? { texto: `${cab.sinParte} más ${cab.sinParte === 1 ? 'queda' : 'quedan'} en cero por descuento`, aviso: true } : null,
            ],
        },
    ];

    const detalle = {
        ganancia: (
            <div className="space-y-3">
                <p className="text-[11px] text-white/70">A dónde va {hayFiltro ? 'su parte de la ganancia' : 'la ganancia del fondo'}.</p>
                <div className="flex h-3 overflow-hidden rounded-full bg-white/10" role="img"
                    aria-label={destino.tramos.map((t) => `${t.etiqueta} ${pctCo(t.parte, 1)}`).join(', ')}>
                    {destino.tramos.map((t) => (
                        <span key={t.clave} className={`${COLOR_TRAMO[t.clave]} h-full transition-[width] duration-500`} style={{ width: `${t.parte * 100}%` }} />
                    ))}
                </div>
                <div className="grid gap-0.5 sm:grid-cols-2">
                    {destino.tramos.map((t) => (
                        <Renglon key={t.clave}
                            etiqueta={<span className="inline-flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${COLOR_TRAMO[t.clave]}`} />{t.etiqueta}</span>}
                            valor={fmt(t.monto)} detalle={pctCo(t.parte, 1)} />
                    ))}
                </div>
                {!hayFiltro && reparto?.cuadra && (
                    <p className="flex items-center gap-1.5 text-[11px] text-white/70">
                        <CheckCircle2 className="h-3.5 w-3.5 text-brand-light" aria-hidden="true" />
                        Cuadra: lo que llega más lo que se queda es exactamente la ganancia.
                    </p>
                )}
            </div>
        ),
        llega: (
            <div className="space-y-2">
                <p className="text-[11px] text-white/70">
                    Lo que recibe cada grupo según cuánto del año trabajó su ahorro. «Rinde» es lo que le llegó por cada
                    peso ahorrado: por eso dos socios con el mismo saldo no reciben lo mismo. Toque un grupo para verlo en
                    la tabla.
                </p>
                <div className="grid gap-0.5 sm:grid-cols-2">
                    {tiempos.map((t) => (
                        <Renglon key={t.value} etiqueta={`${t.etiqueta} · ${t.socios}`}
                            valor={fmt(t.recibe)} detalle={t.rinde == null ? 'sin capital' : `rinde ${pctCo(t.rinde)}`}
                            barra={t.parte} marcado={marcado('tiempos', t.value)} deshabilitado={t.socios === 0}
                            onClick={() => onFiltro('tiempos', t.value)} />
                    ))}
                </div>
            </div>
        ),
        rinde: (
            <div className="space-y-2">
                {millon != null ? (
                    <p className="text-sm">
                        Por cada <strong>$1.000.000</strong> que un socio tuvo trabajando todo el año, le llegan
                        <strong className="text-brand-gold"> {fmt(millon)}</strong>.
                    </p>
                ) : <p className="text-sm">Todavía no hay capital que haya trabajado.</p>}
                <div className="grid gap-0.5 sm:grid-cols-3">
                    <Renglon etiqueta="Rinden más que el fondo" valor={frente.arriba} detalle="por el premio de permanencia" />
                    <Renglon etiqueta="Rinden lo mismo" valor={frente.igual} detalle="el reparto proporcional" />
                    <Renglon etiqueta="Rinden menos" valor={frente.abajo} detalle="por un aporte o un descuento" />
                </div>
                <p className="text-[11px] text-white/60">
                    Cada socio medido sobre el capital que de verdad trabajó. La mediana y el rango están en «Lectura del
                    reparto».
                </p>
            </div>
        ),
        socios: (
            <div className="space-y-2">
                <p className="text-[11px] text-white/70">Cómo queda cada socio. Un socio puede estar en más de un grupo. Toque uno para verlo en la tabla.</p>
                <div className="grid gap-0.5 sm:grid-cols-2 lg:grid-cols-3">
                    {situaciones.map((s) => (
                        <Renglon key={s.value} etiqueta={s.etiqueta} valor={s.socios}
                            marcado={marcado('situaciones', s.value)} deshabilitado={s.socios === 0}
                            onClick={() => onFiltro('situaciones', s.value)} />
                    ))}
                </div>
            </div>
        ),
    };

    const idDetalle = (id) => `reparto-detalle-${id}`;

    return (
        <div className="mt-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {tarjetas.map((k) => {
                    const abiertaEsta = abierta === k.id;
                    return (
                        <button key={k.id} type="button" title={k.ayuda}
                            aria-expanded={abiertaEsta} aria-controls={idDetalle(k.id)}
                            onClick={() => setAbierta(abiertaEsta ? null : k.id)}
                            className={`group rounded-xl border px-3 py-2.5 text-left transition-[transform,box-shadow,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:bg-white/15 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${abiertaEsta
                                ? 'border-brand-gold bg-white/15 shadow-lg'
                                : 'border-white/10 bg-white/10'}`}>
                            <span className="flex items-center justify-between gap-1.5 text-white/70">
                                <span className="flex items-center gap-1.5">
                                    <k.icono className={`h-3.5 w-3.5 ${abiertaEsta ? 'text-brand-gold' : ''}`} aria-hidden="true" />
                                    <span className="text-[10px] font-black uppercase tracking-wider">{k.etiqueta}</span>
                                </span>
                                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${abiertaEsta ? 'rotate-180 text-brand-gold' : 'opacity-60 group-hover:opacity-100'}`} aria-hidden="true" />
                            </span>
                            <span className="mt-0.5 block text-xl font-black leading-tight tabular-nums">
                                <Cifra valor={k.valor} formato={k.formato} />
                            </span>
                            {k.pies.filter(Boolean).map((p) => (
                                <span key={p.texto} className={`block text-[10px] leading-snug tabular-nums ${p.aviso ? 'font-bold text-brand-gold' : 'text-white/70'}`}>{p.texto}</span>
                            ))}
                        </button>
                    );
                })}
            </div>
            {tarjetas.map((k) => (
                <div key={k.id} id={idDetalle(k.id)} hidden={abierta !== k.id}
                    className="mt-3 rounded-xl border border-white/15 bg-black/15 p-3">
                    {abierta === k.id && detalle[k.id]}
                </div>
            ))}
        </div>
    );
}
