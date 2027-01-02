import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../../config/api';
import { calcVerdict, calcScore } from '../../utils/loanCapacity';
import { useVisibilidad } from '../../context/VisibilidadContext';
import { COLOMBIAN_BANKS_WITH_OTHER } from '../../utils/banks';
import { useUi } from '../../context/UiContext';
import CupoCredito from '../../components/user/CupoCredito';
import PlanPagosTabla from '../../components/user/PlanPagosTabla';
import { BarraSegmentada } from '../../components/charts/ChartKit';
import { COLOR_CONCEPTO, COLOR_MARCA } from '../../utils/graficos';
import { planDePagos } from '../../utils/planPagos';
import {
    Scale,
    Loader2,
    Calculator,
    Sparkles,
    CalendarClock,
    CheckCircle,
    AlertTriangle,
    Lock,
    Info,
    Vote,
    Send,
    Clock,
    XCircle,
    TrendingDown,
} from 'lucide-react';
import { pesos, miles } from '../../utils/pesos';

/**
 * Solicitud de Préstamos (antes «Simulador de Préstamo», en beta).
 *
 * Tres pasos en el orden en que el socio decide: simula el monto y el plazo,
 * revisa el plan de pagos cuota a cuota (abono a capital, interés y cuota a
 * pagar) y envía la solicitud al comité. Arriba, el score y el cupo que
 * enmarcan cuánto puede pedir.
 *
 * Las cuotas salen de utils/planPagos.js, la misma aritmética con que el
 * servidor arma el cronograma real (services/amortizacion.js).
 */

const fmt = pesos;
const MESES_ABR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fmtFecha = (d) => d ? `${d.getDate()} ${MESES_ABR[d.getMonth()]} ${d.getFullYear()}` : '—';
const deISO = (iso) => { const [a, m, d] = String(iso).split('-').map(Number); return new Date(a, m - 1, d); };
const mesAnio = (iso) => { const d = deISO(iso); return `${MESES_LARGOS[d.getMonth()]} de ${d.getFullYear()}`; };
const coma = (n, dec = 1) => Number(n).toFixed(dec).replace('.', ',');

// Respaldo si el backend no envía tasas: las vigentes en los créditos activos del fondo.
// El valor oficial vive en AppSettings (tasasInteresVigentes) y llega en el análisis.
const TASAS_FALLBACK = [1.4, 1.6];

// ── Gauge semicircular del score (0-100) ─────────────────────────────
const ScoreGauge = ({ score, nivel, color }) => {
    const C = 219.9; // longitud del arco semicircular r=70
    const filled = Math.max(0, Math.min(100, score)) / 100 * C;
    const strokeColor = { green: '#059669', emerald: '#10b981', yellow: '#eab308', amber: '#f59e0b', red: '#dc2626' }[color] || '#059669';
    return (
        <div className="relative w-full max-w-[240px] mx-auto">
            <svg viewBox="0 0 180 100" className="w-full">
                <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" stroke="#f1f5f9" strokeWidth="14" strokeLinecap="round" />
                <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" stroke={strokeColor} strokeWidth="14" strokeLinecap="round"
                    strokeDasharray={`${filled} ${C}`} style={{ transition: 'stroke-dasharray .8s ease' }} />
            </svg>
            <div className="absolute inset-x-0 bottom-0 text-center">
                <p className="text-4xl font-black leading-none" style={{ color: strokeColor }}>{score}</p>
                <p className="text-[10px] font-black uppercase tracking-widest mt-0.5" style={{ color: strokeColor }}>{nivel}</p>
            </div>
        </div>
    );
};

// Número de paso: la pantalla sí es una secuencia (simula → revisa → envía).
const Paso = ({ n, claro = false }) => (
    <span aria-hidden="true"
        className={`h-6 w-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${claro ? 'bg-white text-brand-primary' : 'bg-brand-primary text-white'}`}>
        {n}
    </span>
);

// Una cifra del resultado de la simulación
const Cifra = ({ titulo, valor, children }) => (
    <div className="bg-gray-50 rounded-xl p-3">
        <p className="text-xs font-semibold text-gray-500">{titulo}</p>
        <p className="text-lg font-black text-gray-900 tabular-nums leading-tight mt-0.5">{valor}</p>
        {children && <div className="text-[11px] text-gray-500 mt-1 leading-snug">{children}</div>}
    </div>
);

