import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, Lock, Loader2, AlertTriangle, CheckCircle, Scale } from 'lucide-react';
import api from '../../config/api';
import { useUi } from '../../context/UiContext';
import { Button } from '../ui/Button';
import { pesos } from '../../utils/pesos';
import { fechaCorta } from '../../utils/repartir';
import { estadoDelSocio, resumenDeSeleccion, cuadreDelReparto } from '../../utils/ajustesGanancias';

/**
 * «Repartir» socio a socio (pedido de Vladi, 30 dic 2026).
 *
 * El botón ya no reparte a todos de un golpe: se marcan UNO A UNO los socios que no pidieron ninguna modificación
 * (los que van a pagar su aporte anual aparte). Esos reciben su utilidad completa como ahorro. Los que NO se marcan
 * quedan pendientes y se definen en «Ajustes de ganancias», donde parte de su utilidad se toma para el aporte anual.
 *
 * Antes de repartir, el reparto revisa las deudas: un socio con ahorro atrasado tiene una penalización que se le
 * descuenta PRIMERO, porque esa plata suma a la ganancia que se reparte entre todos. Mientras haya penalizaciones sin
 * descontar, el botón Repartir no se habilita para esos socios (el servidor también lo rechaza).
 *
 * Todo lo que se muestra viene del servidor o del reparto ya calculado en pantalla; aquí no se calcula nada nuevo.
 */
