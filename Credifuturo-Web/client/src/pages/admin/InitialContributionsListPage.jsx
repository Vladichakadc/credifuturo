import ListaMovil, { AccionMovil, conDato } from '../../components/ui/ListaMovil';
import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, CartesianGrid, LabelList,
} from 'recharts';
import {
    RefreshCw, AlertTriangle, Inbox, Download, Edit, Trash2, Users, CalendarCheck, CalendarDays, Calendar,
    PiggyBank, Ban, ShieldAlert, CheckCircle2, XCircle, HelpCircle, ChevronLeft, ChevronRight, X, Landmark,
    UserCheck, UserRound, Wallet, BarChart3,
} from 'lucide-react';
import api, { apiWithRetry } from '../../config/api';
import { notifyUpdate } from '../../utils/sync';
import { darFormatoPesos } from '../../utils/excelUtils';
import { useUi } from '../../context/UiContext';
import { useSortTable, SortIcon } from '../../utils/useSortTable';
import MultiSelect from '../../components/ui/MultiSelect';
import KpiCard from '../../components/ui/KpiCard';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { PesosInput } from '../../components/ui/PesosInput';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import BarraFiltros, { CampoBusqueda } from '../../components/ui/BarraFiltros';
import { PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, EtiquetaBarraPesos, TooltipGrafico, TablaDeDatos } from '../../components/charts/ChartKit';
import { COLOR_CONCEPTO, ticksBonitos } from '../../utils/graficos';
import { pesos } from '../../utils/pesos';
import { hoyISO, fechaCorta } from '../../utils/fechas';
import { cn } from '../../utils/cn';
import {
    ACTIVO, DESACTIVADO, CONCEPTOS_APORTE, REVISIONES, filasAportes, filtrosVacios, cuantosFiltros, filtrarAportes,
    opcionesFiltros, resumenAportes, porAnio, coberturaDelAnio, anioEnCurso, filaExcel,
} from '../../utils/aportesIniciales';
import { valorDelAporte } from '../../utils/datosAporte';

// Lista de Aportes Iniciales (pedido de Vladi, 15 dic 2026). Las cuentas viven en utils/aportesIniciales.js, con sus
// pruebas en server/tests/aportesIniciales.test.js: las tarjetas, el gráfico y la tabla salen de las mismas filas.

const AMBAR = COLOR_CONCEPTO.aporte.hex;
const TAMANOS = [20, 50, 100, 0]; // 0 = todos
const TODAS_LAS_REVISIONES = REVISIONES.map((r) => r.value);

const ETIQUETA_FILTRO = {
    socios: 'Socio', conceptos: 'Concepto', estados: 'Estado del aporte', estatusSocio: 'Estatus del socio', anios: 'Año del aporte',
    bancos: 'Banco', meses: 'Mes de pago', revisar: 'Por revisar', fechas: 'Fecha de pago', valor: 'Valor', busqueda: 'Busca',
};

const paginasVisibles = (actual, total) => {
    const set = new Set([1, total, actual - 1, actual, actual + 1].filter((p) => p >= 1 && p <= total));
    const lista = [...set].sort((a, b) => a - b);
    const out = [];
    lista.forEach((p, i) => { if (i && p - lista[i - 1] > 1) out.push('…'); out.push(p); });
    return out;
};

const contar = (n) => `${Math.round(n)}`;

// ——— Celdas ———
const EstadoBadge = ({ estado }) => {
    const ok = estado === ACTIVO;
    const des = estado === DESACTIVADO;
    const Icono = ok ? CheckCircle2 : des ? XCircle : HelpCircle;
    return (
        <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset',
            ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : des ? 'bg-gray-100 text-gray-600 ring-gray-200' : 'bg-amber-50 text-amber-800 ring-amber-200')}>
            <Icono className="h-3.5 w-3.5" aria-hidden="true" />{estado}
        </span>
    );
};

const RevisarCelda = ({ fila }) => {
    if (!fila.revisar.length) {
        return <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Bien</span>;
    }
    return (
        <div className="flex flex-wrap gap-1">
            {fila.revisar.map((k) => (
                <span key={k} title={fila.motivos[k]}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {REVISIONES.find((r) => r.value === k)?.label || k}
                </span>
            ))}
        </div>
    );
};