// ── Acciones del coach por componente del score ──────────────────────
const accionCoach = (comp, a) => {
    switch (comp.key) {
        case 'capacidad':
            return a.totalDeudaPendiente > 0
                ? 'Cada cuota que pagas libera cupo; también puedes subir tu ahorro para ampliar el techo 3×.'
                : 'Aumenta tu ahorro acumulado: cada peso ahorrado suma $3 a tu cupo máximo.';
        case 'cumplimiento':
            return a.enMoraActual
                ? 'Regulariza tus cuotas vencidas: al quedar al día recuperas este componente completo.'
                : 'Paga cada cuota en o antes de la fecha límite para conservar tu historial limpio.';
        case 'antiguedad':
            return `Este puntaje crece solo con el tiempo: +0,42 pts por mes hasta los 24 meses de permanencia.`;
        case 'lealtad':
            return 'Termina de pagar tu(s) crédito(s) a satisfacción: cada crédito saldado suma 2 pts (máximo 3 créditos).';
        case 'constancia':
            return `Ahorra todos los meses y acerca tu promedio (${fmt(a.promedioAhorroMensual || 0)}) al referente de ${fmt(a.referenteConstancia || 200000)} definido por el comité.`;
        case 'penalizaciones':
            return 'Consigna tu ahorro mensual antes de la fecha límite: los recargos por atraso restan puntos.';
        default:
            return '';
    }
};

