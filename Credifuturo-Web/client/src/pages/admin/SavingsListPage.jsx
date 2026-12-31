import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../config/api';
import { RefreshCw, PiggyBank, AlertTriangle, Inbox, Download, DollarSign, AlertCircle, Users, X, Calendar, Activity, UserCheck, Pencil } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { useUi } from '../../context/UiContext';
import ListHeader from '../../components/admin/ListHeader';
import SavingFormModal from '../../components/admin/SavingFormModal';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros } from '../../components/ui/BarraFiltros';
import { hoyISO } from '../../utils/fechas';
import * as XLSX from 'xlsx';
import { formatDate, darFormatoPesos } from '../../utils/excelUtils';
import { comoPorcentaje } from '../../utils/porcentaje';
import { useSortTable, SortIcon } from '../../utils/useSortTable';
import { pesos } from '../../utils/pesos';

// La penalización que «Repartir» descuenta de las utilidades: fila negativa «Descuento Total Anual Penalizacion»
// (el valor vive en `amount`, no en `valorAPenalizar`). Misma definición del servidor (services/ajustesGanancias.js).
const esDescuentoPenalizacion = (s) => String(s?.status || '').trim().toLowerCase() === 'descuento total anual penalizacion';

const StatCard = ({ title, value, description, icon: Icon, color, customBg, isDark = false, textColor, onClick }) => (
    <Card
        className={`transition-all duration-200 overflow-hidden relative ${onClick ? 'cursor-pointer hover:shadow-md active:scale-[0.98]' : ''}`}
        style={customBg ? { background: customBg, border: 'none' } : {}}
        onClick={onClick}
    >
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 relative z-10">
            <CardTitle className={`text-sm font-medium ${isDark ? 'text-white/90' : 'text-gray-500'}`}>{title}</CardTitle>
            <Icon className={`h-4 w-4 ${color}`} />
        </CardHeader>
        <CardContent className="relative z-10">
            <div className={`text-2xl font-bold ${textColor || (isDark ? 'text-white' : 'text-gray-900')}`}>{value}</div>
            <p className={`text-xs mt-1 ${isDark ? 'text-white/80' : 'text-gray-500'}`}>{description}</p>
        </CardContent>
    </Card>
);

