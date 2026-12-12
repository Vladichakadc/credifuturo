import React, { useState, useEffect, useMemo } from 'react';
import api from '../../config/api';
import { notifyUpdate } from '../../utils/sync';
import { useSearchParams } from 'react-router-dom';
import { Plus, Download, RefreshCw, FileDown, Calendar, Activity } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import DataTable from '../../components/ui/DataTable';
import SavingFormModal from '../../components/admin/SavingFormModal';
import * as XLSX from 'xlsx';
import { useUi } from '../../context/UiContext';
import { pesos } from '../../utils/pesos';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros, CampoBusqueda, FiltroSelect } from '../../components/ui/BarraFiltros';
import { hoyISO } from '../../utils/fechas';

const SavingsPage = () => {
    const { toast } = useUi();
    const [searchParams, setSearchParams] = useSearchParams();

    // Data States
    const [savings, setSavings] = useState([]);
    const [clients, setClients] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Modal/Form States
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);

    // Filter States (Parte D)
    const [searchTerm, setSearchTerm] = useState('');
    // Años marcados (selección múltiple); [] = todos.
    const [filterYear, setFilterYear] = useState([]);
    const [filterStatus, setFilterStatus] = useState('');
    const filtrosActivos = contarFiltros(searchTerm, filterYear, filterStatus);
    const limpiarFiltros = () => { setSearchTerm(''); setFilterYear([]); setFilterStatus(''); };

    // Fila en edición (null cuando el modal está creando un ahorro nuevo).
    // El formulario y sus cálculos de penalización viven dentro de SavingFormModal.
    const [editingSaving, setEditingSaving] = useState(null);

    // ——— Fetch Data ———
    const fetchData = async () => {
        setLoading(true);
        setError(null);
        try {
            const [resClients, resSavings] = await Promise.all([
                api.get('/admin/clients'),
                api.get('/admin/savings')
            ]);
            setClients(Array.isArray(resClients.data) ? resClients.data : []);
            // Sort DESC by ID_VM (externalId)
            const raw = Array.isArray(resSavings.data) ? resSavings.data : [];
            const sorted = [...raw].sort((a, b) => {
                const getNum = (id) => {
                    if (!id) return 0;
                    const match = String(id).match(/\d+/);
                    return match ? parseInt(match[0], 10) : 0;
                };
                return getNum(b.externalId) - getNum(a.externalId); // DESC
            });
            setSavings(sorted);
        } catch (err) {
            console.error('Error fetching savings/clients:', err);
            setError(err.message || 'No se pudieron cargar los datos');
            setSavings([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchData(); }, []);

    // AUTO-OPEN: When navigated via sidebar "Ingresar Ahorro" (?action=new)
    useEffect(() => {
        if (searchParams.get('action') === 'new' && !loading && clients.length > 0) {
            handleOpenModal(); // Open create modal
            setSearchParams({}, { replace: true }); // Clear param
        }
    }, [searchParams, loading, clients]);

    const handleOpenModal = (saving = null) => {
        setIsEditing(!!saving);
        setEditingSaving(saving);
        setIsModalOpen(true);
    };

    const handleDelete = async (row) => {
        if (window.confirm('¿Estás seguro de eliminar este registro de ahorro?')) {
            try {
                await api.delete(`/admin/savings/${row.id}`);
                toast.success('Registro eliminado');
                fetchData();
                notifyUpdate('savings');
            } catch (err) {
                toast.error('Error al eliminar: ' + (err.response?.data?.error || err.message));
            }
        }
    };

    // ——— Parte D: Derived filter values ———
    const availableYears = useMemo(() => {
        const years = new Set(savings.map(s => s.year).filter(Boolean));
        return Array.from(years).sort((a, b) => b - a); // DESC
    }, [savings]);

    const availableStatuses = useMemo(() => {
        const statuses = new Set(savings.map(s => s.status).filter(Boolean));
        return Array.from(statuses).sort();
    }, [savings]);

    // ——— Parte D: Filtered savings (Año, Estado, Nombre/Apellido) ———
    // Primero los filtros que no son el año (las tarjetas los necesitan así para comparar con el año anterior)…
    const sinAnio = useMemo(() => {
        let result = savings;

        // Filter by Estado
        if (filterStatus) {
            result = result.filter(s => s.status === filterStatus);
        }

        // Search by Nombre o Apellido (case-insensitive, tolerant)
        if (searchTerm.trim()) {
            const term = searchTerm.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            result = result.filter(s => {
                const client = clients.find(c => c.id === s.clientId);
                const nombre = ((client?.name || '') + ' ' + (client?.surname1 || '') + ' ' + (client?.surname2 || ''))
                    .toLowerCase()
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const idVm = (s.externalId || '').toLowerCase();
                return nombre.includes(term) || idVm.includes(term);
            });
        }

        return result;
    }, [savings, clients, filterStatus, searchTerm]);

    // …y luego el año: esto es lo que muestra la tabla.
    const filteredSavings = useMemo(() => {
        if (!filterYear.length) return sinAnio;
        const marcados = filterYear.map(String);
        return sinAnio.filter(s => marcados.includes(String(s.year)));
    }, [sinAnio, filterYear]);

    const exportToExcel = () => {
        const dataToExport = filteredSavings.map(s => {
            const client = clients.find(c => c.id === s.clientId);
            return {
                Id_VM: s.externalId ?? '',
                Customer_id: client ? client.customerId : '',
                Nombre: client ? client.name : '',
                Apellido: client ? client.surname1 : '',
                Estado: s.status ?? '',
                'Fecha Pago': s.date ?? '',
                'Año pago': s.year ?? '',
                'Mes pago': s.month ?? '',
                Penalizacion: s.penalizacion ?? '',
                'Dias Penalizacion': s.diasPenalizacion || 0,
                'Valor Mensual': parseFloat(s.amount || 0),
                'Valor a Penalizar': parseFloat(s.valorAPenalizar || 0),
                'Valor Ahorrado': parseFloat(s.valorAhorrado || 0),
                'Mes Abonado': s.mesAbonado ?? '',
                'Año Abonado': s.anioAbonado ?? '',
                Item_Quantity: s.itemQuantity ?? '',
                Banco: s.banco ?? '',
                '# Transaccion': s.numeroTransaccion ?? '',
                'Desde Cuenta de Ahorros': s.origen ?? '',
                'Tipo de Ahorro': s.type ?? '',
                Observaciones: s.observaciones ?? ''
            };
        });

        const ws = XLSX.utils.json_to_sheet(dataToExport);

        const columnFormats = {
            'Valor Mensual': '"$"#,##0',
            'Valor a Penalizar': '"$"#,##0',
            'Valor Ahorrado': '"$"#,##0'
        };

        const range = XLSX.utils.decode_range(ws['!ref']);
        const headerRow = range.s.r;

        const colIndexes = {};
        for (let C = range.s.c; C <= range.e.c; ++C) {
            const headCell = ws[XLSX.utils.encode_cell({ c: C, r: headerRow })];
            if (headCell && headCell.v) colIndexes[headCell.v] = C;
        }

        Object.entries(columnFormats).forEach(([headerName, formatCode]) => {
            const C = colIndexes[headerName];
            if (C !== undefined) {
                for (let R = range.s.r + 1; R <= range.e.r; ++R) {
                    const cellAddress = XLSX.utils.encode_cell({ c: C, r: R });
                    const cell = ws[cellAddress];
                    if (cell && cell.t === 'n') {
                        cell.z = formatCode;
                    }
                }
            }
        });

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Reporte');
        XLSX.writeFile(wb, '1-orders_table_ahorro_mensual.xlsx');
        toast.success('1-orders_table_ahorro_mensual.xlsx descargado');
    };

    // Columns — explicit text colors to fix "no se ven las letras" issue
    const columns = [
        { header: 'ID_VM', accessorKey: 'externalId', className: 'font-bold text-brand-primary w-24' },
        {
            header: 'Socio',
            accessorKey: 'clientId',
            render: (row) => {
                const client = clients.find(c => c.id === row.clientId);
                return <span className="text-gray-800 font-medium">{client ? `${client.name} ${client.surname1}` : '—'}</span>;
            }
        },
        {
            header: 'Fecha',
            accessorKey: 'date',
            render: (row) => <span className="text-gray-700 font-mono text-xs">{row.date || '—'}</span>
        },
        {
            header: 'Monto',
            accessorKey: 'amount',
            render: (row) => <span className="font-bold text-gray-800">{pesos(parseFloat(row.amount || 0))}</span>,
        },
        {
            header: 'Estado',
            accessorKey: 'status',
            render: (row) => (
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${row.status === 'Abono' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                    {row.status || '—'}
                </span>
            )
        },
        {
            header: 'Año',
            accessorKey: 'year',
            render: (row) => <span className="text-gray-700">{row.year || '—'}</span>
        },
        {
            header: 'Mes',
            accessorKey: 'month',
            render: (row) => <span className="text-gray-700">{row.month || '—'}</span>
        },
        {
            header: 'Soporte',
            accessorKey: 'soporte',
            render: (row) => {
                if (!row.soporte) return <span className="text-gray-400 text-xs">—</span>;
                return (
                    <Button 
                        variant="ghost" 
                        size="sm" 
                        className="text-brand-primary h-8 w-8 p-0"
                        title={`Descargar: ${row.soporte.name}`}
                        onClick={() => {
                            const link = document.createElement('a');
                            link.href = `${api.defaults.baseURL}/admin/savings/${row.id}/soporte`;
                            link.setAttribute('download', row.soporte.name);
                            document.body.appendChild(link);
                            link.click();
                            document.body.removeChild(link);
                        }}
                    >
                        <FileDown className="h-4 w-4" />
                    </Button>
                );
            }
        }
    ];

    // ——— Error state ———
    if (error && !loading && savings.length === 0) {
        return (
            <div className="space-y-6">
                <div>
                    <h1 className="text-2xl font-bold text-brand-primary">Gestión de Ahorros</h1>
                    <p className="text-gray-500">Administre los aportes mensuales y ahorros de los socios.</p>
                </div>
                <Card><CardContent className="p-12 text-center">
                    <p className="text-red-600 font-medium mb-4">{error}</p>
                    <Button onClick={fetchData}><RefreshCw className="h-4 w-4 mr-2" />Reintentar</Button>
                </CardContent></Card>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* ——— Header ——— */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-brand-primary">Gestión de Ahorros</h1>
                    <p className="text-gray-600 text-sm mt-0.5">
                        {filteredSavings.length} de {savings.length} registros
                        {savings.length > 0 && <span className="text-gray-400 ml-1">• Ordenados por fecha más reciente</span>}
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button onClick={() => handleOpenModal()}>
                        <Plus className="mr-2 h-4 w-4" /> Nuevo Ahorro
                    </Button>
                </div>
            </div>

            {/* ——— Filtros: arriba, mandan sobre las tarjetas y la tabla ——— */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                nota={`${filteredSavings.length} de ${savings.length} registros`}
                acciones={<>
                    <Button variant="ghost" size="sm" onClick={fetchData} title="Recargar desde servidor" className="h-9">
                        <RefreshCw className="h-4 w-4" />
                    </Button>
                    <Button variant="secondary" onClick={exportToExcel} className="h-9">
                        <Download className="mr-2 h-4 w-4" /> Exportar Excel
                    </Button>
                </>}
            >
                <CampoBusqueda value={searchTerm} onChange={setSearchTerm} placeholder="Nombre, apellido o ID_VM…" label="Buscar por nombre, apellido o ID_VM" />
                {/* Selección múltiple: se pueden marcar varios años; vacío = todos. */}
                <MultiSelect label="Año" icon={Calendar} selected={filterYear}
                    onChange={(v) => setFilterYear([...v].map(String))}
                    options={availableYears.map(y => ({ value: String(y), label: String(y) }))} />
                <FiltroSelect label="Estado" icon={Activity} value={filterStatus} onChange={setFilterStatus} options={availableStatuses} />
            </BarraFiltros>

            {/* ── Mini-KPI Bar ─────────────────────────────────────────────────
                Sale de los mismos registros que la tabla (búsqueda y estado aplicados). Sin año marcado mira el año en
                curso, como siempre; con años marcados, esos años (por «Año pago», como la tabla), y el crecimiento
                compara el último de ellos con el anterior, con los demás filtros puestos. */}
            {!loading && savings.length > 0 && (() => {
                const hayAnio = filterYear.length > 0;
                const anios = hayAnio ? filterYear.map(Number) : [parseInt(hoyISO().slice(0, 4), 10)];
                const textoAnios = [...anios].sort((x, y) => x - y).join(', ');
                const currentYear = Math.max(...anios); // año de referencia del crecimiento
                const prevYear = currentYear - 1;
                // Con año marcado manda el «Año pago», como en la tabla; sin él, el año abonado, como antes.
                const anioDe = (s) => Number(hayAnio ? s.year : (s.anioAbonado || s.year));
                const delPeriodo = sinAnio.filter(s => anios.includes(anioDe(s)));

                const abonosSoloMensuales = sinAnio.filter(s => s.type !== 'Aporte Inicial');

                // Ahorro promedio por socio (años mirados, neto)
                const porSocioMap = {};
                abonosSoloMensuales.filter(s => anios.includes(anioDe(s))).forEach(s => {
                    const id = s.clientId || s.client_id;
                    porSocioMap[id] = (porSocioMap[id] || 0) + parseFloat(s.valorAhorrado || 0);
                });
                const sociosConAhorro = Object.values(porSocioMap);
                const ahorroPromedio = sociosConAhorro.length > 0
                    ? sociosConAhorro.reduce((a, b) => a + b, 0) / sociosConAhorro.length : 0;

                // Crecimiento interanual
                const totalActual = abonosSoloMensuales
                    .filter(s => anioDe(s) === currentYear)
                    .reduce((s, r) => s + parseFloat(r.valorAhorrado || 0), 0);
                const totalAnterior = abonosSoloMensuales
                    .filter(s => anioDe(s) === prevYear)
                    .reduce((s, r) => s + parseFloat(r.valorAhorrado || 0), 0);
                const crecimiento = totalAnterior > 0 ? ((totalActual - totalAnterior) / totalAnterior) * 100 : null;

                // Penalidades de los años mirados
                const conPenalidad = delPeriodo.filter(s => s.valorAPenalizar > 0);
                const penalidades = conPenalidad.reduce((s, r) => s + parseFloat(r.valorAPenalizar || 0), 0);
                const sociosConPenalidad = new Set(conPenalidad.map(s => s.clientId)).size;

                const kpis = [
                    {
                        label: 'Ahorro Promedio / Socio',
                        value: `${pesos(ahorroPromedio)}`,
                        sub: `${sociosConAhorro.length} socios con ahorros en ${textoAnios}`,
                        color: 'border-l-emerald-400', icon: '👤',
                    },
                    {
                        label: `Crecimiento ${currentYear} vs ${prevYear}`,
                        value: crecimiento === null ? 'N/A' : `${crecimiento >= 0 ? '+' : ''}${crecimiento.toFixed(1)}%`,
                        sub: crecimiento === null ? 'Sin datos del año anterior' : crecimiento >= 0 ? `▲ Más que en ${prevYear}` : `▼ Menos que en ${prevYear}`,
                        color: crecimiento === null ? 'border-l-gray-300' : crecimiento >= 0 ? 'border-l-emerald-400' : 'border-l-red-400',
                        icon: crecimiento === null ? '📊' : crecimiento >= 0 ? '📈' : '📉',
                    },
                    {
                        label: `Penalidades ${textoAnios}`,
                        value: penalidades > 0 ? `${pesos(penalidades)}` : '$0',
                        sub: penalidades > 0 ? `${sociosConPenalidad} socio(s) con retraso` : `Sin recargos por mora en ${textoAnios}`,
                        color: penalidades > 0 ? 'border-l-amber-400' : 'border-l-emerald-400', icon: penalidades > 0 ? '⚠️' : '✓',
                    },
                ];
                return (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {kpis.map((k, i) => (
                            <div key={i} className={`bg-white rounded-xl border border-gray-100 border-l-4 ${k.color} p-4 flex items-center gap-3 shadow-sm`}>
                                <span className="text-2xl flex-shrink-0">{k.icon}</span>
                                <div>
                                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{k.label}</p>
                                    <p className="text-xl font-black text-gray-900 font-mono leading-tight">{k.value}</p>
                                    <p className="text-[10px] text-gray-500 font-medium">{k.sub}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                );
            })()}

            {/* ——— Table ——— */}
            <Card>
                <CardContent className="p-0">
                    <DataTable
                        columns={columns}
                        data={filteredSavings}
                        isLoading={loading}
                        searchable={false}
                        actions={{
                            onEdit: handleOpenModal,
                            onDelete: handleDelete
                        }}
                    />
                </CardContent>
            </Card>

            {/* ——— Modal (Nuevo Ahorro / Editar Ahorro) ——— */}
            <SavingFormModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                isEditing={isEditing}
                initialSaving={editingSaving}
                clients={clients}
                savings={savings}
                onSaved={() => { fetchData(); notifyUpdate('savings'); }}
            />
        </div>
    );
};

export default SavingsPage;
