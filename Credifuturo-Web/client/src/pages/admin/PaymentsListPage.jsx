import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, darFormatoPesos } from '../../utils/excelUtils';
import { useSortTable, SortIcon } from '../../utils/useSortTable';

const MONTH_NAMES_ES = {
    enero: '01', febrero: '02', marzo: '03', abril: '04',
    mayo: '05', junio: '06', julio: '07', agosto: '08',
    septiembre: '09', octubre: '10', noviembre: '11', diciembre: '12'
};

// Orden calendario (no alfabético) para el filtro de Mes de Pago
const MONTH_LABELS_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const capitalizeMonth = (m) => m ? m.trim().charAt(0).toUpperCase() + m.trim().slice(1).toLowerCase() : '';

// «10 feb 2027» desde cualquiera de los formatos guardados.
const displayFecha = (dateStr, mesPago) => fechaCorta(normalizarFecha(dateStr, mesPago));

// Devuelve DD-MM-YYYY regardless of stored format.
// Uses mesPago as the source of truth to detect if day and month are swapped in DB.
// Handles: YYYY-MM-DD (standard), YYYY-DD-MM (imported/swapped), DD-MM-YYYY, or just a day number.
const normalizarFecha = (dateStr, mesPago) => {
    if (!dateStr) return '—';
    const s = String(dateStr).trim();
    const parts = s.split('-');

    // Case 1: ISO-style  YYYY-XX-XX  (first part is 4-digit year)
    if (parts.length === 3 && parts[0].length === 4) {
        const yyyy = parts[0];
        const p1 = parts[1].padStart(2, '0'); // could be MM or DD depending on source
        const p2 = parts[2].padStart(2, '0'); // the other one

        // Use mesPago to detect if the format is YYYY-MM-DD or YYYY-DD-MM
        if (mesPago) {
            const correctMM = MONTH_NAMES_ES[mesPago.toLowerCase().trim()];
            if (correctMM) {
                if (p1 === correctMM) {
                    // p1 is month → format is YYYY-MM-DD → display as DD-MM-YYYY
                    return `${p2}-${p1}-${yyyy}`;
                }
                if (p2 === correctMM) {
                    // p2 is month → format is YYYY-DD-MM → display as DD-MM-YYYY
                    return `${p1}-${p2}-${yyyy}`;
                }
            }
        }

        // Fallback without mesPago: assume standard YYYY-MM-DD
        return `${p2}-${p1}-${yyyy}`;
    }

    // Case 2: DD-MM-YYYY (already correct display format)
    if (parts.length === 3 && parts[2].length === 4) {
        return s;
    }

    // Case 3: Only a day number (e.g., "09" or "9")
    const dayNum = parseInt(s, 10);
    if (!isNaN(dayNum) && parts.length === 1) {
        const dd = String(dayNum).padStart(2, '0');
        if (mesPago) {
            const mm = MONTH_NAMES_ES[mesPago.toLowerCase().trim()];
            if (mm) {
                const yyyy = new Date().getFullYear();
                return `${dd}-${mm}-${yyyy}`;
            }
        }
        return dd;
    }

    return s;
};
import api from '../../config/api';
import * as XLSX from 'xlsx';
import { Download, RefreshCw, Search, X, AlertTriangle, Inbox, DollarSign, PieChart, CheckCircle, BarChart3, Activity, Clock, ChevronLeft, ChevronRight, ChevronDown, Users, Calendar, Plus, Trash2, Edit, FileDown, UserCircle2, Landmark, CalendarDays, Wallet, FileText, Columns3, Check } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import ListaMovil, { AccionMovil, conDato } from '../../components/ui/ListaMovil';
import { Card } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { PesosInput } from '../../components/ui/PesosInput';
import { useUi, useConfirmar } from '../../context/UiContext';
import ListHeader from '../../components/admin/ListHeader';
import YearMultiSelect from '../../components/admin/YearMultiSelect';
import { useAniosSeleccionados } from '../../utils/useAniosFondo';
import StatusMultiSelect from '../../components/admin/StatusMultiSelect';
import { notifyUpdate } from '../../utils/sync';
import { COLOMBIAN_BANKS_WITH_OTHER } from '../../utils/banks';
import { hoyISO, fechaCorta } from '../../utils/fechas';
import { recargoCuota, repartirPagoConRecargo, RECARGO_DIARIO_PRESTAMO } from '../../utils/moraPrestamo';
import { cn } from '../../utils/cn';
import KpiCard from '../../components/ui/KpiCard';
import BarraFiltros, { contarFiltros } from '../../components/ui/BarraFiltros';
import MultiSelect from '../../components/ui/MultiSelect';
import Modal from '../../components/ui/Modal';
import FormSection from '../../components/ui/FormSection';
import { Select } from '../../components/ui/Select';
import PagosPanel from '../../components/admin/PagosPanel';
import VistaPreviaPago, { textoRecargoMora } from '../../components/admin/VistaPreviaPago';
import { avisoValorEscrito } from '../../utils/valorCuota';
import { clavesConPago, situacionDeCuota, diasDeMora, diasParaVencer } from '../../utils/pagosAnalitica';
import { pesos, pesosOGuion, miles } from '../../utils/pesos';

// Preferencias de pantalla (panel plegado, columnas). Se recuerdan por comodidad;
// el almacenamiento puede no existir (ventana privada, datos bloqueados), así que
// nunca puede ser requisito: sin él, la pantalla arranca con sus valores por defecto.
const ETIQUETAS_SITUACION = { pagada: 'Pagadas', alDia: 'Pendientes al día', mora: 'En mora', otra: 'Otras' };

const leerPref = (clave, defecto) => {
    try {
        const v = window.localStorage.getItem(clave);
        return v === null ? defecto : JSON.parse(v);
    } catch { return defecto; }
};
const guardarPref = (clave, valor) => {
    try { window.localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento: no pasa nada */ }
};

// ── Input de porcentaje (migrado de PaymentsPage.jsx) — muestra «1,4%» cuando no
// tiene foco y el decimal crudo mientras se edita. El dinero usa PesosInput.
const FormattedNumberInput = ({ value, onChange, isPercent = false, className, readOnly, ...props }) => {
    const [focused, setFocused] = useState(false);

    let displayValue = value;
    if (!focused && value !== '' && value !== null && value !== undefined) {
        const num = parseFloat(value);
        if (!isNaN(num)) {
            displayValue = isPercent
                ? (num * 100).toLocaleString('es-CO', { maximumFractionDigits: 2 }) + '%'
                : miles(num);
        }
    }

    return (
        <Input
            {...props}
            type={focused ? "number" : "text"}
            value={focused ? value : displayValue}
            readOnly={readOnly}
            onChange={onChange}
            onFocus={(e) => {
                if (!readOnly) setFocused(true);
                if (props.onFocus) props.onFocus(e);
            }}
            onBlur={(e) => {
                if (!readOnly) setFocused(false);
                if (props.onBlur) props.onBlur(e);
            }}
            className={className}
        />
    );
};

// ── Campos del formulario ────────────────────────────────────────────────────
// Etiqueta enlazada al control (htmlFor), con una línea de ayuda opcional. FormField
// no sirve aquí: solo asocia la etiqueta cuando su único hijo ES el control, y los
// campos de dinero envuelven el input en un contenedor con el símbolo «$».
const Campo = ({ id, label, hint, className, children }) => (
    <div className={cn('space-y-1.5', className)}>
        <Label htmlFor={id} className="mb-0">{label}</Label>
        {children}
        {hint && <p className="text-[11px] leading-snug text-gray-400">{hint}</p>}
    </div>
);

const CampoDinero = ({ id, label, destacado = false, required, value, onChange, ...rest }) => (
    <Campo id={id} label={label}>
        <div>
            <PesosInput
                id={id}
                value={value}
                onChange={onChange}
                required={required}
                className={cn('tabular-nums', destacado && 'border-brand-primary/50 font-bold text-base')}
                {...rest}
            />
        </div>
    </Campo>
);

// Resumen vivo en el pie del formulario: lo que vale la cuota, lo que se paga y la
// diferencia, dicha con palabras. El excedente puede acabar pagando cuotas completas
// o abonado a capital —la vista previa del formulario dice cuál—; un faltante con la
// cuota marcada «Pago» es lo que el servidor se niega a reamortizar. Verlo mientras
// se escribe evita enterarse al guardar.
const ResumenDelPago = ({ cuota, pagado, estado, penalizacion = 0 }) => {
    const c = parseFloat(cuota) || 0;
    const v = parseFloat(pagado) || 0;
    if (c <= 0 && v <= 0) return <span className="text-xs text-gray-400">Completa el valor de la cuota y lo pagado para ver la diferencia.</span>;

    // La penalización por mora va después de la cuota y antes de cualquier excedente.
    const pen = repartirPagoConRecargo(v, c, penalizacion);
    const dif = v - c - pen.recargoCobrado;
    let chip;
    if (v <= 0) chip = null;
    else if (dif > 1) chip = <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">Excedente {formatCurrency(dif)}</span>;
    else if (dif >= -1 && pen.recargoPendiente > 1) chip = (
        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
            Cuota completa · penalización pendiente {formatCurrency(pen.recargoPendiente)}
        </span>
    );
    else if (dif < -1) chip = (
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', estado === 'Pago' ? 'bg-rose-100 text-rose-700' : 'bg-gray-100 text-gray-600')}>
            Faltan {formatCurrency(-dif)}{estado === 'Pago' ? ' con la cuota en «Pago»' : ''}
        </span>
    );
    else chip = <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700"><Check className="h-3 w-3" /> Cuota completa</span>;

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
            <span>Cuota <strong className="tabular-nums text-gray-800">{formatCurrency(c)}</strong></span>
            {penalizacion > 0 && <span>Penalización <strong className="tabular-nums text-gray-800">{formatCurrency(penalizacion)}</strong></span>}
            <span>Pagado <strong className="tabular-nums text-gray-800">{formatCurrency(v)}</strong></span>
            {chip}
        </div>
    );
};

// ── Toggle Switch — alterna Estado Pago Pago/Pendiente sin abrir el modal ──
const ToggleSwitch = ({ active, onToggle, disabled }) => (
    <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label="Cuota pagada"
        disabled={disabled}
        onClick={onToggle}
        title={active ? 'Marcar como pendiente' : 'Marcar como pagada'}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none
            ${active ? 'bg-green-500' : 'bg-gray-300'}
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
        <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform
                ${active ? 'translate-x-6' : 'translate-x-1'}`}
        />
    </button>
);

const MoraDetailModal = ({ isOpen, onClose, items }) => {
    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
                <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                    <div>
                        <h3 className="text-xl font-bold text-gray-900">Detalle de Cartera en Mora Cuota Prestamo</h3>
                        <p className="text-sm text-gray-500 italic">Registros de Cuotas Pendientes con fecha vencida</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-400 hover:text-gray-600">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="p-0 max-h-[60vh] overflow-y-auto">
                    {items.length === 0 ? (
                        <div className="p-12 text-center text-gray-400">
                            No hay registros vencidos para mostrar.
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse">
                            <thead className="sticky top-0 bg-white border-b border-gray-100 z-10 shadow-sm">
                                <tr>
                                    <th className="p-4 text-[10px] font-bold text-gray-400 uppercase tracking-wider">Socio / Fecha</th>
                                    <th className="p-4 text-[10px] font-bold text-gray-400 uppercase tracking-wider text-center">Mes</th>
                                    <th className="p-4 text-[10px] font-bold text-gray-400 uppercase tracking-wider text-right">Monto Deuda</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {items.map((item, idx) => (
                                    <tr key={idx} className="hover:bg-red-50/30 transition-colors group">
                                        <td className="p-4">
                                            <div className="font-semibold text-gray-900 group-hover:text-red-700 transition-colors">
                                                {item.name}
                                            </div>
                                            <div className="text-[10px] text-gray-400">
                                                Venció: {fechaCorta(item.fecha)} ({item.idVm})
                                            </div>
                                        </td>
                                        <td className="p-4 text-center">
                                            <span className="text-xs text-gray-600 font-bold">
                                                {item.mes}
                                            </span>
                                        </td>
                                        <td className="p-4 text-right font-mono font-bold text-red-600">
                                            {formatCurrency(item.valor)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
                <div className="p-5 bg-gray-50 border-t border-gray-100 flex justify-between items-center">
                    <div className="text-xs text-gray-500 font-medium tracking-tight">
                        TOTAL {items.length} REGISTROS VENCIDOS
                    </div>
                    <div className="text-lg font-black text-red-600 tracking-tighter tabular-nums drop-shadow-sm">
                        {formatCurrency(items.reduce((sum, it) => sum + it.valor, 0))}
                    </div>
                </div>
            </div>
        </div>
    );
};


/**
 * Saldo a favor: lo que cada socio pagó de más sobre toda su deuda y hay que devolverle.
 * La cifra es la que calculó el motor al recalcular el préstamo (o la que se anotó a mano).
 * Marcarlo como devuelto lo abona al ahorro del socio (services/saldoAFavor.js).
 */
const SaldoAFavorModal = ({ isOpen, onClose, items, devueltos, onMarcar, marcando, onAnotar, anotando }) => {
    const [nuevo, setNuevo] = useState({ idVm: '', valor: '', motivo: '' });
    if (!isOpen) return null;
    const anotar = async (e) => {
        e.preventDefault();
        if (await onAnotar(nuevo)) setNuevo({ idVm: '', valor: '', motivo: '' });
    };
    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div role="dialog" aria-label="Saldo a favor de los socios" className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
                <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                    <div>
                        <h3 className="text-xl font-bold text-gray-900">Saldo a favor de los socios</h3>
                        <p className="text-sm text-gray-500">Lo que pagaron de más sobre toda su deuda y hay que devolverles</p>
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="p-2 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600"><X className="h-5 w-5" /></button>
                </div>
                <div className="max-h-[60vh] overflow-y-auto">
                    {items.length === 0 ? (
                        <div className="p-12 text-center text-gray-400">No hay saldos a favor pendientes de devolver.</div>
                    ) : (
                        <ul className="divide-y divide-gray-100">
                            {items.map((it) => (
                                <li key={it.registroId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                                    <div>
                                        <div className="font-semibold text-gray-900">{it.socio}</div>
                                        <div className="text-[11px] text-gray-400">
                                            {it.idVm} · {it.politica === 'manual' ? `anotado a mano el ${fechaCorta(it.fecha)}` : `recalculado el ${fechaCorta(it.fecha)}`}
                                        </div>
                                        {it.motivo && <div className="text-[11px] text-gray-500">{it.motivo}</div>}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className="font-mono font-bold text-teal-700 tabular-nums">{formatCurrency(it.valor)}</span>
                                        <button
                                            type="button"
                                            disabled={marcando === it.registroId}
                                            onClick={() => onMarcar(it)}
                                            className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
                                        >
                                            {marcando === it.registroId ? 'Marcando…' : 'Marcar devuelto'}
                                        </button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {devueltos.length > 0 && (
                        <div className="border-t border-gray-100 bg-gray-50/60 p-4">
                            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">Ya devueltos</p>
                            {devueltos.map((it) => (
                                <p key={it.registroId} className="text-xs text-gray-500">
                                    {it.socio} ({it.idVm}) — {formatCurrency(it.valor)} · devuelto el {fechaCorta(it.devueltoEl)}
                                    {it.ahorroId ? ` · pasó a su ahorro (${it.ahorroId})` : ''}
                                </p>
                            ))}
                        </div>
                    )}
                    {/* Sobrepagos que el motor no reparte (p. ej. en un préstamo ya cerrado): el
                        administrador decide dejarlos a favor del socio y los anota aquí. */}
                    <form onSubmit={anotar} className="border-t border-gray-100 p-4 space-y-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Anotar un saldo a favor a mano</p>
                        <div className="flex flex-wrap gap-2">
                            <input
                                aria-label="Préstamo"
                                placeholder="SOL19"
                                value={nuevo.idVm}
                                onChange={(e) => setNuevo((n) => ({ ...n, idVm: e.target.value }))}
                                className="w-28 rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
                            />
                            <PesosInput
                                as="input"
                                aria-label="Valor"
                                placeholder="$200"
                                value={nuevo.valor}
                                onChange={(e) => setNuevo((n) => ({ ...n, valor: e.target.value }))}
                                className="w-32 rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
                            />
                            <input
                                aria-label="Motivo"
                                placeholder="Por qué queda a favor del socio"
                                maxLength={300}
                                value={nuevo.motivo}
                                onChange={(e) => setNuevo((n) => ({ ...n, motivo: e.target.value }))}
                                className="min-w-[12rem] flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
                            />
                            <button
                                type="submit"
                                disabled={anotando || !nuevo.idVm.trim() || !nuevo.valor || !nuevo.motivo.trim()}
                                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                                {anotando ? 'Anotando…' : 'Anotar'}
                            </button>
                        </div>
                        <p className="text-[11px] text-gray-400">Solo lo anota para esta tarjeta: no cambia cuotas ni saldos.</p>
                    </form>
                </div>
                <div className="p-5 bg-gray-50 border-t border-gray-100 flex justify-between items-center">
                    <span className="text-xs text-gray-500 font-medium">TOTAL POR DEVOLVER ({items.length})</span>
                    <span className="text-lg font-black text-teal-700 tabular-nums">{formatCurrency(items.reduce((t, it) => t + it.valor, 0))}</span>
                </div>
            </div>
        </div>
    );
};


// ────────────────────────────────────────────────────────────────────────────
// NOTA DE ARQUITECTURA — 1-orders_table_estado_prestamos
//   - 'id'               → PK autoincremental interno de DB (técnico)
//   - 'externalId'       → Id_EP (P1, P2 …) — consecutivo oficial del registro
//   - 'clientCustomerId' → Customer_id (PK del negocio para el socio)
//   - 'idVm'             → Id del préstamo desembolsado (SOL##)
// ────────────────────────────────────────────────────────────────────────────

const TABLE_COLUMNS = [
    { key: 'externalId', label: 'ID', align: 'center', minWidth: '90px', highlight: true },
    { key: 'idVm', label: 'Préstamo', align: 'center', minWidth: '100px', highlight: true },
    { key: 'clientCustomerId', label: 'ID socio', align: 'center', minWidth: '110px', highlight: true },
    { key: 'clientName', label: 'Socio', align: 'left', minWidth: '180px' },
    { key: 'clientCedula', label: 'Cédula', align: 'left', minWidth: '120px' },
    { key: 'mesDesembolso', label: 'Mes Desembolso', align: 'center', minWidth: '130px' },
    { key: 'saldoInicial', label: 'Saldo Inicial', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'itemQuantity', label: 'N° Cuota', align: 'center', minWidth: '100px', isCuotaNum: true },
    { key: 'interesMensual', label: 'Interés Mensual', align: 'center', minWidth: '120px', isPercent: true },
    { key: 'valorInteresesAmortizados', label: 'Intereses', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'fechaPagoMax', label: 'Vence', align: 'center', minWidth: '130px', isDate: true },
    { key: 'mesPago', label: 'Mes de pago', align: 'center', minWidth: '110px' },
    { key: 'valorCuotaVariable', label: 'Valor de la cuota', align: 'right', minWidth: '130px', isCurrency: true },
    // Lo que el socio pagó de verdad. Faltaba: la lista solo mostraba lo que se
    // DEBÍA, así que un pago por encima de la cuota era invisible aquí.
    { key: 'valorCuotaPago', label: 'Valor Pagado', align: 'right', minWidth: '130px', isPagado: true },
    { key: 'estado', label: 'Estado de la cuota', align: 'center', minWidth: '110px', isEstadoBadge: true },
    { key: 'saldoFinal', label: 'Saldo Final', align: 'right', minWidth: '120px', isCurrency: true },
    { key: 'estadoPrestamo', label: 'Estado Préstamo', align: 'center', minWidth: '140px', isLoanBadge: true },
    { key: 'banco', label: 'Banco', align: 'left', minWidth: '140px' },
    { key: 'numeroTransaccion', label: '# Transacción', align: 'left', minWidth: '140px' },
    { key: 'cuentaAhorros', label: 'Cuenta de ahorros', align: 'left', minWidth: '140px' },
    { key: 'observaciones', label: 'Observaciones', align: 'left', minWidth: '280px' },
    { key: 'soporte', label: 'Soporte', align: 'center', minWidth: '80px', isSoporteButton: true },
];

// La tabla tiene 21 columnas de datos más dos de acción: casi 3.000 px de ancho, que
// obligan a un desplazamiento horizontal constante para algo tan básico como ver de
// quién es una cuota y si está pagada. Por defecto se muestran las que responden a
// "¿quién, cuál cuota, cuándo, cuánto y cómo va?"; el resto (banco, transacción,
// intereses, saldo inicial…) está a un toque en la vista completa, que se recuerda.
const COLUMNAS_ESENCIALES = new Set([
    'externalId', 'idVm', 'clientName', 'itemQuantity', 'fechaPagoMax',
    'valorCuotaVariable', 'valorCuotaPago', 'estado', 'saldoFinal', 'soporte',
]);

// Badge de estado de pago
const EstadoBadge = ({ value }) => {
    const v = (value || '').toLowerCase();
    const color = v.includes('pag') ? 'bg-green-100 text-green-700'
        : v.includes('mora') ? 'bg-red-100 text-red-700'
            : v.includes('cancel') ? 'bg-gray-100 text-gray-600'
                : 'bg-yellow-100 text-yellow-700';
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${color}`}>{value || '—'}</span>;
};