const MoraModal = ({ details, onClose }) => {
    if (!details || details.length === 0) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200 text-left">
                {/* Header */}
                <div className="px-6 py-4 bg-red-600 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="h-6 w-6" />
                        <h3 className="text-xl font-bold">Detalle de Cartera en Mora</h3>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Content */}
                <div className="max-h-[70vh] overflow-y-auto p-0">
                    <div className="bg-red-50 px-6 py-3 border-b border-red-100 italic text-red-700 text-sm">
                        Socios con ahorros pendientes desde el 1 de enero hasta hoy
                    </div>
                    <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase font-bold tracking-wider">
                            <tr>
                                <th className="px-6 py-3">Socio / Cédula</th>
                                <th className="px-6 py-3 text-center">Meses Pendientes</th>
                                <th className="px-6 py-3 text-right">Penalización</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {details.map((socio) => (
                                <tr key={socio.clientId} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500">
                                                <Users className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-gray-900">{socio.nombre}</div>
                                                <div className="text-xs text-gray-500">{socio.cedula}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-100 text-red-700 font-bold text-sm">
                                            {socio.mesesPendientes.length}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="font-bold text-red-600">
                                            {pesos(socio.penalizacion)}
                                        </div>
                                        <div className="text-[10px] text-gray-400">
                                            {socio.diasDesdeDia11} días de mora
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                    <Button onClick={onClose} size="lg">
                        Cerrar Detalle
                    </Button>
                </div>
            </div>
        </div>
    );
};

const PenaltyModal = ({ details, onClose, nota = 'Registros con penalización pagada en el año actual' }) => {
    if (!details || details.length === 0) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden relative z-10 animate-in fade-in zoom-in duration-200 text-left">
                {/* Header */}
                <div className="px-6 py-4 bg-amber-500 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                        <DollarSign className="h-6 w-6" />
                        <h3 className="text-xl font-bold">Detalle de Penalidades Pagadas</h3>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Content */}
                <div className="max-h-[70vh] overflow-y-auto p-0">
                    <div className="bg-amber-50 px-6 py-3 border-b border-amber-100 italic text-amber-700 text-sm">
                        {nota}
                    </div>
                    <table className="w-full text-left border-collapse">
                        <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase font-bold tracking-wider">
                            <tr>
                                <th className="px-6 py-3">Socio / Cédula</th>
                                <th className="px-6 py-3 text-center">Fecha / Mes</th>
                                <th className="px-6 py-3 text-right">Valor Penalizado</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {details.map((item) => (
                                <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500">
                                                <Users className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-gray-900">{item.nombre}</div>
                                                <div className="text-xs text-gray-500">{item.cedula}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <div className="text-xs font-bold text-gray-700">{item.mes}</div>
                                        <div className="text-[10px] text-gray-400 font-mono">{item.fecha}</div>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="font-bold text-amber-600">
                                            {pesos(item.valor)}
                                        </div>
                                        <div className="text-[10px] text-gray-400">
                                            {item.dias} días de penalización
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                    <Button onClick={onClose} size="lg" className="bg-amber-500 hover:bg-amber-600">
                        Cerrar Detalle
                    </Button>
                </div>
            </div>
        </div>
    );
};

// Configuración de columnas — 1-orders_table_ahorro_mensual
// NOTA DE ARQUITECTURA:
//   - 'id'            → ID autoincremental interno de DB (técnico, NO usar como identificador de negocio)
//   - 'externalId'    → AM## — consecutivo funcional del ahorro (identificador del registro)
//   - 'clientCustomerId' → Customer_id del negocio (PK oficial de clientes)
const TABLE_COLUMNS = [
    { key: 'externalId', label: 'Id_VM', align: 'center', minWidth: '100px', highlight: true },
    { key: 'clientCustomerId', label: 'Customer_id', align: 'center', minWidth: '110px', highlight: true },
    { key: 'clientName', label: 'Nombre', align: 'left', minWidth: '140px' },
    { key: 'clientSurname', label: 'Apellido', align: 'left', minWidth: '140px' },
    { key: 'status', label: 'Estado', align: 'center', minWidth: '130px', isTypeBadge: true },
    { key: 'date', label: 'Fecha Pago', align: 'center', minWidth: '130px', isDate: true },
    { key: 'year', label: 'Año pago', align: 'center', minWidth: '80px', isNumber: true },
    { key: 'month', label: 'Mes pago', align: 'center', minWidth: '110px' },
    { key: 'penalizacion', label: 'Penalizacion', align: 'center', minWidth: '120px', isPenBadge: true },
    { key: 'diasPenalizacion', label: 'Dias Penalizacion', align: 'center', minWidth: '110px', isNumber: true },
    { key: 'amount', label: 'Valor Mensual', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'valorAPenalizar', label: 'Valor a Penalizar', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'valorAhorrado', label: 'Valor Ahorrado', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'mesAbonado', label: 'Mes Abonado', align: 'center', minWidth: '110px' },
    { key: 'anioAbonado', label: 'Año Abonado', align: 'center', minWidth: '110px' },
    { key: 'itemQuantity', label: 'Item_Quantity', align: 'center', minWidth: '100px', isNumber: true },
    { key: 'banco', label: 'Banco', align: 'left', minWidth: '140px' },
    { key: 'numeroTransaccion', label: '# Transaccion', align: 'left', minWidth: '140px' },
    { key: 'origen', label: 'Desde Cuenta de Ahorros', align: 'left', minWidth: '190px' },
    { key: 'type', label: 'Tipo de Ahorro', align: 'center', minWidth: '130px' },
    // Texto libre: si trae solo un número se muestra como porcentaje; cualquier otro texto, tal cual.
    { key: 'observaciones', label: 'Observaciones', align: 'left', minWidth: '280px', isPercentIfNumeric: true },
    { key: 'soporte', label: 'Soporte', align: 'center', minWidth: '100px', isSoporte: true },
];


// ——— Penalización Badge ———
const PenBadge = ({ value }) => {
    if (!value) return <span className="text-gray-300 text-xs italic">—</span>;
    const isSI = value.trim().toUpperCase() === 'SI';
    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 ${isSI ? 'bg-orange-100 text-orange-800 ring-orange-200' : 'bg-emerald-100 text-emerald-800 ring-emerald-200'}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${isSI ? 'bg-orange-500' : 'bg-emerald-500'}`} />
            {value}
        </span>
    );
};

// ——— Status Badge ———
const StatusBadge = ({ value }) => {
    if (!value) return <span className="text-gray-300 text-xs italic">—</span>;
    const normalized = value.trim().toLowerCase();
    const isActive = normalized === 'activo' || normalized === 'active' || normalized === 'pagado';
    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 ${isActive ? 'bg-emerald-100 text-emerald-800 ring-emerald-200' : 'bg-gray-100 text-gray-700 ring-gray-200'}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
            {value}
        </span>
    );
};

// ——— Type Badge ———
const TypeBadge = ({ value }) => {
    if (!value) return <span className="text-gray-300 text-xs italic">—</span>;
    const normalized = value.trim();
    let bgClass = "bg-gray-100 text-gray-700 ring-gray-200";
    let dotClass = "bg-gray-400";

    if (normalized.toLowerCase().includes('distribucion intereses')) {
        bgClass = "bg-blue-100 text-blue-800 ring-blue-200";
        dotClass = "bg-blue-500";
    } else if (normalized.toLowerCase().includes('devolucion total')) {
        bgClass = "bg-purple-100 text-purple-800 ring-purple-200";
        dotClass = "bg-purple-500";
    } else if (normalized.toLowerCase().includes('ahorro voluntario') || normalized.toLowerCase().includes('ahorro puntual')) {
        bgClass = "bg-teal-100 text-teal-800 ring-teal-200";
        dotClass = "bg-teal-500";
    } else if (normalized.toLowerCase().includes('ahorro mensual') || normalized.toLowerCase().includes('abono')) {
        bgClass = "bg-emerald-100 text-emerald-800 ring-emerald-200";
        dotClass = "bg-emerald-500";
    } else if (normalized.toLowerCase().includes('penali')) {
        bgClass = "bg-rose-100 text-rose-800 ring-rose-200";
        dotClass = "bg-rose-500";
    }

    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 whitespace-nowrap ${bgClass}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${dotClass}`} />
            {value}
        </span>
    );
};

