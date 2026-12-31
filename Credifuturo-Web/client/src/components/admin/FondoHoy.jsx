import React from 'react';
import { Users, Landmark, Wallet, HandCoins, Droplets, CheckCircle2, AlertTriangle } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { disponibleTotal, retenidoReparto } from '../../utils/disponible';
import { textoPct } from '../../utils/nuestroFondo';
import { TerminoAyuda } from './GlosarioFondo';
import { patrimonioBase, notaRepartoEnPatrimonio } from '../../utils/patrimonio';

/**
 * «El fondo hoy»: las cifras de foto que el Panel ejecutivo mostraba a los socios arriba de todo, en la
 * página unificada de Inteligencia financiera (pedido de Vladi, 13 dic 2026).
 *
 * Son saldos de hoy, sobre todo el fondo: no siguen el filtro de años y lo dicen en el encabezado. Por eso la
 * página las calcula con GET /admin/dashboard-stats sin años, la misma llamada del Panel ejecutivo: un socio ve
 * aquí la misma cifra que el comité ve allá.
 *
 * No incluye «Recaudo del año» ni «Apalancamiento»: el comité los retiró de la vista de los socios por ser
 * indicadores operativos (ver ExecutivePanelPage.jsx).
 */

const Tarjeta = ({ icono: Icono, titulo, valor, detalle, ayuda }) => (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-gray-500">{titulo}{ayuda}</span>
            <Icono className="h-4 w-4 flex-shrink-0 text-brand-primary" aria-hidden="true" />
        </div>
        <p className="mt-2 text-xl font-black text-gray-900 tabular-nums">{valor}</p>
        {detalle && <p className="mt-1 text-xs font-semibold text-gray-500 leading-snug">{detalle}</p>}
    </div>
);

// Tarjeta del porcentaje de liquidez (pedido de Vladi, 13 dic 2026). Muestra la cifra, una regla de 0 a 60 % con
// la franja sana (20–40 %) sombreada y una marca donde está el fondo hoy. El estado va con ícono y palabra, no
// solo con color, y la explicación en lenguaje llano cambia según el nivel.
const ESCALA_LIQUIDEZ = 60;
const ESTILO_NIVEL = {
    sana: { etiqueta: 'En la franja sana', texto: 'text-emerald-700', fondo: 'bg-emerald-50', marca: '#166534', Icono: CheckCircle2 },
    baja: { etiqueta: 'Por debajo de la franja', texto: 'text-red-700', fondo: 'bg-red-50', marca: '#b91c1c', Icono: AlertTriangle },
    alta: { etiqueta: 'Por encima de la franja', texto: 'text-amber-800', fondo: 'bg-amber-50', marca: '#b45309', Icono: AlertTriangle },
};

const TarjetaLiquidez = ({ ind }) => {
    const pct = Number(ind.liquidity) || 0;
    const min = ind.LIQUIDEZ_MIN ?? 20;
    const max = ind.LIQUIDEZ_MAX ?? 40;
    const nivel = ESTILO_NIVEL[ind.liquidezNivel] || ESTILO_NIVEL.sana;
    const aEscala = (v) => `${Math.min(Math.max(v, 0), ESCALA_LIQUIDEZ) / ESCALA_LIQUIDEZ * 100}%`;
    const explicacion = ind.liquidezNivel === 'baja'
        ? `Hay poca plata disponible frente al capital: conviene cuidar los préstamos nuevos hasta volver al ${min} %.`
        : ind.liquidezNivel === 'alta'
            ? `Hay más plata quieta de la necesaria: por encima del ${max} % el dinero rinde menos en caja que prestado.`
            : `Alcanza para prestar y atender retiros sin dejar plata quieta de más.`;
    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
            role="group" aria-label={`Liquidez del fondo: ${textoPct(pct, 1)}, ${nivel.etiqueta.toLowerCase()}`}>
            <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-gray-500">
                    Liquidez<TerminoAyuda termino="liquidez" />
                </span>
                <Droplets className="h-4 w-4 flex-shrink-0 text-brand-primary" aria-hidden="true" />
            </div>
            <p className="mt-2 text-xl font-black text-gray-900 tabular-nums">{textoPct(pct, 1)}</p>
            <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${nivel.fondo} ${nivel.texto}`}>
                <nivel.Icono className="h-3 w-3" aria-hidden="true" />{nivel.etiqueta}
            </span>
            <div className="relative mt-3 h-2.5 rounded-full bg-gray-100" aria-hidden="true">
                <div className="absolute inset-y-0 rounded-full bg-emerald-100"
                    style={{ left: aEscala(min), width: `calc(${aEscala(max)} - ${aEscala(min)})` }} />
                <div className="absolute -top-1 h-[18px] w-1.5 -translate-x-1/2 rounded-full ring-2 ring-white transition-all duration-700"
                    style={{ left: aEscala(pct), backgroundColor: nivel.marca }}
                    title={`Hoy: ${textoPct(pct, 1)}`} />
            </div>
            <div className="mt-1 flex justify-between text-[10px] font-bold text-gray-400 tabular-nums" aria-hidden="true">
                <span>0 %</span><span>Sana {min}–{max} %</span><span>{ESCALA_LIQUIDEZ} %+</span>
            </div>
            <p className="mt-1.5 text-xs font-semibold text-gray-500 leading-snug">{explicacion}</p>
        </div>
    );
};

const FondoHoy = ({ stats, exec, ind }) => {
    if (!stats) return null;
    const disponible = disponibleTotal(stats);
    const retenido = retenidoReparto(stats);
    const cartera = exec?.cartera;
    return (
        <section aria-labelledby="fi-fondo-hoy" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <h2 id="fi-fondo-hoy" className="text-base font-extrabold text-gray-900">El fondo hoy</h2>
                <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Saldos de hoy · no cambian con los filtros
                </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3">
                <Tarjeta
                    icono={Users}
                    titulo="Socios del fondo"
                    valor={stats.clientsCount || 0}
                    detalle={`${stats.activeClientsCount || 0} activos · ${stats.inactiveClientsCount || 0} inactivos`}
                />
                <Tarjeta
                    icono={Landmark}
                    titulo="Patrimonio de los socios"
                    valor={pesos(patrimonioBase(stats))}
                    detalle={notaRepartoEnPatrimonio(stats) ? `Ahorros más aportes iniciales · ${notaRepartoEnPatrimonio(stats)}` : 'Ahorros más aportes iniciales'}
                />
                <Tarjeta
                    icono={Wallet}
                    titulo="Disponible total"
                    valor={pesos(disponible)}
                    detalle={retenido > 0
                        ? `Caja más rendimientos NU, menos ${pesos(retenido)} retenidos del reparto`
                        : 'Caja más rendimientos de la cuenta NU'}
                    ayuda={<TerminoAyuda termino="disponible" />}
                />
                <Tarjeta
                    icono={HandCoins}
                    titulo="Cartera pendiente"
                    valor={cartera ? pesos(cartera.total) : '—'}
                    detalle={cartera
                        ? `${pesos(cartera.vigente)} al día · ${pesos(cartera.vencida)} vencida · PAR ${textoPct(Number(cartera.parPct) || 0)}`
                        : 'No se pudo cargar la cartera.'}
                    ayuda={<TerminoAyuda termino="par" />}
                />
                {ind && <TarjetaLiquidez ind={ind} />}
            </div>
        </section>
    );
};

export default FondoHoy;