// Badge de estado del préstamo — 'vigente' es el valor real de un préstamo activo
// (no 'activ'/'activo', que casi nunca aparece en los datos reales del fondo).
const LoanBadge = ({ value }) => {
    const v = (value || '').toLowerCase();
    const color = (v.includes('vigen') || v.includes('activ')) ? 'bg-blue-100 text-blue-700'
        : v.includes('cancel') ? 'bg-gray-100 text-gray-500'
            : v.includes('liquid') ? 'bg-purple-100 text-purple-700'
                : v.includes('pendien') ? 'bg-amber-100 text-amber-700'
                    : v.includes('desembols') ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-600';
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{value || '—'}</span>;
};

const formatCurrency = (val) => pesosOGuion(parseFloat(val));

const formatPercent = (val) => {
    const n = parseFloat(val);
    if (isNaN(n)) return '—';
    return `${(n * 100).toFixed(2)}%`;
};

/**
 * Lo que el servidor hizo con el dinero de más de un pago, dicho en una frase.
 *
 * Un pago por encima de la cuota puede haber pagado cuotas completas, abonado a
 * capital, las dos cosas, o nada porque el motor se negó. El administrador acaba de
 * provocar (o no) una reescritura de la deuda de un socio y tiene que saber cuál de
 * ellas fue —y, si se negó, por qué y dónde queda—. `ok: false` es el aviso rojo.
 */
const mensajeDelPago = (abono) => {
    if (!abono) return null;
    const dinero = (n) => formatCurrency(n).replace(/,00$/, '');
    const rep = abono.pagoAdelantado;
    if (rep) {
        const completadas = rep.cuotasCompletadas || 0;
        const siguientes = rep.cuotasSaldadas - completadas;
        const partes = [];
        if (completadas > 0) partes.push(`completó lo que faltaba en ${completadas} cuota${completadas === 1 ? '' : 's'} anterior${completadas === 1 ? '' : 'es'}`);
        if (siguientes > 0) partes.push(`cubrió ${siguientes} cuota${siguientes === 1 ? '' : 's'} más`);
        let texto = `El pago ${partes.join(' y ')} (${dinero(rep.repartido)}, ${rep.cuotasSaldadas === 1 ? 'por su valor' : 'cada una por su valor'}).`;
        if (abono.aplicado) {
            texto += ` Los ${dinero(abono.excedente)} restantes abonaron a capital`
                + `${abono.ahorroInteres > 0 ? ` y el socio ahorra ${dinero(abono.ahorroInteres)} en intereses` : ''}.`;
        }
        if (rep.cancelaElCredito || abono.cancelaElCredito) texto += ' El crédito quedó cancelado.';
        const devolver = rep.sobranteADevolver || (abono.aplicado ? abono.sobrante : 0) || 0;
        if (devolver > 1) texto += ` Sobran ${dinero(devolver)} a favor del socio: hay que devolvérselos.`;
        // El reparto se hizo; si lo que falló fue el abono del resto, se dice sin esconder lo hecho.
        if (abono.fallo) return { ok: false, texto: `${texto} ${abono.motivo}` };
        return { ok: true, texto };
    }
    if (abono.aplicado) {
        let texto = `Abono aplicado: ${dinero(abono.excedente)} a capital. `;
        if (abono.cancelaElCredito) {
            texto += 'El crédito quedó cancelado.';
            if (abono.sobrante > 1) texto += ` Sobran ${dinero(abono.sobrante)} a favor del socio: hay que devolvérselos.`;
        } else {
            texto += abono.ahorroInteres > 0
                ? `El socio ahorra ${dinero(abono.ahorroInteres)} en intereses`
                : 'Las cuotas siguientes ya se recalcularon';
            texto += abono.cuotasDespues < abono.cuotasAntes
                ? ` y le quedan ${abono.cuotasDespues} cuotas en vez de ${abono.cuotasAntes}.`
                : '.';
        }
        return { ok: true, texto };
    }
    // El pago se guardó y lo que falló fue el recálculo: el servidor ya dice qué hacer.
    if (abono.fallo) return { ok: false, texto: abono.motivo };
    if (abono.aFavorDelSocio > 1) {
        return { ok: false, texto: `El crédito ya no tiene cuotas pendientes y el socio pagó ${dinero(abono.aFavorDelSocio)} de más: ese dinero es suyo y hay que devolvérselo.` };
    }
    return {
        ok: false,
        texto: `No se recalcularon las cuotas siguientes. ${abono.motivo || ''} Queda en la lista «Sin recalcular», arriba de esta tabla.`.trim(),
    };
};

// Lo que la fila dice de su cuota (pagada, en mora, por vencer): la misma lectura para la tabla y para las tarjetas
// del teléfono. Cuánto falta o cuánto se lleva de retraso va escrito: solo se avisa de la mora o de lo que vence esta semana.
const situacionDeFila = (row, hoy, parseFecha) => {
    const isPago = (row.estado || '').trim().toLowerCase() === 'pago';
    const fechaMax = parseFecha(row.fechaPagoMax, row.mesPago);
    const isMora = !isPago && fechaMax && (fechaMax < hoy);
    let aviso = null;
    if (!isPago && fechaMax) {
        if (isMora) {
            const d = diasDeMora(fechaMax, hoy);
            aviso = { tipo: 'mora', texto: `${d} ${d === 1 ? 'día' : 'días'} de mora` };
        } else {
            const d = diasParaVencer(fechaMax, hoy);
            if (d <= 7) aviso = { tipo: 'pronto', texto: d === 0 ? 'Vence hoy' : `Vence en ${d} ${d === 1 ? 'día' : 'días'}` };
        }
    }
    // La franja lateral repite lo que dice el tinte de la fila.
    const franja = isPago ? '#34d399' : isMora ? '#fb7185' : aviso ? '#fbbf24' : 'transparent';
    return { isPago, isMora, aviso, franja };
};

