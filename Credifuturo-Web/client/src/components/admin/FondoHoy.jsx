import React from 'react';
import { Users, Landmark, Wallet, HandCoins } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { textoPct } from '../../utils/nuestroFondo';
import { TerminoAyuda } from './GlosarioFondo';

/**
 * «El fondo hoy»: las cuatro cifras de foto que el Panel ejecutivo mostraba a los socios arriba de todo, en la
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

const FondoHoy = ({ stats, exec, ind }) => {
    if (!stats) return null;
    const disponible = (stats.saldoEnBanco || 0) + (stats.rentabilidadCajaNU || 0);
    const cartera = exec?.cartera;
    return (
        <section aria-labelledby="fi-fondo-hoy" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <h2 id="fi-fondo-hoy" className="text-base font-extrabold text-gray-900">El fondo hoy</h2>
                <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    Saldos de hoy · no cambian con los filtros
                </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <Tarjeta
                    icono={Users}
                    titulo="Socios del fondo"
                    valor={stats.clientsCount || 0}
                    detalle={`${stats.activeClientsCount || 0} activos · ${stats.inactiveClientsCount || 0} inactivos`}
                />
                <Tarjeta
                    icono={Landmark}
                    titulo="Patrimonio de los socios"
                    valor={pesos(stats.totalAhorradoGeneral)}
                    detalle="Ahorros más aportes iniciales"
                />
                <Tarjeta
                    icono={Wallet}
                    titulo="Disponible total"
                    valor={pesos(disponible)}
                    detalle={ind ? `Caja más rendimientos de la cuenta NU · liquidez ${textoPct(ind.liquidity, 0)}` : 'Caja más rendimientos de la cuenta NU'}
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
            </div>
        </section>
    );
};

export default FondoHoy;
