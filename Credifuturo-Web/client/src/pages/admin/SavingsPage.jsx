import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import api from '../../config/api';
import { notifyUpdate } from '../../utils/sync';
import { useSearchParams } from 'react-router-dom';
import { Plus, Download, RefreshCw, AlertCircle, Calendar, Activity, CalendarDays, Users, Tag, PiggyBank, TrendingUp, TrendingDown, AlertTriangle, UserCheck, Wallet } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import TablaAhorros from '../../components/admin/TablaAhorros';
import { MoraModal, PenaltyModal } from '../../components/admin/ModalesAhorros';
import { darFormatoPesos, formatDate } from '../../utils/excelUtils';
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
    ahorroPorEstado, topSocios, aniosDeAhorros, periodoDeAhorro, estadoDe, recargosDe,
} from '../../utils/gestionAhorros';
import { AhorroPorPeriodo, AhorroPorEstadoChart, TopSociosChart } from '../../components/admin/GraficosGestionAhorros';

const ESTATUS_SOCIO = ['Activo', 'Desactivado'];

// Gestión de Ahorros: la única pantalla de ahorros del administrador. El 2 ene 2027 absorbió «Lista de Ahorros», que
// mostraba los mismos registros con otras tarjetas; /admin/savings/list redirige aquí con ?tipo=Mensual.
const SavingsPage = () => {
    const submenu = useSubmenu('ahorros');
    const { toast } = useUi();
    const confirmar = useConfirmar();
    const [searchParams, setSearchParams] = useSearchParams();

    // Data States
    const [crudas, setCrudas] = useState([]);
    const [soportes, setSoportes] = useState(new Map()); // id del ahorro → { id, name }
    const [dashboardStats, setDashboardStats] = useState(null);
    const [ventana, setVentana] = useState(null); // 'mora' | 'recargos'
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
    // Otras pantallas enlazan aquí ya filtrado: ?status=, ?penalty=SI, ?tipo=Mensual (varios valores con coma).
    // «Activo»/«Desactivado» en ?status= hablan del socio, no del movimiento: los paneles mandan su filtro de estatus.
    const deUrl = (clave) => (searchParams.get(clave) || '').split(',').map((v) => v.trim()).filter(Boolean);
    const [filterStatus, setFilterStatus] = useState(() => deUrl('status').filter((v) => !ESTATUS_SOCIO.includes(v)));
    const [filterEstatus, setFilterEstatus] = useState(() => deUrl('status').filter((v) => ESTATUS_SOCIO.includes(v)));
    const [filterRecargo, setFilterRecargo] = useState(() => deUrl('penalty')); // SI / NO
    const [filterTipo, setFilterTipo] = useState(() => deUrl('tipo'));      // 'Mensual' | 'Aporte Inicial'
    const filtrosActivos = contarFiltros(searchTerm, filterYear, filterMonth, filterSocio, filterStatus, filterTipo, filterEstatus, filterRecargo);
    const quitarDeUrl = (...claves) => setSearchParams((prev) => {
        const sin = new URLSearchParams(prev);
        claves.forEach((c) => sin.delete(c));
        return sin;
    }, { replace: true });
    const limpiarFiltros = () => {
        setSearchTerm(''); setFilterYear([]); setFilterMonth([]); setFilterSocio([]); setFilterStatus([]); setFilterTipo([]);
        setFilterEstatus([]); setFilterRecargo([]);
        // Si se quedaran en la dirección, recargar la página los volvería a poner.
        quitarDeUrl('status', 'penalty', 'tipo');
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
            setCrudas(sorted);
        } catch (err) {
            console.error('Error fetching savings/clients:', err);
            setError(err.message || 'No se pudieron cargar los datos');
            setCrudas([]);
        } finally {
            setLoading(false);
        }
    };

    // Lo que acompaña a la lista sin ser imprescindible: qué filas tienen soporte y la mora que calcula el servidor.
    // Si algo de esto falla, los ahorros se ven igual.
    const fetchExtras = useCallback(() => {
        api.get('/admin/savings/list', { params: { type: 'Todos' } })
            .then((r) => setSoportes(new Map((r.data?.data || []).filter((s) => s.soporte).map((s) => [s.id, s.soporte]))))
            .catch((err) => console.error('Error leyendo soportes:', err));
        api.get('/admin/dashboard-stats')
            .then((r) => setDashboardStats(r.data))
            .catch((err) => console.error('Error leyendo la mora:', err));
    }, []);
    const recargar = () => { fetchData(); fetchExtras(); };

    useEffect(() => { recargar(); // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // AUTO-OPEN: When navigated via sidebar "Ingresar Ahorro" (?action=new)
    useEffect(() => {
        if (searchParams.get('action') === 'new' && !loading && clients.length > 0) {
            handleOpenModal(); // Open create modal
            quitarDeUrl('action');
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
                recargar();
                notifyUpdate('savings');
            } catch (err) {
                toast.error('Error al eliminar: ' + (err.response?.data?.error || err.message));
            }
        }
    };

    // ——— Filtros: opciones y filas ———
    const clientePorId = useMemo(() => new Map(clients.map((c) => [String(c.id), c])), [clients]);
    const nombreCliente = (c) => (c ? [c.name, c.surname1, c.surname2].filter(Boolean).join(' ') : '');
    // Cada registro con los datos de su socio, su cuota escrita y su soporte: lo usan la tabla, los filtros y el Excel.
    const savings = useMemo(() => crudas.map((s) => {
        const c = clientePorId.get(String(s.clientId));
        const { anio, mes } = periodoDeAhorro(s);
        return {
            ...s,
            clientName: (c?.name || '').trim(),
            clientSurname: [c?.surname1, c?.surname2].filter(Boolean).join(' ').trim(),
            clientCedula: c?.cedula || '', clientCustomerId: c?.customerId || '', clientEstatus: (c?.estatus || '').trim(),
            penalizacion: s.penalizacion || 'NO', diasPenalizacion: s.diasPenalizacion || 0,
            cuota: mes ? `${MESES_NOMBRE[mes - 1]} ${anio}` : String(anio || '—'), cuotaNum: (anio || 0) * 12 + (mes || 0),
            soporte: soportes.get(s.id) || null,
        };
    }), [crudas, clientePorId, soportes]);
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

    const filtros = { anios: filterYear, meses: filterMonth, socios: filterSocio, estados: filterStatus, tipos: filterTipo, estatus: filterEstatus, recargo: filterRecargo, busqueda: searchTerm };
    // Lo que muestra la tabla y lo que suman las tarjetas: TODOS los filtros.
    const filteredSavings = useMemo(
        () => filtrarAhorros(savings, filtros, { nombreDe }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterSocio, filterStatus, filterTipo, filterEstatus, filterRecargo, searchTerm]
    );
    const recargos = useMemo(() => recargosDe(filteredSavings), [filteredSavings]);

    // Cartera en mora: la calcula el servidor (socios activos sin su ahorro del año en curso) y aquí solo se recorta con
    // los filtros que hablan de quién o de qué año. Los demás describen movimientos registrados, y la mora es justo la
    // falta de uno: no la cambian, y la tarjeta lo dice.
    const anioEnCurso = Number(hoy.slice(0, 4));
    const mora = useMemo(() => {
        if (!Array.isArray(dashboardStats?.detalleMora)) return null;
        const fuera = (filterYear.length && !filterYear.includes(String(anioEnCurso))) || (filterEstatus.length && !filterEstatus.includes('Activo'));
        const deudores = fuera ? [] : dashboardStats.detalleMora.filter((m) => !filterSocio.length || filterSocio.includes(String(m.clientId)));
        return { deudores, total: deudores.reduce((t, m) => t + (parseFloat(m.penalizacion) || 0), 0) };
    }, [dashboardStats, filterYear, filterEstatus, filterSocio, anioEnCurso]);
    const moraIgnoraFiltros = contarFiltros(searchTerm, filterMonth, filterStatus, filterTipo, filterRecargo) > 0;
    const resumen = useMemo(() => resumenAhorros(filteredSavings), [filteredSavings]);

    // El crecimiento necesita los años que el filtro de año dejaría fuera (el anterior), y compara tramos de meses
    // propios: se calcula con todo menos año y mes. Mide el último año marcado, o el de hoy.
    const sinPeriodo = useMemo(
        () => filtrarAhorros(savings, filtros, { nombreDe, omitir: ['anios', 'meses'] }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterSocio, filterStatus, filterTipo, filterEstatus, filterRecargo, searchTerm]
    );
    const anioCrecimiento = filterYear.length ? Math.max(...filterYear.map(Number)) : null;
    const crecimiento = useMemo(() => crecimientoMismoTramo(sinPeriodo, hoy, anioCrecimiento), [sinPeriodo, hoy, anioCrecimiento]);

    // Gráficos: cada uno se recorta con todo menos el filtro que él mismo maneja, para poder tocar otro valor.
    const serie = useMemo(() => serieAhorro(sinPeriodo, { anios: filterYear, meses: filterMonth }, hoy), [sinPeriodo, filterYear, filterMonth, hoy]);
    const estados = useMemo(
        () => ahorroPorEstado(filtrarAhorros(savings, filtros, { nombreDe, omitir: ['estados'] })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterSocio, filterTipo, filterEstatus, filterRecargo, searchTerm]
    );
    const socios = useMemo(
        () => topSocios(filtrarAhorros(savings, filtros, { nombreDe, omitir: ['socios'] }), { nombreDe, n: 10 }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savings, clientePorId, filterYear, filterMonth, filterStatus, filterTipo, filterEstatus, filterRecargo, searchTerm]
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
        if (filteredSavings.length === 0) { toast.error('No hay datos para exportar.'); return; }
        const ws = XLSX.utils.json_to_sheet(filteredSavings.map((s) => ({
            Id_VM: s.externalId ?? '', Customer_id: s.clientCustomerId, Nombre: s.clientName, Apellido: s.clientSurname,
            Estado: s.status ?? '', 'Fecha Pago': formatDate(s.date), 'Año pago': s.year ?? '', 'Mes pago': s.month ?? '',
            Penalizacion: s.penalizacion, 'Dias Penalizacion': s.diasPenalizacion,
            'Valor Mensual': parseFloat(s.amount || 0), 'Valor a Penalizar': parseFloat(s.valorAPenalizar || 0), 'Valor Ahorrado': parseFloat(s.valorAhorrado || 0),
            'Mes Abonado': s.mesAbonado ?? '', 'Año Abonado': s.anioAbonado ?? '', Item_Quantity: s.itemQuantity ?? '',
            Banco: s.banco ?? '', '# Transaccion': s.numeroTransaccion ?? '', 'Desde Cuenta de Ahorros': s.origen ?? '',
            'Tipo de Ahorro': s.type ?? '', Observaciones: s.observaciones ?? '', 'Soporte Adjunto': s.soporte ? 'Sí' : 'No',
        })));
        darFormatoPesos(ws, ['Valor Mensual', 'Valor a Penalizar', 'Valor Ahorrado']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Ahorros');
        XLSX.writeFile(wb, 'Ahorros.xlsx');
        toast.success('Ahorros.xlsx descargado');
    };

    const descargarSoporte = async (fila) => {
        try {
            const res = await api.get(`/admin/savings/${fila.id}/soporte`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fila.soporte.name);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            toast.error('Error al descargar el archivo de soporte');
            console.error('Download error:', err);
        }
    };

    // ——— Error state ———
    if (error && !loading && savings.length === 0) {
        return (
            <div className="space-y-6">
                <Card><CardContent className="p-12 text-center">
                    <p className="text-red-600 font-medium mb-4">{error}</p>
                    <Button onClick={recargar}><RefreshCw className="h-4 w-4 mr-2" />Reintentar</Button>
                </CardContent></Card>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* El nombre de la página ya lo dice el encabezado de la ruta. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <SubmenuPagina sub={submenu} />
                <Button onClick={() => handleOpenModal()} className="h-11">
                    <Plus className="mr-2 h-4 w-4" /> Nuevo Ahorro
                </Button>
            </div>

            {/* ——— Filtros: arriba, mandan sobre las tarjetas y la tabla ——— */}
            <BarraFiltros
                activos={filtrosActivos}
                onLimpiar={limpiarFiltros}
                nota={`${filteredSavings.length} de ${savings.length} registros · los gráficos también filtran`}
                acciones={<>
                    <Button variant="ghost" size="sm" onClick={recargar} title="Recargar desde servidor" className="h-9">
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
                <MultiSelect label="Estatus del socio" icon={UserCheck} selected={filterEstatus} onChange={setFilterEstatus}
                    options={ESTATUS_SOCIO.map((e) => ({ value: e, label: e }))} />
                <MultiSelect label="Recargo" icon={AlertCircle} selected={filterRecargo} onChange={setFilterRecargo}
                    options={[{ value: 'SI', label: 'Con recargo por mora' }, { value: 'NO', label: 'Sin recargo' }]} />
                <MultiSelect label="Tipo" icon={Tag} selected={filterTipo}
                    onChange={(v) => setFilterTipo([...v].map(String))}
                    options={[{ value: TIPO_MENSUAL, label: 'Cuota mensual' }, { value: TIPO_APORTE, label: 'Aporte (de ingreso o anual)' }]} />
            </BarraFiltros>

            <PanelTema sub={submenu} id="registros" className="space-y-4">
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
                    <KpiCard title="Recargos por mora" numero={recargos.valor} formato={pesos} value={pesos(recargos.valor)}
                        description={recargos.valor > 0 || recargos.dias > 0
                            ? `${recargos.detalle.length} registro(s) · ${recargos.dias} días de retraso`
                            : 'Sin recargos por pagar tarde'}
                        icon={AlertCircle} color={recargos.valor > 0 ? 'text-red-600' : 'text-gray-400'}
                        onClick={recargos.detalle.length ? () => setVentana('recargos') : undefined} accion="Toca para ver el detalle" />
                    <KpiCard title={`Cartera en mora ${anioEnCurso}`} numero={mora ? mora.total : NaN} formato={pesos} value="—"
                        description={!mora ? 'Calculando…' : `${mora.deudores.length} socio(s) sin su ahorro${moraIgnoraFiltros ? ' · solo sigue Año, Socio y Estatus' : ''}`}
                        icon={AlertTriangle} color={mora?.deudores.length ? 'text-red-600' : 'text-gray-400'} textColor={mora?.deudores.length ? 'text-red-600' : undefined}
                        onClick={mora?.deudores.length ? () => setVentana('mora') : undefined} accion="Toca para ver quién debe" />
                </div>
            )}

            {/* ——— Registros ——— */}
            {loading ? (
                <div className="space-y-2" aria-label="Cargando ahorros">{[...Array(6)].map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-gray-100" />)}</div>
            ) : filteredSavings.length === 0 ? (
                <Card><CardContent className="p-10 text-center text-sm text-gray-500">
                    No hay ahorros que coincidan con los filtros.
                    {filtrosActivos > 0 && <div className="mt-3"><Button variant="ghost" onClick={limpiarFiltros} className="text-brand-primary">Limpiar filtros</Button></div>}
                </CardContent></Card>
            ) : (
                <TablaAhorros
                    filas={filteredSavings} total={savings.length} filtroClave={JSON.stringify(filtros)}
                    onEditar={handleOpenModal} onEliminar={handleDelete} onDescargar={descargarSoporte}
                />
            )}
            </PanelTema>

            <PanelTema sub={submenu} id="graficos">
            {/* ── Gráficos: sincronizados con los filtros y que filtran al tocarlos ── */}
            {!loading && savings.length > 0 && (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="xl:col-span-3">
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
                    </div>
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

            {ventana === 'mora' && <MoraModal details={mora?.deudores} onClose={() => setVentana(null)} />}
            {ventana === 'recargos' && (
                <PenaltyModal
                    nota={filtrosActivos ? 'Registros con recargo, según los filtros' : 'Todos los registros con recargo'}
                    details={recargos.detalle.map(({ fila: s, valor }) => ({
                        id: s.id, nombre: nombreDe(s), cedula: s.clientCedula, dias: s.diasPenalizacion, valor, fecha: s.date, mes: s.cuota,
                    }))}
                    onClose={() => setVentana(null)}
                />
            )}

            {/* ——— Modal (Nuevo Ahorro / Editar Ahorro) ——— */}
            <SavingFormModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                isEditing={isEditing}
                initialSaving={editingSaving}
                clients={clients}
                savings={savings}
                onSaved={() => { recargar(); notifyUpdate('savings'); }}
            />
        </div>
    );
};

export default SavingsPage;
