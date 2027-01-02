import React, { useState, useEffect, Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../config/api';
import { useUi, useConfirmar } from '../../context/UiContext';
import LoanCapacityWidget from '../../components/admin/LoanCapacityWidget';
import LoanBoardVotingPanel from '../../components/LoanBoardVotingPanel';
import CuotasProyectadas from '../../components/CuotasProyectadas';
import EditarSolicitud from '../../components/EditarSolicitud';
import DetalleCuotasPrestamo from '../../components/admin/DetalleCuotasPrestamo';
import MultiSelect from '../../components/ui/MultiSelect';
import { Button } from '../../components/ui/Button';
import {
    ClipboardCheck, Loader2, Clock, Users, Calendar,
    Vote, Calculator, Inbox, History, Banknote, ShieldCheck, ChevronDown, ListChecks
} from 'lucide-react';
import { pesos } from '../../utils/pesos';
import BarraFiltros, { contarFiltros, CampoBusqueda } from '../../components/ui/BarraFiltros';

const fmt = pesos;
const fmtFecha = (d) => d ? new Date(d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

const ESTADO_BADGE = {
    approved: { label: 'Aprobada', className: 'bg-emerald-100 text-emerald-700' },
    disbursed: { label: 'Desembolsada', className: 'bg-blue-100 text-blue-700' },
    rejected: { label: 'Rechazada', className: 'bg-red-100 text-red-700' },
};
const DECISIONES = ['approved', 'disbursed', 'rejected'];

// Resumen del Historial (15 dic 2026): una tarjeta por decisión con cuántas y cuánto suman. Tocarla filtra la tabla
// (mismo estado que el filtro «Decisión», de selección múltiple). En Pendientes: cuántas, cuánto y cuántas van a votación.
const TarjetaResumen = ({ titulo, valor, detalle, activa, onClick, acento }) => {
    const Tag = onClick ? 'button' : 'div';
    return (
        <Tag type={onClick ? 'button' : undefined} onClick={onClick} aria-pressed={onClick ? !!activa : undefined}
            className={`text-left rounded-2xl border-2 bg-white px-4 py-3 transition-all ${activa ? 'border-brand-primary shadow-md shadow-brand-primary/10' : 'border-gray-100 hover:border-brand-primary/30'} ${onClick ? 'cursor-pointer' : ''}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 flex items-center gap-1.5">
                {acento && <span className="h-2 w-2 rounded-full" style={{ background: acento }} aria-hidden="true" />}{titulo}
            </p>
            <p className="text-xl font-bold tabular-nums text-gray-900 leading-tight mt-0.5">{valor}</p>
            {detalle && <p className="text-[11px] text-gray-500 mt-0.5">{detalle}</p>}
        </Tag>
    );
};

const LoanApprovalsPage = () => {
    const navigate = useNavigate();
    const { toast } = useUi();
    const confirmar = useConfirmar();
    const [viewMode, setViewMode] = useState('pending'); // 'pending' | 'history'
    const [requests, setRequests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedId, setSelectedId] = useState(null);
    const [analysis, setAnalysis] = useState(null);
    const [loadingAnalysis, setLoadingAnalysis] = useState(false);
    const [aprobando, setAprobando] = useState(false);
    const [notaGerente, setNotaGerente] = useState('');
    // Filtros (no existían): buscar el socio y, en el Historial, la decisión. Recortan la lista y el detalle.
    const [busqueda, setBusqueda] = useState('');
    const [estadoHist, setEstadoHist] = useState([]); // selección múltiple (antes un solo valor)
    // Solicitud del Historial cuyo detalle de cuotas está abierto (se abre tocando el nombre del socio).
    const [cuotasAbiertas, setCuotasAbiertas] = useState(null);

    const fetchRequests = async (keepSelection = true) => {
        setLoading(true);
        try {
            const statusParam = viewMode === 'pending' ? 'pending' : 'approved,rejected,disbursed';
            const res = await api.get('/admin/loan-requests', { params: { status: statusParam } });
            const data = res.data?.data || [];
            setRequests(data);
            setSelectedId(prev => (keepSelection && prev && data.some(r => r.id === prev)) ? prev : (data[0]?.id ?? null));
        } catch (err) {
            console.error(err);
            toast.error('Error al cargar solicitudes de préstamo.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { setCuotasAbiertas(null); fetchRequests(false); }, [viewMode]); // eslint-disable-line react-hooks/exhaustive-deps

    const nombreDe = (r) => {
        const c = r?.Client;
        return `${c?.name || ''} ${c?.surname1 || ''} ${c?.surname2 || ''} ${c?.cedula || ''}`.toLowerCase();
    };
    const q = busqueda.trim().toLowerCase();
    const visibles = requests.filter(r =>
        (!q || nombreDe(r).includes(q)) &&
        (viewMode !== 'history' || !estadoHist.length || estadoHist.includes(r.status))
    );
    const nFiltros = contarFiltros(busqueda, viewMode === 'history' ? estadoHist : []);
    const limpiarFiltros = () => { setBusqueda(''); setEstadoHist([]); };
    const alternarDecision = (k) => setEstadoHist(prev => prev.includes(k) ? prev.filter(x => x !== k) : [...prev, k]);
    // Las tarjetas cuentan sobre la búsqueda pero no sobre la decisión: así muestran el reparto completo y sirven de filtro.
    const porBusqueda = requests.filter(r => !q || nombreDe(r).includes(q));
    const sumaDe = (arr) => arr.reduce((t, r) => t + (parseFloat(r.amount) || 0), 0);
    const resumenDecision = DECISIONES.map(k => {
        const arr = porBusqueda.filter(r => r.status === k);
        return { k, n: arr.length, monto: sumaDe(arr) };
    });

    // El detalle sólo muestra una solicitud que siga en la lista filtrada.
    const selected = visibles.find(r => r.id === selectedId) || null;

    useEffect(() => {
        if (!selected || viewMode !== 'pending') { setAnalysis(null); return; }
        setAnalysis(null);
        setLoadingAnalysis(true);
        api.get(`/admin/clients/${selected.clientId}/loan-capacity`)
            .then(res => setAnalysis(res.data))
            .catch(() => {})
            .finally(() => setLoadingAnalysis(false));
    }, [selected?.id, viewMode]); // eslint-disable-line react-hooks/exhaustive-deps

    const nombreSocio = (r) => {
        const c = r?.Client;
        if (!c) return 'Socio';
        return `${c.name || ''} ${c.surname1 || ''} ${c.surname2 || ''}`.trim() || c.cedula || 'Socio';
    };

    // El gerente decide solo: la solicitud pasa al Historial como aprobada y sigue el flujo
    // normal (Desembolsar). Los votos ya emitidos se conservan como registro.
    const aprobarComoGerente = async () => {
        const votos = selected?.BoardVotes || [];
        const enContra = votos.filter(v => v.decision === 'rejected').length;
        const aviso = `¿Aprobar ${fmt(selected.amount)} para ${nombreSocio(selected)} como gerente, sin esperar a la Junta?` +
            (enContra ? `\n\nAtención: ${enContra} miembro(s) de la Junta ya votaron en contra.` : '');
        if (!(await confirmar({ title: 'Aprobar como gerente', message: aviso, confirmLabel: 'Aprobar' }))) return;
        setAprobando(true);
        try {
            await api.put(`/admin/loan-requests/${selected.id}/aprobar-gerente`, { note: notaGerente.trim() || undefined });
            setNotaGerente('');
            toast.success('Solicitud aprobada. Ya está en el Historial, lista para desembolsar.');
            fetchRequests(false);
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo registrar la aprobación.');
        } finally {
            setAprobando(false);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <p className="text-gray-500 text-sm mt-1">
                    {viewMode === 'pending'
                        ? 'Solicitudes enviadas por los socios desde Solicitud de Préstamos, pendientes de tu decisión.'
                        : 'Solicitudes ya revisadas: quién las aprobó o rechazó, cuándo, y con qué nota.'}
                </p>
            </div>

            <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1">
                <button onClick={() => setViewMode('pending')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${viewMode === 'pending' ? 'bg-white text-brand-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                    Pendientes
                </button>
                <button onClick={() => setViewMode('history')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors flex items-center gap-1.5 ${viewMode === 'history' ? 'bg-white text-brand-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                    <History className="h-3.5 w-3.5" /> Historial
                </button>
            </div>

            <BarraFiltros
                activos={nFiltros}
                onLimpiar={limpiarFiltros}
                nota={nFiltros > 0 ? `${visibles.length} de ${requests.length} solicitudes` : undefined}
            >
                <CampoBusqueda value={busqueda} onChange={setBusqueda} placeholder="Socio o cédula…" label="Buscar socio o cédula" />
                {viewMode === 'history' && (
                    <MultiSelect
                        label="Decisión"
                        icon={ListChecks}
                        selected={estadoHist}
                        onChange={setEstadoHist}
                        options={resumenDecision.map(d => ({ value: d.k, label: ESTADO_BADGE[d.k].label, hint: String(d.n) }))}
                    />
                )}
            </BarraFiltros>

            {!loading && requests.length > 0 && (viewMode === 'history' ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <TarjetaResumen titulo="Revisadas" valor={porBusqueda.length} detalle={fmt(sumaDe(porBusqueda))}
                        activa={estadoHist.length === 0} onClick={() => setEstadoHist([])} />
                    {resumenDecision.map(d => (
                        <TarjetaResumen key={d.k} titulo={ESTADO_BADGE[d.k].label} valor={d.n} detalle={fmt(d.monto)}
                            acento={d.k === 'approved' ? '#059669' : d.k === 'disbursed' ? '#2563eb' : '#dc2626'}
                            activa={estadoHist.includes(d.k)} onClick={() => alternarDecision(d.k)} />
                    ))}
                </div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <TarjetaResumen titulo="Pendientes" valor={porBusqueda.length} detalle="Esperan tu decisión" />
                    <TarjetaResumen titulo="Monto solicitado" valor={fmt(sumaDe(porBusqueda))} detalle="Suma de las pendientes" />
                    <TarjetaResumen titulo="Van a votación" valor={porBusqueda.filter(r => r.requiresVote).length}
                        detalle="Superan el cupo de aprobación directa" acento="#d97706" />
                </div>
            ))}

            {viewMode === 'history' ? (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    {loading ? (
                        <div className="flex items-center justify-center py-12 gap-2 text-brand-primary">
                            <Loader2 className="h-5 w-5 animate-spin" />
                            <span className="text-sm">Cargando...</span>
                        </div>
                    ) : visibles.length === 0 ? (
                        <div className="text-center py-12 text-gray-400 px-4">
                            <History className="h-10 w-10 mx-auto mb-2 opacity-30" />
                            <p className="text-sm font-medium">{requests.length === 0 ? 'Aún no hay solicitudes revisadas.' : 'Ninguna solicitud coincide con los filtros.'}</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider">
                                    <tr>
                                        <th className="px-4 py-3 text-left">Socio <span className="normal-case font-normal text-gray-500">· toca para ver cuotas</span></th>
                                        <th className="px-4 py-3 text-right">Monto</th>
                                        <th className="px-4 py-3 text-center">Cuotas</th>
                                        <th className="px-4 py-3 text-center">Estado</th>
                                        <th className="px-4 py-3 text-left">Votos de la Junta</th>
                                        <th className="px-4 py-3 text-left">Cuenta destino</th>
                                        <th className="px-4 py-3 text-left">Fecha decisión</th>
                                        <th className="px-4 py-3 text-center">Acción</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {visibles.map(r => {
                                        const badge = ESTADO_BADGE[r.status] || ESTADO_BADGE.rejected;
                                        const votos = r.BoardVotes || [];
                                        const abierta = cuotasAbiertas === r.id;
                                        return (
                                            <Fragment key={r.id}>
                                            <tr className={abierta ? 'bg-brand-primary/[0.06]' : 'hover:bg-gray-50/60'}>
                                                <td className="px-4 py-3">
                                                    <button type="button" onClick={() => setCuotasAbiertas(abierta ? null : r.id)}
                                                        aria-expanded={abierta} aria-controls={`cuotas-${r.id}`}
                                                        className="group flex items-center gap-1.5 text-left font-semibold text-brand-primary hover:text-brand-dark">
                                                        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
                                                        <span className="underline decoration-brand-primary/30 underline-offset-2 group-hover:decoration-brand-primary">{nombreSocio(r)}</span>
                                                    </button>
                                                    {r.Client?.cedula && <p className="pl-5 text-[11px] text-gray-500 tabular-nums">C.C. {r.Client.cedula}</p>}
                                                </td>
                                                <td className="px-4 py-3 text-right tabular-nums">{fmt(r.amount)}</td>
                                                <td className="px-4 py-3 text-center tabular-nums">{r.installments}</td>
                                                <td className="px-4 py-3 text-center">
                                                    <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-full ${badge.className}`}>
                                                        {badge.label}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    {votos.length === 0 ? <span className="text-gray-300">—</span> : (
                                                        <div className="flex flex-wrap gap-1">
                                                            {votos.map(v => (
                                                                <span key={v.id}
                                                                    title={`${v.Voter?.name || ''} ${v.Voter?.surname1 || ''} (${v.Voter?.cargo || ''}): ${v.decision === 'approved' ? 'aprobó' : 'rechazó'}${v.note ? ' — ' + v.note : ''}`}
                                                                    className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded-full cursor-help ${
                                                                        v.decision === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                                                                    }`}>
                                                                    {(v.Voter?.cargo || v.Voter?.name || '?').slice(0, 2).toUpperCase()}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    {(r.banco || r.cuentaAhorros) ? (
                                                        <div className="text-xs leading-tight">
                                                            <p className="font-semibold text-gray-700">{r.banco || '—'}</p>
                                                            <p className="text-gray-500 tabular-nums">{r.cuentaAhorros || '—'}</p>
                                                            {r.observaciones && (
                                                                <p className="text-gray-400 italic truncate max-w-[180px] cursor-help" title={r.observaciones}>
                                                                    "{r.observaciones}"
                                                                </p>
                                                            )}
                                                        </div>
                                                    ) : <span className="text-gray-300">—</span>}
                                                </td>
                                                <td className="px-4 py-3 text-gray-500">{fmtFecha(r.reviewedAt)}</td>
                                                <td className="px-4 py-3 text-center">
                                                    {r.status === 'approved' && (
                                                        <Button size="sm" onClick={() => navigate(`/admin/loans?prefillRequestId=${r.id}`)}>
                                                            <Banknote className="mr-1.5 h-3.5 w-3.5" /> Desembolsar
                                                        </Button>
                                                    )}
                                                    {r.status === 'disbursed' && r.DisbursedLoan?.idVm && (
                                                        <span className="text-[11px] font-semibold text-blue-600">{r.DisbursedLoan.idVm}</span>
                                                    )}
                                                </td>
                                            </tr>
                                            {abierta && (
                                                <tr id={`cuotas-${r.id}`}>
                                                    <td colSpan={8} className="px-4 pb-5 pt-1 bg-brand-primary/[0.03]">
                                                        <DetalleCuotasPrestamo solicitud={r} nombre={nombreSocio(r)} onCerrar={() => setCuotasAbiertas(null)} />
                                                    </td>
                                                </tr>
                                            )}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5">
                {/* ── Lista de solicitudes pendientes ── */}
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
                        <p className="text-xs font-black uppercase tracking-widest text-gray-500">
                            Pendientes ({nFiltros > 0 ? `${visibles.length} de ${requests.length}` : requests.length})
                        </p>
                    </div>
                    {loading ? (
                        <div className="flex items-center justify-center py-12 gap-2 text-brand-primary">
                            <Loader2 className="h-5 w-5 animate-spin" />
                            <span className="text-sm">Cargando...</span>
                        </div>
                    ) : visibles.length === 0 ? (
                        <div className="text-center py-12 text-gray-400 px-4">
                            <Inbox className="h-10 w-10 mx-auto mb-2 opacity-30" />
                            <p className="text-sm font-medium">{requests.length === 0 ? 'No hay solicitudes pendientes.' : 'Ninguna solicitud coincide con la búsqueda.'}</p>
                        </div>
                    ) : (
                        <div className="max-h-[70vh] overflow-y-auto divide-y divide-gray-50">
                            {visibles.map(r => (
                                <button
                                    key={r.id}
                                    onClick={() => setSelectedId(r.id)}
                                    className={`w-full text-left px-4 py-3.5 transition-colors ${r.id === selectedId ? 'bg-brand-primary/10' : 'hover:bg-gray-50'}`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <p className={`text-sm font-bold truncate ${r.id === selectedId ? 'text-brand-primary' : 'text-gray-800'}`}>
                                                {nombreSocio(r)}
                                            </p>
                                            <p className="text-xs text-gray-500 mt-0.5">{fmt(r.amount)} · {r.installments} cuota(s)</p>
                                        </div>
                                        {r.requiresVote && (
                                            <span className="flex-shrink-0 text-[10px] font-black uppercase bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full flex items-center gap-1">
                                                <Vote className="h-2.5 w-2.5" /> Votación
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 mt-1">
                                        <p className="text-[10px] text-gray-400 flex items-center gap-1">
                                            <Calendar className="h-2.5 w-2.5" /> {fmtFecha(r.createdAt)}
                                        </p>
                                        <span className="text-[10px] font-bold text-gray-400">
                                            {(r.BoardVotes || []).length}/3 votaron
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* ── Detalle de la solicitud seleccionada ── */}
                <div className="space-y-4">
                    {!selected ? (
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-12 text-center text-gray-400">
                            <ClipboardCheck className="h-10 w-10 mx-auto mb-3 opacity-25" />
                            <p className="text-sm font-medium">Selecciona una solicitud para evaluarla.</p>
                        </div>
                    ) : (
                        <>
                            {/* Simulación solicitada por el socio */}
                            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                                <div className="bg-gradient-to-r from-brand-primary to-emerald-700 px-5 py-4 flex items-center gap-3">
                                    <div className="bg-white/20 rounded-xl p-2"><Calculator className="h-5 w-5 text-white" /></div>
                                    <div>
                                        <h3 className="text-white font-bold text-base">Simulación solicitada por {nombreSocio(selected)}</h3>
                                        <p className="text-emerald-200 text-xs">Enviada el {fmtFecha(selected.createdAt)} · foto del perfil en ese momento</p>
                                    </div>
                                </div>
                                <div className="p-5 grid grid-cols-2 md:grid-cols-4 gap-3">
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Monto</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{fmt(selected.amount)}</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Plazo</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{selected.installments} cuota(s)</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Tasa</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{Number(selected.monthlyRate).toFixed(1)}% m</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Primera cuota</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{fmt(selected.firstInstallment)}</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Última cuota</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{fmt(selected.lastInstallment)}</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Total intereses</p>
                                        <p className="text-base font-black text-amber-600 tabular-nums">{fmt(selected.totalInterest)}</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Total a pagar</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{fmt(selected.totalToPay)}</p>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Fin estimado</p>
                                        <p className="text-base font-black text-gray-800 tabular-nums">{fmtFecha(selected.estimatedEndDate)}</p>
                                    </div>
                                    <div className="col-span-2 flex items-center gap-3 bg-blue-50 rounded-xl p-3">
                                        <Users className="h-4 w-4 text-blue-600 flex-shrink-0" />
                                        <div>
                                            <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Score al pedir</p>
                                            <p className="text-sm font-black text-blue-800">{selected.scoreAtRequest != null ? `${selected.scoreAtRequest}/100` : '—'}</p>
                                        </div>
                                    </div>
                                    <div className="col-span-2 flex items-center gap-3 bg-emerald-50 rounded-xl p-3">
                                        <Clock className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                                        <div>
                                            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Cupo disponible al pedir</p>
                                            <p className="text-sm font-black text-emerald-800">{selected.availableCapacityAtRequest != null ? fmt(selected.availableCapacityAtRequest) : '—'}</p>
                                        </div>
                                    </div>
                                    {selected.requiresVote && (
                                        <div className="col-span-2 md:col-span-4 flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3">
                                            <Vote className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
                                            <p className="text-xs text-amber-800 leading-snug">
                                                El monto solicitado superaba el cupo de aprobación directa (3× ahorro) de este socio en el momento de pedirlo. Revisa con cuidado antes de decidir.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Datos para el desembolso — banco, cuenta y observaciones que el
                                socio indicó al solicitar. La Junta los necesita a la vista tanto
                                para votar como, ya aprobada, para hacer el desembolso real. */}
                            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                                <div className="bg-gradient-to-r from-blue-600 to-blue-500 px-5 py-4 flex items-center gap-3">
                                    <div className="bg-white/20 rounded-xl p-2"><Banknote className="h-5 w-5 text-white" /></div>
                                    <div>
                                        <h3 className="text-white font-bold text-base">Datos para el desembolso</h3>
                                        <p className="text-blue-100 text-xs">Indicados por {nombreSocio(selected)} al solicitar el préstamo</p>
                                    </div>
                                </div>
                                <div className="p-5 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="bg-gray-50 rounded-xl p-3">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Banco</p>
                                            <p className="text-sm font-black text-gray-800">{selected.banco || '—'}</p>
                                        </div>
                                        <div className="bg-gray-50 rounded-xl p-3">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Número de cuenta</p>
                                            <p className="text-sm font-black text-gray-800 tabular-nums">{selected.cuentaAhorros || '—'}</p>
                                        </div>
                                    </div>
                                    <div className="bg-gray-50 rounded-xl p-3">
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Observaciones del socio</p>
                                        <p className="text-sm text-gray-700 whitespace-pre-wrap">{selected.observaciones || '—'}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Análisis de viabilidad en vivo (situación actual del socio) */}
                            <LoanCapacityWidget analysis={analysis} loading={loadingAnalysis} />

                            {/* Las cuotas concretas que tendría el crédito: es sobre ellas que se vota,
                                no sobre un monto y un plazo sueltos. Abiertas mientras está pendiente,
                                que es cuando hay que mirarlas; plegadas en el histórico. */}
                            <CuotasProyectadas
                                cronograma={selected.cronograma}
                                abiertoPorDefecto={selected.status === 'pending'}
                            />

                            {/* Votación de la Junta Administrativa (gerente, subgerente, tesorera) */}

                            <EditarSolicitud
                                solicitud={selected}
                                votosEmitidos={(selected.BoardVotes || []).length}
                                onGuardado={() => fetchRequests(true)}
                            />

                            <LoanBoardVotingPanel request={selected} onVoted={() => fetchRequests(false)} />

                            {selected.status === 'pending' && (
                                <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-5 space-y-3">
                                    <div className="flex items-start gap-2.5">
                                        <ShieldCheck className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                                        <div>
                                            <h3 className="text-sm font-black text-gray-800">Aprobar como Gerente</h3>
                                            <p className="text-xs text-gray-500 leading-snug mt-0.5">
                                                Aprueba la solicitud sin esperar los votos de la Junta ({(selected.BoardVotes || []).length}/3 han votado). Pasa al Historial como aprobada y desde allí se desembolsa. Los votos ya emitidos se conservan y la aprobación queda auditada.
                                            </p>
                                        </div>
                                    </div>
                                    <textarea value={notaGerente} onChange={e => setNotaGerente(e.target.value)} rows={2} maxLength={500}
                                        placeholder="Nota opcional (motivo de la aprobación directa)"
                                        className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm focus:border-amber-500 focus:outline-none resize-none" />
                                    <button onClick={aprobarComoGerente} disabled={aprobando}
                                        className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold text-sm py-2.5 rounded-xl transition-colors">
                                        {aprobando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                                        Aprobar como Gerente
                                    </button>
                                </div>
                            )}
                            <p className="text-[10px] text-gray-400 leading-relaxed px-1">
                                El banco/cuenta de arriba son los que el socio indicó al pedir el préstamo — verifícalos con él antes de desembolsar. El registro formal (id_VM) se crea después, por separado, desde "Nuevo Desembolso" en Gestión de Préstamos, una vez la solicitud quede aprobada por los 3.
                            </p>
                        </>
                    )}
                </div>
            </div>
            )}
        </div>
    );
};

export default LoanApprovalsPage;
