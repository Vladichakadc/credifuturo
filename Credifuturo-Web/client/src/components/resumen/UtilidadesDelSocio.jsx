import { Coins, Info } from 'lucide-react';
import { BarraSegmentada } from '../charts/ChartKit';
import { CONCEPTO } from '../../utils/ingresosSocio';
import { pesos } from '../../utils/pesos';

// ─── «Cómo se repartió su utilidad» ────────────────────────────────────────────
// Una tarjeta por reparto, con la utilidad completa del socio partida en lo que quedó en su ahorro como distribución,
// lo que dejó como APORTE ANUAL del año siguiente y lo que se le descontó por penalización. Antes la ficha solo mostraba
// el valor de la distribución, y la utilidad parecía menor de lo que era (el aporte anual está en otra línea, acreditado
// a otro año). Las tres cifras suman la utilidad: si no suman, se dice.

export default function UtilidadesDelSocio({ repartos = [], onConcepto }) {
    if (!repartos.length) return null;
    return (
        <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6 print:break-inside-avoid" aria-label="Cómo se repartió la utilidad del socio">
            <h2 className="flex items-center gap-2 text-base font-bold text-brand-primary sm:text-lg"><Coins className="h-5 w-5" aria-hidden="true" />Cómo se repartió su utilidad</h2>
            <p className="mb-4 text-xs text-gray-500">La utilidad de cada año, completa: lo que quedó como distribución, lo que dejó como aporte anual y lo que se descontó por penalización.</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {[...repartos].reverse().map((r) => {
                    const partes = [
                        { clave: 'distribucion', etiqueta: 'Distribución en su ahorro', valor: r.distribucion, color: CONCEPTO.distribucion.color, texto: pesos(r.distribucion) },
                        { clave: 'aporteAnual', etiqueta: `Aporte anual (cuota ${r.anio + 1})`, valor: r.aporteAnual, color: CONCEPTO.aporteAnual.color, texto: pesos(r.aporteAnual) },
                        { clave: 'penalizacion', etiqueta: 'Penalización descontada', valor: r.penalizacion, color: CONCEPTO.penalizacion.color, texto: pesos(r.penalizacion) },
                    ].filter((p) => p.valor > 0);
                    return (
                        <article key={r.anio} className="rounded-xl border border-gray-100 bg-gray-50/60 p-4">
                            <header className="mb-3 flex items-baseline justify-between gap-3">
                                <h3 className="text-sm font-bold text-gray-800">Utilidad {r.anio}</h3>
                                <p className="text-xl font-black tabular-nums text-brand-dark">{pesos(r.utilidad)}</p>
                            </header>
                            {partes.length > 0 && <BarraSegmentada partes={partes} ariaLabel={`Utilidad ${r.anio} partida en ${partes.map((p) => p.etiqueta).join(', ')}`} formato={pesos} />}
                            <p className="mt-3 text-[11px] leading-snug text-gray-600">
                                {r.aporteAnual > 0
                                    ? <>De los <b>{pesos(r.utilidad)}</b>, <b>{pesos(r.aporteAnual)}</b> ({Math.round(r.pctAporte * 100)} %) quedaron como <b>aporte anual</b> de {r.anio + 1}
                                        {r.distribucion > 0 && <> y <b>{pesos(r.distribucion)}</b> en su ahorro como distribución</>}.</>
                                    : <>Toda la utilidad que le llegó quedó en su ahorro como <b>distribución</b>; no dejó aporte anual.</>}
                                {r.penalizacion > 0 && <> Se le descontaron <b>{pesos(r.penalizacion)}</b> por ahorro atrasado antes de repartir.</>}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                                {r.distribucion > 0 && <button type="button" onClick={() => onConcepto?.('distribucion')} className="min-h-[32px] rounded-full border border-gray-200 bg-white px-3 text-[11px] font-semibold text-gray-700 hover:border-brand-primary/40">Ver la distribución</button>}
                                {r.aporteAnual > 0 && <button type="button" onClick={() => onConcepto?.('aporteAnual')} className="min-h-[32px] rounded-full border border-gray-200 bg-white px-3 text-[11px] font-semibold text-gray-700 hover:border-brand-primary/40">Ver el aporte anual</button>}
                            </div>
                        </article>
                    );
                })}
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] text-gray-500"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Es un movimiento entre «utilidades por distribuir» y el ahorro del socio: no entra ni sale plata de la caja.</p>
        </section>
    );
}