const COLUMNAS = [
    { key: 'idNum', label: 'ID', align: 'center', minWidth: '70px', render: (f) => <span className="font-mono text-[11px] font-semibold text-gray-700">{f.externalId || '—'}</span> },
    {
        key: 'socio', label: 'Socio', align: 'left', minWidth: '200px', render: (f) => (
            <div>
                <p className="font-semibold text-gray-900">{f.socio}</p>
                <p className="text-[11px] text-gray-500">{[f.cedula && `C.C. ${f.cedula}`, f.customerId && `Cód. ${f.customerId}`].filter(Boolean).join(' · ') || 'Sin cédula'}</p>
            </div>
        ),
    },
    {
        key: 'concepto', label: 'Concepto', align: 'left', minWidth: '130px', render: (f) => (
            <div>
                <p className="text-xs font-semibold text-gray-800">{CONCEPTOS_APORTE[f.concepto]}</p>
                {f.deUtilidades && <p className="text-[11px] text-gray-500">De sus utilidades</p>}
            </div>
        ),
    },
    { key: 'estado', label: 'Estado', align: 'center', minWidth: '120px', render: (f) => <EstadoBadge estado={f.estado} /> },
    { key: 'anio', label: 'Año del aporte', align: 'center', minWidth: '90px', render: (f) => <span className="font-bold tabular-nums text-gray-800">{f.anio ?? '—'}</span> },
    {
        key: 'fecha', label: 'Fecha de pago', align: 'center', minWidth: '120px', render: (f) => (
            <span className="text-xs tabular-nums text-gray-600">{f.fecha ? fechaCorta(f.fecha) : '—'}</span>
        ),
    },
    {
        key: 'valor', label: 'Valor', align: 'right', minWidth: '130px', render: (f) => (
            <div className="text-right">
                <p className="font-bold tabular-nums text-gray-900">{pesos(f.valor)}</p>
                {f.recargo > 0 && <p className="text-[11px] tabular-nums text-amber-700">Socio ve {pesos(f.neto)}</p>}
            </div>
        ),
    },
    { key: 'banco', label: 'Banco', align: 'left', minWidth: '120px' },
    { key: 'transaccion', label: '# Transacción', align: 'left', minWidth: '130px', render: (f) => (f.transaccion ? <span className="font-mono text-[11px] font-semibold text-gray-700">{f.transaccion}</span> : null) },
    { key: 'origen', label: 'Cuenta de origen', align: 'left', minWidth: '100px', render: (f) => (f.origen ? <span className="font-mono text-[11px] text-gray-700">{f.origen}</span> : null) },
    { key: 'nRevisar', label: 'Revisión', align: 'left', minWidth: '170px', render: (f) => <RevisarCelda fila={f} /> },
];

/** Dos campos en una celda de la barra de filtros (desde–hasta), con la altura de los demás. */
const Rango = ({ etiqueta, icono: Icono, activo, children }) => (
    <fieldset className={cn('flex h-11 w-full min-w-0 items-center gap-1.5 rounded-xl border px-2.5 sm:col-span-2',
        activo ? 'border-brand-primary/40 bg-brand-primary/10' : 'border-emerald-200 bg-emerald-50')}>
        <legend className="sr-only">{etiqueta}</legend>
        <Icono className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        {children}
    </fieldset>
);
const CLASE_CAMPO_RANGO = 'h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-white/70 px-1.5 text-xs font-semibold text-gray-700 outline-none focus:border-brand-primary/40 focus:ring-2 focus:ring-brand-primary/20';