const CellRenderer = ({ column, value, row, onDownload, aviso }) => {
    if (column.isSoporteButton) {
        if (row.soporte) {
            return (
                <button
                    onClick={() => onDownload(row.id, row.soporte.name)}
                    className="inline-flex items-center justify-center p-1.5 text-brand-primary hover:bg-brand-primary/10 rounded-md transition-colors"
                    title={`Descargar ${row.soporte.name}`}
                >
                    <Download className="h-4 w-4" />
                </button>
            );
        }
        return <span className="text-gray-300">—</span>;
    }

    if (value === null || value === undefined || value === '') {
        return <span className="text-gray-300 text-xs italic">—</span>;
    }
    if (column.isCuotaNum) {
        const num = parseInt(value) || '—';
        const total = parseInt(row.cuotasPrestamo) || null;
        return (
            <span className="inline-flex items-center gap-1 tabular-nums font-semibold">
                <span className="text-emerald-700">{num}</span>
                {total && <span className="text-gray-400 font-normal text-[10px]">/ {total}</span>}
            </span>
        );
    }
    if (column.isTechId) return <span className="font-mono text-xs text-gray-400 tabular-nums">{value}</span>;
    if (column.isDate) {
        return (
            <span className="inline-flex flex-col items-center leading-tight">
                <span className="tabular-nums text-gray-700">{displayFecha(value, row.mesPago)}</span>
                {/* Con texto y no solo con color: la fila ya va tintada, pero el color
                    no puede ser la única señal. */}
                {aviso && (
                    <span className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${aviso.tipo === 'mora'
                        ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                        {aviso.tipo === 'mora' && <AlertTriangle className="h-2.5 w-2.5" />}
                        {aviso.texto}
                    </span>
                )}
            </span>
        );
    }
    if (column.isCurrency) return <span className="font-medium text-gray-900 tabular-nums">{formatCurrency(value)}</span>;
    // Lo pagado se compara con la cuota: si excede, es un abono a capital y se
    // señala con el excedente al lado. Un número suelto no dice nada; lo que
    // importa es la diferencia contra lo que se debía.
    if (column.isPagado) {
        const pagado = parseFloat(value) || 0;
        const cuota = parseFloat(row.valorCuotaVariable) || 0;
        const exceso = pagado - cuota;
        if (pagado <= 0) return <span className="text-gray-300">—</span>;
        if (exceso > 1) {
            // El backend deja constancia en las observaciones de qué hizo con el
            // excedente. Se lee de ahí para no afirmar un tratamiento que quizá
            // no ocurrió: en un préstamo con cronograma heredado el abono se
            // registra pero no se recalcula nada.
            const obs = String(row.observaciones || '');
            const trato = /reducci[oó]n de cuota/i.test(obs) ? 'reduce la cuota'
                : /reducci[oó]n de plazo/i.test(obs) ? 'reduce el plazo'
                    : null;
            return (
                <span className="inline-flex flex-col items-end leading-tight">
                    <span className="font-bold text-amber-700 tabular-nums">{formatCurrency(pagado)}</span>
                    <span className="text-[10px] font-semibold text-amber-600 tabular-nums">
                        +{formatCurrency(exceso)} a capital
                    </span>
                    <span className="text-[10px] font-medium text-amber-500">
                        {trato || 'sin recalcular'}
                    </span>
                </span>
            );
        }
        return <span className="font-medium text-gray-900 tabular-nums">{formatCurrency(pagado)}</span>;
    }
    if (column.isPercent) return <span className="tabular-nums text-gray-700">{formatPercent(value)}</span>;
    if (column.isNumber) return <span className="tabular-nums text-gray-700">{value}</span>;
    if (column.highlight) return <span className="font-semibold text-gray-900">{value}</span>;
    if (column.isEstadoBadge) return <EstadoBadge value={value} />;
    if (column.isLoanBadge) return <LoanBadge value={value} />;
    return <span className="text-gray-700">{value}</span>;
};

const FilterControl = ({ label, children }) => (
    <div className="flex-1 min-w-[150px]">
        <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">{label}</label>
        <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-xl border-2 border-gray-200/80 shadow-sm transition-all hover:shadow-lg hover:border-gray-300 w-full h-11">
            {children}
        </div>
    </div>
);

// ─── Opciones únicas para filtros ───────────────────────────────────────────
const getUnique = (data, key) =>
    [...new Set(data.map(r => r[key]).filter(Boolean))].sort();

const ITEMS_PER_PAGE = 20;

// ════════════════════════════════════════════════════════════════════════════
const PaymentsListPage = () => {
    const { toast } = useUi();
    const confirmar = useConfirmar();
    const [searchParams, setSearchParams] = useSearchParams();
    const [payments, setPayments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    // ── Estado del modal CRUD "Registrar Pago" (migrado de PaymentsPage.jsx) ──
    const [clients, setClients] = useState([]);
    const [disbursedLoans, setDisbursedLoans] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [isSaving, setIsSaving] = useState(false); // guardado del modal — independiente de `loading` (que gobierna el skeleton de página completa)
    const [deletingId, setDeletingId] = useState(null);
    const [togglingId, setTogglingId] = useState(null);
    // Qué hacer con lo que el socio pague por encima de su cuota. Por defecto se
    // baja la cuota y se conserva el plazo; el socio puede pedir lo contrario.
    const [politicaAbono, setPoliticaAbono] = useState('reducir-cuota');
    // Lo que el administrador dijo que fue el pago —cuotas completas o abono a capital—;
    // null deja que decida el servidor, que es lo que muestra la vista previa.
    const [intencionPago, setIntencionPago] = useState(null);
    // Lo que la vista previa dice que hará el pago: decide si tiene sentido preguntar
    // qué hacer con un abono (no lo tiene si el pago solo cubre cuotas completas).
    const [vistaPrevia, setVistaPrevia] = useState(null);
    // Abonos a capital que el sistema encontró sin aplicar. El barrido
    // automático se ocupa de los casos claros; aquí se ven sobre todo los que
    // se negó a tocar y necesitan una decisión de una persona.
    const [abonos, setAbonos] = useState(null);
    const [aplicandoAbonos, setAplicandoAbonos] = useState(false);
    // Los préstamos que el sistema se negó a recalcular son deuda técnica conocida,
    // no una tarea del día: llevan semanas igual y esperan una decisión de la Junta.
    // Por eso arrancan ocultos tras una pestaña — el panel no debe gritar cada vez
    // que se abre Pagos por algo que no se resuelve aquí.
    const [verBloqueados, setVerBloqueados] = useState(false);
    // Reajustes ya aplicados. Cada uno guarda cómo estaba el cronograma antes,
    // así que desde aquí se puede deshacer.
    const [historialAbonos, setHistorialAbonos] = useState([]);
    const [revirtiendoId, setRevirtiendoId] = useState(null);
    const [selectingRecord, setSelectingRecord] = useState(false);
    const [selectorSearch, setSelectorSearch] = useState('');
    const [selectorClientId, setSelectorClientId] = useState('');
    const [selectorIdVm, setSelectorIdVm] = useState('');
    const [selectorMes, setSelectorMes] = useState('');
    const [selectorEstado, setSelectorEstado] = useState('');
    const [selectorCuota, setSelectorCuota] = useState('');
    const [soporteFile, setSoporteFile] = useState(null);
    const [paymentForm, setPaymentForm] = useState({
        externalId: '',
        clientId: '',
        nombre: '',
        apellido: '',
        idVm: '',
        mesDesembolso: '',
        saldoInicial: '',
        cuotasPrestamo: '',
        interesMensual: '',
        valorInteresesAmortizados: '',
        fechaPagoMax: hoyISO(),
        mesPago: MONTH_LABELS_ES[new Date().getMonth()],
        valorCuotaVariable: '',
        estado: 'Pendiente',
        valorCuotaPago: '',
        saldoFinal: '',
        itemQuantity: '1',
        banco: '',
        numeroTransaccion: '',
        cuentaAhorros: '',
        observaciones: '',
        estadoPrestamo: ''
    });
    // Los 3 filtros abajo aceptan un valor inicial desde la URL (?estado=, ?estadoPrestamo=,
    // ?search=) para que las tarjetas del Panel Ejecutivo (y cualquier otro enlace externo)
    // aterricen ya filtradas en vez de en una lista genérica sin contexto.
    const [filterSearch, setFilterSearch] = useState(() => [searchParams.get('search')].filter(Boolean)); // socios (socioKey); vacío = todos
    const submenu = useSubmenu('pagos');
    const [filterIdVm, setFilterIdVm] = useState([]);        // préstamos (SOL##); vacío = todos
    const [filterEstado, setFilterEstado] = useState(() => {
        const v = searchParams.get('estado');
        return v ? v.split(',').map(s => s.trim()).filter(Boolean) : [];
    });
    const [filterEstadoPrestamo, setFilterEstadoPrestamo] = useState(() => {
        const v = searchParams.get('estadoPrestamo');
        return v ? v.split(',').map(s => s.trim()).filter(Boolean) : [];
    });
    // Por defecto: del año en curso al último año con cuotas por cobrar (hoy 2028), leído de los datos.
    const [selectedYears, setSelectedYears, aniosFondo] = useAniosSeleccionados();
    const [filterMes, setFilterMes] = useState([]);        // filtro Mes de Pago (mesPago)
    // Situación de la cuota (pagada / al día / en mora / otra), derivada con la misma
    // regla que las tarjetas. La manejan las tarjetas y el panel gráfico.
    const [filterSituacion, setFilterSituacion] = useState([]);
    const [vistaColumnas, setVistaColumnas] = useState(() => leerPref('pagos.vistaColumnas', 'esencial'));
    useEffect(() => { guardarPref('pagos.vistaColumnas', vistaColumnas); }, [vistaColumnas]);
    const [showMoraDetail, setShowMoraDetail] = useState(false);
    const [saldosAFavor, setSaldosAFavor] = useState({ pendientes: [], devueltos: [], totalPendiente: 0 });
    const [showSaldoDetail, setShowSaldoDetail] = useState(false);
    const [marcandoSaldo, setMarcandoSaldo] = useState(null);
    const [anotandoSaldo, setAnotandoSaldo] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);

    // Revisa qué pagos por encima de la cuota siguen sin abonarse a capital.
    // Es solo lectura: el servidor calcula lo que haría, sin escribir nada.
    const fetchAbonos = useCallback(async () => {
        try {
            const res = await api.get('/admin/payments/abonos');
            setAbonos(res.data && res.data.ok ? res.data : null);
        } catch {
            // Que falle esta revisión no debe estropear la lista de pagos.
            setAbonos(null);
        }
        try {
            const res = await api.get('/admin/payments/abonos/historial');
            setHistorialAbonos(res.data && res.data.ok ? (res.data.data || []) : []);
        } catch {
            setHistorialAbonos([]);
        }
        try {
            const res = await api.get('/admin/payments/saldo-a-favor');
            setSaldosAFavor({ pendientes: res.data.pendientes || [], devueltos: res.data.devueltos || [], totalPendiente: res.data.totalPendiente || 0 });
        } catch {
            setSaldosAFavor({ pendientes: [], devueltos: [], totalPendiente: 0 });
        }
    }, []);

    const handleMarcarDevuelto = useCallback(async (item) => {
        if (!(await confirmar({
            title: 'Saldo a favor devuelto',
            message: `¿Marcar como devuelto el saldo a favor de ${formatCurrency(item.valor)} de ${item.socio} (${item.idVm})?\n\nSe registra como un ahorro del socio con la fecha de hoy y el saldo a favor queda en cero.`,
            confirmLabel: 'Marcar devuelto',
        }))) return;
        setMarcandoSaldo(item.registroId);
        try {
            const { data } = await api.post('/admin/payments/saldo-a-favor/devuelto', { idVm: item.idVm, registroId: item.registroId });
            await fetchAbonos();
            toast.success(data?.ahorro
                ? `${item.idVm}: ${formatCurrency(data.ahorro.valor)} registrados como ahorro del socio (${data.ahorro.externalId}).`
                : `${item.idVm}: saldo a favor marcado como devuelto (ya estaba en su ahorro).`);
        } catch (err) {
            toast.error('No se pudo marcar: ' + (err.response?.data?.error || err.message || ''));
        } finally {
            setMarcandoSaldo(null);
        }
    }, [fetchAbonos, toast, confirmar]);

    // Anota un saldo a favor que el motor no calculó. Devuelve true si quedó anotado.
    const handleAnotarSaldo = useCallback(async ({ idVm, valor, motivo }) => {
        setAnotandoSaldo(true);
        try {
            const res = await api.post('/admin/payments/saldo-a-favor/manual', { idVm, valor, motivo });
            await fetchAbonos();
            toast.success(`${res.data.idVm}: saldo a favor de ${formatCurrency(res.data.valor)} anotado.`);
            return true;
        } catch (err) {
            toast.error('No se pudo anotar: ' + (err.response?.data?.error || err.message || ''));
            return false;
        } finally {
            setAnotandoSaldo(false);
        }
    }, [fetchAbonos, toast]);

    const fetchPayments = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await api.get('/admin/payments/list');
            if (res.data && res.data.ok) {
                // Add a normalized socioKey to each record for reliable filtering/dropdowns
                const withKeys = (res.data.data || []).map(p => {
                    const namePart = p.clientName || '';
                    const cedulaPart = p.clientCedula || '';
                    const idPago = p.externalId || '';
                    // Broad key for the "combo" style search: Name (Cedula)
                    const socioKey = `${namePart} (${cedulaPart})`.replace(/\s\(\)$/, '').trim();
                    return { ...p, socioKey };
                });

                setPayments(withKeys);
            } else {
                throw new Error(res.data?.error || 'Respuesta inesperada del servidor');
            }
        } catch (err) {
            console.error('Error fetching payments list:', err);
            setError(err.message || 'Error al conectar con el servidor');
            setPayments([]);
        } finally {
            setLoading(false);
        }
    }, []);

    // Qué se hace con el excedente de ESTE préstamo. Queda guardado, así que el
    // barrido nocturno lo respeta en vez de volver al defecto del fondo.
    const handlePoliticaAbono = useCallback(async (idVm, politica) => {
        try {
            await api.put('/admin/payments/abonos/politica', { idVm, politica });
            await fetchAbonos();
            toast.success(politica === 'reducir-plazo'
                ? `${idVm}: el abono acortará el plazo.`
                : `${idVm}: el abono bajará la cuota.`);
        } catch (err) {
            toast.error('No se pudo guardar la política: ' + (err.response?.data?.error || err.message || ''));
        }
    }, [fetchAbonos, toast]);

    // Cuando el pago no era un abono sino varias cuotas anotadas contra una
    // sola, lo que corresponde no es amortizar capital sino repartirlo.
    const handleRepartir = useCallback(async (idVm) => {
        setAplicandoAbonos(true);
        try {
            const res = await api.post('/admin/payments/abonos/reparto', { idVm });
            const r = res.data?.resumen;
            const ab = res.data?.abonoAplicado;
            toast.success(r
                ? `${idVm}: quedaron cubiertas ${r.cuotasSaldadas} cuota(s)`
                    + (r.cancelaElCredito ? ' y el crédito quedó cancelado' : '')
                    + (ab ? `, y ${formatCurrency(ab.excedente)} se abonaron a capital` : '')
                    + (r.sobranteADevolver > 1 ? `. Sobran ${formatCurrency(r.sobranteADevolver)} a favor del socio: hay que devolvérselos.` : '.')
                : 'Pago repartido entre las cuotas.');
            await fetchPayments();
            await fetchAbonos();
        } catch (err) {
            const d = err.response?.data;
            toast.error(d?.requiereRevertir
                ? `${d.error} Puedes revertirlo desde el historial de abonos.`
                : 'No se pudo repartir el pago: ' + (d?.error || err.message || ''));
        } finally {
            setAplicandoAbonos(false);
        }
        // fetchPayments se declara más abajo; la referencia se resuelve en
        // tiempo de ejecución.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fetchAbonos, toast]);

    const handleAplicarAbonos = useCallback(async (idVm = null, opciones = {}) => {
        setAplicandoAbonos(true);
        try {
            const res = await api.post('/admin/payments/abonos/aplicar', idVm ? { idVm, ...opciones } : {});
            const n = (res.data?.aplicados || []).length;
            toast.success(n === 1
                ? 'Se recalculó 1 préstamo con abono a capital.'
                : `Se recalcularon ${n} préstamos con abono a capital.`);
            await fetchPayments();
            await fetchAbonos();
        } catch (err) {
            toast.error('No se pudieron aplicar los abonos: ' + (err.response?.data?.error || err.message || ''));
        } finally {
            setAplicandoAbonos(false);
        }
    }, [fetchPayments, fetchAbonos, toast]);

    // Deshace un reajuste: cada cuota vuelve a como estaba antes del abono. Lo
    // que el socio pagó no se toca; el excedente queda otra vez sin aplicar y
    // el barrido nocturno ya no lo reaplica solo.
    const handleRevertirAbono = useCallback(async (registro) => {
        if (!(await confirmar({
            title: 'Revertir abono a capital',
            message: `¿Revertir el abono de ${formatCurrency(registro.excedente)} de ${registro.idVm}?\n\n`
                + 'Las cuotas vuelven a como estaban antes del reajuste. El pago del socio no se modifica.\n\n'
                + 'Al socio se le avisa por la campana y, si ese abono tenía informe, se retira de sus informes.',
            confirmLabel: 'Revertir',
            variant: 'danger',
        }))) return;
        setRevirtiendoId(registro.id);
        try {
            const res = await api.post(`/admin/payments/abonos/${registro.id}/revertir`);
            toast.success(`${registro.idVm}: reajuste revertido. El excedente queda sin aplicar a capital.`
                + (res.data?.avisado ? ' Se avisó al socio' : '')
                + (res.data?.informesRetirados?.length ? ' y se retiró su informe.' : (res.data?.avisado ? '.' : '')));
            // El menú de informes del gerente tiene que mostrarlo ya como retirado.
            window.dispatchEvent(new CustomEvent('informesUpdated'));
            await fetchPayments();
            await fetchAbonos();
        } catch (err) {
            toast.error('No se pudo revertir: ' + (err.response?.data?.error || err.message || ''));
        } finally {
            setRevirtiendoId(null);
        }
    }, [fetchPayments, fetchAbonos, toast, confirmar]);

    useEffect(() => { fetchPayments(); }, [fetchPayments]);
    useEffect(() => { fetchAbonos(); }, [fetchAbonos]);

    // Clientes y pr\u00e9stamos desembolsados \u2014 necesarios para los selectores del modal
    // "Registrar Pago" (socio, Id_VM, autocompletado de banco/cuenta/tasa). No los trae
    // /payments/list (solo un resumen aplanado del pr\u00e9stamo), por eso van aparte.
    const fetchClients = useCallback(async () => {
        try {
            const res = await api.get('/admin/clients');
            setClients(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
            console.error('Error fetching clients:', err);
        }
    }, []);
    const fetchDisbursedLoans = useCallback(async () => {
        try {
            const res = await api.get('/admin/disbursed-loans');
            setDisbursedLoans(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
            console.error('Error fetching disbursed loans:', err);
        }
    }, []);
    useEffect(() => { fetchClients(); }, [fetchClients]);
    useEffect(() => { fetchDisbursedLoans(); }, [fetchDisbursedLoans]);

    // \u00danico punto que refresca todo tras crear/editar/eliminar/alternar estado.
    const refreshAll = useCallback(async () => {
        await Promise.all([fetchPayments(), fetchClients(), fetchDisbursedLoans()]);
    }, [fetchPayments, fetchClients, fetchDisbursedLoans]);

    // Se actualiza cuando esta misma p\u00e1gina u otra (ej. al desembolsar un pr\u00e9stamo,
    // que crea/regenera cuotas) dispara notifyUpdate('payments').
    useEffect(() => {
        const handler = () => fetchPayments();
        window.addEventListener('paymentsUpdated', handler);
        return () => window.removeEventListener('paymentsUpdated', handler);
    }, [fetchPayments]);

    // Detectar actualizaciones desde otras pestañas via localStorage (evento 'storage').
    // Nota: no hay que comparar/reconsultar al montar — el useEffect de arriba ya
    // hace un fetchPayments() fresco en cada montaje, así que repetirlo aquí solo
    // duplicaba la descarga completa de la tabla cada vez que se abría esta página
    // después de cualquier edición reciente en el formulario de pagos.
    useEffect(() => {
        const handler = (e) => {
            if (e.key === 'paymentsLastUpdate') {
                fetchPayments();
            }
        };
        window.addEventListener('storage', handler);
        return () => window.removeEventListener('storage', handler);
    }, [fetchPayments]);

    // ── Descargar Soporte ─────────────────────────────────────────────────────
    const handleDownloadSoporte = async (paymentId, fileName) => {
        try {
            const response = await api.get(`/admin/payments/${paymentId}/soporte`, {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fileName || `soporte_${paymentId}.jpg`);
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            toast.error('Error al descargar el archivo: ' + (err.message || ''));
        }
    };

    // ── AUTO-OPEN: navegado desde el sidebar "Registrar Pago" (?action=new) ──
    // A diferencia del efecto equivalente que ya trae este mismo archivo cuando vivía en
    // PaymentsPage.jsx, este SÍ limpia el query param al abrir (mismo patrón ya usado en
    // la fusión de préstamos) — sin limpiarlo, cualquier recarga de datos posterior con el
    // modal ya cerrado volvería a abrirlo solo, porque el guard nunca deja de ser true.
    useEffect(() => {
        if (searchParams.get('action') === 'new' && !loading && !isModalOpen) {
            handleOpenModal();
            setSearchParams({}, { replace: true });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, loading]);

    // ── Form helpers ──────────────────────────────────────────────────────────
    const resetPaymentForm = () => {
        setPaymentForm({
            externalId: '', clientId: '', nombre: '', apellido: '',
            mesDesembolso: '', saldoInicial: '', cuotasPrestamo: '',
            interesMensual: '', valorInteresesAmortizados: '',
            fechaPagoMax: hoyISO(),
            mesPago: MONTH_LABELS_ES[new Date().getMonth()],
            valorCuotaVariable: '', estado: 'Pendiente',
            valorCuotaPago: '', saldoFinal: '',
            itemQuantity: '1', banco: '', numeroTransaccion: '',
            cuentaAhorros: '', observaciones: '', idVm: '', estadoPrestamo: ''
        });
        setIsEditing(false);
        setEditingId(null);
        setSoporteFile(null);
        setIntencionPago(null);
        setVistaPrevia(null);
    };

    const handleCloseModal = () => {
        setIsModalOpen(false);
        resetPaymentForm();
    };

    const handleOpenModal = (payment = null) => {
        if (payment) {
            // Fecha de Pago Max: siempre muestra la fecha actual como punto de partida
            // para que el admin registre el pago en la fecha real de hoy.
            const today = hoyISO();
            const loanRef = disbursedLoans.find(l => (l.idVm || l.orderId) === payment.idVm);
            // Nombre/apellido vía clientsById (ver comentario arriba) — payment.Client no
            // existe en las filas de /payments/list.
            const clientRec = clientsById[payment.clientId];

            setPaymentForm({
                ...payment,
                fechaPagoMax: today,
                // El vencimiento real y el estado de antes: fechaPagoMax pasa a ser la
                // fecha del pago, y la penalización por mora se mide contra este.
                // No viajan en el cuerpo del guardado.
                vencimientoCuota: payment.fechaPagoMax,
                estadoAnterior: payment.estado,
                // El total de cuotas del PLAN, no el número de esta cuota. Estaban
                // invertidos: al editar se cargaba itemQuantity aquí y al guardar se
                // persistía, así que cada edición reescribía el plan del préstamo
                // con el número de la cuota que se estaba tocando.
                cuotasPrestamo: payment.cuotasPrestamo ?? payment.itemQuantity,
                nombre: clientRec?.name || '',
                apellido: `${clientRec?.surname1 || ''} ${clientRec?.surname2 || ''}`.trim(),
                estadoPrestamo: loanRef ? loanRef.estado : payment.estadoPrestamo
            });
            setIsEditing(true);
            setEditingId(payment.id);
            setSelectingRecord(false);
        } else {
            resetPaymentForm();
            setSelectingRecord(true);
            setSelectorSearch('');
            setSelectorClientId('');
            setSelectorIdVm('');
            setSelectorMes('');
            setSelectorEstado('');
            setSelectorCuota('');
        }
        setIsModalOpen(true);
    };

    // ── Al cambiar cliente, poblar los datos del préstamo (solo al crear) ─────
    useEffect(() => {
        if (!paymentForm.clientId) return;
        if (editingId) return;

        const client = clientsById[paymentForm.clientId] || clients.find(c => c.id.toString() === paymentForm.clientId.toString());
        if (!client) return;

        const clientLoans = disbursedLoans.filter(l => l.clientId.toString() === paymentForm.clientId.toString());
        if (clientLoans.length === 0) return;

        const activeLoans = clientLoans.filter(l => l.estado && l.estado.toLowerCase() === 'vigente');
        activeLoans.sort((a, b) => new Date(b.fechaPrestamo) - new Date(a.fechaPrestamo));
        clientLoans.sort((a, b) => new Date(b.fechaPrestamo) - new Date(a.fechaPrestamo));

        const latestLoan = activeLoans.length > 0 ? activeLoans[0] : clientLoans[0];

        setPaymentForm(prev => ({
            ...prev,
            nombre: client.name || '',
            apellido: `${client.surname1 || ''} ${client.surname2 || ''}`.trim(),
            idVm: latestLoan.idVm || latestLoan.orderId || '',
            mesDesembolso: latestLoan.mesDesembolso || '',
            saldoInicial: latestLoan.valorPrestado || latestLoan.monto || '',
            cuotasPrestamo: latestLoan.cuotas || '',
            interesMensual: latestLoan.interesMensual || '',
            banco: latestLoan.banco || '',
            cuentaAhorros: latestLoan.cuentaAhorros || latestLoan.cuenta || '',
            estadoPrestamo: latestLoan.estado || '',
            itemQuantity: '',
            valorInteresesAmortizados: '',
            valorCuotaVariable: '',
            valorCuotaPago: '',
            saldoFinal: '',
            mesPago: '',
            fechaPagoMax: '',
            numeroTransaccion: '',
            observaciones: '',
            externalId: ''
        }));
        setIsEditing(false);
        setEditingId(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [paymentForm.clientId, editingId]);

    // ── Penalización por mora de la cuota ($1.500 por día) ─────────────────
    // Solo cuando una cuota del cronograma pasa a «Pago», igual que en el servidor
    // (PUT /payments/:id): días entre su fecha máxima real y la fecha del pago que
    // queda en el formulario (nunca una fecha futura). Se muestra en su propio
    // campo y no se guarda dentro de la cuota.
    const penalizacionMora = (() => {
        if (!isEditing || !editingId || paymentForm.estado !== 'Pago' || paymentForm.estadoAnterior === 'Pago') {
            return { dias: 0, diasCobrados: 0, valor: 0 };
        }
        const hoy = hoyISO();
        const pedida = /^\d{4}-\d{2}-\d{2}/.test(String(paymentForm.fechaPagoMax || '')) ? String(paymentForm.fechaPagoMax).slice(0, 10) : hoy;
        return recargoCuota(paymentForm.vencimientoCuota, pedida > hoy ? hoy : pedida);
    })();
    const repartoPenalizacion = repartirPagoConRecargo(paymentForm.valorCuotaPago, paymentForm.valorCuotaVariable, penalizacionMora.valor);

    // ── Recalcular saldoFinal reactivamente ────────────────────────────────
    // Lo que paga la penalización no amortiza capital: se resta solo lo que va a la cuota.
    useEffect(() => {
        const saldoInicial = parseFloat(paymentForm.saldoInicial) || 0;
        const valorPago = repartoPenalizacion.pagoCuota;
        const intereses = parseFloat(paymentForm.valorInteresesAmortizados) || 0;
        const saldoFinal = saldoInicial + intereses - valorPago;

        setPaymentForm(prev => ({
            ...prev,
            saldoFinal: saldoFinal > 0 ? saldoFinal.toFixed(0) : '0'
        }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [paymentForm.saldoInicial, paymentForm.valorInteresesAmortizados, paymentForm.valorCuotaPago, repartoPenalizacion.pagoCuota]);

    // ── Abono extraordinario: cuánto se paga por encima de la cuota ──────────
    // Se calcula en vivo mientras el administrador escribe, porque de ese valor
    // depende que al guardar se reescriba o no el cronograma del préstamo.
    // Lo que cubre la penalización por mora no es excedente.
    const excedenteAbono = Math.max(
        0,
        (parseFloat(paymentForm.valorCuotaPago) || 0) - (parseFloat(paymentForm.valorCuotaVariable) || 0)
            - repartoPenalizacion.recargoCobrado
    );

    // ── «Valor de la cuota» tocado a mano ────────────────────────────────────
    // Escribir lo que el socio pagó como valor de la cuota hace desaparecer el abono (valor y pago
    // iguales = ningún excedente) y deja el cronograma cortado. Se avisa en el momento, con la cifra
    // que pide el cronograma y un botón para ponerla.
    const avisoValorCuota = (isEditing && editingId)
        ? avisoValorEscrito({
            cuotasDelPrestamo: payments.filter((p) => p.idVm === paymentForm.idVm),
            cuotaId: editingId,
            valorGuardado: payments.find((p) => p.id === editingId)?.valorCuotaVariable,
            valorEscrito: paymentForm.valorCuotaVariable,
            pagado: paymentForm.valorCuotaPago,
        })
        : null;

    // ── Guardar una cuota cuyo abono ya está aplicado a capital ───────────────
    // Desmarcar el pago, o bajar su valor, exige deshacer antes el reajuste que
    // se hizo con ese dinero. El servidor se niega (409) hasta que se lo piden
    // expresamente; aquí se pregunta y, si el administrador confirma, se
    // reintenta con `revertirAbono`, que revierte y guarda en un solo paso.
    // Antes el mensaje mandaba a otra sección de la pantalla y se leía como un
    // fallo del formulario.
    const guardarCuota = async (id, payload, { cuota, idVm } = {}) => {
        try {
            return await api.put(`/admin/payments/${id}`, payload);
        } catch (err) {
            const d = err.response?.data;
            if (err.response?.status !== 409 || !d?.requiereRevertir) throw err;

            const sigueConExcedente = payload.estado === 'Pago'
                && (parseFloat(payload.valorCuotaPago) || 0) - (parseFloat(payload.valorCuotaVariable) || 0) > 1;
            const confirmado = await confirmar({
                title: 'Esta cuota tiene un abono aplicado',
                message: `La cuota ${cuota || ''} de ${idVm || 'este préstamo'} tiene un abono a capital aplicado`
                + `${d.excedenteCuota > 0 ? ` (${formatCurrency(d.excedenteCuota)})` : ''}.\n\n`
                + 'Para guardar este cambio hay que revertir ese reajuste: las cuotas siguientes '
                + 'vuelven al valor que tenían antes del abono.\n\n'
                + (sigueConExcedente
                    ? 'Como el pago sigue por encima de la cuota, el abono se vuelve a aplicar con el valor nuevo.\n\n'
                    : '')
                + 'Al socio se le avisa por la campana y, si ese abono tenía informe, se retira de sus informes.\n\n'
                + '¿Revertir el abono y guardar?',
                confirmLabel: 'Revertir y guardar',
                variant: 'danger',
            });
            if (!confirmado) {
                const cancelado = new Error('Cambio cancelado');
                cancelado.cancelado = true;
                throw cancelado;
            }
            const res = await api.put(`/admin/payments/${id}`, { ...payload, revertirAbono: true });
            // El menú de informes del gerente tiene que mostrarlo ya como retirado.
            window.dispatchEvent(new CustomEvent('informesUpdated'));
            return res;
        }
    };

    // ── Toggle Activar/Desactivar (estado Pago <-> Pendiente) ─────────────────
    const handleToggle = async (payment) => {
        const newEstado = payment.estado === 'Pago' ? 'Pendiente' : 'Pago';
        setTogglingId(payment.id);
        try {
            const res = await guardarCuota(payment.id, { ...payment, estado: newEstado },
                { cuota: payment.externalId, idVm: payment.idVm });
            setPayments(prev => prev.map(p => p.id === payment.id ? { ...p, estado: newEstado } : p));
            if (res.data?.abonoRevertido) {
                toast.success(`Estado cambiado a "${newEstado}". Se revirtió el abono a capital de ${payment.idVm} y se avisó al socio.`);
                // Revertir cambia las cuotas siguientes, no solo esta fila.
                fetchPayments();
                fetchAbonos();
            } else {
                toast.success(`Estado cambiado a "${newEstado}"`);
            }
            notifyUpdate('payments');
        } catch (err) {
            if (err.cancelado) return;
            // El servidor explica por qué no: p. ej. un préstamo con un abono
            // más reciente sobre otra cuota, que hay que revertir primero.
            toast.error('Error al cambiar estado: ' + (err.response?.data?.error || err.message || ''));
        } finally {
            setTogglingId(null);
        }
    };

    // ── Submit (crear/editar) ───────────────────────────────────────────────
    const handleSubmit = async (e) => {
        e.preventDefault();
        setIsSaving(true); // NO reusar `loading` — ese controla el skeleton de página completa y haría desaparecer el modal
        try {
            let paymentIdToUse = editingId;

            const payload = {
                externalId: paymentForm.externalId,
                clientId: paymentForm.clientId,
                mesDesembolso: paymentForm.mesDesembolso,
                cuotasPrestamo: paymentForm.cuotasPrestamo,
                interesMensual: paymentForm.interesMensual,
                valorInteresesAmortizados: paymentForm.valorInteresesAmortizados,
                fechaPagoMax: paymentForm.fechaPagoMax,
                mesPago: paymentForm.mesPago,
                valorCuotaVariable: paymentForm.valorCuotaVariable,
                estado: paymentForm.estado,
                valorCuotaPago: paymentForm.valorCuotaPago || 0,
                saldoFinal: paymentForm.saldoFinal,
                itemQuantity: paymentForm.itemQuantity,
                banco: paymentForm.banco,
                numeroTransaccion: paymentForm.numeroTransaccion,
                cuentaAhorros: paymentForm.cuentaAhorros,
                observaciones: paymentForm.observaciones,
                idVm: paymentForm.idVm,
                estadoPrestamo: paymentForm.estadoPrestamo,
                // Solo viaja cuando hay excedente; el backend la ignora si no lo hay.
                ...(excedenteAbono > 0 ? { politicaAbono, ...(intencionPago ? { intencionPago } : {}) } : {})
            };

            if (isEditing) {
                const res = await guardarCuota(editingId, payload,
                    { cuota: paymentForm.externalId, idVm: paymentForm.idVm });
                // El backend devuelve qué hizo con el excedente — o por qué no
                // pudo hacer nada. Decirlo importa: el administrador acaba de
                // provocar (o no) una reescritura del cronograma del préstamo.
                const abono = res.data?.abonoExtraordinario;
                const revertido = res.data?.abonoRevertido;
                // El recargo por mora va aparte de la cuota: se cuenta en su propio aviso.
                const recargo = textoRecargoMora(res.data?.recargoMora);
                if (recargo) toast.warning(recargo, 12000);
                if (revertido && !abono) {
                    toast.success(
                        `Registro actualizado. Se revirtió el abono a capital de ${revertido.idVm}: ` +
                        'las cuotas siguientes volvieron al valor que tenían antes. Se avisó al socio' +
                        (revertido.informesRetirados?.length ? ' y se retiró su informe.' : '.')
                    );
                } else if (mensajeDelPago(abono)) {
                    const m = mensajeDelPago(abono);
                    // Más tiempo que el de un aviso corriente: lleva cifras, y cuando el motor
                    // se niega dice por qué.
                    if (m.ok) toast.success(m.texto, 10000); else toast.error(m.texto, 16000);
                } else {
                    toast.success('Registro actualizado correctamente');
                }
            } else {
                const response = await api.post('/admin/payments', payload);
                paymentIdToUse = response.data.id;
                // Un pago registrado por encima de su cuota reescribe el
                // cronograma igual que al editarlo: hay que decirlo, no dejarlo
                // en un "registrado correctamente" que oculta la reescritura.
                const abonoNuevo = response.data?.abonoExtraordinario;
                const m = mensajeDelPago(abonoNuevo);
                if (m) {
                    if (m.ok) toast.success(`Pago registrado. ${m.texto}`, 10000);
                    else toast.error(`Pago registrado. ${m.texto}`, 16000);
                } else {
                    toast.success('Pago registrado correctamente');
                }
            }

            if (soporteFile && paymentIdToUse) {
                const formData = new FormData();
                formData.append('soporte', soporteFile);
                try {
                    await api.post(`/admin/payments/${paymentIdToUse}/soporte`, formData, {
                        headers: { 'Content-Type': 'multipart/form-data' }
                    });
                    toast.success('Soporte adjuntado correctamente');
                } catch (fileErr) {
                    console.error('Error uploading file:', fileErr);
                    toast.error('Guardado, pero falló la subida del soporte: ' + (fileErr.response?.data?.error || fileErr.message));
                }
            }

            handleCloseModal();
            refreshAll();
            // Guardar una cuota puede resolver —o crear— un abono pendiente.
            fetchAbonos();
            notifyUpdate('payments');
        } catch (error) {
            // Dijo que no a revertir el abono: el formulario sigue abierto, sin aviso de error.
            if (error.cancelado) return;
            console.error('Error saving payment:', error);
            const msg = error.response?.data?.error || error.response?.data?.message || error.message || 'Error desconocido';
            toast.error('Error al guardar: ' + msg);
        } finally {
            setIsSaving(false);
        }
    };

    // ── Eliminar registro ────────────────────────────────────────────────────
    const handleDelete = async (payment) => {
        if (!(await confirmar({ title: 'Eliminar registro', message: `¿Eliminar el registro ${payment.externalId}?`, confirmLabel: 'Eliminar', variant: 'danger' }))) return;
        setDeletingId(payment.id);
        try {
            await api.delete(`/admin/payments/${payment.id}`);
            toast.success('Registro eliminado correctamente');
            notifyUpdate('payments');
            refreshAll();
        } catch (err) {
            toast.error(err.response?.data?.error || err.message || 'Error al eliminar');
        } finally {
            setDeletingId(null);
        }
    };

    // ── Eliminar soporte ──────────────────────────────────────────────────────
    const handleDeleteSoporte = async (paymentId) => {
        if (!(await confirmar({ title: 'Eliminar soporte', message: '¿Eliminar el soporte adjunto? Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', variant: 'danger' }))) return;
        try {
            await api.delete(`/admin/payments/${paymentId}/soporte`);
            // soportesInfo se deriva de `payments` — parchar la fila localmente para que
            // el panel del modal se actualice sin tener que cerrarlo y reabrirlo.
            setPayments(prev => prev.map(p => p.id === paymentId ? { ...p, soporte: null } : p));
            toast.success('Soporte eliminado correctamente');
        } catch (err) {
            toast.error('Error al eliminar el soporte: ' + (err.response?.data?.error || err.message));
        }
    };

    // ── Lookup de clientes por id (migrado: reemplaza a payment.Client, que no existe
    // en las filas de /payments/list — esas solo traen clientName ya concatenado, no
    // separable de forma confiable en nombre/apellido). Más robusto que la asociación
    // embebida original, que podía quedar vieja. ──
    const clientsById = useMemo(() => {
        const map = {};
        clients.forEach(c => { map[c.id] = c; });
        return map;
    }, [clients]);

    // ── Soporte por pago, derivado de /payments/list (ya trae soporte:{id,name} por
    // fila) en vez de mantenerse en un estado aparte que había que sincronizar a mano. ──
    const soportesInfo = useMemo(() => {
        const map = {};
        payments.forEach(p => { if (p.soporte) map[p.id] = { exists: true, id: p.soporte.id, name: p.soporte.name }; });
        return map;
    }, [payments]);

    // Socios activos con al menos un préstamo — para el selector "Customer_id" del modal
    const clientsWithActiveLoans = useMemo(() => {
        if (!clients || !disbursedLoans) return [];
        const clientIdsWithLoans = new Set(disbursedLoans.map(loan => loan.clientId?.toString()));
        return clients.filter(c => {
            const hasLoan = clientIdsWithLoans.has(c.id.toString());
            const isActive = c.estatus && c.estatus.toLowerCase().includes('activo');
            return hasLoan && isActive;
        });
    }, [clients, disbursedLoans]);

    // ── Opciones dinámicas de filtros (de los datos cargados) ──────────────
    const estadoOptions = useMemo(() =>
        [...new Set(payments.map(p => p.estado?.trim()).filter(Boolean))].sort(),
        [payments]);

    const estadoPrestamoOptions = useMemo(() =>
        [...new Set(payments.map(p => p.estadoPrestamo?.trim()).filter(Boolean))].sort(),
        [payments]);

    // Meses presentes en los datos, en orden calendario (no alfabético)
    const mesOptions = useMemo(() => {
        const present = new Set(payments.map(p => capitalizeMonth(p.mesPago)).filter(Boolean));
        return MONTH_LABELS_ES.filter(m => present.has(m));
    }, [payments]);

    // Opciones únicas de Id_VM ordenadas por número SOL (SOL1, SOL2 … SOL24)
    const idVmOptions = useMemo(() => {
        const unique = [...new Set(payments.map(p => p.idVm?.trim()).filter(Boolean))];
        return unique.sort((a, b) => {
            const numA = parseInt((a || '').replace(/\D/g, '') || '0');
            const numB = parseInt((b || '').replace(/\D/g, '') || '0');
            return numB - numA; // más recientes primero
        });
    }, [payments]);


    // HELPERS & CONSTANTS
    const monthsLower = useMemo(() => ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"], []);
    // todayThreshold en hora local (no UTC) — usado en tabla y en cálculo de stats
    const todayThreshold = useMemo(() => {
        const n = new Date();
        return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    }, []);

    const safeParseDate = useCallback((dateVal, mesRef) => {
        if (!dateVal) return null;
        // Normalizar: quitar parte T si es ISO con timestamp
        let dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);
        if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];

        const parts = dateStr.split('-');
        if (parts.length !== 3) return new Date(dateStr + 'T00:00:00'); // fuerza hora local

        const [p1, p2, p3] = parts.map(Number);

        // Detectar YYYY-MM-DD (primer segmento de 4 dígitos)
        if (String(parts[0]).length === 4) {
            const y = p1, m = p2, d = p3;
            if (mesRef) {
                const targetIdx = monthsLower.indexOf(mesRef.toLowerCase().trim()) + 1;
                if (targetIdx > 0) {
                    if (m === targetIdx) return new Date(y, m - 1, d); // YYYY-MM-DD → local
                    if (d === targetIdx) return new Date(y, d - 1, m); // YYYY-DD-MM swapped
                }
            }
            return new Date(y, m - 1, d); // assume YYYY-MM-DD, hora local
        }

        // DD-MM-YYYY
        if (String(parts[2]).length === 4) {
            return new Date(p3, p2 - 1, p1);
        }

        return new Date(dateStr + 'T00:00:00');
    }, [monthsLower]);

    // ── Filtrado / búsqueda client-side ─────────────────────────────────────
    // El filtrado es una tubería en tres tramos, y los tramos intermedios importan:
    // cada gráfico del panel debe ignorar el filtro que él mismo maneja (si al elegir
    // marzo las barras se redujeran a marzo, ya no servirían para elegir otro mes).
    //
    //   pagosBase     = todo MENOS mes y situación   → alimenta las barras
    //   pagosConMes   = pagosBase + mes              → alimenta el anillo
    //   filteredPayments = pagosConMes + situación   → la tabla y las tarjetas
    const pagosBase = useMemo(() => {
        let result = payments;

        if (filterSearch.length > 0) result = result.filter(p => filterSearch.includes(p.socioKey));

        // Filtro Estado Pago — soporte de selección múltiple
        if (filterEstado && filterEstado.length > 0) {
            result = result.filter(p => filterEstado.includes((p.estado || '').trim()));
        }

        // Filtro Estado Préstamo — soporte de selección múltiple
        if (filterEstadoPrestamo && filterEstadoPrestamo.length > 0) {
            result = result.filter(p => filterEstadoPrestamo.includes((p.estadoPrestamo || '').trim()));
        }

        if (filterIdVm.length > 0) result = result.filter(p => filterIdVm.includes((p.idVm || '').trim()));

        // Filtro Año — extrae el año directamente del string fechaPagoMax (YYYY-XX-XX)
        if (selectedYears && selectedYears.length > 0) {
            result = result.filter(p => {
                if (!p.fechaPagoMax) return false;
                const s = String(p.fechaPagoMax).trim();
                // Formato YYYY-MM-DD: los primeros 4 caracteres son el año
                const yr = s.length >= 4 ? parseInt(s.substring(0, 4), 10) : 0;
                return selectedYears.includes(yr);
            });
        }

        return result;
    }, [payments, filterSearch, filterIdVm, filterEstado, filterEstadoPrestamo, selectedYears]);

    // Contexto de la regla de situación: el MISMO para tarjetas, gráficos y filtro.
    const ctxAnalitica = useMemo(
        () => ({ hoy: todayThreshold, conPago: clavesConPago(payments), parseFecha: safeParseDate }),
        [payments, todayThreshold, safeParseDate]
    );

    // Filtro Mes de Pago — soporte de selección múltiple
    const pagosConMes = useMemo(() => (
        filterMes && filterMes.length > 0
            ? pagosBase.filter(p => filterMes.includes(capitalizeMonth(p.mesPago)))
            : pagosBase
    ), [pagosBase, filterMes]);

    const filteredPayments = useMemo(() => (
        filterSituacion.length > 0
            ? pagosConMes.filter(p => filterSituacion.includes(situacionDeCuota(p, ctxAnalitica)))
            : pagosConMes
    ), [pagosConMes, filterSituacion, ctxAnalitica]);

    // Reset page to 1 when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [filterSearch, filterIdVm, filterEstado, filterEstadoPrestamo, filterMes, filterSituacion, selectedYears]);


    const { sortedData: sortedPayments, sortConfig: paymentsSort, handleSort: handlePaymentsSort } = useSortTable(filteredPayments, 'idVm', 'desc');

    // Paginated data
    const paginatedPayments = useMemo(() => {
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        return sortedPayments.slice(start, start + ITEMS_PER_PAGE);
    }, [sortedPayments, currentPage]);

    // ── Número de cuota dinámico: agrupa por idVm, ordena por id ASC ──────────
    const cuotaNumMap = useMemo(() => {
        const sorted = [...payments].sort((a, b) => {
            if (a.idVm < b.idVm) return -1;
            if (a.idVm > b.idVm) return 1;
            return (a.id || 0) - (b.id || 0);
        });
        const map = {};
        const counters = {};
        for (const p of sorted) {
            const key = p.idVm || '__none__';
            counters[key] = (counters[key] || 0) + 1;
            map[p.id] = counters[key];
        }
        return map;
    }, [payments]);


    // Años únicos derivados de fechaPagoMax (colocado después de safeParseDate)
    const yearOptions = useMemo(() => {
        const years = new Set();
        payments.forEach(p => {
            if (!p.fechaPagoMax) return;
            const s = String(p.fechaPagoMax).trim();
            const yr = s.length >= 4 ? s.substring(0, 4) : '';
            if (yr && !isNaN(Number(yr))) years.add(yr);
        });
        return Array.from(years).sort((a, b) => b.localeCompare(a));
    }, [payments]);

    // Summary calculations (Smart Cards)
    // Las cifras de las tarjetas salen de situacionDeCuota — la misma regla que usan
    // el panel gráfico y el filtro de situación (utils/pagosAnalitica.js, con su test).
    // Hasta hoy la mora se calculaba aquí en línea; un gráfico con su propia idea de
    // "mora" habría acabado contradiciendo a la tarjeta de al lado.
    const stats = useMemo(() => {
        const acc = {
            totalIntereses: 0, totalValorPrestado: 0, totalCuotas: 0, cuotasPagadas: 0,
            totalRecaudo: 0, carteraActiva: 0, moraCartera: 0, moraItems: [], saldoAFavor: 0, saldoItems: [],
        };
        const prestamos = new Set();

        for (const curr of filteredPayments) {
            acc.totalIntereses += parseFloat(curr.valorInteresesAmortizados || 0);
            acc.totalCuotas++;

            // Sumamos el valor prestado solo una vez por Id_VM presente en los resultados filtrados
            if (curr.idVm && !prestamos.has(curr.idVm)) {
                prestamos.add(curr.idVm);
                acc.totalValorPrestado += parseFloat(curr.valorPrestado || 0);
            }

            const situacion = situacionDeCuota(curr, ctxAnalitica);
            const valCuota = parseFloat(curr.valorCuotaVariable || 0);

            if (situacion === 'pagada') {
                acc.cuotasPagadas++;
                acc.totalRecaudo += parseFloat(curr.valorCuotaPago || 0);
            } else if (situacion === 'alDia' || situacion === 'mora') {
                acc.carteraActiva += valCuota;
                if (situacion === 'mora') {
                    acc.moraCartera += valCuota;
                    acc.moraItems.push({
                        name: curr.clientName,
                        mes: curr.mesPago || '—',
                        valor: valCuota,
                        fecha: curr.fechaPagoMax,
                        idVm: curr.idVm
                    });
                }
            }
        }
        // Saldo a favor: el de los préstamos que se ven con los filtros actuales, como todas las tarjetas.
        for (const it of saldosAFavor.pendientes) {
            if (prestamos.has(it.idVm)) { acc.saldoAFavor += it.valor; acc.saldoItems.push(it); }
        }
        return acc;
    }, [filteredPayments, ctxAnalitica, saldosAFavor]);


    // Formato de las tarjetas y de la tabla: pesos enteros (utils/pesos.js).
    const fmtPesos = pesos;
    const fmtEntero = miles;
    const pctMora = stats.carteraActiva > 0 ? Math.round((stats.moraCartera / stats.carteraActiva) * 100) : 0;
    const pctPagadas = stats.totalCuotas > 0 ? Math.round((stats.cuotasPagadas / stats.totalCuotas) * 100) : 0;

    // ¿Están aplicadas exactamente estas situaciones? Sirve para marcar la tarjeta
    // activa y para alternarla: tocar la misma tarjeta dos veces quita el filtro.
    const situacionesActivas = (lista) =>
        filterSituacion.length === lista.length && lista.every(x => filterSituacion.includes(x));
    const alternarSituaciones = (lista) => setFilterSituacion(situacionesActivas(lista) ? [] : lista);

    const columnasVisibles = useMemo(
        () => (vistaColumnas === 'completa' ? TABLE_COLUMNS : TABLE_COLUMNS.filter(c => COLUMNAS_ESENCIALES.has(c.key))),
        [vistaColumnas]
    );

    const clearFilters = () => {
        setFilterSearch([]);
        setFilterIdVm([]);
        setFilterEstado([]);
        setFilterEstadoPrestamo([]);
        setFilterMes([]);
        setFilterSituacion([]);
        aniosFondo.restablecer();
        setCurrentPage(1);
        // Si la pantalla llegó filtrada desde un enlace (?search=, ?estado=, ?estadoPrestamo=), esos
        // parámetros también se quitan: si no, al recargar volverían los filtros que se acaban de limpiar.
        if (['search', 'estado', 'estadoPrestamo'].some(k => searchParams.has(k))) {
            const sig = new URLSearchParams(searchParams);
            ['search', 'estado', 'estadoPrestamo'].forEach(k => sig.delete(k));
            setSearchParams(sig, { replace: true });
        }
    };
    const hasActiveFilters = filterSearch.length > 0 || filterIdVm.length > 0 || filterEstado.length > 0 || filterEstadoPrestamo.length > 0 || filterMes.length > 0 || filterSituacion.length > 0 || !aniosFondo.esPorDefecto;
    const filtrosActivos = contarFiltros(filterSearch, filterIdVm, filterEstado, filterEstadoPrestamo, filterMes, filterSituacion, !aniosFondo.esPorDefecto);

    const totalPages = Math.max(1, Math.ceil(filteredPayments.length / ITEMS_PER_PAGE));


    // ── Export Excel ─────────────────────────────────────────────────────────
    const handleExport = () => {
        if (filteredPayments.length === 0) { toast.error('No hay datos para exportar.'); return; }
        const dataToExport = filteredPayments.map(p => ({
            'Id_EP': p.externalId,
            'Id_VM': p.idVm,
            'Customer_ID': p.clientCustomerId,
            'Socio': p.clientName,
            'Cédula': p.clientCedula,
            'Mes Desembolso': p.mesDesembolso,
            'Saldo Inicial': p.saldoInicial,
            'N° Cuota': p.itemQuantity ?? '',
            'Total Cuotas': p.cuotasPrestamo,
            'Item_Quantity': cuotaNumMap[p.id] ?? p.itemQuantity ?? 0,
            'Interés Mensual': p.interesMensual,
            'Val. Intereses Amortizados': p.valorInteresesAmortizados,
            'Fecha Pago Max': formatDate(p.fechaPagoMax),
            'Mes de Pago': p.mesPago,
            'Cuota Variable': p.valorCuotaVariable,
            'Estado Pago': p.estado,
            'Valor Cuota Pago': p.valorCuotaPago,
            'Saldo Final': p.saldoFinal,
            'Estado Préstamo': p.estadoPrestamo,
            'Soporte Adjunto': p.soporte ? 'Sí' : 'No',
            'Banco': p.banco,
            '# Transacción': p.numeroTransaccion,
            'Cuenta Ahorros': p.cuentaAhorros,
            'Observaciones': p.observaciones,
            '# DB (Técnico)': p.id,
        }));
        const ws = XLSX.utils.json_to_sheet(dataToExport);
        darFormatoPesos(ws, ['Saldo Inicial', 'Val. Intereses Amortizados', 'Cuota Variable', 'Valor Cuota Pago', 'Saldo Final']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Estado Prestamos');
        XLSX.writeFile(wb, 'Lista_Estado_Prestamos.xlsx');
        toast.success('Reporte exportado exitosamente');
    };

    // ── LOADING ──────────────────────────────────────────────────────────────
    if (loading) {
        return (
            <div className="space-y-6">
                <div>
                    <div className="h-8 w-72 bg-gray-200 rounded animate-pulse mb-2" />
                    <div className="h-4 w-96 bg-gray-100 rounded animate-pulse" />
                </div>
                <div className="bg-white rounded-xl border border-ui-border shadow-sm p-4 space-y-3">
                    {[...Array(8)].map((_, i) => (
                        <div key={i} className="h-10 bg-gray-100 rounded animate-pulse" style={{ opacity: 1 - i * 0.1 }} />
                    ))}
                </div>
            </div>
        );
    }

    // ── ERROR ────────────────────────────────────────────────────────────────
    if (error) {
        return (
            <div className="space-y-6">
                <div>
                    <h1 className="text-2xl font-bold text-brand-primary">Lista Estado Préstamos</h1>
                    <p className="text-sm text-gray-500 mt-1">1-orders_table_estado_prestamos · {payments.length} registros totales</p>
                </div>
                <div className="bg-white rounded-xl border border-red-200 shadow-sm p-8 text-center">
                    <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-red-50 mb-4">
                        <AlertTriangle className="h-7 w-7 text-red-500" />
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">Error al cargar datos</h3>
                    <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-2 inline-block mb-4 font-mono">{error}</p>
                    <div className="mt-4">
                        <Button onClick={fetchPayments} variant="outline" className="gap-2">
                            <RefreshCw className="h-4 w-4" /> Reintentar
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    // ── Variables del selector de registros del modal "Registrar Pago" ────────
    const selectorUniqueClients = (() => {
        const idsWithPayments = new Set(payments.map(p => p.clientId).filter(Boolean));
        return Object.values(clientsById)
            .filter(c => idsWithPayments.has(c.id))
            .map(c => [c.id, c])
            .sort((a, b) => (a[1].name || '').localeCompare(b[1].name || ''));
    })();

    const selectorUniqueIdVms = [...new Set(
        payments
            .filter(p => !selectorClientId || String(p.clientId) === String(selectorClientId))
            .map(p => p.idVm)
            .filter(Boolean)
    )].sort();

    const selectorAnyFilter = selectorSearch.trim() || selectorClientId || selectorIdVm || selectorMes || selectorEstado || selectorCuota;
    const selectorFiltered = selectorAnyFilter ? payments.filter(p => {
        const term = selectorSearch.toLowerCase().trim();
        if (term && !(p.externalId || '').toLowerCase().includes(term)) return false;
        if (selectorClientId && String(p.clientId) !== String(selectorClientId)) return false;
        if (selectorIdVm && (p.idVm || '').toLowerCase() !== selectorIdVm.toLowerCase()) return false;
        if (selectorMes && (p.mesPago || '').toLowerCase() !== selectorMes.toLowerCase()) return false;
        if (selectorEstado && p.estado !== selectorEstado) return false;
        if (selectorCuota && String(p.itemQuantity) !== String(selectorCuota)) return false;
        return true;
    }) : [];

    const clearSelectorFilters = () => { setSelectorSearch(''); setSelectorClientId(''); setSelectorIdVm(''); setSelectorMes(''); setSelectorEstado(''); setSelectorCuota(''); };

    // ── MAIN RENDER ──────────────────────────────────────────────────────────
    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <ListHeader
                    title="Lista Estado Préstamos"
                    totalCount={payments.length}
                    filteredCount={filteredPayments.length}
                    loading={loading}
                    className="mb-0"
                />
                <div className="flex gap-2 flex-wrap">
                    <Button size="sm" onClick={() => handleOpenModal()} className="gap-1.5">
                        <Edit className="h-3.5 w-3.5" /> Registrar Pago
                    </Button>
                </div>
            </div>

            <SubmenuPagina sub={submenu} insignias={{ abonos: (abonos?.pendientes?.length || 0) + (abonos?.bloqueados?.length || 0) }} />

            {/* Filtros del módulo, arriba de las tarjetas: mandan sobre tarjetas, gráficas y tabla.
                (Las gráficas siguen ignorando el filtro que ellas mismas manejan; las tarjetas no.) */}
            {/* Los abonos no siguen estos filtros: en su tema la barra no se pinta. */}
            {submenu.activa !== 'abonos' && (
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={clearFilters}
                nota={`${filteredPayments.length} de ${payments.length} cuotas`}
                acciones={<>
                    <Button variant="outline" size="sm" onClick={fetchPayments} className="gap-1.5">
                        <RefreshCw className="h-3.5 w-3.5" /> Actualizar
                    </Button>
                    <Button size="sm" onClick={handleExport} className="gap-1.5" disabled={filteredPayments.length === 0}>
                        <Download className="h-3.5 w-3.5" /> Exportar Excel
                    </Button>
                </>}
            >
                <MultiSelect label="Socio" icon={Users} searchable selected={filterSearch} onChange={setFilterSearch}
                    options={Array.from(new Set(payments.map(p => p.socioKey).filter(Boolean))).sort().map(v => ({ value: v, label: v }))} />
                <YearMultiSelect selectedYears={selectedYears} onChange={setSelectedYears} />
                <StatusMultiSelect
                    options={estadoOptions}
                    selectedValues={filterEstado}
                    onChange={setFilterEstado}
                    labelPrefix="Estado Pago"
                    icon={CheckCircle}
                />
                <StatusMultiSelect
                    options={estadoPrestamoOptions}
                    selectedValues={filterEstadoPrestamo}
                    onChange={setFilterEstadoPrestamo}
                    labelPrefix="Estado Préstamo"
                    icon={Activity}
                />
                <StatusMultiSelect
                    options={mesOptions}
                    selectedValues={filterMes}
                    onChange={setFilterMes}
                    labelPrefix="Mes Pago"
                    icon={Calendar}
                />
                <MultiSelect label="Préstamo" icon={Search} searchable selected={filterIdVm} onChange={setFilterIdVm}
                    options={idVmOptions.map(v => ({ value: v, label: v }))} />
                {/* La situación también la ponen las tarjetas de cuotas y el anillo; aquí se ve y se cambia siempre. */}
                <MultiSelect
                    label="Situación"
                    options={Object.entries(ETIQUETAS_SITUACION).map(([value, label]) => ({ value, label }))}
                    selected={filterSituacion}
                    onChange={setFilterSituacion}
                    icon={Clock}
                />
            </BarraFiltros>
            )}

            <PanelTema sub={submenu} id="cuotas">
            {/* Tarjetas de indicadores.
                Las de conteo son botones: tocar «Cuotas pagadas» filtra la tabla por
                esa situación, y lo mismo hacen las porciones del panel gráfico de
                abajo. Cuando el filtro está aplicado la tarjeta lo dice. Todas las
                cifras salen de la misma regla (utils/pagosAnalitica.js). */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-5">
                <KpiCard
                    title="Total Valor Prestado"
                    numero={stats.totalValorPrestado} formato={fmtPesos}
                    description="Suma bruta de préstamos"
                    icon={DollarSign}
                    color="text-emerald-500"
                />
                <KpiCard
                    title="Cartera Activa + intereses"
                    numero={stats.carteraActiva} formato={fmtPesos}
                    description="Suma cuotas pendientes"
                    icon={Activity}
                    color="text-emerald-700"
                />
                <KpiCard
                    title="Total Recaudo + intereses"
                    numero={stats.totalRecaudo} formato={fmtPesos}
                    description="Suma cuotas pagadas"
                    icon={CheckCircle}
                    color="text-blue-600"
                />
                <KpiCard
                    title="Total Intereses"
                    numero={stats.totalIntereses} formato={fmtPesos}
                    description="Intereses amortizados"
                    icon={BarChart3}
                    color="text-amber-500"
                />
                <KpiCard
                    title="Cartera en Mora EP"
                    numero={stats.moraCartera} formato={fmtPesos}
                    description={stats.carteraActiva > 0
                        ? `${pctMora}% de la cartera activa vencida`
                        : 'Pendiente con fecha vencida'}
                    icon={AlertTriangle}
                    color="text-red-500"
                    customBg="linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)"
                    progress={stats.carteraActiva > 0 ? stats.moraCartera / stats.carteraActiva : null}
                    progressColor="bg-red-500"
                    className="col-span-2 lg:col-span-1"
                    onClick={() => setShowMoraDetail(true)}
                    accion="Ver el detalle por socio"
                />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4 mt-3 sm:mt-4">
                <KpiCard
                    title="Cuotas Totales"
                    numero={stats.totalCuotas}
                    formato={fmtEntero}
                    description="Registros actuales"
                    icon={PieChart}
                    color="text-gray-500"
                />
                <KpiCard
                    title="Cuotas Pagadas"
                    numero={stats.cuotasPagadas}
                    formato={fmtEntero}
                    description={stats.totalCuotas > 0 ? `${pctPagadas}% de las cuotas` : "Estado 'Pago'"}
                    icon={CheckCircle}
                    color="text-green-600"
                    progress={stats.totalCuotas > 0 ? stats.cuotasPagadas / stats.totalCuotas : null}
                    progressColor="bg-green-600"
                    onClick={() => alternarSituaciones(['pagada'])}
                    active={situacionesActivas(['pagada'])}
                    accion="Ver solo las pagadas"
                />
                <KpiCard
                    title="Cuotas Pendientes"
                    numero={stats.totalCuotas - stats.cuotasPagadas}
                    formato={fmtEntero}
                    description="Todo lo que no está pagado"
                    icon={Clock}
                    color="text-amber-600"
                    progress={stats.totalCuotas > 0 ? (stats.totalCuotas - stats.cuotasPagadas) / stats.totalCuotas : null}
                    progressColor="bg-amber-500"
                    onClick={() => alternarSituaciones(['alDia', 'mora', 'otra'])}
                    active={situacionesActivas(['alDia', 'mora', 'otra'])}
                    accion="Ver solo las pendientes"
                />
                <KpiCard
                    title="Saldo a favor"
                    numero={stats.saldoAFavor} formato={fmtPesos}
                    description={stats.saldoItems.length > 0
                        ? `${stats.saldoItems.length} ${stats.saldoItems.length === 1 ? 'socio' : 'socios'} por devolverle`
                        : 'Nada por devolver a los socios'}
                    icon={Wallet}
                    color="text-teal-600"
                    onClick={() => setShowSaldoDetail(true)}
                    accion="Ver a quién se le debe"
                />
            </div>

            {/* Table
                La altura mínima evita que la página se encoja al filtrar: elegir un mes en
                el gráfico deja pocas filas, el documento se acorta y el navegador desplaza
                la pantalla bajo el dedo (medido: 18 px), de modo que el segundo toque, el
                que quita el filtro, caía fuera de la barra. */}
            <div className="bg-white rounded-xl border border-ui-border shadow-sm overflow-hidden min-h-[26rem]">
                {/* EMPTY STATE */}
                {filteredPayments.length === 0 ? (
                    <div className="text-center py-20 px-4">
                        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-gray-50 mb-4">
                            <Inbox className="h-7 w-7 text-gray-400" />
                        </div>
                        <h3 className="text-base font-semibold text-gray-700 mb-1">Sin registros</h3>
                        <p className="text-sm text-gray-400 max-w-sm mx-auto">
                            {hasActiveFilters
                                ? 'No hay registros que coincidan con los filtros activos.'
                                : 'No se encontraron registros de Estado Préstamos. Sincronice la base de datos.'}
                        </p>
                        {hasActiveFilters && (
                            <Button variant="outline" size="sm" onClick={clearFilters} className="mt-4 gap-1.5">
                                <X className="h-3.5 w-3.5" /> Limpiar filtros
                            </Button>
                        )}
                    </div>
                ) : (
                    <>
                        {/* TABLE */}
                        <Card className="overflow-hidden border-none shadow-none bg-transparent">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border bg-gray-50/60 px-4 py-2">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-gray-500">
                                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Pagada</span>
                                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> En mora</span>
                                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Vence en 7 días o menos</span>
                                </div>
                                <div role="group" aria-label="Columnas de la tabla" className="hidden items-center gap-2 md:inline-flex">
                                    <Columns3 className="h-4 w-4 text-gray-400" aria-hidden="true" />
                                    <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs font-semibold">
                                        {[['esencial', 'Esenciales'], ['completa', `Todas (${TABLE_COLUMNS.length})`]].map(([k, t]) => (
                                            <button
                                                key={k}
                                                type="button"
                                                aria-pressed={vistaColumnas === k}
                                                onClick={() => setVistaColumnas(k)}
                                                className={`rounded-md px-3 py-1 transition-colors ${vistaColumnas === k ? 'bg-brand-primary text-white shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                                            >
                                                {t}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="p-2 md:hidden">
                                <ListaMovil
                                    etiqueta="Cuotas"
                                    filas={paginatedPayments}
                                    orden={{ opciones: TABLE_COLUMNS.filter((c) => !c.isSoporteButton), config: paymentsSort, alOrdenar: handlePaymentsSort }}
                                    aTarjeta={(row) => {
                                        const { aviso, franja } = situacionDeFila(row, todayThreshold, safeParseDate);
                                        const celda = (c) => <CellRenderer column={c} row={row} onDownload={handleDownloadSoporte} value={row[c.key]} aviso={null} />;
                                        const col = (k) => TABLE_COLUMNS.find((c) => c.key === k);
                                        return {
                                            franja,
                                            titulo: row.clientName || 'Sin socio',
                                            subtitulo: `${row.idVm || '—'} · cuota ${row.itemQuantity || '—'}${row.cuotasPrestamo ? ` de ${row.cuotasPrestamo}` : ''}${row.externalId ? ` · ${row.externalId}` : ''}`,
                                            valor: formatCurrency(row.valorCuotaVariable),
                                            nota: `vence ${displayFecha(row.fechaPagoMax, row.mesPago)}`,
                                            insignia: <>
                                                <EstadoBadge value={row.estado} />
                                                {aviso && (
                                                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${aviso.tipo === 'mora' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                                                        {aviso.tipo === 'mora' && <AlertTriangle className="h-3 w-3" />}{aviso.texto}
                                                    </span>
                                                )}
                                            </>,
                                            datos: [
                                                { etiqueta: 'Pagado', valor: celda(col('valorCuotaPago')) },
                                                { etiqueta: 'Saldo final', valor: celda(col('saldoFinal')) },
                                            ],
                                            mas: TABLE_COLUMNS
                                                .filter((c) => !['externalId', 'idVm', 'clientName', 'itemQuantity', 'fechaPagoMax', 'valorCuotaVariable', 'valorCuotaPago', 'saldoFinal', 'estado', 'soporte'].includes(c.key) && conDato(row[c.key]))
                                                .map((c) => ({ etiqueta: c.label, valor: celda(c), ancho: c.key === 'observaciones' })),
                                            acciones: <>
                                                {row.soporte && <AccionMovil icon={Download} label={`Descargar ${row.soporte.name}`} onClick={() => handleDownloadSoporte(row.id, row.soporte.name)} />}
                                                <ToggleSwitch active={row.estado === 'Pago'} onToggle={() => handleToggle(row)} disabled={togglingId === row.id} />
                                                <AccionMovil icon={Edit} label={`Editar la cuota ${row.externalId}`} onClick={() => handleOpenModal(row)} className="text-blue-600" />
                                                <AccionMovil icon={Trash2} label={`Eliminar la cuota ${row.externalId}`} onClick={() => handleDelete(row)} disabled={deletingId === row.id} className="text-red-600" />
                                            </>,
                                        };
                                    }}
                                />
                            </div>
                            <div className="table-container hidden max-h-[70vh] overflow-y-auto md:block print:block">
                                <table className="premium-table" id="payments-list-table">
                                    <thead>
                                        <tr className="bg-brand-primary text-white">
                                            {columnasVisibles.map(col => (
                                                <th
                                                    className="sticky top-0 z-10 bg-brand-primary select-none hover:bg-brand-dark transition-colors"
                                                    key={col.key}
                                                    style={{ textAlign: col.align, minWidth: col.minWidth }}
                                                    aria-sort={col.isSoporteButton ? undefined
                                                        : paymentsSort.key === col.key ? (paymentsSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                                                >
                                                    {col.isSoporteButton ? col.label : (
                                                        // Un botón de verdad: la cabecera clicable no se alcanzaba con teclado.
                                                        <button
                                                            type="button"
                                                            onClick={() => handlePaymentsSort(col.key)}
                                                            className="inline-flex items-center gap-1 uppercase rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/70"
                                                        >
                                                            {col.label}
                                                            {col.isTechId && <span className="text-[10px] font-normal text-gray-400 normal-case tracking-normal">(interno)</span>}
                                                            <SortIcon colKey={col.key} sortConfig={paymentsSort} />
                                                        </button>
                                                    )}
                                                </th>
                                            ))}
                                            <th className="sticky top-0 z-10 bg-brand-primary" style={{ textAlign: 'center', minWidth: '70px' }}>Activo</th>
                                            <th className="sticky top-0 z-10 bg-brand-primary" style={{ textAlign: 'center', minWidth: '90px' }}>Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {paginatedPayments.map((row, rowIdx) => {
                                            const { isPago, isMora, aviso, franja } = situacionDeFila(row, todayThreshold, safeParseDate);

                                            let rowClass = rowIdx % 2 === 0 ? 'hover:bg-emerald-50' : 'bg-gray-50/30 hover:bg-emerald-50';
                                            if (isPago) rowClass = 'bg-emerald-50/70 hover:bg-emerald-100/80';
                                            else if (isMora) rowClass = 'bg-rose-50/80 hover:bg-rose-100/90';

                                            return (
                                                <tr
                                                    key={row.id}
                                                    className={`transition-colors duration-150 border-b border-gray-100 ${rowClass}`}
                                                >
                                                    {columnasVisibles.map((col, colIdx) => (
                                                        <td
                                                            key={col.key}
                                                            style={{
                                                                textAlign: col.align, minWidth: col.minWidth,
                                                                ...(colIdx === 0 ? { boxShadow: `inset 4px 0 0 0 ${franja}` } : {}),
                                                            }}
                                                        >
                                                            <CellRenderer
                                                                column={col}
                                                                row={row}
                                                                onDownload={handleDownloadSoporte}
                                                                value={row[col.key]}
                                                                aviso={col.isDate ? aviso : null}
                                                            />
                                                        </td>
                                                    ))}
                                                    <td style={{ textAlign: 'center' }}>
                                                        <ToggleSwitch
                                                            active={row.estado === 'Pago'}
                                                            onToggle={() => handleToggle(row)}
                                                            disabled={togglingId === row.id}
                                                        />
                                                    </td>
                                                    <td style={{ textAlign: 'center' }}>
                                                        <div className="flex items-center justify-center gap-2">
                                                            <button type="button" onClick={() => handleOpenModal(row)} title="Editar" aria-label={`Editar la cuota ${row.externalId}`} className="p-1.5 rounded-lg hover:bg-blue-50 transition-colors">
                                                                <Edit className="h-4 w-4 text-blue-500" />
                                                            </button>
                                                            <button type="button" onClick={() => handleDelete(row)} disabled={deletingId === row.id} title="Eliminar" aria-label={`Eliminar la cuota ${row.externalId}`} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-40">
                                                                <Trash2 className="h-4 w-4 text-red-500" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Pagination and Total counter */}
                            <div className="flex flex-col sm:flex-row justify-between items-center text-xs text-gray-500 px-4 py-2 border-t border-ui-border bg-gray-50/30 gap-2">
                                <p>
                                    {hasActiveFilters
                                        ? (<>Mostrando <strong>{filteredPayments.length}</strong> de <strong>{payments.length}</strong> registros filtrados</>)
                                        : (<>Total: <strong>{payments.length}</strong> registros</>)
                                    }
                                </p>
                                {totalPages > 1 && (
                                    <div className="flex items-center gap-2">
                                        <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>
                                            <ChevronLeft className="h-3.5 w-3.5" />
                                        </Button>
                                        <span className="font-medium">
                                            Página{' '}
                                            <span className="font-bold text-brand-primary bg-brand-primary/10 px-2 py-0.5 rounded-md">
                                                {currentPage}
                                            </span>
                                            {' '}/ {totalPages}
                                        </span>
                                        <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>
                                            <ChevronRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </Card>
                    </>
                )}
            </div>
            </PanelTema>

            <PanelTema sub={submenu} id="analisis" className="space-y-4">
            {/* Panel gráfico: otra forma de manejar los mismos filtros. */}
            <PagosPanel
                filasBarras={pagosBase}
                filasAnillo={pagosConMes}
                ctx={ctxAnalitica}
                mesesFoco={filterMes}
                situacionFoco={filterSituacion}
                onAlternarMes={(m) => setFilterMes(prev => (prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]))}
                onSituacion={setFilterSituacion}
                abierto
            />
            <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => submenu.cambiar('cuotas')}>
                    Ver {filteredPayments.length === 1 ? 'esta cuota' : `estas ${miles(filteredPayments.length)} cuotas`} en la tabla
                </Button>
            </div>
            </PanelTema>

            <PanelTema sub={submenu} id="abonos">
            {abonos && !(abonos.pendientes?.length > 0) && !(abonos.bloqueados?.length > 0) && (
                <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">
                    No hay abonos a capital por aplicar ni por revisar.
                </p>
            )}
            {/* Abonos a capital que siguen sin aplicarse.
                El barrido automático resuelve los casos claros por su cuenta, así
                que lo que normalmente aparece aquí son los que el sistema se negó
                a tocar: cronogramas heredados, préstamos en mora o abonos de un
                ejercicio ya cerrado. Esos necesitan una decisión de una persona. */}
            {/* Solo hay bloqueados y están ocultos: una pestaña de una línea. */}
            {abonos && !(abonos.pendientes?.length > 0) && abonos.bloqueados?.length > 0 && !verBloqueados && (
                <button
                    type="button"
                    onClick={() => setVerBloqueados(true)}
                    aria-expanded="false"
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-2 text-left text-sm text-amber-900 hover:bg-amber-50"
                >
                    <span className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        {abonos.bloqueados.length} préstamo(s) con sobrepago requieren revisión manual
                    </span>
                    <span className="flex items-center gap-1 text-xs font-medium text-amber-700">
                        Mostrar <ChevronDown className="h-4 w-4" />
                    </span>
                </button>
            )}

            {abonos && (abonos.pendientes?.length > 0 || (abonos.bloqueados?.length > 0 && verBloqueados)) && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                        <div className="flex items-start gap-3">
                            <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-semibold text-amber-900">
                                    {abonos.pendientes.length > 0
                                        ? `${abonos.pendientes.length} préstamo(s) con pagos por encima de la cuota sin abonar a capital`
                                        : `${abonos.bloqueados.length} préstamo(s) con sobrepago requieren revisión manual`}
                                </p>
                                {abonos.pendientes.length > 0 && (
                                    <p className="text-sm text-amber-800 mt-0.5">
                                        {pesos(abonos.resumen?.capitalPorAplicar || 0)} por abonar a capital
                                        {abonos.resumen?.ahorroEnIntereses > 0 && (
                                            <> · {pesos(abonos.resumen.ahorroEnIntereses)} de ahorro en intereses para los socios</>
                                        )}
                                    </p>
                                )}
                                <p className="text-xs text-amber-700 mt-1">
                                    El sistema aplica estos abonos solo, al arrancar y cada noche. Este botón adelanta esa revisión.
                                </p>
                            </div>
                        </div>
                        {abonos.pendientes.length > 0 && (
                            <Button size="sm" onClick={() => handleAplicarAbonos()} disabled={aplicandoAbonos} className="gap-1.5">
                                {aplicandoAbonos ? 'Aplicando…' : 'Aplicar ahora'}
                            </Button>
                        )}
                    </div>

                    {abonos.pendientes.length > 0 && (
                        <ul className="mt-3 space-y-2 text-sm text-amber-900">
                            {abonos.pendientes.slice(0, 6).map((p) => (
                                <li key={p.idVm} className="rounded-md border border-amber-200 bg-white/60 px-3 py-2">
                                    <div className="flex flex-wrap items-baseline gap-x-2">
                                        <span className="font-medium">{p.idVm}</span>
                                        <span>cuota {p.cuotaAbonada}:</span>
                                        <span className="font-medium">{pesos(p.resumen.excedente)} a capital</span>
                                        {p.resumen.ahorroInteres > 0 && (
                                            <span className="text-amber-700">
                                                · ahorra {pesos(p.resumen.ahorroInteres)} en intereses
                                            </span>
                                        )}
                                        {p.resumen.cuotasDespues < p.resumen.cuotasAntes && (
                                            <span className="text-amber-700">
                                                · le quedan {p.resumen.cuotasDespues} cuotas en vez de {p.resumen.cuotasAntes}
                                            </span>
                                        )}
                                        {p.resumen.sobrante > 0 && (
                                            <span className="font-medium">
                                                · {pesos(p.resumen.sobrante)} a favor del socio, por devolver
                                            </span>
                                        )}
                                    </div>

                                    {/* La elección entre bajar la cuota o acortar el plazo es del socio.
                                        Se puede cambiar aquí y el efecto se recalcula al momento, antes
                                        de confirmar nada; queda guardada para los abonos siguientes. */}
                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                        {[
                                            ['reducir-cuota', 'Bajar la cuota'],
                                            ['reducir-plazo', 'Acortar el plazo'],
                                        ].map(([val, etiqueta]) => (
                                            <button
                                                key={val}
                                                type="button"
                                                onClick={() => handlePoliticaAbono(p.idVm, val)}
                                                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${p.politica === val
                                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                                    : 'border-amber-300 bg-white text-amber-900 hover:border-emerald-500'}`}
                                            >
                                                {etiqueta}
                                            </button>
                                        ))}
                                        {p.origenPolitica === 'defecto' && (
                                            <span className="text-xs text-amber-700">por defecto del fondo</span>
                                        )}
                                        {p.origenPolitica === 'abono-anterior' && (
                                            <span className="text-xs text-amber-700">heredada del abono anterior</span>
                                        )}
                                        <div className="ml-auto flex flex-wrap gap-2">
                                            {/* El socio no siempre abona para deber menos: a veces paga
                                                varias cuotas de una vez y se anotan contra una sola. Esa
                                                corrección es distinta y no debe confundirse con el abono. */}
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => handleRepartir(p.idVm)}
                                                disabled={aplicandoAbonos}
                                                title="Si el socio pagó varias cuotas de una vez, reparte el importe entre ellas en vez de abonarlo a capital"
                                            >
                                                Cubrir cuotas siguientes
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => handleAplicarAbonos(p.idVm)}
                                                disabled={aplicandoAbonos}
                                            >
                                                Aplicar a este préstamo
                                            </Button>
                                        </div>
                                    </div>
                                </li>
                            ))}
                            {abonos.pendientes.length > 6 && (
                                <li className="text-amber-700">… y {abonos.pendientes.length - 6} más.</li>
                            )}
                        </ul>
                    )}

                    {abonos.bloqueados.length > 0 && (
                        <div className="mt-3 border-t border-amber-200 pt-3">
                            <button
                                type="button"
                                onClick={() => setVerBloqueados((v) => !v)}
                                aria-expanded={verBloqueados}
                                className="flex w-full items-center justify-between gap-3 text-left text-sm font-medium text-amber-900"
                            >
                                <span>
                                    Sin recalcular ({abonos.bloqueados.length}) — cada uno dice qué cuota lo impide
                                </span>
                                <span className="flex shrink-0 items-center gap-1 text-xs text-amber-700">
                                    {verBloqueados ? 'Ocultar' : 'Mostrar'}
                                    <ChevronDown className={`h-4 w-4 transition-transform ${verBloqueados ? 'rotate-180' : ''}`} />
                                </span>
                            </button>
                            {verBloqueados && (
                            <ul className="mt-1 space-y-1 text-sm text-amber-800">
                                {abonos.bloqueados.slice(0, 5).map((b) => (
                                    <li key={b.idVm}>
                                        <span className="font-medium">{b.idVm}</span>
                                        {b.excedente > 0 && <> · {pesos(b.excedente)}</>}
                                        {' — '}{b.motivo}
                                        {/* Un pago de cuotas completas, o que completa atrasos, no es un
                                            abono: la salida es «Cubrir cuotas». Y si de verdad fue un
                                            abono, se aplica a capital aunque equivalga a cuotas. */}
                                        {b.repartible && (
                                            <>
                                                {' '}
                                                <button
                                                    type="button"
                                                    onClick={() => handleRepartir(b.idVm)}
                                                    disabled={aplicandoAbonos}
                                                    className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 disabled:opacity-50"
                                                >
                                                    Cubrir cuotas
                                                </button>
                                            </>
                                        )}
                                        {b.sugiereReparto && (
                                            <>
                                                {' · '}
                                                <button
                                                    type="button"
                                                    onClick={() => handleAplicarAbonos(b.idVm, { intencion: 'abonar-capital' })}
                                                    disabled={aplicandoAbonos}
                                                    className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 disabled:opacity-50"
                                                >
                                                    Abonar a capital de todos modos
                                                </button>
                                            </>
                                        )}
                                        {/* Un reajuste revertido no está bloqueado por sus
                                            cifras sino por una decisión: se puede deshacer. */}
                                        {b.revertido && (
                                            <>
                                                {' '}
                                                <button
                                                    type="button"
                                                    onClick={() => handleAplicarAbonos(b.idVm)}
                                                    disabled={aplicandoAbonos}
                                                    className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 disabled:opacity-50"
                                                >
                                                    Aplicar de nuevo
                                                </button>
                                            </>
                                        )}
                                    </li>
                                ))}
                                {abonos.bloqueados.length > 5 && (
                                    <li className="text-amber-700">… y {abonos.bloqueados.length - 5} más.</li>
                                )}
                            </ul>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Historial de abonos a capital ya aplicados.
                Cada reajuste reescribió la deuda registrada de un socio, y el
                servidor guarda cómo estaba antes precisamente para poder
                deshacerlo. Sin esta lista ese punto de retorno existía pero no
                había desde dónde usarlo. */}
            {historialAbonos.length > 0 && (
                <details className="rounded-lg border border-gray-200 bg-white p-4">
                    <summary className="cursor-pointer select-none text-sm font-semibold text-gray-900">
                        Historial de abonos a capital ({historialAbonos.length})
                        <span className="ml-2 font-normal text-gray-500">
                            {formatCurrency(historialAbonos.filter(a => !a.revertidoEn && a.politica !== 'pago-adelantado')
                                .reduce((s, a) => s + (parseFloat(a.excedente) || 0), 0))} abonados a capital
                        </span>
                    </summary>
                    <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-gray-200 text-left text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                    <th className="py-2 pr-4">Fecha</th>
                                    <th className="py-2 pr-4">Préstamo</th>
                                    <th className="py-2 pr-4 text-right">Excedente</th>
                                    <th className="py-2 pr-4">Qué se hizo</th>
                                    <th className="py-2 pr-4 text-right">Ahorro en intereses</th>
                                    <th className="py-2 pr-4">Origen</th>
                                    <th className="py-2 text-right">Estado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {historialAbonos.map((a) => {
                                    // Solo se revierte el reajuste más reciente de cada préstamo:
                                    // deshacer uno anterior dejaría en pie el que se calculó encima.
                                    const hayPosterior = historialAbonos.some(o => o.idVm === a.idVm && !o.revertidoEn && o.id > a.id);
                                    return (
                                        <tr key={a.id} className="border-b border-gray-100 last:border-0">
                                            <td className="py-2 pr-4 tabular-nums text-gray-700">{fechaCorta(a.createdAt)}</td>
                                            <td className="py-2 pr-4 font-medium text-gray-900">{a.idVm}</td>
                                            <td className="py-2 pr-4 text-right tabular-nums text-gray-900">{formatCurrency(a.excedente)}</td>
                                            <td className="py-2 pr-4 text-gray-700">
                                                {a.politica === 'reducir-plazo' ? 'Reducir el plazo'
                                                    : a.politica === 'pago-adelantado' ? 'Pago adelantado de cuotas'
                                                        : 'Reducir la cuota'}
                                            </td>
                                            <td className="py-2 pr-4 text-right tabular-nums text-gray-700">
                                                {a.resumen?.ahorroInteres > 0 ? formatCurrency(a.resumen.ahorroInteres) : '—'}
                                            </td>
                                            <td className="py-2 pr-4 text-gray-600">
                                                {a.origen === 'barrido' ? 'Automático' : a.origen === 'edicion' ? 'Al guardar el pago' : 'Manual'}
                                            </td>
                                            <td className="py-2 text-right">
                                                {a.revertidoEn ? (
                                                    <span className="text-xs text-gray-500">Revertido el {fechaCorta(a.revertidoEn)}</span>
                                                ) : hayPosterior ? (
                                                    <span className="text-xs text-gray-400" title="Revierte primero el reajuste más reciente de este préstamo">
                                                        Hay uno posterior
                                                    </span>
                                                ) : (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => handleRevertirAbono(a)}
                                                        disabled={revirtiendoId === a.id}
                                                    >
                                                        {revirtiendoId === a.id ? 'Revirtiendo…' : 'Revertir'}
                                                    </Button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <p className="mt-2 text-xs text-gray-500">
                        Revertir devuelve cada cuota a como estaba antes del reajuste. Lo que el socio pagó no cambia,
                        y el sistema no vuelve a aplicar ese abono solo: hay que pedirlo desde el aviso de arriba.
                    </p>
                </details>
            )}
            </PanelTema>


            {/* Modals */}
            <SaldoAFavorModal
                isOpen={showSaldoDetail}
                onClose={() => setShowSaldoDetail(false)}
                items={stats.saldoItems}
                devueltos={saldosAFavor.devueltos}
                onMarcar={handleMarcarDevuelto}
                marcando={marcandoSaldo}
                onAnotar={handleAnotarSaldo}
                anotando={anotandoSaldo}
            />
            <MoraDetailModal
                isOpen={showMoraDetail}
                onClose={() => setShowMoraDetail(false)}
                items={stats.moraItems}
            />

            {/* ═══════════════════════ REGISTRAR / EDITAR PAGO ═══════════════════════════════
                Misma estructura que SavingFormModal: secciones con encabezado en vez de la
                numeración cruda heredada del Excel (1. Id_EP … 23.), los mismos campos de
                ui/ en lugar de ocho <select> copiados a mano, y un diálogo de verdad
                (Escape, foco, lector de pantalla). La lógica de guardado no cambia. */}
            {isModalOpen && (
                <Modal
                    onClose={selectingRecord ? () => setIsModalOpen(false) : handleCloseModal}
                    icon={selectingRecord ? Search : Wallet}
                    title={selectingRecord ? 'Registrar pago' : (isEditing ? `Cuota ${paymentForm.externalId || ''}`.trim() : 'Registrar pago')}
                    subtitle={selectingRecord
                        ? 'Busca la cuota con uno o más filtros; los resultados se actualizan al escribir'
                        : [`${paymentForm.nombre || ''} ${paymentForm.apellido || ''}`.trim(), paymentForm.idVm].filter(Boolean).join(' · ') || 'Completa los datos del pago'}
                    footer={selectingRecord ? (
                        <div className="flex justify-end">
                            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancelar</Button>
                        </div>
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <ResumenDelPago cuota={paymentForm.valorCuotaVariable} pagado={paymentForm.valorCuotaPago} estado={paymentForm.estado} penalizacion={penalizacionMora.valor} />
                            <div className="flex gap-3">
                                <Button type="button" variant="outline" onClick={handleCloseModal}>Cancelar</Button>
                                <Button type="submit" form="form-pago" disabled={isSaving}>
                                    {isSaving ? 'Guardando…' : 'Guardar cambios'}
                                </Button>
                            </div>
                        </div>
                    )}
                >
                    {selectingRecord ? (
                        <div className="space-y-4">
                            <FormSection icon={Search} title="Buscar la cuota" columns="md:grid-cols-3">
                                <Campo id="sel-idep" label="ID de la cuota">
                                    <Input id="sel-idep" type="text" autoFocus placeholder="Ej: P59, P122..." value={selectorSearch} onChange={e => setSelectorSearch(e.target.value)} />
                                </Campo>
                                <Campo id="sel-socio" label="Socio">
                                    <Select
                                        id="sel-socio"
                                        value={selectorClientId}
                                        onChange={e => {
                                            setSelectorClientId(e.target.value);
                                            setSelectorIdVm('');
                                        }}
                                    >
                                        <option value="">— Todos los socios —</option>
                                        {selectorUniqueClients.map(([id, c]) => <option key={id} value={id}>{c.name} {c.surname1}</option>)}
                                    </Select>
                                </Campo>
                                <Campo id="sel-idvm" label="Préstamo" hint={selectorClientId ? 'Filtrado por el socio elegido' : null}>
                                    <Select id="sel-idvm" value={selectorIdVm} onChange={e => setSelectorIdVm(e.target.value)}>
                                        <option value="">— Todos —</option>
                                        {selectorUniqueIdVms.map(v => <option key={v} value={v}>{v}</option>)}
                                    </Select>
                                </Campo>
                                <Campo id="sel-mes" label="Mes de pago">
                                    <Select id="sel-mes" value={selectorMes} onChange={e => setSelectorMes(e.target.value)}>
                                        <option value="">— Todos los meses —</option>
                                        {MONTH_LABELS_ES.map(m => <option key={m} value={m}>{m}</option>)}
                                    </Select>
                                </Campo>
                                <Campo id="sel-estado" label="Estado">
                                    <Select id="sel-estado" value={selectorEstado} onChange={e => setSelectorEstado(e.target.value)}>
                                        <option value="">— Todos —</option>
                                        <option value="Pendiente">Pendiente</option>
                                        <option value="Pago">Pago</option>
                                    </Select>
                                </Campo>
                                <Campo id="sel-cuota" label="N.º de cuota">
                                    <Input id="sel-cuota" type="number" min="1" placeholder="Ej: 1, 2, 3..." value={selectorCuota} onChange={e => setSelectorCuota(e.target.value)} />
                                </Campo>
                            </FormSection>

                            {selectorAnyFilter && (
                                                                <div className="flex items-center justify-between">
                                                                    <p className="text-xs text-gray-500">{selectorFiltered.length} resultado(s) encontrado(s)</p>
                                                                    <button type="button" onClick={clearSelectorFilters} className="text-xs text-red-500 hover:text-red-700 font-medium underline">Limpiar todos los filtros</button>
                                                                </div>
                                                            )}

                                                            {!selectorAnyFilter && (
                                                                <div className="text-center py-8 text-sm text-gray-400 border-2 border-dashed border-gray-200 rounded-lg">
                                                                    <Search className="h-8 w-8 mx-auto mb-2 text-gray-300" />
                                                                    Selecciona al menos un filtro para ver registros
                                                                </div>
                                                            )}

                                                            {selectorAnyFilter && selectorFiltered.length === 0 && (
                                                                <div className="text-center py-8 text-sm text-gray-400 border border-dashed border-gray-200 rounded-lg">
                                                                    No se encontraron registros con los filtros aplicados
                                                                </div>
                                                            )}

                                                            {selectorAnyFilter && selectorFiltered.length > 0 && (
                                                                <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
                                                                    {selectorFiltered.map(p => (
                                                                        <button
                                                                            key={p.id}
                                                                            type="button"
                                                                            onClick={() => handleOpenModal(p)}
                                                                            className="w-full text-left border-2 border-gray-200 hover:border-brand-primary rounded-lg px-4 py-3 transition-all group hover:shadow-md bg-white"
                                                                        >
                                                                            <div className="flex items-center justify-between">
                                                                                <div className="flex items-center gap-4">
                                                                                    <span className="inline-flex items-center justify-center min-w-[60px] h-9 rounded-md bg-brand-primary/10 text-brand-primary font-bold text-sm px-2 group-hover:bg-brand-primary group-hover:text-white transition-colors">
                                                                                        {p.externalId}
                                                                                    </span>
                                                                                    <div>
                                                                                        <div className="font-semibold text-gray-900 text-sm">{clientsById[p.clientId]?.name} {clientsById[p.clientId]?.surname1}</div>
                                                                                        <div className="text-xs text-gray-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                                                                                            <span className="font-mono font-semibold">{p.idVm}</span>
                                                                                            <span className="text-gray-300">|</span>
                                                                                            <span>{p.mesPago}</span>
                                                                                            <span className="text-gray-300">|</span>
                                                                                            <span>Cuota #{p.itemQuantity}</span>
                                                                                            <span className="text-gray-300">|</span>
                                                                                            <span className="font-semibold text-gray-700">{pesos(parseFloat(p.valorCuotaVariable || 0))}</span>
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                                <div className="flex items-center gap-2 shrink-0">
                                                                                    <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${p.estado === 'Pago' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{p.estado}</span>
                                                                                    <Edit size={15} className="text-gray-300 group-hover:text-brand-primary transition-colors" />
                                                                                </div>
                                                                            </div>
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}
                        </div>
                    ) : (
                        <form id="form-pago" onSubmit={handleSubmit} className="space-y-4">
                            <FormSection icon={UserCircle2} title="Socio y cuota" subtitle="Quién paga y qué cuota es">
                                <Campo id="pg-idep" label="ID de la cuota">
                                    <Select
                                        id="pg-idep"
                                        className="font-bold text-brand-primary"
                                        value={paymentForm.externalId || ''}
                                        onChange={e => {
                                            const selectedId = e.target.value;
                                            setPaymentForm(prev => ({ ...prev, externalId: selectedId }));
                                            if (selectedId) {
                                                const found = payments.find(p => p.externalId === selectedId);
                                                if (found) handleOpenModal(found);
                                            }
                                        }}
                                    >
                                        <option value="">Seleccionar cuota…</option>
                                        {[...payments]
                                            .sort((a, b) => {
                                                const na = parseInt((a.externalId || '').replace(/\D/g, '') || '0');
                                                const nb = parseInt((b.externalId || '').replace(/\D/g, '') || '0');
                                                return nb - na;
                                            })
                                            .map(p => (
                                                <option key={p.id} value={p.externalId}>
                                                    {p.externalId}
                                                </option>
                                            ))}
                                    </Select>
                                </Campo>
                                <Campo id="pg-socio" label="Socio">
                                    <Select
                                        id="pg-socio"
                                        value={paymentForm.clientId}
                                        onChange={e => {
                                            setIsEditing(false);
                                            setEditingId(null);
                                            setPaymentForm(prev => ({ ...prev, clientId: e.target.value }));
                                        }}
                                    >
                                        <option value="">Seleccionar socio…</option>
                                        {(clientsWithActiveLoans || []).map(c => <option key={c.id} value={c.id}>{c.customerId || c.id} - {c.name} {c.surname1}</option>)}
                                    </Select>
                                </Campo>
                                <Campo id="pg-nombre" label="Nombre">
                                    <Input id="pg-nombre" value={paymentForm.nombre || ''} onChange={e => setPaymentForm(prev => ({ ...prev, nombre: e.target.value }))} />
                                </Campo>
                                <Campo id="pg-apellido" label="Apellido">
                                    <Input id="pg-apellido" value={paymentForm.apellido || ''} onChange={e => setPaymentForm(prev => ({ ...prev, apellido: e.target.value }))} />
                                </Campo>
                            </FormSection>

                            {/* El préstamo va antes que la cuota porque elegirlo autocompleta casi todo
                                lo demás (mes de desembolso, saldo, interés, banco, n.º de cuota). */}
                            <FormSection icon={Landmark} title="Préstamo" subtitle="Elegirlo completa el resto de los datos del crédito">
                                <Campo id="pg-idvm" label="Préstamo">
                                    <Select
                                        id="pg-idvm"
                                        value={paymentForm.idVm}
                                        onChange={e => {
                                            const loan = disbursedLoans.find(l => (l.idVm === e.target.value || l.orderId === e.target.value));
                                            if (loan) {
                                                const existingPaymentsCount = payments.filter(p => p.idVm === (loan.idVm || loan.orderId)).length;
                                                setPaymentForm(prev => ({
                                                    ...prev,
                                                    idVm: e.target.value,
                                                    mesDesembolso: loan.mesDesembolso,
                                                    saldoInicial: loan.valorPrestado || loan.monto,
                                                    cuotasPrestamo: loan.cuotas,
                                                    interesMensual: loan.interesMensual,
                                                    estadoPrestamo: loan.estado,
                                                    banco: loan.banco,
                                                    cuentaAhorros: loan.cuentaAhorros,
                                                    itemQuantity: (existingPaymentsCount + 1).toString()
                                                }));
                                            } else {
                                                setPaymentForm(prev => ({ ...prev, idVm: e.target.value }));
                                            }
                                        }}
                                    >
                                        <option value="">Manual / ninguno</option>
                                        {(disbursedLoans || [])
                                            .filter(l => l && l.clientId && (!paymentForm.clientId || l.clientId.toString() === paymentForm.clientId.toString()))
                                            .map(l => (
                                                <option key={l.id} value={l.idVm || l.orderId}>
                                                    {l.idVm || l.orderId} - {l.estado} ({pesos(parseFloat(l.valorPrestado || l.monto || 0))})
                                                </option>
                                            ))
                                        }
                                    </Select>
                                </Campo>
                                <Campo id="pg-estprest" label="Estado del préstamo">
                                    {/* Solo lectura a propósito: es el estado REAL del préstamo (idVm),
                                        no un campo independiente del pago — el backend ya lo deriva del
                                        préstamo al guardar; esto solo lo muestra. */}
                                    <div
                                        id="pg-estprest"
                                        className={`flex h-10 w-full items-center rounded-md border px-3 text-sm font-semibold ${
                                            (paymentForm.estadoPrestamo || '').toLowerCase().includes('vigente') ? 'bg-blue-50 border-blue-200 text-blue-700'
                                            : (paymentForm.estadoPrestamo || '').toLowerCase().includes('cancel') ? 'bg-gray-100 border-gray-200 text-gray-500'
                                            : 'bg-amber-50 border-amber-200 text-amber-700'
                                        }`}
                                    >
                                        {paymentForm.estadoPrestamo || 'Sin préstamo asociado'}
                                    </div>
                                </Campo>
                                <Campo id="pg-mesdes" label="Mes de desembolso">
                                    <Input id="pg-mesdes" value={paymentForm.mesDesembolso || ''} onChange={e => setPaymentForm(prev => ({ ...prev, mesDesembolso: e.target.value }))} />
                                </Campo>
                                <CampoDinero
                                    id="pg-saldoini" label="Saldo inicial"
                                    value={paymentForm.saldoInicial || ''}
                                    onChange={e => setPaymentForm(prev => ({ ...prev, saldoInicial: e.target.value }))}
                                />
                                <Campo id="pg-interes" label="Interés mensual" hint="En decimal: 0,014 equivale a 1,4 %">
                                    <FormattedNumberInput
                                        id="pg-interes"
                                        isPercent={true}
                                        step="0.0001"
                                        min="0"
                                        max="1"
                                        value={paymentForm.interesMensual || ''}
                                        onChange={e => setPaymentForm(prev => ({ ...prev, interesMensual: e.target.value }))}
                                        placeholder="Ej: 0.02 = 2%"
                                    />
                                </Campo>
                                <Campo id="pg-ncuota" label="N.º de cuota a pagar">
                                    <Select
                                        id="pg-ncuota"
                                        value={paymentForm.itemQuantity}
                                        onChange={e => setPaymentForm(prev => ({ ...prev, itemQuantity: e.target.value ? parseInt(e.target.value, 10) : '' }))}
                                    >
                                        <option value="">Seleccionar…</option>
                                        {(() => {
                                            const realLoan = paymentForm.idVm
                                                ? disbursedLoans.find(l => (l.idVm || l.orderId) === paymentForm.idVm)
                                                : null;
                                            const maxCuotas = parseInt(realLoan?.cuotas || paymentForm.cuotasPrestamo || 12);
                                            return Array.from({ length: maxCuotas }, (_, i) => (
                                                <option key={i + 1} value={i + 1}>Cuota {i + 1}</option>
                                            ));
                                        })()}
                                    </Select>
                                </Campo>
                                <Campo id="pg-totcuotas" label="Total de cuotas del plan" hint="Solo informativo">
                                    <Input
                                        id="pg-totcuotas"
                                        type="number"
                                        readOnly
                                        value={(() => {
                                            if (!paymentForm.idVm) return paymentForm.cuotasPrestamo || '';
                                            const loan = disbursedLoans.find(l => (l.idVm || l.orderId) === paymentForm.idVm);
                                            return loan?.cuotas ?? paymentForm.cuotasPrestamo ?? '';
                                        })()}
                                        className="bg-gray-50 text-gray-500 cursor-not-allowed"
                                    />
                                </Campo>
                            </FormSection>

                            <FormSection icon={CalendarDays} title="Cuota" subtitle="Vencimiento y lo que vale">
                                <Campo id="pg-fechamax" label="Fecha de pago máxima">
                                    <Input
                                        id="pg-fechamax"
                                        type="date"
                                        value={paymentForm.fechaPagoMax || ''}
                                        onChange={e => {
                                            const val = e.target.value;
                                            let calculatedMes = paymentForm.mesPago;
                                            if (val) {
                                                const [, monthStr] = val.split('-');
                                                const mesIdx = parseInt(monthStr, 10) - 1;
                                                calculatedMes = MONTH_LABELS_ES[mesIdx] || calculatedMes;
                                            }
                                            setPaymentForm(prev => ({ ...prev, fechaPagoMax: val, mesPago: calculatedMes }));
                                        }}
                                    />
                                </Campo>
                                <Campo id="pg-mespago" label="Mes de pago">
                                    <Select
                                        id="pg-mespago"
                                        value={paymentForm.mesPago}
                                        onChange={e => setPaymentForm(prev => ({ ...prev, mesPago: e.target.value }))}
                                    >
                                        <option value="">Seleccionar mes…</option>
                                        {MONTH_LABELS_ES.map(m => (
                                            <option key={m} value={m}>{m}</option>
                                        ))}
                                    </Select>
                                </Campo>
                                <CampoDinero
                                    id="pg-intereses" label="Intereses amortizados"
                                    value={paymentForm.valorInteresesAmortizados || ''}
                                    onChange={e => setPaymentForm(prev => ({ ...prev, valorInteresesAmortizados: e.target.value }))}
                                />
                                <CampoDinero
                                    id="pg-cuotavar" label="Valor de la cuota" destacado
                                    value={paymentForm.valorCuotaVariable || ''}
                                    onChange={e => setPaymentForm(prev => ({ ...prev, valorCuotaVariable: e.target.value }))}
                                />
                                {avisoValorCuota && (
                                    <div className="col-span-full rounded-xl border border-amber-300 bg-amber-50 p-3" role="alert">
                                        <p className="text-xs font-bold text-amber-900">Ojo con el valor de la cuota</p>
                                        <p className="mt-1 text-xs text-amber-800">{avisoValorCuota.texto}</p>
                                        <button
                                            type="button"
                                            className="mt-2 rounded-lg border border-amber-600 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                                            onClick={() => setPaymentForm(prev => ({ ...prev, valorCuotaVariable: String(avisoValorCuota.valorCronograma) }))}
                                        >
                                            Dejar el valor en {formatCurrency(avisoValorCuota.valorCronograma)}
                                        </button>
                                    </div>
                                )}
                            </FormSection>

                            <FormSection icon={Wallet} title="Pago" subtitle="Cuánto pagó el socio y cómo queda la cuota">
                                <Campo id="pg-estado" label="Estado">
                                    <Select
                                        id="pg-estado"
                                        value={paymentForm.estado}
                                        onChange={e => setPaymentForm({ ...paymentForm, estado: e.target.value })}
                                    >
                                        <option value="">Seleccionar…</option>
                                        {estadoOptions.map(est => (
                                            <option key={est} value={est}>{est}</option>
                                        ))}
                                    </Select>
                                </Campo>
                                <CampoDinero
                                    id="pg-valorpago" label="Valor pagado" destacado required
                                    value={paymentForm.valorCuotaPago}
                                    onChange={e => setPaymentForm({ ...paymentForm, valorCuotaPago: e.target.value })}
                                />
                                <CampoDinero
                                    id="pg-penalizacion" label="Penalización por mora"
                                    value={String(penalizacionMora.valor)}
                                    onChange={() => {}}
                                    readOnly
                                    tabIndex={-1}
                                    aria-describedby="pg-penalizacion-nota"
                                    className={cn('tabular-nums bg-gray-50 cursor-not-allowed', penalizacionMora.valor > 0 ? 'font-bold text-rose-700' : 'text-gray-500')}
                                />
                                <p id="pg-penalizacion-nota" className="col-span-full -mt-2 text-xs text-gray-500">
                                    {penalizacionMora.valor > 0
                                        ? <>
                                            {penalizacionMora.diasCobrados} {penalizacionMora.diasCobrados === 1 ? 'día' : 'días'} después de la fecha máxima
                                            ({fechaCorta(paymentForm.vencimientoCuota)}) × {formatCurrency(RECARGO_DIARIO_PRESTAMO)}.
                                            {' '}Total a pagar: <strong className="text-gray-700">{formatCurrency((parseFloat(paymentForm.valorCuotaVariable) || 0) + penalizacionMora.valor)}</strong>.
                                            {' '}Del valor pagado primero se cubre la cuota y después la penalización; no se abona a capital.
                                            {repartoPenalizacion.recargoPendiente > 0 && <> Si solo paga la cuota, quedan {formatCurrency(repartoPenalizacion.recargoPendiente)} de penalización pendientes.</>}
                                        </>
                                        : 'Se calcula sola al marcar la cuota como «Pago»: $1.500 por cada día después de la fecha máxima de pago, desde el 1 de enero de 2027.'}
                                </p>
                                <CampoDinero
                                    id="pg-saldofinal" label="Saldo final"
                                    value={paymentForm.saldoFinal || ''}
                                    onChange={e => setPaymentForm(prev => ({ ...prev, saldoFinal: e.target.value }))}
                                />

                                {/* Aviso de abono extraordinario.
                                                                    Guardar un pago mayor que la cuota reescribe el cronograma del
                                                                    préstamo, y hasta ahora eso ocurría sin que la pantalla lo
                                                                    dijera. Aquí se anuncia antes de guardar, con el excedente a la
                                                                    vista y la política a elegir — que es una decisión del socio,
                                                                    no del sistema. */}
                                                                {excedenteAbono > 0 && (
                                                                    <div className="col-span-full rounded-xl border border-amber-300 bg-amber-50 p-4">
                                                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                                                                            <span className="text-sm font-bold text-amber-900">Pago por encima de la cuota</span>
                                                                            <span className="text-sm text-amber-800">
                                                                                paga {formatCurrency(paymentForm.valorCuotaPago)} sobre una cuota de {formatCurrency(paymentForm.valorCuotaVariable)}.
                                                                                <strong className="ml-1">Sobran {formatCurrency(excedenteAbono)}.</strong>
                                                                            </span>
                                                                        </div>
                                                                        {paymentForm.estado === 'Pago' ? (
                                                                            <>
                                                                                <p className="mt-1 text-xs text-amber-800">
                                                                                    Al guardar, el sistema decide si ese dinero paga cuotas completas o abona a
                                                                                    capital, y lo cuenta. Esto es lo que hará:
                                                                                </p>
                                                                                {isEditing && editingId && (
                                                                                    <VistaPreviaPago
                                                                                        idVm={paymentForm.idVm}
                                                                                        cuotaId={editingId}
                                                                                        valorCuotaPago={paymentForm.valorCuotaPago}
                                                                                        fechaPagoMax={paymentForm.fechaPagoMax}
                                                                                        politica={politicaAbono}
                                                                                        intencion={intencionPago}
                                                                                        onIntencion={setIntencionPago}
                                                                                        onResultado={setVistaPrevia}
                                                                                    />
                                                                                )}
                                                                            </>
                                                                        ) : (
                                                                            // El servidor solo aplica el abono cuando la cuota queda
                                                                            // en 'Pago'. Anunciar el recálculo con otro estado era
                                                                            // prometer algo que no iba a ocurrir.
                                                                            <p className="mt-1 text-xs font-semibold text-red-700">
                                                                                Con el estado en «{paymentForm.estado || 'sin definir'}» el abono NO se aplicará:
                                                                                cambia el estado a «Pago» para que se recalculen las cuotas siguientes.
                                                                            </p>
                                                                        )}
                                                                        {/* Pagar cuotas completas no tiene política que elegir: la pregunta
                                                                            solo vale cuando algo se va a abonar a capital. */}
                                                                        {(() => {
                                                                            const eleccion = vistaPrevia && vistaPrevia.decision !== 'nada' ? (intencionPago || vistaPrevia.decision) : null;
                                                                            const resumen = eleccion ? (eleccion === 'cubrir-cuotas' ? vistaPrevia.cubrir : vistaPrevia.abonar) : null;
                                                                            const hayAbono = !resumen || Boolean(resumen.abono);
                                                                            if (!hayAbono) return null;
                                                                            return (
                                                                                <>
                                                                            <p className="mt-3 text-xs font-bold text-amber-900">
                                                                                Si se abona a capital, ¿qué se hace con ese abono?
                                                                            </p>
                                                                            <div className="mt-1.5 flex flex-wrap gap-2">
                                                                                {[
                                                                                    ['reducir-cuota', 'Reducir la cuota', 'mismo plazo, cuotas más bajas', true],
                                                                                    ['reducir-plazo', 'Reducir el plazo', 'misma cuota, termina antes', false],
                                                                                ].map(([val, titulo, nota, esDefecto]) => (
                                                                                    <button
                                                                                        key={val}
                                                                                        type="button"
                                                                                        onClick={() => setPoliticaAbono(val)}
                                                                                        className={`flex-1 min-w-[190px] rounded-lg border px-3 py-2 text-left transition-colors ${politicaAbono === val
                                                                                            ? 'border-amber-600 bg-white ring-1 ring-amber-600'
                                                                                            : 'border-amber-200 bg-white/60 hover:bg-white'}`}
                                                                                    >
                                                                                        <span className="flex items-center gap-1.5">
                                                                                            <span className="text-sm font-bold text-amber-900">{titulo}</span>
                                                                                            {esDefecto && (
                                                                                                <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                                                                                                    por defecto
                                                                                                </span>
                                                                                            )}
                                                                                        </span>
                                                                                        <span className="block text-xs text-amber-700">{nota}</span>
                                                                                    </button>
                                                                                ))}
                                                                            </div>
                                                                            <p className="mt-2 text-[11px] text-amber-700">
                                                                                Reducir el plazo le ahorra más intereses al socio; reducir la cuota conserva más
                                                                                rendimiento para el fondo. La elección es del socio.
                                                                            </p>
                                                                                </>
                                                                            );
                                                                        })()}
                                                                    </div>
                                                                )}
                            </FormSection>

                            <FormSection icon={Landmark} title="Medio de pago" subtitle="Por dónde llegó el dinero">
                                <Campo id="pg-banco" label="Banco">
                                    <Select
                                        id="pg-banco"
                                        value={paymentForm.banco}
                                        onChange={e => setPaymentForm({ ...paymentForm, banco: e.target.value })}
                                    >
                                        <option value="">Seleccionar banco…</option>
                                        {COLOMBIAN_BANKS_WITH_OTHER.map(bank => (
                                            <option key={bank} value={bank}>{bank}</option>
                                        ))}
                                    </Select>
                                </Campo>
                                <Campo id="pg-transaccion" label="N.º de transacción">
                                    <Input id="pg-transaccion" value={paymentForm.numeroTransaccion} onChange={e => setPaymentForm({ ...paymentForm, numeroTransaccion: e.target.value })} />
                                </Campo>
                                <Campo id="pg-cuentaah" label="Cuenta de ahorros">
                                    <Input id="pg-cuentaah" value={paymentForm.cuentaAhorros} onChange={e => setPaymentForm({ ...paymentForm, cuentaAhorros: e.target.value })} />
                                </Campo>
                                <Campo id="pg-obs" label="Observaciones">
                                    <Input id="pg-obs" value={paymentForm.observaciones} onChange={e => setPaymentForm({ ...paymentForm, observaciones: e.target.value })} />
                                </Campo>
                            </FormSection>

                            <FormSection icon={FileText} title="Soporte de pago" subtitle="Comprobante del pago (JPG, PNG o PDF)" columns="grid-cols-1">
                                {isEditing && soportesInfo[editingId] && !soporteFile && (
                                                                    <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-lg px-4 py-3">
                                                                        <div className="flex items-center gap-3">
                                                                            <FileDown className="h-5 w-5 text-blue-600 shrink-0" />
                                                                            <div>
                                                                                <p className="text-sm font-semibold text-blue-800">Soporte adjunto</p>
                                                                                <p className="text-xs text-blue-600">{soportesInfo[editingId].name}</p>
                                                                            </div>
                                                                        </div>
                                                                        <div className="flex gap-2">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleDownloadSoporte(editingId, soportesInfo[editingId].name)}
                                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 rounded-md transition-colors"
                                                                            >
                                                                                <FileDown className="h-3.5 w-3.5" /> Descargar
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleDeleteSoporte(editingId)}
                                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-100 hover:bg-red-200 rounded-md transition-colors"
                                                                            >
                                                                                <X className="h-3.5 w-3.5" /> Eliminar
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                <div
                                                                    className={`relative border-2 border-dashed rounded-lg p-6 transition-all duration-200 ease-in-out text-center ${soporteFile
                                                                        ? 'border-brand-primary bg-brand-primary/5'
                                                                        : 'border-gray-300 hover:border-brand-primary hover:bg-gray-50'
                                                                        }`}
                                                                >
                                                                    <input
                                                                        type="file"
                                                                        aria-label="Subir soporte de pago"
                                                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                                                        accept=".jpg,.jpeg,.png,.pdf"
                                                                        onChange={(e) => {
                                                                            if (e.target.files && e.target.files[0]) {
                                                                                setSoporteFile(e.target.files[0]);
                                                                            }
                                                                        }}
                                                                    />
                                                                    <div className="flex flex-col items-center justify-center space-y-2">
                                                                        {soporteFile ? (
                                                                            <>
                                                                                <div className="bg-brand-primary/20 p-3 rounded-full">
                                                                                    <FileDown className="h-6 w-6 text-brand-primary" />
                                                                                </div>
                                                                                <p className="text-sm font-medium text-gray-900">{soporteFile.name}</p>
                                                                                <p className="text-xs text-gray-500">{(soporteFile.size / 1024 / 1024).toFixed(2)} MB</p>
                                                                                <div className="z-10 relative mt-2">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.preventDefault();
                                                                                            e.stopPropagation();
                                                                                            setSoporteFile(null);
                                                                                        }}
                                                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-100 hover:bg-red-200 rounded-md transition-colors"
                                                                                    >
                                                                                        <X className="h-3.5 w-3.5" /> Eliminar Archivo
                                                                                    </button>
                                                                                </div>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <div className="bg-gray-100 p-3 rounded-full">
                                                                                    <Plus className="h-6 w-6 text-gray-400" />
                                                                                </div>
                                                                                <p className="text-sm font-medium text-gray-900">
                                                                                    {isEditing && soportesInfo[editingId]
                                                                                        ? 'Arrastra para reemplazar el soporte actual'
                                                                                        : <>
                                                                                            Arrastra una imagen/PDF aquí o <span className="text-brand-primary">explora</span>
                                                                                          </>}
                                                                                </p>
                                                                                <p className="text-xs text-gray-500">JPG, PNG o PDF (Máximo 10MB)</p>
                                                                            </>
                                                                        )}
                                                                    </div>
                                                                </div>
                            </FormSection>
                        </form>
                    )}
                </Modal>
            )}
        </div>
    );
};

export default PaymentsListPage;