// ——— Cell Renderer ———
const CellValue = ({ column, value }) => {
    if (column.isPenBadge) return <PenBadge value={value} />;
    if (column.isTypeBadge) return <TypeBadge value={value} />;
    if (column.isDate) return <span className="tabular-nums text-gray-700">{formatDate(value)}</span>;
    if (column.isStatusBadge) return <StatusBadge value={value} />;
    if (value === null || value === undefined || value === '') {
        return <span className="text-gray-300 text-xs italic">—</span>;
    }
    // ID técnico de DB: mostrar en gris tenue para diferenciarlo del Customer ID
    if (column.isTechId) {
        return <span className="font-mono text-xs text-gray-400 tabular-nums">{value}</span>;
    }
    if (column.isCurrency) {
        const num = parseFloat(value);
        return <span className="font-medium text-gray-900 tabular-nums">{!isNaN(num) ? pesos(num) : value}</span>;
    }
    if (column.isNumber) {
        return <span className="tabular-nums text-gray-700">{value}</span>;
    }
    if (column.isPercentIfNumeric) {
        // Solo al mostrar: el valor guardado no se modifica (ni se exporta distinto).
        const porcentaje = comoPorcentaje(value);
        if (porcentaje) return <span className="font-semibold tabular-nums text-gray-900">{porcentaje}</span>;
    }
    if (column.highlight) {
        return <span className="font-semibold text-gray-900">{value}</span>;
    }
    return <span className="text-gray-700">{value}</span>;
};

// Componente Wrapper para inyectar soporteInfo y handler
const CellWrapper = ({ column, row, onDownload }) => {
    if (column.isSoporte) {
        if (!row.soporte) return <span className="text-gray-300">—</span>;
        return (
            <button
                onClick={() => onDownload(row.id, row.soporte.name)}
                className="inline-flex items-center justify-center p-1.5 text-brand-primary hover:bg-brand-primary/10 rounded-md transition-colors tooltip-trigger"
                title={`Descargar ${row.soporte.name}`}
            >
                <Download className="h-5 w-5" />
            </button>
        );
    }
    return <CellValue column={column} value={row[column.key]} />;
};

