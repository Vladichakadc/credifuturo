import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal, Lock, Loader2, CheckCircle, AlertTriangle, Undo2 } from 'lucide-react';
import api from '../../config/api';
import { useUi } from '../../context/UiContext';
import { Button } from '../ui/Button';
import { PesosInput } from '../ui/PesosInput';
import { pesos } from '../../utils/pesos';
import {
    estadoDelSocio, validarAporte, efectoDelAporte, cuadreDeAjustes, FILTROS_AJUSTES, filtrarPorEstado,
} from '../../utils/ajustesGanancias';

/**
 * «Ajustes de ganancias» (pedido de Vladi, 30 dic 2026).
 *
 * Todos los socios pagan el APORTE ANUAL antes del 10 de enero. Los que piden que se les tome de su utilidad se
 * ajustan aquí: el gerente escribe A MANO cuánto de la utilidad de cada uno va al aporte anual del año siguiente, y el
 * resto queda como ahorro. El aporte siempre es MENOR que la utilidad disponible del socio (su utilidad menos la
 * penalización ya descontada). Cada ajuste escribe dos líneas en su ahorro: «Distribución» (utilidad − aporte) y
 * «Aporte Anual» (el aporte), que suman a sus aportes y a la base patrimonial del fondo. No se mueve la caja.
 *
 * Sirve también para un socio que ya fue repartido: su línea de ahorro se reduce en el valor del aporte.
 */