const InitialContributionsListPage = () => {
    const { toast } = useUi();
    const [data, setData] = useState([]);
    const [socios, setSocios] = useState(null); // null = no se pudo leer el padrón
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [filtros, setFiltros] = useState(filtrosVacios);
    const [pagina, setPagina] = useState(1);
    const [porPagina, setPorPagina] = useState(20);
    const submenu = useSubmenu('aportes');
    const [borrar, setBorrar] = useState(null);
    const [borrando, setBorrando] = useState(false);

    const fetchData = useCallback(async () => {
        setLoading(true); setError(null);
        try {
            const [res, cli] = await Promise.allSettled([
                apiWithRetry(() => api.get('/admin/savings/list?type=Aporte Inicial')),
                apiWithRetry(() => api.get('/admin/clients/list')),
            ]);
            if (res.status !== 'fulfilled' || !res.value.data?.ok) {
                throw new Error(res.value?.data?.error || res.reason?.message || 'Respuesta inesperada del servidor');
            }
            setData(res.value.data.data || []);
            setSocios(cli.status === 'fulfilled' && cli.value.data?.ok ? cli.value.data.data || [] : null);
        } catch (e) {
            setError(e.message); setData([]);
        } finally { setLoading(false); }
    }, []);
    useEffect(() => { fetchData(); }, [fetchData]);

    const hoy = hoyISO();
    const filas = useMemo(
        () => filasAportes(data, { hoy }).map((f) => ({ ...f, idNum: parseInt(f.externalId.replace(/\D/g, ''), 10) || 0, nRevisar: f.revisar.length })),
        [data, hoy],
    );
    const visibles = useMemo(() => filtrarAportes(filas, filtros), [filas, filtros]);
    const opciones = useMemo(() => opcionesFiltros(filas, filtros), [filas, filtros]);
    const r = useMemo(() => resumenAportes(visibles), [visibles]);
    const activos = cuantosFiltros(filtros);

    // El gráfico no se recorta con su propio filtro: los años sin marcar se atenúan para poder tocarlos.
    const datosGrafico = useMemo(() => porAnio(filtrarAportes(filas, filtros, { omitir: ['anios'] })), [filas, filtros]);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datosGrafico.map((g) => g.total)));

    // Aportes del año que se está cobrando (o del único año marcado), contra el padrón de socios activos.
    const anioCobro = filtros.anios.length === 1 && filtros.anios[0] !== 'sin' ? Number(filtros.anios[0]) : anioEnCurso(hoy);
    const cobertura = useMemo(() => (socios ? coberturaDelAnio(filas, socios, anioCobro) : null), [filas, socios, anioCobro]);
    const porCobrar = cobertura ? [...cobertura.pendientes, ...cobertura.incompletos] : [];

    useEffect(() => { setPagina(1); }, [filtros, porPagina]);

    const ponerFiltro = (k, v) => setFiltros((f) => ({ ...f, [k]: v }));
    const alternar = (k, valor) => setFiltros((f) => ({
        ...f, [k]: f[k].includes(valor) ? f[k].filter((x) => x !== valor) : [...f[k], valor],
    }));
    const limpiar = () => { setFiltros(filtrosVacios()); };
    const soloRevisar = filtros.revisar.length === TODAS_LAS_REVISIONES.length && TODAS_LAS_REVISIONES.every((k) => filtros.revisar.includes(k));

    const chips = useMemo(() => {
        const out = [];
        if (filtros.busqueda.trim()) out.push({ clave: 'busqueda', valor: filtros.busqueda, texto: `«${filtros.busqueda.trim()}»` });
        for (const k of ['socios', 'conceptos', 'estados', 'estatusSocio', 'anios', 'bancos', 'meses', 'revisar']) {
            for (const v of filtros[k]) out.push({ clave: k, valor: v, texto: opciones[k]?.find((o) => o.value === String(v))?.label || String(v) });
        }
        if (filtros.desde || filtros.hasta) {
            out.push({ clave: 'fechas', texto: `${filtros.desde ? fechaCorta(filtros.desde) : 'inicio'} a ${filtros.hasta ? fechaCorta(filtros.hasta) : 'hoy'}` });
        }
        if (String(filtros.valorMin).trim() || String(filtros.valorMax).trim()) {
            const min = String(filtros.valorMin).trim() ? pesos(filtros.valorMin) : '$0';
            const max = String(filtros.valorMax).trim() ? pesos(filtros.valorMax) : 'sin tope';
            out.push({ clave: 'valor', texto: `${min} a ${max}` });
        }
        return out;
    }, [filtros, opciones]);
    const quitarChip = (c) => {
        if (c.clave === 'busqueda') ponerFiltro('busqueda', '');
        else if (c.clave === 'fechas') setFiltros((f) => ({ ...f, desde: '', hasta: '' }));
        else if (c.clave === 'valor') setFiltros((f) => ({ ...f, valorMin: '', valorMax: '' }));
        else ponerFiltro(c.clave, filtros[c.clave].filter((v) => v !== c.valor));
    };

    const { sortedData, sortConfig, handleSort } = useSortTable(visibles, 'fecha', 'desc');
    const totalPages = porPagina ? Math.max(1, Math.ceil(sortedData.length / porPagina)) : 1;
    const paginaReal = Math.min(pagina, totalPages);
    const inicio = porPagina ? (paginaReal - 1) * porPagina : 0;
    const paginados = porPagina ? sortedData.slice(inicio, inicio + porPagina) : sortedData;
    const desde = sortedData.length ? inicio + 1 : 0;
    const hasta = inicio + paginados.length;

    const confirmarBorrado = async () => {
        if (!borrar) return;
        setBorrando(true);
        try {
            await api.delete(`/admin/savings/${borrar.id}`);
            toast.success('Aporte eliminado');
            notifyUpdate('savings');
            setBorrar(null);
            fetchData();
        } catch (e) {
            toast.error('No se pudo eliminar: ' + (e.response?.data?.error || e.message));
        } finally { setBorrando(false); }
    };

    const handleExport = () => {
        if (!visibles.length) { toast.error('Sin datos para exportar.'); return; }
        const ws = XLSX.utils.json_to_sheet(sortedData.map(filaExcel));
        darFormatoPesos(ws, ['Valor ($)', 'Neto para el socio ($)', 'Recargo heredado ($)']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Aportes');
        XLSX.writeFile(wb, `Aportes_Iniciales_${hoy}.xlsx`);
        toast.success('Exportado correctamente');
    };

    if (loading && !data.length) {
        return (
            <div className="space-y-4" aria-busy="true">
                <div className="h-28 animate-pulse rounded-2xl bg-gray-100" />
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-gray-100" />)}</div>
                <div className="h-72 animate-pulse rounded-2xl bg-gray-100" />
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center gap-5 py-24">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50"><AlertTriangle className="h-7 w-7 text-red-500" /></div>
                <div className="text-center">
                    <h3 className="font-bold text-gray-900">No se pudo cargar la información</h3>
                    <p className="mt-1 max-w-sm text-sm text-gray-500">{error}</p>
                </div>
                <Button onClick={fetchData}><RefreshCw className="mr-2 h-4 w-4" /> Reintentar</Button>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* Todos los filtros en una barra, arriba: tarjetas, gráfico y tabla salen de las filas filtradas. */}
            <SubmenuPagina sub={submenu} insignias={{ pendientes: porCobrar.length }} />

            <BarraFiltros
                activos={activos}
                onLimpiar={limpiar}
                className="relative z-40"
                nota={`${visibles.length} de ${filas.length} aportes`}
                acciones={(
                    <>
                        <Button variant="secondary" onClick={handleExport} title="Exportar a Excel los aportes filtrados" className="h-9 px-3">
                            <Download className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Exportar</span>
                        </Button>
                        <Button variant="ghost" onClick={fetchData} title="Recargar datos" aria-label="Recargar datos" className="h-9 px-2.5">
                            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                        </Button>
                    </>
                )}
            >
                <CampoBusqueda value={filtros.busqueda} onChange={(v) => ponerFiltro('busqueda', v)} placeholder="Socio, cédula, ID, banco, # transacción…" label="Buscar aporte" />
                <MultiSelect label="Socio" icon={UserRound} options={opciones.socios} selected={filtros.socios.map(String)} onChange={(v) => ponerFiltro('socios', v)} searchable />
                <MultiSelect label="Concepto" icon={PiggyBank} options={opciones.conceptos} selected={filtros.conceptos} onChange={(v) => ponerFiltro('conceptos', v)} />
                <MultiSelect label="Estado del aporte" icon={CheckCircle2} options={opciones.estados} selected={filtros.estados} onChange={(v) => ponerFiltro('estados', v)} />
                <MultiSelect label="Estatus del socio" icon={UserCheck} options={opciones.estatusSocio} selected={filtros.estatusSocio} onChange={(v) => ponerFiltro('estatusSocio', v)} />
                <MultiSelect label="Año del aporte" icon={CalendarDays} options={opciones.anios} selected={filtros.anios.map(String)} onChange={(v) => ponerFiltro('anios', v)} />
                <MultiSelect label="Mes de pago" icon={CalendarCheck} options={opciones.meses} selected={filtros.meses.map(String)} onChange={(v) => ponerFiltro('meses', v)} />
                <MultiSelect label="Banco" icon={Landmark} options={opciones.bancos} selected={filtros.bancos} onChange={(v) => ponerFiltro('bancos', v)} searchable={opciones.bancos.length > 8} />
                <MultiSelect label="Por revisar" icon={ShieldAlert} options={opciones.revisar} selected={filtros.revisar} onChange={(v) => ponerFiltro('revisar', v)} />
                <Rango etiqueta="Fecha de pago, desde y hasta" icono={Calendar} activo={!!(filtros.desde || filtros.hasta)}>
                    <input type="date" aria-label="Pagado desde" value={filtros.desde} max={filtros.hasta || undefined}
                        onChange={(e) => ponerFiltro('desde', e.target.value)} className={CLASE_CAMPO_RANGO} />
                    <span className="text-xs text-gray-400" aria-hidden="true">a</span>
                    <input type="date" aria-label="Pagado hasta" value={filtros.hasta} min={filtros.desde || undefined}
                        onChange={(e) => ponerFiltro('hasta', e.target.value)} className={CLASE_CAMPO_RANGO} />
                </Rango>
                <Rango etiqueta="Valor, mínimo y máximo" icono={Wallet} activo={!!(String(filtros.valorMin).trim() || String(filtros.valorMax).trim())}>
                    <PesosInput as="input" aria-label="Valor mínimo" placeholder="Mínimo" value={filtros.valorMin}
                        onChange={(e) => ponerFiltro('valorMin', e.target.value)} className={CLASE_CAMPO_RANGO} />
                    <span className="text-xs text-gray-400" aria-hidden="true">a</span>
                    <PesosInput as="input" aria-label="Valor máximo" placeholder="Máximo" value={filtros.valorMax}
                        onChange={(e) => ponerFiltro('valorMax', e.target.value)} className={CLASE_CAMPO_RANGO} />
                </Rango>
            </BarraFiltros>

            {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2" aria-label="Filtros puestos">
                    {chips.map((c) => (
                        <button key={`${c.clave}-${c.valor ?? ''}`} type="button" onClick={() => quitarChip(c)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-brand-primary/10 px-3 py-1 text-xs font-semibold text-brand-dark ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/20"
                            aria-label={`Quitar filtro ${ETIQUETA_FILTRO[c.clave]}: ${c.texto}`}>
                            <span className="text-brand-primary/80">{ETIQUETA_FILTRO[c.clave]}:</span> {c.texto}
                            <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                    ))}
                </div>
            )}

            <PanelTema sub={submenu} id="lista" className="space-y-5">
            {/* Tarjetas: cuentan los mismos aportes que se ven; las que filtran se marcan al tocarlas. */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-6 2xl:grid-cols-5">
                <KpiCard
                    className="lg:col-span-2 2xl:col-span-1"
                    title="Total aportado" icon={PiggyBank} color={COLOR_CONCEPTO.aporte.texto}
                    value={pesos(r.totalActivo)} numero={r.totalActivo} formato={pesos}
                    description={`${r.activos} ${r.activos === 1 ? 'aporte activo' : 'aportes activos'}, lo que ve cada socio`}
                    onClick={() => alternar('estados', ACTIVO)} active={filtros.estados.includes(ACTIVO)}
                />
                <KpiCard
                    className="lg:col-span-2 2xl:col-span-1"
                    title="Socios con aporte" icon={Users} color="text-brand-primary"
                    value={contar(r.socios)} numero={r.socios} formato={contar}
                    description={r.socios ? `${pesos(r.promedioPorSocio)} en promedio por socio` : 'Ningún aporte activo en lo filtrado'}
                />
                <KpiCard
                    className="[&_p]:line-clamp-3 lg:col-span-2 2xl:col-span-1"
                    title={`Aportes ${anioCobro}`} icon={CalendarCheck} color="text-emerald-600"
                    value={cobertura ? `${cobertura.pagaron} de ${cobertura.obligados}` : '—'}
                    description={cobertura
                        ? (porCobrar.length
                            ? `${cobertura.totalFalta > 0 ? `Faltan ${pesos(cobertura.totalFalta)} de ` : 'Falta el aporte de '}${porCobrar.length} ${porCobrar.length === 1 ? 'socio' : 'socios'}${anioCobro >= 2026 ? '. Vence 10 ene' : ''}.`
                            : 'Todos los socios activos ya aportaron.')
                        : 'No se pudo leer el padrón de socios.'}
                    progress={cobertura?.obligados ? cobertura.pagaron / cobertura.obligados : undefined}
                    onClick={cobertura ? () => submenu.cambiar('pendientes') : undefined} accion="Toca para ver quién falta"
                />
                <KpiCard
                    className="lg:col-span-3 2xl:col-span-1"
                    title="Desactivados" icon={Ban} color="text-gray-600"
                    value={contar(r.desactivados)} numero={r.desactivados} formato={contar}
                    description={`${pesos(r.totalDesactivado)} fuera del total`}
                    onClick={() => alternar('estados', DESACTIVADO)} active={filtros.estados.includes(DESACTIVADO)}
                />
                <KpiCard
                    className="col-span-2 lg:col-span-3 2xl:col-span-1"
                    title="Por revisar" icon={ShieldAlert} color="text-amber-600"
                    value={contar(r.porRevisar)} numero={r.porRevisar} formato={contar}
                    description={r.recargos
                        ? `${r.recargos} con recargo heredado (${pesos(r.totalRecargo)})${r.repetidos ? ` · ${r.repetidos} repetidos` : ''}`
                        : r.repetidos ? `${r.repetidos} repetidos en el mismo año` : 'Con las reglas del formulario'}
                    onClick={() => ponerFiltro('revisar', soloRevisar ? [] : TODAS_LAS_REVISIONES)} active={soloRevisar}
                />
            </div>

            {visibles.length === 0 ? (
                <Card>
                    <CardContent className="p-12 text-center">
                        <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-gray-100"><Inbox className="h-8 w-8 text-gray-400" /></div>
                        <h3 className="mb-1 text-lg font-semibold text-gray-900">Sin aportes para mostrar</h3>
                        <p className="text-sm text-gray-500">{activos > 0 ? 'Ningún aporte cumple todos los filtros puestos.' : 'Todavía no hay aportes registrados.'}</p>
                        {activos > 0 && <Button variant="ghost" onClick={limpiar} className="mt-4 text-brand-primary hover:text-brand-dark">Quitar los filtros</Button>}
                    </CardContent>
                </Card>
            ) : (
                <section aria-label="Tabla de aportes iniciales" className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
                        <p className="text-sm text-gray-600">
                            Mostrando <span className="font-bold tabular-nums text-gray-900">{desde}–{hasta}</span> de <span className="font-bold tabular-nums text-gray-900">{sortedData.length}</span> aportes.
                        </p>
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                            Por página
                            <select value={porPagina} onChange={(e) => setPorPagina(Number(e.target.value))}
                                className="h-9 rounded-xl border border-gray-200 bg-white px-2 text-xs font-bold text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40">
                                {TAMANOS.map((n) => <option key={n} value={n}>{n || 'Todos'}</option>)}
                            </select>
                        </label>
                    </div>

                    <div className="p-2 md:hidden print:hidden">
                        <ListaMovil
                            etiqueta="Aportes"
                            filas={paginados}
                            orden={{ opciones: COLUMNAS, config: sortConfig, alOrdenar: handleSort }}
                            aTarjeta={(f) => ({
                                titulo: f.socio,
                                subtitulo: `${CONCEPTOS_APORTE[f.concepto]} ${f.anio || ''} · ${f.externalId || '—'}`,
                                valor: pesos(f.valor),
                                nota: f.recargo > 0 ? `socio ve ${pesos(f.neto)}` : `pagado ${fechaCorta(f.fecha)}`,
                                franja: f.nRevisar > 0 ? '#fbbf24' : 'transparent',
                                insignia: <><EstadoBadge estado={f.estado} />{f.nRevisar > 0 && <RevisarCelda fila={f} />}</>,
                                mas: [
                                    ['Cédula', f.cedula], ['ID socio', f.customerId], ['Fecha de pago', fechaCorta(f.fecha)], ['Origen', f.deUtilidades ? 'De sus utilidades' : ''],
                                    ['Banco', f.banco], ['# Transacción', f.transaccion], ['Cuenta de origen', f.origen],
                                ].filter(([, v]) => conDato(v)).map(([etiqueta, valor]) => ({ etiqueta, valor })),
                                acciones: <>
                                    <Link to={`/admin/initial-contributions/edit/${f.id}`} aria-label={`Editar aporte ${f.externalId} de ${f.socio}`}
                                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-blue-600 active:bg-gray-100"><Edit className="h-5 w-5" /></Link>
                                    <AccionMovil icon={Trash2} label={`Eliminar aporte ${f.externalId} de ${f.socio}`} onClick={() => setBorrar(f)} className="text-red-600" />
                                </>,
                            })}
                        />
                        <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-gray-700">Total activo de lo filtrado: {pesos(r.totalActivo)}</p>
                    </div>
                    <div className="hidden max-h-[70vh] overflow-auto md:block print:block">
                        <table className="w-full text-sm">
                            <thead>
                                <tr>
                                    {COLUMNAS.map((col) => (
                                        <th key={col.key} scope="col"
                                            aria-sort={sortConfig.key === col.key ? (sortConfig.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                                            className={cn('sticky top-0 z-10 bg-brand-primary p-0 text-xs font-bold text-white', col.key === 'socio' && 'left-0 z-20')}
                                            style={{ minWidth: col.minWidth }}>
                                            <button type="button" onClick={() => handleSort(col.key)}
                                                className={cn('flex w-full items-center gap-1 px-3 py-3 transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold',
                                                    col.align === 'center' ? 'justify-center' : col.align === 'right' ? 'justify-end' : 'justify-start')}>
                                                {col.label}<SortIcon colKey={col.key} sortConfig={sortConfig} />
                                            </button>
                                        </th>
                                    ))}
                                    <th scope="col" className="sticky top-0 z-10 bg-brand-primary px-3 py-3 text-center text-xs font-bold text-white" style={{ minWidth: '80px' }}>
                                        <span className="sr-only">Acciones</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {paginados.map((f, i) => (
                                    <tr key={f.id ?? f.externalId} className={cn('group transition-colors hover:bg-amber-50/60', i % 2 ? 'bg-gray-50' : 'bg-white')}>
                                        {COLUMNAS.map((col) => (
                                            <td key={col.key}
                                                className={cn('px-3 py-2.5 align-middle',
                                                    col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left',
                                                    col.key === 'socio' && cn('sticky left-0 z-[1] border-l-4 border-transparent group-hover:border-amber-500', i % 2 ? 'bg-gray-50' : 'bg-white'))}
                                                style={{ minWidth: col.minWidth }}>
                                                {col.render ? (col.render(f) ?? <span className="text-xs text-gray-300">—</span>)
                                                    : (f[col.key] ? <span className="text-gray-700">{f[col.key]}</span> : <span className="text-xs text-gray-300">—</span>)}
                                            </td>
                                        ))}
                                        <td className="px-3 text-center">
                                            <div className="flex items-center justify-center gap-1">
                                                <Link to={`/admin/initial-contributions/edit/${f.id}`} aria-label={`Editar aporte ${f.externalId} de ${f.socio}`} title="Editar"
                                                    className="rounded-lg p-1.5 text-brand-primary/70 transition-colors hover:bg-brand-primary/10 hover:text-brand-primary">
                                                    <Edit className="h-4 w-4" />
                                                </Link>
                                                <button type="button" onClick={() => setBorrar(f)} aria-label={`Eliminar aporte ${f.externalId} de ${f.socio}`} title="Eliminar"
                                                    className="rounded-lg p-1.5 text-red-400 transition-colors hover:bg-red-50 hover:text-red-600">
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-gray-200 bg-amber-50/60 text-sm">
                                    <td colSpan={6} className="px-3 py-2.5 text-right font-semibold text-gray-600">Total activo de lo filtrado</td>
                                    <td className="px-3 py-2.5 text-right font-black tabular-nums text-gray-900">{pesos(r.totalActivo)}</td>
                                    <td colSpan={COLUMNAS.length - 6} />
                                </tr>
                            </tfoot>
                        </table>
                    </div>

                    {totalPages > 1 && (
                        <nav aria-label="Páginas" className="flex flex-wrap items-center justify-center gap-1.5 border-t border-gray-100 px-4 py-3">
                            <button type="button" onClick={() => setPagina(Math.max(1, paginaReal - 1))} disabled={paginaReal === 1}
                                className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-primary ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/10 disabled:text-gray-300 disabled:ring-gray-200">
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Anterior
                            </button>
                            {paginasVisibles(paginaReal, totalPages).map((p, i) => (p === '…' ? (
                                <span key={`e${i}`} className="px-1 text-gray-400">…</span>
                            ) : (
                                <button key={p} type="button" onClick={() => setPagina(p)} aria-current={p === paginaReal ? 'page' : undefined}
                                    className={cn('h-9 min-w-[2.25rem] rounded-xl px-2 text-sm font-bold tabular-nums transition-colors',
                                        p === paginaReal ? 'bg-brand-primary text-white shadow-sm' : 'text-gray-700 hover:bg-brand-primary/10')}>
                                    {p}
                                </button>
                            )))}
                            <button type="button" onClick={() => setPagina(Math.min(totalPages, paginaReal + 1))} disabled={paginaReal === totalPages}
                                className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-primary ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/10 disabled:text-gray-300 disabled:ring-gray-200">
                                Siguiente <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </nav>
                    )}
                </section>
            )}
            </PanelTema>

            <PanelTema sub={submenu} id="pendientes">
            {cobertura ? (
                <section aria-label={`Socios activos sin aporte ${anioCobro}`} className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="font-bold text-gray-900">Aportes {anioCobro} por recibir</h3>
                            <p className="text-xs text-gray-500">Del padrón de socios activos que ingresaron hasta {anioCobro}. No sigue los demás filtros.</p>
                            {anioCobro >= 2026 && <p className="text-xs text-gray-500">Aporte anual: {pesos(valorDelAporte('anual', anioCobro))}. Socio nuevo: {pesos(valorDelAporte('ingreso', anioCobro))}. Este dinero es de cada socio.</p>}
                        </div>
                    </div>
                    {porCobrar.length ? (
                        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {porCobrar.map((p) => (
                                <li key={p.id} className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-sm">
                                    <HelpCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block font-semibold text-gray-800">{p.nombre}</span>
                                        <span className="block text-xs text-gray-500">{[p.concepto === 'ingreso' && p.falta != null && 'Socio nuevo', p.pagado > 0 && `Pagó ${pesos(p.pagado)}`, p.cedula && `C.C. ${p.cedula}`].filter(Boolean).join(' · ')}</span>
                                    </span>
                                    {p.falta > 0 && <span className="shrink-0 font-bold tabular-nums text-gray-900">{pesos(p.falta)}</span>}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Todos ya aportaron.</p>
                    )}
                </section>
            ) : (
                <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">No se pudo leer el padrón de socios.</p>
            )}
            </PanelTema>

            <PanelTema sub={submenu} id="anios">
            {datosGrafico.length > 0 ? (
                <section aria-label="Aportes activos por año" className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
                    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                        <div>
                            <h3 className="flex items-center gap-2 font-bold text-gray-900"><BarChart3 className="h-4 w-4 text-amber-600" aria-hidden="true" />Aportes activos por año</h3>
                            <p className="text-xs text-gray-500">Toca un año para filtrar la tabla; los demás quedan atenuados.</p>
                        </div>
                    </div>
                    <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={datosGrafico} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="etiqueta" {...PROPS_EJE_X} />
                                <YAxis {...PROPS_EJE_Y} ticks={ticks} domain={[0, tope]} tickFormatter={pesos} />
                                <Tooltip cursor={{ fill: 'rgba(245,158,11,0.08)' }} content={({ active, payload }) => (active && payload?.length ? (
                                    <TooltipGrafico titulo={`Año ${payload[0].payload.anio}`} filas={[
                                        { color: AMBAR, etiqueta: 'Aportado', valor: pesos(payload[0].payload.total) },
                                        { color: AMBAR, etiqueta: 'Socios', valor: contar(payload[0].payload.socios) },
                                    ]} />
                                ) : null)} />
                                <Bar dataKey="total" barSize={24} radius={[4, 4, 0, 0]} cursor="pointer"
                                    onClick={(d) => alternar('anios', String(d?.anio ?? d?.payload?.anio))}>
                                    {datosGrafico.map((g) => {
                                        const marcado = !filtros.anios.length || filtros.anios.map(String).includes(String(g.anio));
                                        return <Cell key={g.anio} fill={AMBAR} fillOpacity={marcado ? 1 : 0.3} />;
                                    })}
                                    <LabelList dataKey="total" content={<EtiquetaBarraPesos cuantos={datosGrafico.length} />} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'anio', etiqueta: 'Año' }, { clave: 'total', etiqueta: 'Aportado', alinear: 'der' }, { clave: 'socios', etiqueta: 'Socios', alinear: 'der' }, { clave: 'registros', etiqueta: 'Aportes', alinear: 'der' }]}
                        filas={datosGrafico.map((g) => ({ anio: g.anio, total: pesos(g.total), socios: g.socios, registros: g.registros }))}
                    />
                </section>
            ) : (
                <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">Ningún aporte activo en lo filtrado.</p>
            )}
            </PanelTema>

            <ConfirmDialog
                open={!!borrar}
                title="Eliminar aporte"
                message={borrar ? `Se eliminará el aporte ${borrar.externalId || ''} de ${borrar.socio} por ${pesos(borrar.valor)}${borrar.anio ? ` (año ${borrar.anio})` : ''}. No se puede deshacer.` : ''}
                confirmLabel="Eliminar"
                variant="danger"
                loading={borrando}
                onConfirm={confirmarBorrado}
                onClose={() => !borrando && setBorrar(null)}
            />
        </div>
    );
};

export default InitialContributionsListPage;