const SavingsListPage = () => {
    const { toast } = useUi();
    const [searchParams, setSearchParams] = useSearchParams();

    // States
    const [savings, setSavings] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    // status/penalty aceptan un valor inicial desde la URL (?status=, ?penalty=SI) para que
    // enlaces externos (p. ej. las tarjetas del Panel Ejecutivo) aterricen ya filtrados.
    // Todos los filtros son de selección múltiple: un arreglo de valores, vacío = sin filtro (components/ui/MultiSelect).
    // Desde la URL llega un valor o varios separados por coma (?status=Abono,Aporte%20Inicial).
    const deUrl = (clave) => (searchParams.get(clave) || '').split(',').map((v) => v.trim()).filter(Boolean);
    const [statusFilter, setStatusFilter] = useState(() => deUrl('status')); // Estado de transacción
    const [clientFilter, setClientFilter] = useState([]); // Socios (customerId)
    const [statusClientFilter, setStatusClientFilter] = useState([]); // Estatus (Activo/Desactivado)
    const [yearFilter, setYearFilter] = useState([]); // Año de pago
    const [filterPenalty, setFilterPenalty] = useState(() => deUrl('penalty')); // SI / NO
    const hayFiltros = statusFilter.length + clientFilter.length + statusClientFilter.length + yearFilter.length + filterPenalty.length > 0;
    // Limpiar devuelve la página a su estado inicial, también los filtros que llegaron por la URL (?status=, ?penalty=):
    // si se quedaran en la dirección, recargar la página los volvería a poner.
    const limpiarFiltros = () => {
        setStatusFilter([]); setYearFilter([]); setStatusClientFilter([]); setClientFilter([]); setFilterPenalty([]);
        if (searchParams.has('status') || searchParams.has('penalty')) {
            const sin = new URLSearchParams(searchParams);
            sin.delete('status'); sin.delete('penalty');
            setSearchParams(sin, { replace: true });
        }
    };
    const filtrosActivos = contarFiltros(yearFilter, statusClientFilter, clientFilter, statusFilter, filterPenalty);
    const [totalFromServer, setTotalFromServer] = useState(0);
    const [dashboardStats, setDashboardStats] = useState(null);
    const [soportesInfo, setSoportesInfo] = useState({}); // { savingId: { exists: true, name: '...' } }
    const [showMoraModal, setShowMoraModal] = useState(false);
    const [showPenaltyModal, setShowPenaltyModal] = useState(false);
    // Edición de un registro: el mismo formulario que usa «Ahorros», contra PUT /admin/savings/:id.
    const [clients, setClients] = useState([]);
    const [editingSaving, setEditingSaving] = useState(null);

    const fetchSavings = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await api.get('/admin/savings/list');
            if (res.data && res.data.ok) {
                const savingsData = res.data.data;
                setSavings(savingsData);
                setTotalFromServer(res.data.total);
            } else {
                throw new Error(res.data?.error || 'Respuesta inesperada del servidor');
            }
        } catch (err) {
            console.error('Error fetching savings list:', err);
            setError(err.message || 'Error al conectar con el servidor');
            setSavings([]);
            setTotalFromServer(0);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        api.get('/admin/clients')
            .then((res) => setClients(Array.isArray(res.data) ? res.data : []))
            .catch((err) => console.error('Error fetching clients:', err));
    }, []);

    const fetchDashboardStats = useCallback(async () => {
        try {
            const res = await api.get('/admin/dashboard-stats');
            setDashboardStats(res.data);
        } catch (err) {
            console.error('Error fetching dashboard stats:', err);
        }
    }, []);

    useEffect(() => {
        fetchSavings();
        fetchDashboardStats();
    }, [fetchSavings, fetchDashboardStats]);

    // Client-side filtering (Search, Exact Client & Estatus)
    const filteredSavings = useMemo(() => {
        let results = savings;

        // Cada filtro deja pasar la fila si coincide con CUALQUIERA de los valores marcados.
        if (statusClientFilter.length) {
            const marcados = statusClientFilter.map((v) => v.toLowerCase());
            results = results.filter(s => s.clientEstatus && marcados.includes(s.clientEstatus.toLowerCase()));
        }
        if (clientFilter.length) {
            results = results.filter(s => clientFilter.includes(s.clientCustomerId));
        }
        if (yearFilter.length) {
            results = results.filter(s => s.year && yearFilter.includes(s.year.toString()));
        }
        if (statusFilter.length) {
            results = results.filter(s => statusFilter.includes(s.status));
        }
        if (filterPenalty.length) {
            results = results.filter(s => {
                const hasPenalty = (parseFloat(s.valorAPenalizar) || 0) > 0;
                return filterPenalty.includes(hasPenalty ? 'SI' : 'NO');
            });
        }

        return results;
    }, [savings, statusFilter, clientFilter, statusClientFilter, yearFilter, filterPenalty]);

    const { sortedData: sortedSavings, sortConfig: savingsSort, handleSort: handleSavingsSort } = useSortTable(filteredSavings);

    // Generate unique list of Statuses for the dropdown
    const uniqueStatusDropdown = useMemo(() => {
        const statuses = new Set();
        savings.forEach(s => {
            if (s.status) statuses.add(s.status);
        });
        return Array.from(statuses).sort((a, b) => a.localeCompare(b));
    }, [savings]);

    // Generate unique list of years for the dropdown
    const uniqueYearsDropdown = useMemo(() => {
        const years = new Set();
        savings.forEach(s => {
            if (s.year) years.add(s.year.toString());
        });
        return Array.from(years).sort((a, b) => b.localeCompare(a)); // Descending
    }, [savings]);

    // Generate unique list of clients for the dropdown (from the raw fetched savings)
    const uniqueClientsDropdown = useMemo(() => {
        const clientMap = new Map();
        savings.forEach(s => {
            if (s.clientCustomerId && s.clientName) {
                // Use customerId as unique key
                if (!clientMap.has(s.clientCustomerId)) {
                    clientMap.set(s.clientCustomerId, {
                        id: s.clientCustomerId,
                        name: `${s.clientName} ${s.clientSurname}`.trim(),
                        cedula: s.clientCedula
                    });
                }
            }
        });
        return Array.from(clientMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [savings]);

    const stats = useMemo(() => {
        let capitalAhorrado = 0;
        let ahorroTotalFiltro = 0;
        let diasPenalizados = 0;
        let valorPenalizado = 0;

        let penalizacionEnAmount = 0;
        filteredSavings.forEach(s => {
            const amount = parseFloat(s.amount) || 0;
            const penalty = parseFloat(s.valorAPenalizar) || 0;
            // La penalización que «Repartir» descuenta de las utilidades vive negativa en `amount` (valorAPenalizar = 0):
            // cuenta como valor penalizado, pero no se resta otra vez del ahorro neto (ya está en el monto negativo).
            if (esDescuentoPenalizacion(s)) penalizacionEnAmount += Math.abs(amount);

            // User requested "Capital Ahorrado (Activos)" to use "Valor Mensual" (amount)
            if (s.clientEstatus && s.clientEstatus.toLowerCase() === 'activo') {
                capitalAhorrado += amount;
            }

            ahorroTotalFiltro += amount;
            diasPenalizados += parseInt(s.diasPenalizacion) || 0;
            valorPenalizado += penalty;
        });

        const ahorroNeto = ahorroTotalFiltro - valorPenalizado;

        return { capitalAhorrado, diasPenalizados, valorPenalizado: valorPenalizado + penalizacionEnAmount, ahorroNeto };
    }, [filteredSavings]);

    // ── Cartera en Mora, siguiendo los filtros ─────────────────────────────
    // La cifra la calcula el servidor (/admin/dashboard-stats): socios ACTIVOS sin su ahorro mensual del AÑO EN CURSO,
    // con la penalización que llevan acumulada. No se recalcula aquí —la regla vive en el servidor—; se recorta su
    // detalle por socio (`detalleMora`) con los filtros de la página:
    //   · Socio   → solo los socios marcados (la lista trae el id interno; se cruza por la fila de ahorro).
    //   · Estatus → la mora solo existe para socios activos: si se mira solo «Desactivado», no hay mora.
    //   · Año     → la mora es del año en curso: si ese año no está marcado, no hay mora en lo que se mira.
    //   · Estado y Detrimento describen movimientos registrados; la mora es justo la AUSENCIA de un movimiento,
    //     así que esos dos filtros no la cambian (la tarjeta lo dice).
    const anioEnCurso = parseInt(hoyISO().slice(0, 4), 10);
    const moraFiltrada = useMemo(() => {
        const detalle = Array.isArray(dashboardStats?.detalleMora) ? dashboardStats.detalleMora : null;
        if (!detalle) return null;
        let socios = detalle;
        if (yearFilter.length && !yearFilter.includes(String(anioEnCurso))) socios = [];
        if (statusClientFilter.length && !statusClientFilter.some((v) => v.toLowerCase() === 'activo')) socios = [];
        if (clientFilter.length) {
            const ids = new Set(savings.filter((s) => clientFilter.includes(s.clientCustomerId)).map((s) => String(s.clientId)));
            socios = socios.filter((m) => ids.has(String(m.clientId)));
        }
        return { socios, total: socios.reduce((t, m) => t + (parseFloat(m.penalizacion) || 0), 0) };
    }, [dashboardStats, yearFilter, statusClientFilter, clientFilter, savings, anioEnCurso]);

    // El detalle de «Valor Penalizado» sale de las mismas filas que la tarjeta (antes era la lista del año en curso
    // del servidor, que no cambiaba con los filtros y no sumaba lo que la tarjeta decía).
    const detallePenalidadFiltrado = useMemo(() => filteredSavings
        .filter((s) => (parseFloat(s.valorAPenalizar) || 0) > 0 || esDescuentoPenalizacion(s))
        .map((s) => ({
            id: s.id,
            nombre: `${s.clientName} ${s.clientSurname}`.trim(),
            cedula: s.clientCedula,
            dias: s.diasPenalizacion,
            valor: esDescuentoPenalizacion(s) ? Math.abs(parseFloat(s.amount) || 0) : s.valorAPenalizar,
            fecha: s.date,
            mes: s.month,
        })), [filteredSavings]);

    const handleDownloadSoporte = async (savingId, fileName) => {
        try {
            const res = await api.get(`/admin/savings/${savingId}/soporte`, {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fileName);
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            toast.error('Error al descargar el archivo de soporte');
            console.error('Download error:', err);
        }
    };

    const handleExport = () => {
        if (filteredSavings.length === 0) { toast.error('No hay datos para exportar.'); return; }
        const dataToExport = filteredSavings.map(s => ({
            'Id_VM': s.externalId,
            'Customer_id': s.clientCustomerId,
            'Nombre': s.clientName,
            'Apellido': s.clientSurname,
            'Estado': s.status,
            'Fecha Pago': formatDate(s.date),
            'Año pago': s.year,
            'Mes pago': s.month,
            'Penalizacion': s.penalizacion,
            'Dias Penalizacion': s.diasPenalizacion,
            'Valor Mensual': parseFloat(s.amount || 0),
            'Valor a Penalizar': parseFloat(s.valorAPenalizar || 0),
            'Valor Ahorrado': parseFloat(s.valorAhorrado || 0),
            'Mes Abonado': s.mesAbonado,
            'Año Abonado': s.anioAbonado,
            'Item_Quantity': s.itemQuantity,
            'Banco': s.banco,
            '# Transaccion': s.numeroTransaccion,
            'Desde Cuenta de Ahorros': s.origen,
            'Tipo de Ahorro': s.type,
            'Observaciones': s.observaciones,
            'Soporte Adjunto': s.soporte ? 'Sí' : 'No'
        }));
        const ws = XLSX.utils.json_to_sheet(dataToExport);
        darFormatoPesos(ws, ['Valor Mensual', 'Valor a Penalizar', 'Valor Ahorrado']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Ahorros');
        XLSX.writeFile(wb, 'Lista_Ahorros.xlsx');
        toast.success('Reporte exportado exitosamente');
    };

    // ——— LOADING ———
    if (loading) {
        return (
            <div className="space-y-6">
                <div>
                    <div className="h-8 w-64 bg-gray-200 rounded animate-pulse mb-2" />
                    <div className="h-4 w-96 bg-gray-100 rounded animate-pulse" />
                </div>
                <Card><CardContent className="p-6 space-y-4">
                    {[...Array(8)].map((_, i) => (
                        <div key={i} className="flex gap-4 items-center">
                            <div className="h-4 w-12 bg-gray-200 rounded animate-pulse" />
                            <div className="h-4 w-20 bg-gray-200 rounded animate-pulse" />
                            <div className="h-4 w-32 bg-gray-100 rounded animate-pulse" />
                            <div className="h-4 flex-1 bg-gray-100 rounded animate-pulse" />
                            <div className="h-4 w-24 bg-gray-200 rounded animate-pulse" />
                        </div>
                    ))}
                </CardContent></Card>
            </div>
        );
    }

    // ——— ERROR ———
    if (error) {
        return (
            <div className="space-y-6">
                <div><h1 className="text-2xl font-bold text-brand-dark">Lista de Ahorro</h1>
                    <p className="text-gray-500">Ahorros mensuales registrados en el sistema</p></div>
                <Card><CardContent className="p-12 text-center">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 mb-4">
                        <AlertTriangle className="h-8 w-8 text-red-500" />
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">No se pudo cargar la lista</h3>
                    <p className="text-gray-500 mb-6 max-w-md mx-auto">{error}</p>
                    <Button onClick={fetchSavings} className="bg-brand-primary hover:bg-brand-dark">
                        <RefreshCw className="h-4 w-4 mr-2" /> Reintentar
                    </Button>
                </CardContent></Card>
            </div>
        );
    }

    // ——— TABLE ———
    return (
        <div className="space-y-6">
            {/* Encabezado: qué lista es y cuántas filas se ven */}
            <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-lg bg-brand-primary/10">
                    <PiggyBank className="h-5 w-5 text-brand-primary" />
                </div>
                <ListHeader
                    source="1-orders_table_ahorro_mensual"
                    totalCount={savings.length}
                    filteredCount={filteredSavings.length}
                    loading={loading}
                    className="mb-0"
                />
            </div>

            {/* Filtros: arriba de todo, mandan sobre las tarjetas y la tabla */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                nota={hayFiltros ? `${filteredSavings.length} de ${savings.length} registros` : `${savings.length} registros`}
                acciones={<>
                    <Button variant="secondary" onClick={handleExport} title="Exportar a Excel" className="h-9 px-3">
                        <Download className="h-4 w-4 sm:mr-2" />
                        <span className="hidden sm:inline">Exportar</span>
                    </Button>
                    <Button variant="ghost" onClick={() => { fetchSavings(); fetchDashboardStats(); }} title="Recargar datos" className="h-9 px-2.5">
                        <RefreshCw className="h-4 w-4" />
                    </Button>
                </>}
            >
                <MultiSelect label="Año" icon={Calendar} selected={yearFilter} onChange={setYearFilter}
                    options={uniqueYearsDropdown.map(y => ({ value: y, label: y }))} />
                <MultiSelect label="Estatus" icon={UserCheck} selected={statusClientFilter} onChange={setStatusClientFilter}
                    options={[{ value: 'Activo', label: 'Activo' }, { value: 'Desactivado', label: 'Desactivado' }]} />
                <MultiSelect label="Socio" icon={Users} searchable selected={clientFilter} onChange={setClientFilter}
                    options={uniqueClientsDropdown.map(c => ({ value: c.id, label: c.name, hint: `${c.id}${c.cedula ? ` · C.C. ${c.cedula}` : ''}` }))} />
                <MultiSelect label="Estado" icon={Activity} selected={statusFilter} onChange={setStatusFilter}
                    options={uniqueStatusDropdown.map(st => ({ value: st, label: st }))} />
                <MultiSelect label="Detrimento" icon={AlertCircle} selected={filterPenalty} onChange={setFilterPenalty}
                    options={[{ value: 'SI', label: 'Con Detrimento' }, { value: 'NO', label: 'Sin Detrimento' }]} />
            </BarraFiltros>

            {/* Tarjetas: todas salen de los registros filtrados (la de mora, del detalle del servidor recortado igual) */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
                <StatCard
                    title="Cartera en Mora"
                    value={pesos(moraFiltrada ? moraFiltrada.total : (dashboardStats?.carteraMora || 0))}
                    description={moraFiltrada
                        ? `${moraFiltrada.socios.length} socios con ahorro pendiente · ${anioEnCurso}${filterPenalty.length || statusFilter.length ? ' (no depende de Estado ni Detrimento)' : ''}`
                        : `${dashboardStats?.sociosMoraCount || 0} socios con ahorro pendiente`}
                    icon={AlertTriangle}
                    color="text-red-500"
                    textColor="text-red-600"
                    onClick={() => setShowMoraModal(true)}
                />
                <StatCard
                    title="Capital Ahorrado (Activos)"
                    value={`${pesos(stats.capitalAhorrado)}`}
                    description="Suma bruta socios activos"
                    icon={PiggyBank}
                    color="text-emerald-500"
                />
                <StatCard
                    title="Días de Penalización"
                    value={stats.diasPenalizados}
                    description="Suma total de días"
                    icon={AlertCircle}
                    color="text-rose-500"
                    textColor={stats.diasPenalizados > 0 ? 'text-rose-600' : 'text-gray-900'}
                />
                <StatCard
                    title="Valor Penalizado"
                    value={`${pesos(stats.valorPenalizado)}`}
                    description={hayFiltros ? 'Recargos de los registros filtrados' : 'Total de recargos globales'}
                    icon={DollarSign}
                    color="text-amber-500"
                    onClick={() => setShowPenaltyModal(true)}
                />
                <StatCard
                    title="Ahorro Total Neto"
                    value={`${pesos(stats.ahorroNeto)}`}
                    description="Total (menos penalización)"
                    icon={PiggyBank}
                    customBg="linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)"
                    isDark={false}
                />
            </div>

            {/* EMPTY */}
            {filteredSavings.length === 0 ? (
                <Card><CardContent className="p-12 text-center">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gray-100 mb-4">
                        <Inbox className="h-8 w-8 text-gray-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 mb-1">Sin registros</h3>
                    <p className="text-gray-500 text-sm">
                        {'No hay ahorros registrados que coincidan con los filtros seleccionados.'}
                    </p>
                    {hayFiltros && (
                        <Button variant="ghost" onClick={limpiarFiltros} className="mt-4 text-brand-primary hover:text-brand-dark">Limpiar todos los filtros</Button>
                    )}
                </CardContent></Card>
            ) : (
                <>
                    <Card className="overflow-hidden border-none shadow-none bg-transparent">
                        <div className="table-container">
                            <table className="premium-table" id="savings-list-table">
                                <thead>
                                    <tr>
                                        {TABLE_COLUMNS.map(col => (
                                            <th key={col.key} style={{ textAlign: col.align, minWidth: col.minWidth }} className="cursor-pointer select-none hover:opacity-80 transition-opacity" onClick={() => handleSavingsSort(col.key)}>
                                                <span className="inline-flex items-center gap-1">{col.label}<SortIcon colKey={col.key} sortConfig={savingsSort} /></span>
                                            </th>
                                        ))}
                                        <th style={{ textAlign: 'center', minWidth: '80px' }}>Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedSavings.map((saving, rowIdx) => (
                                        <tr key={saving.id} className={`transition-colors duration-150 ${rowIdx % 2 === 0 ? 'bg-white' : 'bg-gray-50/70'} hover:bg-emerald-50`}>
                                            {TABLE_COLUMNS.map(col => (
                                                <td key={col.key} style={{ textAlign: col.align, minWidth: col.minWidth }} className={col.key === 'id' ? 'font-mono text-xs' : ''}>
                                                    <CellWrapper column={col} row={saving} onDownload={handleDownloadSoporte} />
                                                </td>
                                            ))}
                                            <td style={{ textAlign: 'center', minWidth: '80px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingSaving(saving)}
                                                    className="inline-flex items-center justify-center p-1.5 text-brand-primary hover:bg-brand-primary/10 rounded-md transition-colors"
                                                    title={`Editar ${saving.externalId || 'registro'}`}
                                                    aria-label={`Editar ${saving.externalId || 'registro'}`}
                                                >
                                                    <Pencil className="h-4 w-4" />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>

                    {/* Total counter */}
                    <div className="flex justify-between items-center text-sm text-gray-500 pt-1">
                        <p>
                            {hayFiltros
                                ? (<>Mostrando <span className="font-semibold text-gray-900">{filteredSavings.length}</span> de <span className="font-semibold text-gray-900">{totalFromServer}</span> registros filtrados</>)
                                : (<>Total: <span className="font-semibold text-gray-900">{totalFromServer}</span> registros</>)
                            }
                        </p>
                    </div>
                </>
            )}
            <SavingFormModal
                isOpen={!!editingSaving}
                onClose={() => setEditingSaving(null)}
                isEditing
                initialSaving={editingSaving}
                clients={clients}
                savings={savings}
                onSaved={() => { fetchSavings(); fetchDashboardStats(); }}
            />
            {showMoraModal && <MoraModal details={moraFiltrada ? moraFiltrada.socios : dashboardStats?.detalleMora} onClose={() => setShowMoraModal(false)} />}
            {showPenaltyModal && <PenaltyModal details={detallePenalidadFiltrado} nota={hayFiltros ? 'Registros con penalización según los filtros' : 'Registros con penalización'} onClose={() => setShowPenaltyModal(false)} />}
        </div>
    );
};

export default SavingsListPage;
