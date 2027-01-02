import React, { useMemo, useId, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Cell, LabelList } from 'recharts';
import { Maximize2, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { EtiquetaBarraPesos } from '../charts/ChartKit';
import { calcularVeredicto } from '../../utils/veredictoIndicador';

/**
 * Tarjeta de avance anual de un indicador del fondo.
 *
 * Reemplaza al comparativo anterior, que enfrentaba el acumulado del año en curso
 * contra el mismo tramo MEDIDO del año anterior. Ese tramo puede ser diminuto —en
 * 2025 los intereses hasta agosto fueron $104.460 frente a $1.206.913 del año
 * completo, porque el fondo colocó casi todo en el segundo semestre— y dividir
 * entre él producía cifras como "+1.472,6%": correctas pero ilegibles.
 *
 * Aquí la lectura se apoya en dos referencias que un socio entiende sin explicación:
 *   · cuánto llevamos frente a TODO lo del año pasado (avance);
 *   · si vamos por encima o por debajo del RITMO del año pasado (veredicto),
 *     comparando contra su resultado anual prorrateado al tiempo transcurrido.
 *
 * `tipo='saldo'` es para magnitudes que son una foto a una fecha (el patrimonio):
 * ahí sí corresponde comparar el saldo de hoy con el de cierre anterior, y no
 * aplica la noción de ritmo.
 */

// Color por ROL de la barra, no por antigüedad: la barra del año anterior
// lleva el dorado corporativo (la referencia con la que se compara todo),
// la del año en curso lleva el color de marca, y el estimado de cierre es
// ese mismo color de marca aclarado (misma serie, atenuada porque todavía
// no ocurrió — no un tercer color que haya que aprender).
//
// El dorado de marca (`brand.gold` #fbbf24) falla el piso de contraste del
// validador de paletas sobre fondo blanco; `AMBAR` es un paso más oscuro de
// la misma familia que sí lo pasa. Contra el rojo de mora, `AMBAR` casi se
// confunde (ΔE 11,8, por debajo del piso de 15) porque ámbar y rojo son
// vecinos en el círculo cromático — `AMBAR_MORA` sí se separa. Ambos
// verificados con scripts/validate_palette.js del skill de visualización.
const AMBAR = '#d97706';
const AMBAR_MORA = '#854d0e';
// La barra del año SIGUIENTE (lo ya registrado o agendado) va en gris pizarra en los dos tonos: no es ni la
// referencia (dorado) ni el año en curso (marca), es un tercer papel — «lo que ya está en el calendario» — y un
// color neutro dice justo eso: todavía no es un resultado.
const PIZARRA = '#64748b';
const TONOS = {
    verde: { anterior: AMBAR, actual: '#166534', siguiente: PIZARRA },
    rojo: { anterior: AMBAR_MORA, actual: '#b91c1c', siguiente: PIZARRA },
};

const fmtCOP = pesos;
// El eje usa el formato completo de la app («$1.206.913»), como pidió Vladi
// el 11 dic 2026, en vez de «$1,2M».
const fmtEje = pesos;
// Un crecimiento muy grande se lee mejor como múltiplo: "2,3×" comunica una
// magnitud; "+126,4%" a partir de cierto tamaño parece un error del sistema.
const fmtCambio = (pct) => {
    if (pct === null || !Number.isFinite(pct)) return '—';
    if (pct >= 200) return `${(1 + pct / 100).toFixed(1).replace('.', ',')}×`;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`;
};

const TooltipBarra = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-xl">
            <p className="text-xs font-black text-gray-800">{d.name}</p>
            <p className="text-sm font-black font-mono text-gray-900 mt-0.5">{fmtCOP(d.value)}</p>
            {d.nota && <p className="text-[11px] text-gray-500 font-semibold mt-1 max-w-[190px] leading-snug">{d.nota}</p>}
        </div>
    );
};

const YearProgressCard = ({
    title,
    subtitle,
    anioPrev,
    anioActual,
    totalPrev,          // resultado COMPLETO del año anterior
    actual,             // acumulado del año en curso (o saldo actual si tipo='saldo')
    fraccionAnio,       // fracción de calendario transcurrida (0–1)
    tipo = 'flujo',     // 'flujo' | 'saldo'
    tono = 'verde',     // 'verde' | 'rojo'
    masEsMejor = true,
    nota,
    onExpand,
    // Lo que YA existe de los años siguientes: `{ anio, valor, etiqueta, nota }` o una lista de ellos (hay cuotas
    // agendadas hasta 2028, así que puede haber más de un año por delante; una barra por año). Solo informativa:
    // no entra en el avance ni en el veredicto, que miran el año en curso contra el anterior. Sin ella (undefined),
    // la tarjeta es exactamente la de antes; un indicador sin valor para ese año —un saldo, el NU sin cierre— no la pasa.
    siguiente,
    // Modo compacto: solo el gráfico de barras, sin cifra grande ni veredicto ni
    // texto — para insertarse en un contenedor de altura fija ajena (el modal de
    // ChartExpandModal reserva 300px exactos para su children y superpone su
    // propio panel de análisis debajo; si aquí se renderiza la tarjeta completa,
    // el contenido se sale de esos 300px y queda debajo del panel).
    compact = false,
    // Resumen de «Resultados del año»: la tarjeta elegida se destaca y las demás se atenúan.
    destacada = false,
    atenuada = false,
}) => {
    // Interacción (pedido de Vladi, 13 dic 2026): pasar por una barra o por su fila de la lista resalta las dos;
    // en los indicadores de flujo, el veredicto se puede ver contra el ritmo o contra el año anterior completo.
    const [barraActiva, setBarraActiva] = useState(null);
    const [vista, setVista] = useState('ritmo');
    const colores = TONOS[tono] || TONOS.verde;
    const reactId = useId();
    const siguientes = useMemo(
        () => (Array.isArray(siguiente) ? siguiente : (siguiente ? [siguiente] : [])).filter(Boolean),
        [siguiente],
    );

    const m = useMemo(() => {
        const { prev, act, esperadoAhora, cambio, bueno, prematuro } = calcularVeredicto({ totalPrev, actual, fraccionAnio, tipo, masEsMejor });

        // Avance sobre el año anterior completo. Es un porcentaje de PROGRESO
        // ("llevamos el 136% de lo del año pasado"), nunca una caída: que falten
        // meses no significa que el fondo vaya mal.
        const avancePct = prev > 0 ? (act / prev) * 100 : null;

        // `eje` es la etiqueta corta del eje X: debe distinguir las barras del mismo
        // año (lo que llevamos vs el estimado), que si no quedarían rotuladas igual.
        const barras = [
            { name: `${anioPrev} (año completo)`, eje: `${anioPrev}`, value: prev, rol: 'anterior', nota: 'Resultado final del año anterior' },
            {
                name: `${anioActual} (hasta hoy)`, eje: `${anioActual} hoy`, value: act, rol: 'actual',
                nota: tipo === 'saldo' ? 'Saldo a la fecha' : `Acumulado con el ${Math.round((fraccionAnio || 0) * 100)}% del año transcurrido`,
            },
            ...siguientes.map((sg) => ({
                name: `${sg.anio} (${sg.etiqueta || 'ya registrado'})`, eje: `${sg.anio}`,
                value: Number(sg.valor) || 0, rol: 'siguiente',
                nota: sg.nota || 'Lo que ya está registrado o agendado para ese año; todavía no es un resultado',
            })),
        ];

        return { prev, act, avancePct, esperadoAhora, cambio, bueno, prematuro, barras };
    }, [totalPrev, actual, fraccionAnio, tipo, masEsMejor, anioPrev, anioActual, siguientes]);

    // «vs año completo» compara lo que llevamos con los 12 meses del año anterior. Mientras el año esté en curso
    // casi siempre queda por debajo, y eso es aritmética de calendario, no un mal resultado: por eso esa vista no
    // se pinta en rojo, va en azul neutro.
    // En el primer mes no hay nada que comparar: se dice, sin porcentaje ni color.
    const puedeCambiarVista = tipo === 'flujo' && m.prev > 0 && !m.prematuro;
    const enCompleto = puedeCambiarVista && vista === 'completo';
    const cambioVista = enCompleto ? m.avancePct - 100 : m.cambio;
    const VERDE = { texto: 'text-emerald-700', fondo: 'bg-emerald-50', borde: 'border-emerald-100' };
    const ROJO = { texto: 'text-red-700', fondo: 'bg-red-50', borde: 'border-red-100' };
    const AZUL = { texto: 'text-blue-800', fondo: 'bg-blue-50', borde: 'border-blue-100' };
    const Icono = cambioVista === null ? Minus
        : enCompleto ? (cambioVista >= 0 ? TrendingUp : TrendingDown)
            : (m.bueno ? TrendingUp : TrendingDown);
    const colorVeredicto = cambioVista === null
        ? { texto: 'text-gray-600', fondo: 'bg-gray-50', borde: 'border-gray-200' }
        : enCompleto
            // Superar el año completo es un logro, salvo en la mora, donde es una alerta.
            ? (cambioVista >= 0 ? (masEsMejor ? VERDE : ROJO) : AZUL)
            : (m.bueno ? VERDE : ROJO);
    const opacidadBarra = (i) => (barraActiva === null || barraActiva === i ? 1 : 0.35);

    // Frase en lenguaje llano: es lo que realmente lee un socio.
    const frase = (() => {
        if (m.prev <= 0) return 'Es el primer año con datos de este indicador, así que todavía no hay con qué compararlo.';
        if (tipo === 'saldo') {
            const dif = m.act - m.prev;
            return dif >= 0
                ? `El saldo de hoy es ${fmtCOP(dif)} mayor que al cierre de ${anioPrev}.`
                : `El saldo de hoy es ${fmtCOP(Math.abs(dif))} menor que al cierre de ${anioPrev}.`;
        }
        if (m.avancePct >= 100) {
            return `Ya superamos todo lo de ${anioPrev} (${fmtCOP(m.prev)}) y aún falta parte del año.`;
        }
        return `Llevamos el ${m.avancePct.toFixed(0)}% de lo que se logró en todo ${anioPrev}, con el ${Math.round((fraccionAnio || 0) * 100)}% del año transcurrido.`;
    })();

    // Línea de evolución sobre las barras — mismo lenguaje visual que "Ahorro de
    // los Socios por Año" (utils/ComposedChart con Line + sombra), para que el
    // panel se lea como un sistema y no como componentes sueltos. El punto de
    // cada barra toma el color de su propio rol (anterior/actual/proyección),
    // así la línea no introduce un cuarto color que aprender.
    const filtroId = `ypc-sombra-${reactId.replace(/:/g, '')}`;
    const chart = (
        <ResponsiveContainer width="100%" height="100%">
            {/* `top: 24` deja aire para la etiqueta de valor sobre la barra más
                alta, que si no queda recortada por el borde del lienzo. */}
            <ComposedChart data={m.barras} margin={{ top: 34, right: 8, left: 0, bottom: 0 }}>
                <defs>
                    <filter id={filtroId}>
                        <feDropShadow dx="0" dy="1" stdDeviation="2" floodColor={colores.actual} floodOpacity="0.3" />
                    </filter>
                </defs>
                {/* Rejilla sólida y tenue: una línea punteada se lee como "proyección" */}
                <CartesianGrid stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="eje" tick={{ fontSize: 10, fontWeight: 700, fill: '#6b7280' }}
                    axisLine={{ stroke: '#e5e7eb' }} tickLine={false} interval={0} />
                <YAxis tickFormatter={fmtEje} tick={{ fontSize: 10, fontWeight: 700, fill: '#9ca3af' }}
                    axisLine={false} tickLine={false} width={80} domain={[0, 'auto']} />
                <Tooltip content={<TooltipBarra />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44}
                    onMouseEnter={(_, i) => setBarraActiva(i)} onMouseLeave={() => setBarraActiva(null)}>
                    {m.barras.map((b, i) => <Cell key={i} fill={colores[b.rol]} fillOpacity={opacidadBarra(i)} style={{ transition: 'fill-opacity 150ms' }} />)}
                    {/* Etiqueta directa en la cima: son dos o tres barras, así que
                        rotularlas todas sigue siendo legible (con una serie larga
                        habría que ser selectivo). Va en gris de texto, no en el
                        color de la serie: el color lo lleva la barra, no el número.
                        El desplazamiento salva el punto de la línea, que cae
                        exactamente sobre la cima. */}
                    <LabelList dataKey="value" content={<EtiquetaBarraPesos tamano={11} peso={800} color="#374151" separacion={14} cuantos={m.barras.length} />} />
                </Bar>
                {m.barras.length > 1 && (
                    <Line dataKey="value" type="monotone" stroke={colores.actual} strokeWidth={2}
                        dot={({ cx, cy, payload, index }) => (
                            <circle key={`dot-${index}`} cx={cx} cy={cy} r={4.5}
                                fill={colores[payload.rol]} strokeWidth={2} stroke="#fff" />
                        )}
                        activeDot={{ r: 6, strokeWidth: 0 }} legendType="none"
                        filter={`url(#${filtroId})`} />
                )}
            </ComposedChart>
        </ResponsiveContainer>
    );

    if (compact) return chart;

    return (
        <div className={`bg-white rounded-2xl border shadow-sm p-5 flex flex-col gap-4 transition-[opacity,border-color,box-shadow] duration-300 ${destacada ? 'border-brand-primary ring-2 ring-brand-primary/30' : 'border-gray-200'} ${atenuada ? 'opacity-50 hover:opacity-100' : ''}`}>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h4 className="text-sm font-black text-gray-900 uppercase tracking-wide leading-tight">{title}</h4>
                    {subtitle && <p className="text-[11px] text-gray-500 font-semibold mt-0.5">{subtitle}</p>}
                </div>
                {onExpand && (
                    <button onClick={onExpand} aria-label={`Ampliar ${title}`}
                        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-brand-primary transition-colors shrink-0">
                        <Maximize2 className="h-4 w-4" />
                    </button>
                )}
            </div>

            {/* Cifra principal — es la respuesta a "¿cuánto llevamos?" */}
            <div>
                <p className="text-[11px] font-black text-gray-500 uppercase tracking-wider">
                    {tipo === 'saldo' ? 'Saldo actual' : `Acumulado ${anioActual}`}
                </p>
                <p className="text-3xl font-black text-gray-900 leading-none mt-1">{fmtCOP(m.act)}</p>
            </div>

            {/* Veredicto: por encima o por debajo del ritmo del año anterior */}
            <div className={`rounded-xl border px-3 py-2.5 flex items-center gap-3 ${colorVeredicto.fondo} ${colorVeredicto.borde}`}>
                <Icono className={`h-5 w-5 shrink-0 ${colorVeredicto.texto}`} />
                <div className="min-w-0">
                    <p className={`text-base font-black leading-none ${colorVeredicto.texto}`}>
                        {m.prematuro ? `${anioActual} apenas empieza` : fmtCambio(cambioVista)}
                        {!m.prematuro && <span className="text-[11px] font-bold ml-1.5 opacity-80">
                            {tipo === 'saldo' ? `vs cierre ${anioPrev}` : enCompleto ? `vs ${anioPrev} completo` : `vs ritmo ${anioPrev}`}
                        </span>}
                    </p>
                    {/* Segunda línea con la referencia contra la que se compara. Un
                        saldo no tiene "ritmo" prorrateado, así que su referencia es
                        directamente el cierre anterior — antes se quedaba sin esta
                        línea y el recuadro medía la mitad que el de las otras cinco
                        tarjetas. */}
                    {tipo === 'saldo' ? (
                        m.prev > 0 && (
                            <p className="text-[11px] text-gray-600 font-semibold mt-1 leading-snug">
                                Al cierre de {anioPrev} el fondo valía {fmtCOP(m.prev)}
                            </p>
                        )
                    ) : enCompleto ? (
                        <p className="text-[11px] text-gray-600 font-semibold mt-1 leading-snug">
                            En todo {anioPrev} se logró {fmtCOP(m.prev)}; el año en curso aún no termina
                        </p>
                    ) : m.prematuro ? (
                        <p className="text-[11px] text-gray-600 font-semibold mt-1 leading-snug">
                            {m.prev > 0 ? `En todo ${anioPrev} se logró ${fmtCOP(m.prev)}. La comparación empieza cuando corra un mes` : `Sin datos de ${anioPrev} para comparar`}
                        </p>
                    ) : m.esperadoAhora !== null && (
                        <p className="text-[11px] text-gray-600 font-semibold mt-1 leading-snug">
                            A esta altura de {anioPrev} se llevaba {fmtCOP(m.esperadoAhora)}
                        </p>
                    )}
                </div>
            </div>
            {puedeCambiarVista && (
                <div role="radiogroup" aria-label={`Comparar ${title}`} className="-mt-2 flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px] font-bold">
                    {[['ritmo', `vs ritmo ${anioPrev}`], ['completo', `vs ${anioPrev} completo`]].map(([clave, rotulo]) => (
                        <button key={clave} type="button" role="radio" aria-checked={vista === clave} onClick={() => setVista(clave)}
                            className={`flex-1 rounded-md px-2 py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 ${vista === clave ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
                            {rotulo}
                        </button>
                    ))}
                </div>
            )}

            {/* Avance sobre el año anterior — barra de progreso, no un porcentaje de caída.
                Se pinta también para los saldos: antes era exclusiva de 'flujo', y sin
                ella la tarjeta de Patrimonio quedaba más baja que las otras cinco y
                rompía la rejilla. El número es el mismo `avancePct` (act/prev), que para
                un saldo se lee "el saldo de hoy es el X% del cierre anterior" — de ahí
                que cambie el rótulo y no el cálculo. */}
            {m.avancePct !== null && (
                <div>
                    <div className="flex items-baseline justify-between mb-1.5">
                        <span className="text-[11px] font-black text-gray-500 uppercase tracking-wider">
                            {tipo === 'saldo' ? `Respecto al cierre ${anioPrev}` : `Avance sobre ${anioPrev}`}
                        </span>
                        <span className="text-sm font-black text-gray-800">{m.avancePct.toFixed(0)}%</span>
                    </div>
                    <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-[width] duration-700"
                            style={{ width: `${Math.min(m.avancePct, 100)}%`, backgroundColor: colores.actual }} />
                    </div>
                </div>
            )}

            {/* Gráfico: barras comparables, con el eje rotulado y sin adornos */}
            <div className="h-[172px] -mx-1">
                {chart}
            </div>

            {/* Vista de texto: los mismos valores sin depender del color ni del hover */}
            <dl className="text-[11px] border-t border-gray-100 pt-3 space-y-1">
                {m.barras.map((b, i) => (
                    <div key={i} onMouseEnter={() => setBarraActiva(i)} onMouseLeave={() => setBarraActiva(null)}
                        className={`flex items-center justify-between gap-3 rounded px-1 -mx-1 transition-colors ${barraActiva === i ? 'bg-gray-100' : ''}`}>
                        <dt className="flex items-center gap-1.5 text-gray-600 font-semibold">
                            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: colores[b.rol] }} />
                            {b.name}
                        </dt>
                        <dd className="font-black text-gray-800 tabular-nums">{fmtCOP(b.value)}</dd>
                    </div>
                ))}
            </dl>

            <p className="text-[11px] text-gray-600 font-semibold leading-snug">{frase}</p>
            {siguientes.map((sg) => (
                <p key={sg.anio} className="text-[11px] text-slate-600 font-semibold leading-snug">
                    Para {sg.anio} ya hay {fmtCOP(sg.valor)} {sg.etiqueta || 'registrado'}
                    {sg.nota ? ` — ${sg.nota}` : '.'}
                </p>
            ))}
            {nota && <p className="text-[11px] text-gray-500 font-medium leading-snug">{nota}</p>}
        </div>
    );
};

export default YearProgressCard;
