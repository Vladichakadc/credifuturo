import { fechaCorta } from '../../utils/fechas';
import { useState } from 'react';
import { NOMBRE_MES } from '../../utils/reparto';
import { fmt } from '../../utils/savingsSeries';

// El desglose escrito del peso de cada mes. Vivía dentro de pages/shared/RepartoUtilidadesPage.jsx; salió a su propio
// archivo el 13 dic 2026 porque ahora también lo usa «Tu reparto» (components/reparto/MiReparto.jsx).

/**
 * El desglose escrito: mes, lo que ahorró el socio, lo que movió el fondo, el
 * peso y lo que cuenta.
 *
 * El gráfico muestra la forma; esta tabla da las cifras exactas. Hacen falta las
 * dos: la forma se entiende de un vistazo, pero para rehacer el propio número
 * con una calculadora —que es lo que un socio hace cuando desconfía— se necesita
 * la columna del peso al lado del importe.
 *
 * AHORRO y MOVIMIENTOS DEL FONDO no se suman en una sola cifra. Antes sí, bajo
 * el rótulo "movido", y produjo justo lo que tenía que producir: un socio que
 * consignó $500.000 en julio veía $1.000.000 porque ese mes también hubo un
 * movimiento del fondo, y la cifra no cuadraba ni con la Matriz de Ahorros ni
 * con lo que él recordaba. La columna del fondo solo aparece cuando hay algo que
 * mostrar, para no cargar la tabla del socio que nunca ha tenido uno.
 *
 * Cada mes se puede abrir y ver los movimientos que lo componen, con su fecha y
 * su concepto. Es lo que cierra de raíz este tipo de duda: en vez de discutir si
 * una cifra está bien, se mira de qué está hecha.
 */
export default function TablaPesos({ porMes = [], total = 0, movimientos = null }) {
    const [abierto, setAbierto] = useState(null);
    const filas = porMes.filter(f => f.n > 0);
    if (!filas.length) return null;

    const hayFondo = filas.some(f => (f.fondo || 0) !== 0);
    const cols = hayFondo ? 'grid-cols-5' : 'grid-cols-4';
    // El detalle solo llega de quien puede verlo; sin él, los meses no se abren.
    const detalleDe = (mes) => (movimientos || []).filter(m => m.mes === mes);

    return (
        <div className="mt-3 rounded-xl border border-gray-200 overflow-hidden bg-white">
            <div className={`grid ${cols} bg-gray-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-gray-400 border-b border-gray-100`}>
                <div>Mes</div>
                <div className="text-right">Ahorro</div>
                {hayFondo && <div className="text-right" title="Devoluciones, descuentos y distribuciones: los mueve el fondo, no el socio">Mov. del fondo</div>}
                <div className="text-right">Peso</div>
                <div className="text-right">Cuenta</div>
            </div>
            <div className="divide-y divide-gray-50 max-h-80 overflow-y-auto">
                {filas.map(f => {
                    const detalle = detalleDe(f.mes);
                    const sePuedeAbrir = detalle.length > 0;
                    const estaAbierto = abierto === f.mes;
                    return (
                        <div key={f.mes}>
                            <div
                                onClick={() => sePuedeAbrir && setAbierto(estaAbierto ? null : f.mes)}
                                className={`grid ${cols} px-3 py-1.5 text-[10px] ${f.mes === 0 ? 'bg-amber-50/50' : ''} ${sePuedeAbrir ? 'cursor-pointer hover:bg-gray-50' : ''} ${estaAbierto ? 'bg-gray-50' : ''}`}>
                                <div className="font-bold text-gray-600 flex items-center gap-1">
                                    {f.mes === 0 ? 'De años anteriores' : NOMBRE_MES[f.mes]}
                                    {sePuedeAbrir && f.n > 1 && <span className="text-[10px] font-normal text-gray-400">({f.n} mov.)</span>}
                                </div>
                                <div className="text-right tabular-nums text-gray-700">{f.ahorro ? fmt(f.ahorro) : '—'}</div>
                                {hayFondo && (
                                    <div className={`text-right tabular-nums ${(f.fondo || 0) < 0 ? 'text-red-600' : (f.fondo ? 'text-amber-700' : 'text-gray-300')}`}>
                                        {f.fondo ? fmt(f.fondo) : '—'}
                                    </div>
                                )}
                                <div className="text-right text-gray-500 tabular-nums">{Math.round(f.peso * 100)}%</div>
                                <div className={`text-right font-black tabular-nums ${f.ponderado < 0 ? 'text-red-600' : 'text-brand-primary'}`}>{fmt(f.ponderado)}</div>
                            </div>

                            {estaAbierto && (
                                <div className="bg-gray-50/70 px-3 pb-2 border-t border-gray-100">
                                    {detalle.map((m, i) => (
                                        <div key={m.id ?? i} className="flex items-baseline justify-between gap-3 py-1 text-[10px] border-b border-gray-100 last:border-b-0">
                                            <span className="text-gray-500">
                                                {fechaCorta(m.fecha)}
                                                <span className={`ml-2 ${m.esConcepto ? 'text-amber-700' : 'text-gray-400'}`}>
                                                    {m.esConcepto ? (m.status || 'movimiento del fondo') : (m.esAporteInicial ? 'aporte inicial' : 'ahorro del socio')}
                                                </span>
                                                {m.noCuenta && (
                                                    <span className="ml-2 text-[10px] font-bold text-amber-700 bg-amber-100 rounded px-1 py-0.5"
                                                        title="El socio retiró ahorros durante el año, así que esta distribución no cuenta como capital suyo">
                                                        no cuenta
                                                    </span>
                                                )}
                                            </span>
                                            <span className={`font-bold tabular-nums ${m.valor < 0 ? 'text-red-600' : 'text-gray-700'}`}>{fmt(m.valor)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
            <div className={`grid ${cols} px-3 py-2 bg-brand-primary/5 border-t border-gray-100 text-[10px]`}>
                <div className={`font-black text-gray-600 ${hayFondo ? 'col-span-4' : 'col-span-3'}`}>Capital ponderado</div>
                <div className="text-right font-black text-brand-primary tabular-nums">{fmt(total)}</div>
            </div>
        </div>
    );
}

/**
 * El peso efectivo: qué fracción del ahorro de un socio acabó contando.
 *
 * Es la columna que hace legible el reparto. Dos socios con el mismo ahorro y
 * participaciones muy distintas parecen un error hasta que se ve que uno pesa
 * 100% y el otro 20%; entonces deja de ser un error y pasa a ser la explicación.
 *
 * El color va de verde a rojo, pero el número siempre está: quien no distinga
 * los colores tiene que poder leerlo igual.
 */
export function PesoEfectivo({ valor = 0 }) {
    const pct = Math.round((Number(valor) || 0) * 100);
    const tono = pct >= 80 ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
        : pct >= 50 ? 'text-brand-primary bg-brand-primary/5 border-brand-primary/20'
            : pct >= 25 ? 'text-amber-700 bg-amber-50 border-amber-200'
                : 'text-red-700 bg-red-50 border-red-200';
    return (
        <span className={`inline-block min-w-[2.75rem] rounded-full border px-1.5 py-0.5 text-[10px] font-black ${tono}`}>
            {pct}%
        </span>
    );
}
