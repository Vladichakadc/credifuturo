import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo } from 'react';
import api from '../../config/api';
import { notifyUpdate } from '../../utils/sync';
import { useSearchParams } from 'react-router-dom';
import { Plus, Download, RefreshCw, FileDown, Calendar, Activity, CalendarDays, Users, Tag, PiggyBank, TrendingUp, TrendingDown, AlertTriangle, UserCheck, Wallet } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import DataTable from '../../components/ui/DataTable';
import SavingFormModal from '../../components/admin/SavingFormModal';
import * as XLSX from 'xlsx';
import { useUi, useConfirmar } from '../../context/UiContext';
import { pesos } from '../../utils/pesos';
import MultiSelect from '../../components/ui/MultiSelect';
import BarraFiltros, { contarFiltros, CampoBusqueda } from '../../components/ui/BarraFiltros';
import KpiCard from '../../components/ui/KpiCard';
import { hoyISO } from '../../utils/fechas';
import {
    MESES_NOMBRE, TIPO_MENSUAL, TIPO_APORTE, filtrarAhorros, resumenAhorros, crecimientoMismoTramo, serieAhorro,
    ahorroPorEstado, topSocios, aniosDeAhorros, periodoDeAhorro, estadoDe, netoDeAhorro,
} from '../../utils/gestionAhorros';
import { AhorroPorPeriodo, AhorroPorEstadoChart, TopSociosChart } from '../../components/admin/GraficosGestionAhorros';

