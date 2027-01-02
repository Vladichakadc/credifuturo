import ListaMovil from '../ui/ListaMovil';
import React, { useEffect, useState } from 'react';
import { Loader2, Archive } from 'lucide-react';
import api from '../../config/api';
import { pesos } from '../../utils/pesos';

/**
 * «Repartos registrados» (pedido de Vladi, 31 dic 2026): lo que ya quedó escrito en los ahorros de los socios como reparto
 * de utilidades, año por año —también el de 2025, que viene de las distribuciones importadas—. Es un registro: no calcula
 * nada nuevo ni escribe. Esta utilidad ya cuenta como ganancia del fondo, por eso el patrimonio que muestran los paneles
 * la deja fuera.
 */
export default function RepartosRegistrados() {
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState(false);
    const [anio, setAnio] = useState(null);

    useEffect(() => {
        let vivo = true;
        api.get('/admin/reparto/registrados', { params: anio ? { anio } : {} })
            .then((r) => { if (vivo) { setDatos(r.data); setError(false); } })
            .catch(() => { if (vivo) setError(true); });
        return () => { vivo = false; };
    }, [anio]);

    if (error) return <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl p-4" role="alert">No se pudieron leer los repartos registrados.</p>;
    if (!datos) return <div className="flex items-center gap-2 text-sm text-gray-500 p-4"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Cargando repartos registrados…</div>;
    if (!datos.porAnio.length) return <p className="text-sm text-gray-500 bg-gray-50 border border-gray-100 rounded-xl p-4">Todavía no hay repartos registrados en los ahorros.</p>;

    return (
        <div className="space-y-4">
            <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
                <div className="flex items-start gap-2 mb-3">
                    <Archive className="h-4 w-4 text-brand-primary mt-0.5" aria-hidden="true" />
                    <div>
                        <h3 className="text-sm font-black text-gray-800">Repartos registrados, año por año</h3>
                        <p className="text-xs text-gray-500">Total registrado: <b>{pesos(datos.total)}</b>. Ya cuenta como ganancia del fondo, por eso no se suma otra vez al patrimonio que muestran los paneles.</p>
                    </div>
                </div>
                <ListaMovil
                    etiqueta="Repartos por año"
                    filas={datos.porAnio.map((a) => ({ ...a, id: a.anio }))}
                    aTarjeta={(x) => ({
                        alAbrir: () => setAnio(x.anio),
                        franja: x.anio === datos.anio ? '#166534' : 'transparent',
                        titulo: `${x.anio} · ${x.socios} socio(s)`,
                        valor: pesos(x.neto),
                        nota: 'total',
                        datos: [
                            { etiqueta: 'Utilidad', valor: pesos(x.utilidad) },
                            { etiqueta: 'Aporte anual', valor: pesos(x.aporteAnual) },
                            { etiqueta: 'Penalización', valor: pesos(x.penalizacion) },
                        ],
                    })}
                />
                <div className="hidden overflow-x-auto md:block print:block">
                    <table className="w-full text-sm">
                        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-100">
                            <th scope="col" className="py-2 pr-3">Año</th>
                            <th scope="col" className="py-2 px-3 text-right">Utilidad repartida</th>
                            <th scope="col" className="py-2 px-3 text-right">Aporte anual</th>
                            <th scope="col" className="py-2 px-3 text-right">Penalización</th>
                            <th scope="col" className="py-2 px-3 text-right">Total registrado</th>
                            <th scope="col" className="py-2 pl-3 text-right">Socios</th>
                        </tr></thead>
                        <tbody>
                            {datos.porAnio.map((a) => (
                                <tr key={a.anio} className={`border-b border-gray-50 ${a.anio === datos.anio ? 'bg-brand-primary/5' : ''}`}>
                                    <th scope="row" className="py-2 pr-3 text-left font-bold">
                                        <button type="button" onClick={() => setAnio(a.anio)} aria-pressed={a.anio === datos.anio}
                                            className="underline decoration-dotted underline-offset-2 text-brand-primary">{a.anio}</button>
                                    </th>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(a.utilidad)}</td>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(a.aporteAnual)}</td>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(a.penalizacion)}</td>
                                    <td className="py-2 px-3 text-right tabular-nums font-bold">{pesos(a.neto)}</td>
                                    <td className="py-2 pl-3 text-right tabular-nums">{a.socios}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
                <h3 className="text-sm font-black text-gray-800 mb-1">Reparto {datos.anio} por socio</h3>
                <p className="text-xs text-gray-500 mb-3">Toca otro año arriba para ver su detalle.</p>
                <ListaMovil
                    etiqueta="Reparto por socio"
                    filas={datos.socios.map((x) => ({ ...x, id: x.clientId }))}
                    aTarjeta={(x) => ({
                        titulo: x.nombre,
                        valor: pesos(x.neto),
                        nota: 'total',
                        datos: [
                            { etiqueta: 'Utilidad', valor: pesos(x.utilidad) },
                            { etiqueta: 'Aporte anual', valor: pesos(x.aporteAnual) },
                            { etiqueta: 'Penalización', valor: pesos(x.penalizacion) },
                        ],
                    })}
                />
                <div className="hidden overflow-x-auto md:block print:block">
                    <table className="w-full text-sm">
                        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-100">
                            <th scope="col" className="py-2 pr-3">Socio</th>
                            <th scope="col" className="py-2 px-3 text-right">Utilidad</th>
                            <th scope="col" className="py-2 px-3 text-right">Aporte anual</th>
                            <th scope="col" className="py-2 px-3 text-right">Penalización</th>
                            <th scope="col" className="py-2 pl-3 text-right">Total</th>
                        </tr></thead>
                        <tbody>
                            {datos.socios.map((s) => (
                                <tr key={s.clientId} className="border-b border-gray-50">
                                    <th scope="row" className="py-2 pr-3 text-left font-medium">{s.nombre}</th>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(s.utilidad)}</td>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(s.aporteAnual)}</td>
                                    <td className="py-2 px-3 text-right tabular-nums">{pesos(s.penalizacion)}</td>
                                    <td className="py-2 pl-3 text-right tabular-nums font-bold">{pesos(s.neto)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