export default function RepartirPorSocio({ periodo, reparto, monto, hayCambio, abierto, puedeGuardar, onCambio, irAAjustes, version = 0 }) {
    const { toast } = useUi();
    const [deudas, setDeudas] = useState(null);
    const [ajustes, setAjustes] = useState(null);
    const [estado, setEstado] = useState(null);
    const [marcados, setMarcados] = useState(() => new Set());
    const [confirmando, setConfirmando] = useState(false);
    const [trabajando, setTrabajando] = useState(false);
    const [descontando, setDescontando] = useState(false);

    const anio = periodo?.anio;
    const cargar = useCallback(() => {
        if (!puedeGuardar || !anio) return;
        Promise.allSettled([
            api.get('/admin/reparto/deudas', { params: { anio } }),
            api.get('/admin/reparto/ajustes', { params: { anio } }),
            api.get('/admin/reparto/repartir', { params: { anio } }),
        ]).then(([d, a, e]) => {
            setDeudas(d.status === 'fulfilled' ? d.value.data : null);
            setAjustes(a.status === 'fulfilled' ? a.value.data : null);
            setEstado(e.status === 'fulfilled' ? e.value.data : null);
        });
    }, [puedeGuardar, anio]);
    useEffect(() => { cargar(); }, [cargar, version]);

    const filas = useMemo(() => (reparto?.filas || []).filter((f) => f.utilidad > 0), [reparto]);
    const porSocio = useMemo(() => estadoDelSocio({ filas, deudas, ajustes }), [filas, deudas, ajustes]);
    const elegibles = porSocio.filter((s) => s.puedeMarcarse);
    const resumen = resumenDeSeleccion(porSocio, marcados);
    const pendientes = deudas?.pendientes || [];
    const cuadre = cuadreDelReparto(porSocio);

    // Si la lista cambia (se descontó una penalización, se hizo un ajuste), se quitan las marcas que ya no valen.
    useEffect(() => {
        setMarcados((prev) => {
            const validos = new Set(elegibles.map((s) => s.id));
            const sig = new Set([...prev].filter((id) => validos.has(id)));
            return sig.size === prev.size ? prev : sig;
        });
    }, [elegibles.map((s) => s.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    const alternar = (id) => setMarcados((prev) => {
        const sig = new Set(prev);
        if (sig.has(id)) sig.delete(id); else sig.add(id);
        return sig;
    });

    const descontar = async () => {
        setDescontando(true);
        try {
            const { data } = await api.post('/admin/reparto/penalizaciones', { anio, monto });
            toast.success(data.creadas
                ? `Penalización descontada a ${data.creadas} socio(s): ${pesos(data.total)}. Ya suma a la ganancia que se reparte.`
                : (data.mensaje || 'No había penalizaciones por descontar.'), 9000);
            cargar();
            onCambio?.();
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo descontar la penalización.');
        } finally {
            setDescontando(false);
        }
    };

    const repartir = async () => {
        setTrabajando(true);
        try {
            const { data } = await api.post('/admin/reparto/repartir', {
                anio, monto, clientIds: [...marcados], totalEsperado: resumen.total,
            });
            const partes = [];
            if (data.creadas) partes.push(`${data.creadas} ${data.creadas === 1 ? 'línea nueva' : 'líneas nuevas'}`);
            if (data.actualizadas) partes.push(`${data.actualizadas} ${data.actualizadas === 1 ? 'actualizada' : 'actualizadas'}`);
            if (data.sinCambio) partes.push(`${data.sinCambio} sin cambio`);
            toast.success(`Repartido a los ahorros: ${partes.join(', ') || 'nada que cambiar'}.`, 8000);
            setConfirmando(false);
            setMarcados(new Set());
            cargar();
            onCambio?.();
        } catch (err) {
            const d = err.response?.data;
            toast.error(d?.error || 'No se pudo repartir.');
            if (d?.requiereDescuento) cargar();
        } finally {
            setTrabajando(false);
        }
    };

    if (!puedeGuardar) {
        return (
            <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" /> Repartir en los ahorros le corresponde al gerente. La Junta simula y revisa.
            </p>
        );
    }

    const yaRepartido = (estado?.socios || 0) > 0;
    const sinPendientes = porSocio.filter((s) => s.estado === 'pendiente').length;

    return (
        <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/60 p-4 space-y-3" data-testid="repartir-por-socio">
            <div className="flex items-start gap-2">
                <Coins className="h-4 w-4 text-emerald-700 flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Repartir en los ahorros · {anio}</p>
                    <p className="text-[11px] text-gray-600 leading-snug mt-0.5">
                        Marca <strong>uno a uno</strong> los socios que no pidieron ninguna modificación: reciben su utilidad completa como
                        ahorro. Los que no marques quedan pendientes y se definen en <strong>Ajustes de ganancias</strong>, donde parte de su
                        utilidad se toma para el aporte anual. Se puede actualizar hasta que <strong>termina el 31 de diciembre</strong>.
                    </p>
                    {yaRepartido && (
                        <p className="text-[11px] text-emerald-800 leading-snug mt-1 tabular-nums">
                            Ya repartido: <strong>{pesos(estado.total)}</strong> en {estado.socios} socios
                            {estado.ultimaFecha && <> · último reparto el {fechaCorta(estado.ultimaFecha)}</>}.
                        </p>
                    )}
                </div>
            </div>

            {/* ── El asiento doble: lo que se asigna = lo que entró al ahorro + aporte anual + lo que falta acreditar ── */}
            {porSocio.length > 0 && (
                <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px] tabular-nums" data-testid="cuadre-reparto">
                    <p className="font-bold text-emerald-900">Cuadre del reparto (sin mover la caja)</p>
                    <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-gray-700">
                        <span>Utilidades que se asignan a los socios</span><span className="text-right">{pesos(cuadre.utilidades)}</span>
                        <span>− Ya acreditado al ahorro</span><span className="text-right">{pesos(cuadre.ahorro)}</span>
                        <span>− Ya tomado para aporte anual</span><span className="text-right">{pesos(cuadre.aporte)}</span>
                        <span>− Pendiente de acreditar</span><span className="text-right">{pesos(cuadre.pendiente)}</span>
                        <span className="font-bold">Diferencia</span>
                        <span className={`text-right font-black ${cuadre.desactualizados === 0 && Math.abs(cuadre.diferencia) <= porSocio.length ? 'text-emerald-700' : 'text-red-700'}`}>{pesos(cuadre.diferencia)}</span>
                    </div>
                    <p className="mt-1 text-gray-500">
                        {cuadre.desactualizados === 0
                            ? 'Lo que sale de «utilidades por distribuir» es lo que entra al ahorro de los socios. La plata sigue en la cuenta: el disponible no cambia.'
                            : `${cuadre.desactualizados} socio(s) quedaron con una línea desactualizada (la ganancia cambió después de repartir): márcalos de nuevo para actualizarlos.`}
                    </p>
                </div>
            )}

            {/* ── Deudas: primero se descuenta la penalización ── */}
            {pendientes.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2" role="alert">
                    <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4" />
                        {pendientes.length} socio(s) con ahorro atrasado: su penalización va primero
                    </p>
                    <ul className="text-[11px] text-amber-900 space-y-0.5 tabular-nums">
                        {pendientes.map((d) => (
                            <li key={d.clientId} className="flex justify-between gap-3">
                                <span className="truncate">{d.nombre} · {d.dias} {d.dias === 1 ? 'día' : 'días'} de retraso</span>
                                <strong>{pesos(d.penalizacion)}</strong>
                            </li>
                        ))}
                    </ul>
                    <p className="text-[11px] text-amber-800 leading-snug">
                        Se descuenta <strong>solo la penalización</strong> ({pesos(deudas.totalPendiente)}) de sus utilidades; la cuota de ahorro
                        atrasada sigue pendiente. Ese valor <strong>suma a la ganancia del año</strong> y se reparte entre todos los socios.
                        Mientras no se descuente, esos socios no se pueden repartir.
                    </p>
                    <div className="flex justify-end">
                        <Button onClick={descontar} disabled={descontando || hayCambio} className="gap-2">
                            {descontando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scale className="h-4 w-4" />}
                            Descontar penalizaciones
                        </Button>
                    </div>
                </div>
            )}
            {deudas?.descontadas?.length > 0 && (
                <p className="text-[11px] text-emerald-800 flex items-center gap-1.5 tabular-nums">
                    <CheckCircle className="h-3.5 w-3.5" />
                    Penalización ya descontada: <strong>{pesos(deudas.totalDescontado)}</strong> en {deudas.descontadas.length} socio(s), sumada a la ganancia.
                </p>
            )}

            {!abierto ? (
                <p className="text-[11px] text-gray-500 flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" /> El reparto de {anio} ya está cerrado.</p>
            ) : hayCambio ? (
                <p className="text-[11px] text-amber-800">Guarda primero el reparto: se reparte con lo guardado.</p>
            ) : (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-gray-600">
                            {resumen.cuantos} de {elegibles.length} socios marcados · <strong className="tabular-nums">{pesos(resumen.total)}</strong>
                        </p>
                        <div className="flex gap-2">
                            <button type="button" className="text-[11px] font-bold text-emerald-800 underline disabled:opacity-40"
                                disabled={!elegibles.length} onClick={() => setMarcados(new Set(elegibles.map((s) => s.id)))}>
                                Marcar todos los disponibles
                            </button>
                            <button type="button" className="text-[11px] font-bold text-gray-600 underline disabled:opacity-40"
                                disabled={!marcados.size} onClick={() => setMarcados(new Set())}>
                                Quitar marcas
                            </button>
                        </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto rounded-lg border border-emerald-200 bg-white divide-y divide-gray-100">
                        {porSocio.map((s) => (
                            <label key={s.id} className={`flex items-center gap-3 px-3 py-2 text-xs ${s.puedeMarcarse ? 'cursor-pointer hover:bg-emerald-50/50' : 'opacity-70'}`}>
                                <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={marcados.has(s.id)}
                                    disabled={!s.puedeMarcarse} onChange={() => alternar(s.id)} aria-label={`Repartir a ${s.nombre}`} />
                                <span className="flex-1 min-w-0 truncate font-medium text-gray-800">{s.nombre}</span>
                                <EtiquetaEstado s={s} />
                                <span className="tabular-nums font-bold text-gray-800 w-28 text-right">{pesos(s.utilidad)}</span>
                            </label>
                        ))}
                        {!porSocio.length && <p className="px-3 py-3 text-xs text-gray-500">Ningún socio tiene utilidad para repartir todavía.</p>}
                    </div>

                    {sinPendientes > 0 && (
                        <p className="text-[11px] text-gray-600 leading-snug">
                            {sinPendientes} socio(s) sin marcar ni ajustar siguen <strong>pendientes</strong>.{' '}
                            {irAAjustes && <button type="button" onClick={irAAjustes} className="font-bold text-emerald-800 underline">Definirlos en Ajustes de ganancias</button>}
                        </p>
                    )}

                    {confirmando ? (
                        <div className="rounded-lg border border-emerald-300 bg-white p-3 space-y-2">
                            <p className="text-xs text-gray-700 leading-snug tabular-nums">
                                Se abonarán <strong>{pesos(resumen.total)}</strong> a los ahorros de <strong>{resumen.cuantos} socios</strong> marcados,
                                según el reparto guardado. Cada socio recibe un aviso si su valor cambia.
                            </p>
                            <div className="flex justify-end gap-2">
                                <Button variant="outline" onClick={() => setConfirmando(false)} disabled={trabajando}>Cancelar</Button>
                                <Button onClick={repartir} disabled={trabajando} className="gap-2">
                                    {trabajando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />}
                                    Sí, repartir
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className="flex justify-end">
                            <Button onClick={() => setConfirmando(true)} disabled={!resumen.cuantos || resumen.total <= 0} className="gap-2">
                                <Coins className="h-4 w-4" />
                                Repartir a {resumen.cuantos || ''} {resumen.cuantos === 1 ? 'marcado' : 'marcados'}
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

function EtiquetaEstado({ s }) {
    const base = 'text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap';
    if (s.estado === 'repartido') return <span className={`${base} bg-emerald-100 text-emerald-800`}>Repartido {pesos(s.repartido)}</span>;
    if (s.estado === 'con-ajuste') return <span className={`${base} bg-sky-100 text-sky-800`}>Con ajuste · aporte {pesos(s.aporteAnual)}</span>;
    if (s.estado === 'con-deuda') return <span className={`${base} bg-amber-100 text-amber-900`}>Descuenta penalización primero</span>;
    return <span className={`${base} bg-gray-100 text-gray-700`}>Pendiente</span>;
}