const SolicitudPrestamoPage = () => {
    const submenu = useSubmenu('solicitud');
    const { esVisible } = useVisibilidad();
    const { toast } = useUi();
    const [analysis, setAnalysis] = useState(null);
    const [scoreHistory, setScoreHistory] = useState([]);
    const [loading, setLoading] = useState(true);
    const [montoRaw, setMontoRaw] = useState('');
    const [plazo, setPlazo] = useState(6);
    const [tasa, setTasa] = useState(TASAS_FALLBACK[0]);
    const [loanRequests, setLoanRequests] = useState([]);
    const [submittingRequest, setSubmittingRequest] = useState(false);
    const [banco, setBanco] = useState('');
    const [cuentaAhorros, setCuentaAhorros] = useState('');
    const [observaciones, setObservaciones] = useState('');

    const fetchLoanRequests = async () => {
        try {
            const res = await api.get('/admin/my/loan-requests');
            setLoanRequests(res.data?.data || []);
        } catch (err) {
            console.error(err);
        }
    };

    useEffect(() => {
        const fetchAll = async () => {
            try {
                const [capRes, histRes] = await Promise.allSettled([
                    api.get('/admin/my/loan-capacity'),
                    api.get('/admin/my/score-history'),
                ]);
                if (capRes.status === 'fulfilled') {
                    setAnalysis(capRes.value.data);
                    // La tasa del socio manda (regla de devoluciones); las vigentes son respaldo
                    const d = capRes.value.data;
                    if (d?.tasaAsignada > 0) {
                        setTasa(d.tasaAsignada);
                    } else if (Array.isArray(d?.tasasVigentes) && d.tasasVigentes.length > 0) {
                        setTasa(d.tasasVigentes[0]);
                    }
                } else {
                    toast.error('Error al cargar tu análisis de capacidad.');
                }
                if (histRes.status === 'fulfilled') {
                    setScoreHistory(histRes.value.data?.data || []);
                }
            } finally {
                setLoading(false);
            }
        };
        fetchAll();
        fetchLoanRequests();
    }, [toast]);

    const hoy = useMemo(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }, []);

    const v = useMemo(() => analysis ? calcVerdict(analysis, { audience: 'user' }) : null, [analysis]);

    // Evolución del score: cada snapshot guarda los INSUMOS y acá se recalcula
    // con calcScore (misma fórmula que el score actual — fuente única)
    const evolucion = useMemo(() => scoreHistory
        .map(h => {
            const s = calcScore(h.datos);
            return s ? { anio: h.anio, mes: h.mes, score: s.score, color: s.color } : null;
        })
        .filter(Boolean), [scoreHistory]);

    // ── Simulación: plan de pagos del fondo + lo que significa para el cupo ──
    const sim = useMemo(() => {
        const monto = Number(String(montoRaw).replace(/\D/g, '')) || 0;
        if (!v || monto <= 0) return null;
        const plan = planDePagos({ monto, cuotas: plazo, tasa, desde: hoy });
        if (!plan) return null;
        const fechaFin = deISO(plan.fechaUltima);
        const nuevaDeuda = (analysis.totalDeudaPendiente || 0) + monto;
        const nuevoDisponible = v.montoMaxSinVotacion - nuevaDeuda;
        const nuevoApalancamiento = analysis.ahorroTotal > 0 ? (nuevaDeuda / analysis.ahorroTotal) * 100 : 0;
        const cruzaFinAnio = fechaFin > new Date(hoy.getFullYear(), 11, 31);
        const compromisoNoRetiro = plazo > 12 && cruzaFinAnio;

        let estado, titulo, detalle;
        if (analysis.enMoraActual) {
            estado = 'mora';
            titulo = 'No viable: tienes cuotas en mora';
            detalle = 'Ningún nuevo desembolso es posible con mora EP activa. Regulariza tus pagos primero.';
        } else if (monto > Math.max(0, v.capacidadDisponible)) {
            estado = 'votacion';
            titulo = 'Requiere votación del fondo';
            detalle = `El monto supera tu cupo disponible (${fmt(Math.max(0, v.capacidadDisponible))}). La asamblea debe aprobarlo caso a caso.`;
        } else {
            estado = 'ok';
            titulo = 'Dentro de tu cupo: aprobación directa';
            detalle = `El monto cabe en tu capacidad disponible (${fmt(v.capacidadDisponible)}) y no necesita votación.`;
        }
        return {
            monto, n: plazo, plan,
            nuevaDeuda, nuevoDisponible, nuevoApalancamiento,
            compromisoNoRetiro, estado, titulo, detalle,
        };
    }, [montoRaw, plazo, tasa, v, analysis, hoy]);

    // ── Coach: componentes con puntos por ganar, ordenados por potencial ──
    const coach = useMemo(() => {
        if (!v?.score) return [];
        return v.score.componentes
            .map(c => ({
                ...c,
                potencial: c.key === 'penalizaciones' ? Math.abs(Math.min(0, c.pts)) : Math.max(0, c.max - c.pts),
            }))
            .filter(c => c.potencial >= 0.5)
            .sort((a, b) => b.potencial - a.potencial);
    }, [v]);

    // Tasa Efectiva Anual: equivalente anualizado de la tasa mensual (interés compuesto)
    const tasaEfectivaAnual = (Math.pow(1 + tasa / 100, 12) - 1) * 100;

    const pendingRequest = loanRequests.find(r => r.status === 'pending');
    const latestRequest = loanRequests[0] || null;

    const handleSolicitarPrestamo = async () => {
        if (!sim) return;
        if (!banco || !cuentaAhorros.trim()) {
            toast.error('Selecciona tu banco e ingresa tu número de cuenta de ahorros.');
            return;
        }
        if (!observaciones.trim()) {
            toast.error('Por favor agrega una observación (ej: Cuenta de Ahorros, Cédula, etc.).');
            return;
        }
        setSubmittingRequest(true);
        try {
            const { plan } = sim;
            await api.post('/admin/my/loan-requests', {
                amount: sim.monto,
                installments: sim.n,
                monthlyRate: tasa,
                firstInstallment: plan.primeraCuota,
                lastInstallment: plan.ultimaCuota,
                totalInterest: plan.totalInteres,
                totalToPay: plan.totalAPagar,
                estimatedEndDate: plan.fechaUltima,
                scoreAtRequest: v?.score?.score ?? null,
                availableCapacityAtRequest: v?.capacidadDisponible ?? null,
                requiresVote: sim.estado === 'votacion',
                banco,
                cuentaAhorros: cuentaAhorros.trim(),
                observaciones: observaciones.trim(),
            });
            toast.success('Tu solicitud fue enviada. El comité del fondo la revisará pronto.');
            await fetchLoanRequests();
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo enviar la solicitud.');
        } finally {
            setSubmittingRequest(false);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[300px] gap-4">
                <Loader2 className="h-10 w-10 animate-spin text-brand-primary/40" />
                <p className="text-sm text-gray-400 font-semibold animate-pulse">Analizando tu perfil...</p>
            </div>
        );
    }

    if (!analysis || !v) {
        return (
            <div className="text-center py-16 text-gray-400">
                <Scale className="h-12 w-12 mx-auto mb-3 opacity-25" />
                <p className="text-sm font-medium">No se pudo cargar el análisis de capacidad.</p>
            </div>
        );
    }

    const plan = sim?.plan;

    return (
        <div className="space-y-6 pb-10">
            {/* El título («Solicitud de Préstamos») lo pone el layout */}
            <p className="text-gray-600 text-sm">
                Simula tu crédito, revisa cuánto pagas cada mes y envía tu solicitud al comité. Datos al {fmtFecha(hoy)}.
            </p>

            <SubmenuPagina sub={submenu} />

            <PanelTema sub={submenu} id="pedir">
            {/* Score + cupo: lo que enmarca cuánto puedes pedir */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col items-center justify-center">
                    <p className="text-xs font-semibold text-gray-500 mb-2">Tu score de crédito</p>
                    {v.score && <ScoreGauge score={v.score.score} nivel={v.score.nivel} color={v.score.color} />}
                    <p className="text-[11px] text-gray-400 mt-3 text-center">de 100 puntos, 6 componentes</p>
                    {evolucion.length > 0 && (
                        <div className="w-full mt-4 pt-3 border-t border-gray-50">
                            <p className="text-[11px] font-semibold text-gray-500 mb-2 text-center">Evolución mensual</p>
                            {/* Las barras se reparten el ancho de la tarjeta: con un ancho fijo, 12 meses no cabían cerca
                                de 1024 px. Con más de 8 meses se rotula uno sí y uno no, contando desde el último. */}
                            <div className="flex items-end justify-center gap-1 h-14" role="img"
                                aria-label={`Tu score por mes: ${evolucion.map(p => `${MESES_ABR[p.mes - 1]} ${p.anio}, ${p.score}`).join('; ')}`}>
                                {evolucion.map((p, i) => {
                                    const desdeElUltimo = evolucion.length - 1 - i;
                                    const conRotulo = evolucion.length <= 8 || desdeElUltimo % 2 === 0;
                                    return (
                                        <div key={`${p.anio}-${p.mes}`} className="flex min-w-0 max-w-6 flex-1 flex-col items-center gap-1" title={`${MESES_ABR[p.mes - 1]} ${p.anio}: ${p.score} pts`}>
                                            <div
                                                className={`w-full max-w-4 rounded-t ${desdeElUltimo === 0 ? 'bg-emerald-500' : 'bg-emerald-200'}`}
                                                style={{ height: `${Math.max(6, (p.score / 100) * 44)}px` }}
                                            />
                                            <span className="h-4 whitespace-nowrap text-[10px] font-bold leading-4 text-gray-500">{conRotulo ? MESES_ABR[p.mes - 1] : ''}</span>
                                        </div>
                                    );
                                })}
                            </div>
                            {evolucion.length < 3 && (
                                <p className="text-[10px] text-gray-300 text-center mt-1.5">El historial se construye mes a mes con la foto de las 8:10 PM</p>
                            )}
                        </div>
                    )}
                </div>

                {/* Antes: cuatro tarjetas (ahorro, deuda, cupo máximo, cupo disponible)
                    donde dos se derivaban de las otras. Una barra cuenta lo mismo y
                    deja ver la relación: lo que debes + lo disponible = cupo = 3× ahorro. */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="text-base font-bold text-gray-900">Cuánto puedes pedir sin votación</h2>
                        <p className={`text-2xl font-black tabular-nums ${v.capacidadDisponible > 0 ? 'text-brand-primary' : 'text-red-600'}`}>
                            {fmt(Math.max(0, v.capacidadDisponible))}
                        </p>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                        Tu cupo es 3 veces tu ahorro acumulado ({fmt(analysis.ahorroTotal)}, neto de recargos), menos lo que ya debes.
                    </p>
                    <CupoCredito cupo={v.montoMaxSinVotacion} deuda={analysis.totalDeudaPendiente} />
                    {analysis.enMoraActual && (
                        <p className="text-[11px] text-red-700 font-semibold mt-2 flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5" /> Tienes cuotas en mora: no es posible un nuevo desembolso hasta que te pongas al día.
                        </p>
                    )}
                </div>
            </div>

            {/* Paso 1: simulador */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-brand-primary to-emerald-700 px-5 py-4 flex items-center gap-3">
                    <Paso n={1} claro />
                    <div>
                        <h2 className="text-white font-bold text-base">Simula tu crédito</h2>
                        <p className="text-emerald-100 text-xs">Elige el monto y el plazo; la tasa es la que el fondo te asigna</p>
                    </div>
                </div>

                <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Entradas */}
                    <div className="space-y-4">
                        <div>
                            <label htmlFor="monto-solicitud" className="text-sm font-semibold text-gray-700">¿Cuánto necesitas?</label>
                            <div className="mt-1.5 relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold">$</span>
                                <input
                                    id="monto-solicitud"
                                    type="text"
                                    inputMode="numeric"
                                    value={montoRaw ? miles(montoRaw) : ''}
                                    onChange={e => setMontoRaw(e.target.value.replace(/\D/g, ''))}
                                    placeholder="0"
                                    className="w-full h-12 pl-8 pr-4 rounded-xl border-2 border-gray-200 focus:border-brand-primary focus:outline-none text-lg font-black text-gray-800 tabular-nums"
                                />
                            </div>
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {[500000, 1000000, 2000000].map(m => (
                                    <button key={m} type="button" onClick={() => setMontoRaw(String(m))}
                                        className="px-3 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-600 transition-colors">
                                        {fmt(m)}
                                    </button>
                                ))}
                                {v.capacidadDisponible > 0 && (
                                    <button type="button" onClick={() => setMontoRaw(String(Math.floor(v.capacidadDisponible)))}
                                        className="px-3 py-1.5 rounded-full bg-emerald-100 hover:bg-emerald-200 text-xs font-bold text-emerald-700 transition-colors">
                                        Todo mi cupo
                                    </button>
                                )}
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between items-baseline">
                                <label htmlFor="plazo-solicitud" className="text-sm font-semibold text-gray-700">Plazo</label>
                                <span className="text-sm font-black text-brand-primary">{plazo} cuota{plazo !== 1 ? 's' : ''} mensual{plazo !== 1 ? 'es' : ''}</span>
                            </div>
                            <input
                                id="plazo-solicitud"
                                type="range" min="1" max="24" value={plazo}
                                onChange={e => setPlazo(Number(e.target.value))}
                                className="w-full mt-2 accent-emerald-600"
                            />
                            <div className="flex justify-between text-[10px] text-gray-400"><span>1</span><span>12</span><span>24</span></div>
                        </div>

                        <div>
                            <p className="text-sm font-semibold text-gray-700">Tasa de interés</p>
                            <div className="mt-1.5 py-2.5 px-4 rounded-xl bg-brand-primary text-white text-sm font-black flex items-center justify-between min-h-[44px]">
                                <span>{coma(tasa)} % mensual</span>
                                <span className="text-[11px] font-semibold bg-white/20 px-2 py-0.5 rounded-full">Tu tasa asignada</span>
                            </div>
                            <p className="text-[11px] text-emerald-700 font-semibold mt-1.5">
                                Equivale a {coma(tasaEfectivaAnual, 2)} % efectivo anual (E.A.)
                            </p>
                            <p className="text-[11px] text-gray-500 mt-1 leading-snug">
                                La fija la regla de devoluciones del fondo: 1,6 % el año en que ingresas o si retiras todos tus ahorros en el año; 1,4 % si mantienes tu dinero en el fondo (un retiro parcial no la cambia). La define el comité y no se puede cambiar en la simulación.
                            </p>
                        </div>
                    </div>

                    {/* Resultados */}
                    <div>
                        {!sim ? (
                            <div className="h-full flex flex-col items-center justify-center text-center py-10 text-gray-300">
                                <Calculator className="h-10 w-10 mb-3 opacity-40" />
                                <p className="text-sm font-medium text-gray-500">Escribe un monto para ver cuánto pagarías cada mes</p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="grid grid-cols-2 gap-2">
                                    <Cifra titulo="Cuota del primer mes" valor={fmt(plan.primeraCuota)}>
                                        {plan.cuotas > 1
                                            ? <span className="inline-flex items-start gap-1"><TrendingDown className="h-3 w-3 mt-0.5 shrink-0 text-emerald-600" />Es la más alta: baja {fmt(plan.bajaMensual)} cada mes hasta {fmt(plan.ultimaCuota)}.</span>
                                            : 'Pagas todo en una sola cuota.'}
                                    </Cifra>
                                    <Cifra titulo="Terminas de pagar" valor={mesAnio(plan.fechaUltima)}>
                                        {plan.cuotas} cuota{plan.cuotas !== 1 ? 's' : ''}; la primera hacia el {fmtFecha(deISO(plan.fechaPrimera))}.
                                    </Cifra>
                                    <div className="col-span-2 rounded-xl border border-gray-100 p-3">
                                        <div className="flex items-baseline justify-between gap-2 mb-2">
                                            <p className="text-xs font-semibold text-gray-500">Total que devuelves al fondo</p>
                                            <p className="text-lg font-black text-gray-900 tabular-nums">{fmt(plan.totalAPagar)}</p>
                                        </div>
                                        <BarraSegmentada formato={fmt}
                                            ariaLabel={`De ${fmt(plan.totalAPagar)}, ${fmt(plan.totalCapital)} son el capital que pides y ${fmt(plan.totalInteres)} son intereses`}
                                            partes={[
                                                { clave: 'capital', etiqueta: 'Capital que pides', valor: plan.totalCapital, color: COLOR_CONCEPTO.prestamo.hex },
                                                { clave: 'interes', etiqueta: 'Intereses', valor: plan.totalInteres, color: COLOR_MARCA.oro },
                                            ]} />
                                        <p className="text-[11px] text-gray-500 mt-2">
                                            Pagas {fmt(plan.interesPor100)} de intereses por cada $100 que pides.
                                        </p>
                                    </div>
                                </div>

                                {/* Impacto en capacidad */}
                                <div className="border border-gray-100 rounded-xl p-3">
                                    <p className="text-xs font-semibold text-gray-500 mb-2">Así queda tu cupo si te lo aprueban</p>
                                    <div className="flex justify-between text-xs mb-1">
                                        <span className="text-gray-500">Lo que deberías frente a tu ahorro</span>
                                        <span className={`font-black ${sim.nuevoApalancamiento > 200 ? 'text-red-600' : sim.nuevoApalancamiento > 100 ? 'text-amber-600' : 'text-emerald-600'}`}>
                                            {sim.nuevoApalancamiento.toFixed(0)} % <span className="font-normal text-gray-400">(límite 300 %)</span>
                                        </span>
                                    </div>
                                    <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                                        <div className={`h-2 rounded-full transition-all duration-500 ${sim.nuevoApalancamiento > 200 ? 'bg-red-500' : sim.nuevoApalancamiento > 100 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                                            style={{ width: `${Math.min(100, sim.nuevoApalancamiento / 3)}%` }} />
                                    </div>
                                    <p className="text-[11px] text-gray-500 mt-1.5">
                                        Cupo que te quedaría libre: <b className={sim.nuevoDisponible >= 0 ? 'text-emerald-700' : 'text-red-600'}>{fmt(Math.max(0, sim.nuevoDisponible))}</b>
                                    </p>
                                </div>

                                {/* Veredicto de la simulación */}
                                <div className={`rounded-xl border-2 p-3 flex items-start gap-2.5 ${
                                    sim.estado === 'ok' ? 'bg-emerald-50 border-emerald-200' : sim.estado === 'votacion' ? 'bg-amber-50 border-amber-200' : 'bg-red-50 border-red-200'
                                }`}>
                                    {sim.estado === 'ok' && <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />}
                                    {sim.estado === 'votacion' && <Vote className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />}
                                    {sim.estado === 'mora' && <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />}
                                    <div>
                                        <p className={`text-xs font-black ${sim.estado === 'ok' ? 'text-emerald-800' : sim.estado === 'votacion' ? 'text-amber-800' : 'text-red-800'}`}>{sim.titulo}</p>
                                        <p className="text-[11px] text-gray-600 mt-0.5 leading-snug">{sim.detalle}</p>
                                    </div>
                                </div>

                                {sim.compromisoNoRetiro && (
                                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5">
                                        <Lock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                        <p className="text-[11px] text-amber-800 leading-snug">
                                            <b>Compromiso de no retiro (Primer Informe 2026):</b> con más de 12 cuotas y vencimiento después del 31 de diciembre, no podrás retirar tus ahorros mientras el crédito esté vigente.
                                        </p>
                                    </div>
                                )}

                                <p className="text-[11px] text-gray-400 italic">
                                    Simulación informativa, no constituye aprobación. Los valores definitivos los establece el comité al estudiar la solicitud.
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Paso 2: plan de pagos, justo debajo de la simulación */}
            {plan && <PlanPagosTabla plan={plan} paso={2} />}

            {/* Paso 3: enviar la solicitud (o ver cómo va la última) */}
            <section aria-labelledby="enviar-solicitud" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h2 id="enviar-solicitud" className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <Paso n={plan ? 3 : 2} /> Envía tu solicitud
                </h2>

                <div className="mt-3 space-y-3">
                    {pendingRequest ? (
                        <div className="rounded-xl border-2 border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5">
                            <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs font-black text-amber-800">Solicitud en revisión</p>
                                <p className="text-[11px] text-amber-700 mt-0.5 leading-snug">
                                    Enviaste una solicitud de {fmt(pendingRequest.amount)} a {pendingRequest.installments} cuota(s) el {fmtFecha(new Date(pendingRequest.createdAt))}. El comité del fondo la está revisando.
                                </p>
                            </div>
                        </div>
                    ) : latestRequest?.status === 'approved' ? (
                        <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2.5">
                            <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs font-black text-emerald-800">Tu último préstamo fue aprobado</p>
                                <p className="text-[11px] text-emerald-700 mt-0.5 leading-snug">
                                    {fmt(latestRequest.amount)} a {latestRequest.installments} cuota(s). El gerente se pondrá en contacto para coordinar el desembolso.
                                </p>
                            </div>
                        </div>
                    ) : latestRequest?.status === 'disbursed' ? (
                        <div className="rounded-xl border-2 border-blue-200 bg-blue-50 p-3 flex items-start gap-2.5">
                            <CheckCircle className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs font-black text-blue-800">Tu último préstamo fue desembolsado</p>
                                <p className="text-[11px] text-blue-700 mt-0.5 leading-snug">
                                    {fmt(latestRequest.amount)} a {latestRequest.installments} cuota(s) ya fueron desembolsados a tu cuenta.
                                </p>
                            </div>
                        </div>
                    ) : latestRequest?.status === 'rejected' ? (
                        <div className="rounded-xl border-2 border-gray-200 bg-gray-50 p-3 flex items-start gap-2.5">
                            <XCircle className="h-4 w-4 text-gray-500 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs font-black text-gray-700">Tu última solicitud no fue aprobada</p>
                                {latestRequest.reviewNote && (
                                    <p className="text-[11px] text-gray-600 mt-0.5 leading-snug">{latestRequest.reviewNote}</p>
                                )}
                            </div>
                        </div>
                    ) : null}

                    {!pendingRequest && !sim && (
                        <p className="text-sm text-gray-500 flex items-center gap-2">
                            <CalendarClock className="h-4 w-4 text-gray-400 shrink-0" /> Escribe un monto en el paso 1 y aquí podrás enviar la solicitud con ese plan de pagos.
                        </p>
                    )}

                    {!pendingRequest && sim && (
                        <>
                            <p className="text-sm text-gray-700">
                                Vas a pedir <b className="tabular-nums">{fmt(sim.monto)}</b> a {sim.n} cuota{sim.n !== 1 ? 's' : ''}: la primera de <b className="tabular-nums">{fmt(plan.primeraCuota)}</b> y en total devuelves <b className="tabular-nums">{fmt(plan.totalAPagar)}</b>.
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="banco-solicitud" className="text-sm font-semibold text-gray-700">Banco para el desembolso</label>
                                    <select
                                        id="banco-solicitud"
                                        value={banco}
                                        onChange={e => setBanco(e.target.value)}
                                        className="w-full mt-1 h-11 rounded-xl border-2 border-gray-200 focus:border-brand-primary focus:outline-none px-3 text-sm font-semibold text-gray-700 bg-white"
                                    >
                                        <option value="">Selecciona tu banco...</option>
                                        {COLOMBIAN_BANKS_WITH_OTHER.map(b => <option key={b} value={b}>{b}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="cuenta-solicitud" className="text-sm font-semibold text-gray-700">Número de cuenta de ahorros</label>
                                    <input
                                        id="cuenta-solicitud"
                                        type="text"
                                        value={cuentaAhorros}
                                        onChange={e => setCuentaAhorros(e.target.value)}
                                        placeholder="Ej: 1234567890"
                                        className="w-full mt-1 h-11 rounded-xl border-2 border-gray-200 focus:border-brand-primary focus:outline-none px-3 text-sm font-semibold text-gray-700"
                                    />
                                </div>
                            </div>
                            <div>
                                <label htmlFor="obs-solicitud" className="text-sm font-semibold text-gray-700">Observaciones</label>
                                <textarea
                                    id="obs-solicitud"
                                    value={observaciones}
                                    onChange={e => setObservaciones(e.target.value)}
                                    placeholder="Ej: Cuenta de Ahorros, Cédula, tipo de cuenta, información adicional..."
                                    rows={3}
                                    className="w-full mt-1 rounded-xl border-2 border-gray-200 focus:border-brand-primary focus:outline-none px-3 py-2.5 text-sm text-gray-700 resize-none"
                                />
                                <p className="text-[11px] text-gray-500 mt-1">Indica si es cuenta de ahorros, cédula u otra información útil para el comité.</p>
                            </div>
                            <button
                                type="button"
                                onClick={handleSolicitarPrestamo}
                                disabled={submittingRequest || !banco || !cuentaAhorros.trim() || !observaciones.trim()}
                                className="w-full sm:w-auto sm:px-8 h-12 rounded-xl bg-brand-primary hover:bg-brand-dark disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                            >
                                {submittingRequest ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                                {submittingRequest ? 'Enviando...' : 'Enviar solicitud'}
                            </button>
                        </>
                    )}
                </div>
            </section>
            </PanelTema>

            <PanelTema sub={submenu} id="puntaje">
            {/* Coach del score: ocultable desde el menú "Cambios" */}
            {esVisible('capacidad.coachScore') && (
                <div id="capacidad.coachScore" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <div className="flex items-center gap-2 mb-3">
                        <Sparkles className="h-4 w-4 text-amber-500" />
                        <h2 className="text-sm font-bold text-gray-800">Cómo subir tu score</h2>
                    </div>
                    {coach.length === 0 ? (
                        <p className="text-xs text-gray-500">¡Score perfecto! No hay puntos por recuperar; mantén tus hábitos.</p>
                    ) : (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                            {coach.map(comp => (
                                <div key={comp.key} className="flex items-start gap-3 bg-gray-50 rounded-xl p-3">
                                    <span className="shrink-0 bg-emerald-100 text-emerald-700 text-[10px] font-black rounded-full px-2 py-0.5 mt-0.5 whitespace-nowrap">
                                        +{comp.potencial.toFixed(comp.potencial % 1 === 0 ? 0 : 1)} pts
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-gray-700">{comp.label} <span className="font-normal text-gray-400">({comp.pts} / {comp.max || '−'})</span></p>
                                        <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{accionCoach(comp, analysis)}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Cómo se calcula */}
            <div className="bg-gray-50 rounded-2xl border border-gray-100 p-4 flex items-start gap-3">
                <Info className="h-4 w-4 text-gray-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-gray-500 leading-relaxed">
                    <b className="text-gray-600">Cómo se calcula:</b> el <b>cupo</b> es 3 veces tu ahorro acreditado (regla del fondo) y el disponible descuenta tu deuda vigente.
                    Cada <b>cuota</b> es un abono fijo a capital más el interés sobre lo que aún debes; por eso la primera es la más alta y baja cada mes.
                    Tu análisis completo está en <Link to="/dashboard/loan-capacity" className="text-brand-primary font-semibold underline">Analizador de Capacidad</Link> y
                    tu extracto en <Link to="/dashboard/cuenta" className="text-brand-primary font-semibold underline">Detalle de la Cuenta</Link>.
                </p>
            </div>
            </PanelTema>
        </div>
    );
};

export default SolicitudPrestamoPage;