const SavingsPage = () => {
    const submenu = useSubmenu('ahorros');
    const { toast } = useUi();
    const confirmar = useConfirmar();
    const [searchParams, setSearchParams] = useSearchParams();

    // Data States
    const [savings, setSavings] = useState([]);
    const [clients, setClients] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Modal/Form States
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);

    // Filtros — todos de selección múltiple; [] = todos. Mandan sobre las tarjetas, los gráficos y la tabla, y los
    // gráficos los mueven también (tocar una barra o una fila marca o desmarca ese valor).
    const [searchTerm, setSearchTerm] = useState('');
    const [filterYear, setFilterYear] = useState([]);      // años de la CUOTA (anioAbonado, o year de respaldo)
    const [filterMonth, setFilterMonth] = useState([]);    // meses de la cuota, 1–12
    const [filterSocio, setFilterSocio] = useState([]);    // clientId
    const [filterStatus, setFilterStatus] = useState([]);
    const [filterTipo, setFilterTipo] = useState([]);      // 'Mensual' | 'Aporte Inicial'
    const filtrosActivos = contarFiltros(searchTerm, filterYear, filterMonth, filterSocio, filterStatus, filterTipo);
    const limpiarFiltros = () => {
        setSearchTerm(''); setFilterYear([]); setFilterMonth([]); setFilterSocio([]); setFilterStatus([]); setFilterTipo([]);
    };
    const alternar = (setter) => (valor) => setter((prev) => {
        const v = String(valor);
        return prev.map(String).includes(v) ? prev.filter((x) => String(x) !== v) : [...prev.map(String), v];
    });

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
        if (await confirmar({ title: 'Eliminar ahorro', message: '¿Estás seguro de eliminar este registro de ahorro?', confirmLabel: 'Eliminar', variant: 'danger' })) {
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

    // ——— Filtros: opciones y filas ———
    const clientePorId = useMemo(() => new Map(clients.map((c) => [String(c.id), c])), [clients]);
    const nombreCliente = (c) => (c ? [c.name, c.surname1, c.surname2].filter(Boolean).join(' ') : '');
    const nombreDe = (s) => nombreCliente(clientePorId.get(String(s.clientId)));
    const hoy = hoyISO();

    const availableYears = useMemo(() => aniosDeAhorros(savings), [savings]);
    const availableStatuses = useMemo(() => [...new Set(savings.map(estadoDe))].sort(), [savings]);
    const opcionesSocio = useMemo(() => {
        const ids = new Set(savings.map((s) => String(s.clientId)));
        return clients.filter((c) => ids.has(String(c.id)))
            .map((c) => ({ value: String(c.id), label: nombreCliente(c) || `Socio ${c.id}`, hint: c.cedula ? `C.C. ${c.cedula}` : undefined }))
            .sort((a, b) => a.label.localeCompare(b.label, 'es'));
    }, [clients, savings]);

    const filtros = { anios: filterYear, meses: filterMonth, socios: filterSocio, estados: filterStatus, tipos: filterTipo, busqueda: searchTerm };
    // Lo que muestra la tabla y lo que suman las tarjetas: TODOS los filtros.
    const filteredSavings = useMemo(
        () => filtrarAhorros(savings, filtros, { nombreDe }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterSocio, filterStatus, filterTipo, searchTerm]
    );
    const resumen = useMemo(() => resumenAhorros(filteredSavings), [filteredSavings]);

    // El crecimiento necesita los años que el filtro de año dejaría fuera (el anterior), y compara tramos de meses
    // propios: se calcula con todo menos año y mes. Mide el último año marcado, o el de hoy.
    const sinPeriodo = useMemo(
        () => filtrarAhorros(savings, filtros, { nombreDe, omitir: ['anios', 'meses'] }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterSocio, filterStatus, filterTipo, searchTerm]
    );
    const anioCrecimiento = filterYear.length ? Math.max(...filterYear.map(Number)) : null;
    const crecimiento = useMemo(() => crecimientoMismoTramo(sinPeriodo, hoy, anioCrecimiento), [sinPeriodo, hoy, anioCrecimiento]);

    // Gráficos: cada uno se recorta con todo menos el filtro que él mismo maneja, para poder tocar otro valor.
    const serie = useMemo(() => serieAhorro(sinPeriodo, { anios: filterYear, meses: filterMonth }, hoy), [sinPeriodo, filterYear, filterMonth, hoy]);
    const estados = useMemo(
        () => ahorroPorEstado(filtrarAhorros(savings, filtros, { nombreDe, omitir: ['estados'] })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterSocio, filterTipo, searchTerm]
    );
    const socios = useMemo(
        () => topSocios(filtrarAhorros(savings, filtros, { nombreDe, omitir: ['socios'] }), { nombreDe, n: 10 }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterStatus, filterTipo, searchTerm]
    );

    // Tocar una barra del período: un año baja a sus meses; un mes se suma o se quita del filtro de meses.
    const alTocarPeriodo = (b) => {
        if (!b) return;
        if (!b.mes) { setFilterYear([String(b.anio)]); return; }
        alternar(setFilterMonth)(b.mes);
    };

    const textoPeriodo = (() => {
        const a = filterYear.length ? [...filterYear].map(Number).sort((x, y) => x - y).join(', ') : 'todos los años';
        const m = filterMonth.length ? ` · ${[...filterMonth].map(Number).sort((x, y) => x - y).map((n) => MESES_NOMBRE[n - 1]).join(', ')}` : '';
        return `${a}${m}`;
    })();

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
            header: 'Ahorrado (neto)',
            accessorKey: 'valorAhorrado',
            render: (row) => {
                const n = netoDeAhorro(row);
                return <span className={`font-bold tabular-nums ${n < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{pesos(n)}</span>;
            },
        },
        {
            header: 'Estado',
            accessorKey: 'status',
            render: (row) => (
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${row.status === 'Abono' ? 'bg-green-100 text-green-800' : netoDeAhorro(row) < 0 ? 'bg-red-100 text-red-800' : 'bg-yellow-100 text-yellow-800'}`}>
                    {row.status || '—'}
                </span>
            )
        },
        {
            // Año y mes de la CUOTA (lo mismo que filtran Año y Mes), no el día en que se pagó.
            header: 'Cuota',
            accessorKey: 'anioAbonado',
            render: (row) => {
                const { anio, mes } = periodoDeAhorro(row);
                return <span className="text-gray-700">{mes ? `${MESES_NOMBRE[mes - 1]} ${anio}` : (anio || '—')}</span>;
            }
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

            <SubmenuPagina sub={submenu} />

            {/* ——— Filtros: arriba, mandan sobre las tarjetas y la tabla ——— */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                nota={`${filteredSavings.length} de ${savings.length} registros · los gráficos también filtran`}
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
                <MultiSelect label="Mes" icon={CalendarDays} selected={filterMonth}
                    onChange={(v) => setFilterMonth([...v].map(String))}
                    options={MESES_NOMBRE.map((m, i) => ({ value: String(i + 1), label: m }))} />
                <MultiSelect label="Socio" icon={Users} selected={filterSocio} searchable
                    onChange={(v) => setFilterSocio([...v].map(String))} options={opcionesSocio} />
                <MultiSelect label="Estado" icon={Activity} selected={filterStatus}
                    onChange={(v) => setFilterStatus([...v].map(String))}
                    options={availableStatuses.map((e) => ({ value: e, label: e }))} />
                <MultiSelect label="Tipo" icon={Tag} selected={filterTipo}
                    onChange={(v) => setFilterTipo([...v].map(String))}
                    options={[{ value: TIPO_MENSUAL, label: 'Cuota mensual' }, { value: TIPO_APORTE, label: 'Aporte inicial' }]} />
            </BarraFiltros>

            <PanelTema sub={submenu} id="registros">
            {/* ── Tarjetas: las mismas filas que la tabla, con TODOS los filtros. El período es el de la cuota y el
                dinero es el neto (monto − penalización). Las que representan un filtro lo aplican al tocarlas. ── */}
            {!loading && savings.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    <KpiCard title="Ahorro neto" numero={resumen.neto} formato={pesos} value={pesos(resumen.neto)}
                        description={resumen.devoluciones > 0
                            ? `${textoPeriodo} · ya descontadas ${pesos(resumen.devoluciones)} de devoluciones`
                            : `${textoPeriodo} · ${resumen.registros} registros`}
                        icon={PiggyBank} color="text-emerald-600" />
                    <KpiCard title="Cuotas mensuales" numero={resumen.mensual} formato={pesos} value={pesos(resumen.mensual)}
                        description={resumen.neto > 0 ? `${Math.round((resumen.mensual / Math.max(1, resumen.abonos)) * 100)} % de lo que entró` : 'Sin cuotas'}
                        icon={Wallet} color="text-emerald-600"
                        progress={resumen.abonos > 0 ? resumen.mensual / resumen.abonos : null}
                        onClick={() => setFilterTipo((t) => (t.length === 1 && t[0] === TIPO_MENSUAL ? [] : [TIPO_MENSUAL]))}
                        active={filterTipo.length === 1 && filterTipo[0] === TIPO_MENSUAL} accion="Toca para ver solo cuotas mensuales" />
                    <KpiCard title="Aportes" numero={resumen.aportes} formato={pesos} value={pesos(resumen.aportes)}
                        description="De ingreso y anuales" icon={Tag} color="text-amber-600"
                        progress={resumen.abonos > 0 ? resumen.aportes / resumen.abonos : null} progressColor="bg-amber-500"
                        onClick={() => setFilterTipo((t) => (t.length === 1 && t[0] === TIPO_APORTE ? [] : [TIPO_APORTE]))}
                        active={filterTipo.length === 1 && filterTipo[0] === TIPO_APORTE} accion="Toca para ver solo aportes" />
                    <KpiCard title="Promedio por socio" numero={resumen.promedioPorSocio} formato={pesos} value={pesos(resumen.promedioPorSocio)}
                        description={`Cuotas mensuales · ${resumen.sociosMensual} socio(s) que ahorraron`} icon={UserCheck} color="text-emerald-600" />
                    <KpiCard
                        title={`Crecimiento ${crecimiento.anio} vs ${crecimiento.anioPrevio}`}
                        value={crecimiento.prematuro ? 'Muy pronto' : crecimiento.pct === null ? 'Sin base' : `${crecimiento.pct >= 0 ? '+' : ''}${crecimiento.pct.toFixed(1)} %`}
                        description={crecimiento.prematuro
                            ? `${crecimiento.anio} apenas empieza: se compara desde febrero`
                            : crecimiento.pct === null
                            ? `Sin cuotas en ${crecimiento.anioPrevio} (${crecimiento.tramo})`
                            : `Mismo tramo: ${crecimiento.tramo} · ${pesos(crecimiento.actual)} frente a ${pesos(crecimiento.previo)}`}
                        icon={crecimiento.pct !== null && crecimiento.pct < 0 ? TrendingDown : TrendingUp}
                        color={crecimiento.pct !== null && crecimiento.pct < 0 ? 'text-red-600' : 'text-emerald-600'} />
                    <KpiCard title="Penalidades" numero={resumen.penalidades} formato={pesos} value={pesos(resumen.penalidades)}
                        description={resumen.penalidades > 0
                            ? `${resumen.sociosConPenalidad} socio(s) · ${resumen.diasPenalizacion} días de retraso`
                            : 'Sin recargos por pagar tarde'}
                        icon={AlertTriangle} color={resumen.penalidades > 0 ? 'text-red-600' : 'text-gray-400'} />
                </div>
            )}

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
            </PanelTema>

            <PanelTema sub={submenu} id="graficos">
            {/* ── Gráficos: sincronizados con los filtros y que filtran al tocarlos ── */}
            {!loading && savings.length > 0 && (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="xl:col-span-2">
                        <AhorroPorPeriodo serie={serie} onBarra={alTocarPeriodo} />
                    </div>
                    <AhorroPorEstadoChart estados={estados} marcados={filterStatus} onEstado={alternar(setFilterStatus)} />
                    <div className="xl:col-span-3">
                        <TopSociosChart socios={socios} marcados={filterSocio} onSocio={alternar(setFilterSocio)} />
                    </div>
                </div>
            )}
            </PanelTema>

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