export default function AjustesGanancias({ periodo, reparto, monto, hayCambio, abierto, puedeGuardar, onCambio, version = 0 }) {
    const { toast } = useUi();
    const [deudas, setDeudas] = useState(null);
    const [ajustes, setAjustes] = useState(null);
    const [escritos, setEscritos] = useState({});   // clientId → texto del aporte
    const [filtro, setFiltro] = useState('todos');
    const [trabajando, setTrabajando] = useState(null);

    const anio = periodo?.anio;
    const cargar = useCallback(() => {
        if (!puedeGuardar || !anio) return;
        Promise.allSettled([
            api.get('/admin/reparto/deudas', { params: { anio } }),
            api.get('/admin/reparto/ajustes', { params: { anio } }),
        ]).then(([d, a]) => {
            setDeudas(d.status === 'fulfilled' ? d.value.data : null);
            setAjustes(a.status === 'fulfilled' ? a.value.data : null);
        });
    }, [puedeGuardar, anio]);
    useEffect(() => { cargar(); }, [cargar, version]);

    const filas = useMemo(() => (reparto?.filas || []).filter((f) => f.utilidad > 0), [reparto]);
    const porSocio = useMemo(() => estadoDelSocio({ filas, deudas, ajustes }), [filas, deudas, ajustes]);
    const visibles = filtrarPorEstado(porSocio, filtro);
    const ajustados = porSocio.filter((s) => s.estado === 'con-ajuste');
    const cuadre = cuadreDeAjustes(ajustados);
    const anioAporte = ajustes?.anioAporte || (anio ? anio + 1 : '');

    const aplicar = async (s) => {
        const texto = escritos[s.id] ?? (s.aporteAnual ? String(s.aporteAnual) : '');
        const v = validarAporte(texto, s.disponible);
        if (!v.ok) { toast.error(v.error); return; }
        setTrabajando(s.id);
        try {
            const { data } = await api.post('/admin/reparto/ajustes', { anio, monto, clientId: s.id, aporte: v.aporte });
            toast.success(`${s.nombre}: aporte anual ${anioAporte} de ${pesos(data.aporte)} y ${pesos(data.ahorro)} a su ahorro.`, 8000);
            setEscritos((prev) => { const { [s.id]: _quitado, ...resto } = prev; return resto; });
            cargar();
            onCambio?.();
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo registrar el ajuste.');
        } finally {
            setTrabajando(null);
        }
    };

    const quitar = async (s) => {
        setTrabajando(s.id);
        try {
            await api.delete('/admin/reparto/ajustes', { data: { anio, monto, clientId: s.id } });
            toast.success(`${s.nombre}: ajuste quitado, su ahorro volvió a la utilidad completa.`, 7000);
            cargar();
            onCambio?.();
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo quitar el ajuste.');
        } finally {
            setTrabajando(null);
        }
    };

    if (!puedeGuardar) {
        return (
            <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" /> Los ajustes de ganancias los registra el gerente. La Junta los revisa en esta lista.
            </p>
        );
    }

    return (
        <div className="bg-white rounded-2xl border-2 border-brand-primary/20 shadow-sm overflow-hidden" data-testid="ajustes-ganancias">
            <div className="bg-brand-primary px-5 py-3 flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-white" />
                <p className="text-white font-bold text-sm">Ajustes de ganancias · aporte anual {anioAporte}</p>
            </div>
            <div className="p-5 space-y-4">
                <p className="text-[11px] text-gray-600 leading-snug">
                    Los socios que piden pagar su <strong>aporte anual {anioAporte}</strong> con sus utilidades (vence el <strong>10 de enero de {anioAporte}</strong>) se
                    ajustan aquí. Escribe a mano cuánto va al aporte: <strong>siempre menor</strong> que su utilidad disponible. Se registran
                    dos líneas en su ahorro, «Distribución» (el resto) y «Aporte Anual», que suma a sus aportes y al fondo. La caja no se mueve.
                    Sirve también para un socio ya repartido.
                </p>

                {(deudas?.pendientes?.length || 0) > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2" role="alert">
                        <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                        <span>Hay {deudas.pendientes.length} socio(s) con penalización por ahorro atrasado sin descontar. Descuéntala en «Decisiones de la Junta» antes de ajustarlos.</span>
                    </div>
                )}
                {!abierto && <p className="text-[11px] text-gray-500 flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" /> El reparto de {anio} ya está cerrado.</p>}
                {hayCambio && <p className="text-[11px] text-amber-800">Guarda primero el reparto: los ajustes se calculan con lo guardado.</p>}

                {/* ── El cuadre de los socios con ajuste ── */}
                {ajustados.length > 0 && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-[11px] tabular-nums" data-testid="cuadre-ajustes">
                        <p className="font-bold text-emerald-900">Cuadre de los {ajustados.length} socio(s) ajustados</p>
                        <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-gray-700">
                            <span>Su utilidad</span><span className="text-right">{pesos(cuadre.utilidad)}</span>
                            <span>− Aporte anual {anioAporte}</span><span className="text-right">{pesos(cuadre.aporte)}</span>
                            <span>− Ahorro (distribución)</span><span className="text-right">{pesos(cuadre.ahorro)}</span>
                            <span className="font-bold">Diferencia</span>
                            <span className={`text-right font-black ${Math.abs(cuadre.diferencia) <= ajustados.length ? 'text-emerald-700' : 'text-red-700'}`}>{pesos(cuadre.diferencia)}</span>
                        </div>
                    </div>
                )}

                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
                    {FILTROS_AJUSTES.map((f) => {
                        const cuantos = f.id === 'todos' ? porSocio.length : porSocio.filter((s) => s.estado === f.id).length;
                        return (
                            <button key={f.id} type="button" onClick={() => setFiltro(f.id)} aria-pressed={filtro === f.id}
                                className={`text-[11px] font-bold px-3 py-1 rounded-full border ${filtro === f.id ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white text-gray-600 border-gray-200'}`}>
                                {f.etiqueta} · {cuantos}
                            </button>
                        );
                    })}
                </div>

                <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                    {visibles.map((s) => {
                        const texto = escritos[s.id] ?? (s.aporteAnual ? String(s.aporteAnual) : '');
                        const v = texto === '' ? null : validarAporte(texto, s.disponible);
                        const efecto = v?.ok ? efectoDelAporte({ utilidad: s.utilidad, descontado: s.descontado, aporte: v.aporte }) : null;
                        const bloqueado = s.estado === 'con-deuda';
                        return (
                            <div key={s.id} className="px-3 py-3 space-y-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="font-bold text-gray-800">{s.nombre}</p>
                                    <p className="tabular-nums text-gray-600">
                                        Utilidad <strong>{pesos(s.utilidad)}</strong>
                                        {s.descontado > 0 && <> · penalización descontada <strong>{pesos(s.descontado)}</strong></>}
                                        {' '}· disponible <strong>{pesos(s.disponible)}</strong>
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-end gap-2">
                                    <label className="flex-1 min-w-[10rem]">
                                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">Aporte anual {anioAporte}</span>
                                        <PesosInput value={texto} placeholder="$0" disabled={!abierto || hayCambio || bloqueado || trabajando === s.id}
                                            onChange={(e) => setEscritos((prev) => ({ ...prev, [s.id]: e.target.value }))}
                                            aria-label={`Aporte anual de ${s.nombre}`} />
                                    </label>
                                    <Button onClick={() => aplicar(s)} disabled={!abierto || hayCambio || bloqueado || !v?.ok || trabajando === s.id} className="gap-2">
                                        {trabajando === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                                        {s.estado === 'con-ajuste' ? 'Actualizar ajuste' : 'Aplicar ajuste'}
                                    </Button>
                                    {s.estado === 'con-ajuste' && (
                                        <Button variant="outline" onClick={() => quitar(s)} disabled={!abierto || hayCambio || trabajando === s.id} className="gap-2">
                                            <Undo2 className="h-4 w-4" /> Quitar
                                        </Button>
                                    )}
                                </div>
                                {v && !v.ok && <p className="text-[11px] text-red-700">{v.error}</p>}
                                {efecto && (
                                    <p className="text-[11px] text-gray-600 tabular-nums">
                                        Quedaría: ahorro <strong>{pesos(efecto.ahorro)}</strong> + aporte anual <strong>{pesos(efecto.aporte)}</strong> = {pesos(efecto.ahorro + efecto.aporte)}
                                        {s.descontado > 0 && <> · menos penalización, le quedan <strong>{pesos(efecto.neto)}</strong></>}.
                                    </p>
                                )}
                                {bloqueado && <p className="text-[11px] text-amber-800">Tiene una penalización por descontar ({pesos(s.penalizacionPendiente)}). Descuéntala primero.</p>}
                                {s.estado === 'con-ajuste' && <p className="text-[11px] text-sky-800">Con ajuste: aporte anual {pesos(s.aporteAnual)} y ahorro {pesos(s.repartido ?? 0)}.</p>}
                                {s.estado === 'repartido' && <p className="text-[11px] text-emerald-800">Ya repartido por {pesos(s.repartido ?? 0)}: el aporte se resta de esa línea.</p>}
                            </div>
                        );
                    })}
                    {!visibles.length && <p className="px-3 py-4 text-xs text-gray-500">Ningún socio en este estado.</p>}
                </div>
            </div>
        </div>
    );
}
