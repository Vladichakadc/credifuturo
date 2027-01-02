import { textoReserva } from '../../utils/reparto';
import { useEffect, useState } from 'react';
import { CalendarDays, Coins, Info, RefreshCw, Users } from 'lucide-react';
import BarraFiltros, { contarFiltros, FiltroSelect } from '../../components/ui/BarraFiltros';
import MiReparto from '../../components/reparto/MiReparto';
import ComoSeCalcula from '../../components/reparto/ComoSeCalcula';
import { useMiReparto } from '../../utils/useMiReparto';
import { pesos } from '../../utils/pesos';

// ─── Reparto de Utilidades: la pantalla del socio ──────────────────────────────
// Pedido de Vladi (13 dic 2026): «Vamos a pasar a producción el Reparto de Utilidades y va dejar de ser Beta. Solo se
// mostrará los datos de rentabilidad del socio, no de todos; esto es solo para la junta.»
//
// Así que el socio que no es de la Junta ve aquí SOLO lo suyo (components/reparto/MiReparto.jsx) y tres cifras del
// fondo en conjunto, que no dejan reconstruir la parte de nadie. La tabla y la gráfica con todos los socios siguen en
// la pantalla de la Junta (pages/shared/RepartoUtilidadesPage.jsx), y el servidor ya no le entrega a nadie más el
// reparto de todos (GET /admin/savings/ranking pasó a ser de la Junta).

const MESES_LARGO = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const enLetras = (iso) => {
    if (!iso) return '';
    const [a, m, d] = String(iso).split('-');
    return `${Number(d)} de ${MESES_LARGO[Number(m)] || ''} de ${a}`;
};

export default function MiRepartoPage() {
    const [anio, setAnio] = useState(null);
    const [anioPorDefecto, setAnioPorDefecto] = useState(null);
    const m = useMiReparto({ anio });
    const d = m.d;
    const periodo = d?.periodo || null;
    const fondo = d?.fondo || null;

    // El año con que abre la pantalla es el que elige el servidor (el año en curso): «Limpiar» vuelve a él.
    useEffect(() => {
        if (anioPorDefecto == null && periodo?.anio) setAnioPorDefecto(periodo.anio);
    }, [anioPorDefecto, periodo?.anio]);

    const anioVisto = anio ?? periodo?.anio ?? null;
    const anioActivo = anio != null && anioPorDefecto != null && anio !== anioPorDefecto;

    return (
        <div className="min-h-screen p-4 sm:p-6">
            <div className="max-w-6xl mx-auto space-y-5 pb-10">
                <BarraFiltros
                    activos={contarFiltros(anioActivo)}
                    onLimpiar={() => setAnio(null)}
                    acciones={(
                        <button type="button" onClick={() => m.recargar(anio)} disabled={m.refrescando} title="Actualizar"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-500 transition-colors hover:bg-gray-50 hover:text-brand-primary disabled:opacity-50">
                            <RefreshCw className={`h-4 w-4 ${m.refrescando ? 'animate-spin' : ''}`} aria-hidden="true" /> Actualizar
                        </button>
                    )}
                >
                    <FiltroSelect
                        label="Año"
                        icon={CalendarDays}
                        value={anioActivo ? String(anio) : ''}
                        onChange={(v) => setAnio(v && Number(v) !== anioPorDefecto ? Number(v) : null)}
                        todos={anioPorDefecto != null ? String(anioPorDefecto) : '—'}
                        options={(d?.anios || []).filter((a) => a !== anioPorDefecto).map((a) => ({ value: String(a), label: String(a) }))}
                    />
                </BarraFiltros>

                {periodo && fondo && (
                    <div className="rounded-2xl overflow-hidden border border-gray-200 shadow-sm bg-white">
                        <div className="bg-gradient-to-br from-brand-dark via-brand-primary to-brand-dark text-white px-6 py-5">
                            <p className="text-sm font-bold text-white/90">Tu reparto de {periodo.anio}</p>
                            <p className="text-[11px] text-white/70">Arriba, el fondo en conjunto. Debajo, solo lo tuyo: nadie más ve tu parte.</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                                {/* El rendimiento promedio del fondo no va aquí: ya sale como «Promedio del fondo» bajo «Te rindió lo que ahorraste» (Vladi, 30 dic 2026). */}
                                {[
                                    {
                                        icono: Coins, etiqueta: 'Ganancia del fondo', valor: pesos(fondo.ganancia),
                                        pies: [
                                            periodo.esAnioActual === false
                                                ? { texto: `⚠ es la del año en curso, no la de ${periodo.anio}`, aviso: true }
                                                : { texto: periodo.cerrado ? `en ${periodo.anio}` : `en ${periodo.anio} hasta hoy` },
                                            fondo.totalRetenido > 0 ? { texto: `se reparten ${pesos(fondo.totalRepartido)}; ${pesos(fondo.totalRetenido)} se quedan en el fondo` } : null,
                                        ],
                                    },
                                    {
                                        icono: Users, etiqueta: 'Se reparte entre', valor: `${fondo.receptores} ${fondo.receptores === 1 ? 'socio' : 'socios'}`,
                                        pies: [{ texto: `promedio ${pesos(fondo.promedio)} por socio` }],
                                    },
                                ].map((k) => (
                                    <div key={k.etiqueta} className="bg-white/10 rounded-xl px-3 py-2.5 border border-white/10">
                                        <div className="flex items-center gap-1.5 text-white/70">
                                            <k.icono className="h-3.5 w-3.5" aria-hidden="true" />
                                            <span className="text-[10px] font-black uppercase tracking-wider">{k.etiqueta}</span>
                                        </div>
                                        <p className="text-xl font-black mt-0.5 tabular-nums leading-tight">{k.valor}</p>
                                        {k.pies.filter(Boolean).map((p) => (
                                            <p key={p.texto} className={`text-[10px] leading-snug ${p.aviso ? 'text-brand-gold font-bold' : 'text-white/70'}`}>{p.texto}</p>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                        {!periodo.cerrado && (
                            <div className="px-6 py-2.5 bg-blue-50 border-t border-blue-100 flex items-start gap-2">
                                <Info className="h-3.5 w-3.5 text-blue-500 flex-shrink-0 mt-0.5" aria-hidden="true" />
                                <p className="text-[11px] text-blue-900 leading-snug">
                                    {periodo.anio} va en curso, con datos al <strong>{enLetras(periodo.corte)}</strong>. Estas cifras son
                                    una <strong>proyección al cierre</strong>: se moverán con cada abono que entre de aquí a diciembre, y la
                                    cifra final la decide la asamblea.
                                    {d?.parametros?.reservaPrevista && <> Al final del año está previsto guardar en la <strong>reserva del fondo</strong> {textoReserva(d.parametros.reservaPrevista)}; estas cifras aún no lo descuentan.</>}
                                </p>
                            </div>
                        )}
                    </div>
                )}

                <MiReparto m={m} anio={anioVisto} />

                {periodo && <ComoSeCalcula dias={periodo.dias} totalRetenido={fondo?.totalRetenido || 0} />}
            </div>
        </div>
    );
}
