import ListaMovil, { AccionMovil, conDato } from '../../components/ui/ListaMovil';
import { fechaCorta } from '../../utils/fechas';
import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiWithRetry } from '../../config/api';
import api from '../../config/api';
import {
    RefreshCw, Users, AlertTriangle, Inbox, Download, ChevronLeft, ChevronRight, Building2, Tag, Award,
    Percent, MoreVertical, Eye, Pencil, PowerOff, Power, UserCheck, ShieldAlert, ShieldCheck,
    Calendar, User, Landmark, Columns3, ArrowLeftRight, X, MousePointerClick, CheckCircle2, MinusCircle,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { useUi } from '../../context/UiContext';
import ListHeader from '../../components/admin/ListHeader';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import MultiSelect from '../../components/ui/MultiSelect';
import KpiCard from '../../components/ui/KpiCard';
import BarraFiltros, { CampoBusqueda } from '../../components/ui/BarraFiltros';
import { exportToExcel } from '../../utils/excelUtils';
import { useSortTable, SortIcon } from '../../utils/useSortTable';
import { cn } from '../../utils/cn';
import {
    DIMENSIONES, REVISIONES, filasTabla, filtrarTabla, filtrosVacios, cuantosFiltros, opcionesDe, tablaDinamica,
    resumenTabla, filaExcel, dimension,
} from '../../utils/tablaSocios';

// Módulo Socios › Lista de Socios. Dos vistas de los mismos socios filtrados:
//   · Tabla: un socio por fila, columnas ordenables, paginación, insignias de estado y clic en la fila → ficha.
//   · Tabla dinámica: cuenta socios cruzando dos datos (p. ej. Ciudad × Estatus); tocar una celda filtra la tabla.
// Las reglas (revisión de datos, tasa de perfil, filtros, cruce) viven en utils/tablaSocios.js y tienen pruebas.

const TAMANOS = [20, 50, 100, 0]; // 0 = todos
const ICONOS_DIM = {
    estatus: Users, tipo: Tag, fundador: Award, ciudad: Building2, genero: User, anioIngreso: Calendar,
    junta: Landmark, tasa: Percent, datos: ShieldCheck,
};

const hoyISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ——— Insignias: siempre icono + palabra, nunca solo color ———
const EstadoBadge = ({ fila }) => {
    if (!fila.estatus) return <span className="text-xs italic text-gray-400">Sin estatus</span>;
    const estilos = {
        activo: ['bg-emerald-50 text-emerald-800 ring-emerald-600/20', CheckCircle2],
        desactivado: ['bg-gray-100 text-gray-700 ring-gray-500/20', MinusCircle],
        otro: ['bg-amber-50 text-amber-800 ring-amber-600/30', AlertTriangle],
    };
    const [clase, Icono] = estilos[fila.estado];
    return (
        <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', clase)}
            title={fila.estado === 'otro' ? 'Estatus fuera de la lista (Activo o Desactivado)' : undefined}>
            <Icono className="h-3 w-3" aria-hidden="true" />{fila.estatus}
        </span>
    );
};

const FundadorBadge = ({ fila }) => {
    if (fila.fundador === 'SI') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/30">
                <Award className="h-3 w-3" aria-hidden="true" />Fundador
            </span>
        );
    }
    if (fila.fundador === 'NO') return <span className="text-xs text-gray-500">No</span>;
    return <span className="text-xs italic text-gray-400">Sin dato</span>;
};

const TasaCelda = ({ fila }) => {
    if (fila.tasaPerfil === null) {
        return (
            <span className="inline-flex flex-col items-center gap-0.5">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700"
                    title="Sin tasa de perfil: el Simulador y Nuevo Desembolso usarán la tasa vigente por defecto.">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />Sin asignar
                </span>
                {fila.tasaPrestamo !== null && <span className="text-[10px] text-gray-500">préstamo a {fila.tasaPrestamo.toFixed(2)}%</span>}
            </span>
        );
    }
    return (
        <span className="inline-flex flex-col items-center gap-0.5">
            <span className="font-mono text-sm font-bold text-brand-primary">{fila.tasaPerfil.toFixed(2)}%</span>
            {fila.tasaEstado === 'distinta' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-800"
                    title={`El préstamo activo de este socio quedó a ${fila.tasaPrestamo.toFixed(2)}%, distinto a su tasa de perfil.`}>
                    <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />préstamo a {fila.tasaPrestamo.toFixed(2)}%
                </span>
            )}
        </span>
    );
};

const DatosCelda = ({ fila, onEditar }) => {
    if (!fila.revisar.length) {
        return (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Completos
            </span>
        );
    }
    const detalle = fila.revisar.map((r) => `• ${r.mensaje}`).join('\n');
    return (
        <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onEditar(fila); }}
            title={`${detalle}\n\nToca para corregirlo en la ficha.`}
            aria-label={`${fila.revisar.length} ${fila.revisar.length === 1 ? 'dato' : 'datos'} por revisar: ${fila.revisar.map((r) => r.mensaje).join(' ')} Abrir para corregir.`}
            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-600/30 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            {fila.revisar.length} por revisar
        </button>
    );
};

// ——— Columnas de la vista Tabla ———
const COLUMNAS = [
    { key: 'nombre', label: 'Socio', align: 'left', minWidth: '220px', render: (f) => (
        <div className="min-w-0">
            <div className="truncate font-semibold text-gray-900">{f.nombre}</div>
            <div className="font-mono text-[11px] text-gray-500">
                CC {f.cedula || '—'} <span className="text-gray-300">|</span> ID {f.customerId || '—'}
            </div>
        </div>
    ) },
    { key: 'estatus', label: 'Estatus', align: 'center', minWidth: '120px', render: (f) => <EstadoBadge fila={f} /> },
    { key: 'tipo', label: 'Tipo', align: 'left', minWidth: '110px' },
    { key: 'fundador', label: 'Fundador', align: 'center', minWidth: '110px', render: (f) => <FundadorBadge fila={f} /> },
    { key: 'ciudad', label: 'Ciudad', align: 'left', minWidth: '110px' },
    { key: 'generoTexto', label: 'Género', align: 'left', minWidth: '100px' },
    { key: 'cargo', label: 'Cargo', align: 'left', minWidth: '120px' },
    { key: 'fechaIngreso', label: 'Ingreso', align: 'center', minWidth: '105px', render: (f) => <span className="tabular-nums text-gray-700">{f.fechaIngreso ? fechaCorta(f.fechaIngreso) : '—'}</span> },
    { key: 'tasaPerfil', label: '% Préstamos', align: 'center', minWidth: '125px', render: (f) => <TasaCelda fila={f} /> },
    { key: 'nRevisar', label: 'Datos', align: 'center', minWidth: '130px' },
];
const COLUMNAS_EXTRA = [
    { key: 'email', label: 'Correo', align: 'left', minWidth: '200px' },
    { key: 'referido', label: 'Referido', align: 'left', minWidth: '130px' },
    { key: 'pais', label: 'País', align: 'left', minWidth: '100px' },
    { key: 'fechaBaja', label: 'Baja', align: 'center', minWidth: '105px', render: (f) => <span className="tabular-nums text-gray-700">{f.fechaBaja ? fechaCorta(f.fechaBaja) : '—'}</span> },
];

// ——— Menú de acciones por fila (Ver / Editar / Desactivar-Reactivar) ———
const RowActions = ({ client, onView, onEdit, onToggleStatus }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    useEffect(() => {
        const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);
    const isActive = client.estado === 'activo';
    const item = 'flex w-full items-center gap-2 px-4 py-2.5 text-sm text-left hover:bg-gray-50 transition-colors';
    return (
        <div ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()}>
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-label={`Acciones de ${client.nombre}`}
                aria-expanded={open}
                className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
            >
                <MoreVertical className="h-4 w-4" />
            </button>
            {open && (
                <div className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl">
                    <button type="button" className={item} onClick={() => { setOpen(false); onView(client); }}>
                        <Eye className="h-4 w-4 text-gray-500" /> Ver ficha
                    </button>
                    <button type="button" className={item} onClick={() => { setOpen(false); onEdit(client); }}>
                        <Pencil className="h-4 w-4 text-gray-500" /> Editar
                    </button>
                    <div className="border-t border-gray-100" />
                    {isActive ? (
                        <button type="button" className={cn(item, 'text-red-600')} onClick={() => { setOpen(false); onToggleStatus(client, 'deactivate'); }}>
                            <PowerOff className="h-4 w-4" /> Desactivar
                        </button>
                    ) : (
                        <button type="button" className={cn(item, 'text-emerald-700')} onClick={() => { setOpen(false); onToggleStatus(client, 'reactivate'); }}>
                            <Power className="h-4 w-4" /> Reactivar
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

// ——— Paginación numerada ———
const paginasVisibles = (actual, total) => {
    const set = new Set([1, total, actual - 1, actual, actual + 1].filter((p) => p >= 1 && p <= total));
    const lista = [...set].sort((a, b) => a - b);
    const out = [];
    lista.forEach((p, i) => { if (i && p - lista[i - 1] > 1) out.push('…'); out.push(p); });
    return out;
};

// ——— Vista «Tabla dinámica» ———
// Escala de un solo tono (verde de marca, de claro a oscuro); la cifra siempre se lee en la celda.
const VERDE = '22, 101, 52'; // brand.primary #166534
const fondoCelda = (n, maximo) => {
    if (!n || !maximo) return {};
    const a = 0.08 + 0.72 * (n / maximo);
    return { backgroundColor: `rgba(${VERDE}, ${a.toFixed(3)})`, color: a > 0.45 ? '#ffffff' : '#052e16' };
};
const MEDIDAS = [
    { value: 'cuenta', label: 'Socios' },
    { value: 'total', label: '% del total' },
    { value: 'fila', label: '% de la fila' },
];

function VistaDinamica({ filas, claveFila, claveColumna, setClaveFila, setClaveColumna, onCelda }) {
    const [medida, setMedida] = useState('cuenta');
    const t = useMemo(() => tablaDinamica(filas, claveFila, claveColumna), [filas, claveFila, claveColumna]);
    const dimFila = dimension(claveFila);
    const dimCol = dimension(claveColumna);
    const pct = (n, base) => (base ? `${((n / base) * 100).toFixed(n === base ? 0 : 1)}%` : '0%');
    const mostrar = (n, totalFila) => {
        if (medida === 'total') return pct(n, t.total);
        if (medida === 'fila') return pct(n, totalFila);
        return String(n);
    };
    const selectCls = 'h-10 rounded-xl border border-brand-primary/30 bg-white px-3 text-sm font-semibold text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40';

    return (
        <section aria-label="Tabla dinámica de socios" className="rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-wrap items-end gap-3 border-b border-gray-100 p-4">
                <label className="flex flex-col gap-1 text-xs font-bold text-gray-600">
                    Filas
                    <select className={selectCls} value={claveFila} onChange={(e) => setClaveFila(e.target.value)}>
                        {DIMENSIONES.filter((d) => d.value !== claveColumna).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </select>
                </label>
                <button
                    type="button"
                    onClick={() => { if (claveColumna) { setClaveFila(claveColumna); setClaveColumna(claveFila); } }}
                    disabled={!claveColumna}
                    title="Cambiar filas por columnas"
                    aria-label="Cambiar filas por columnas"
                    className="mb-0.5 inline-flex h-9 w-9 items-center justify-center rounded-xl text-brand-primary ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/10 disabled:text-gray-300 disabled:ring-gray-200"
                >
                    <ArrowLeftRight className="h-4 w-4" />
                </button>
                <label className="flex flex-col gap-1 text-xs font-bold text-gray-600">
                    Columnas
                    <select className={selectCls} value={claveColumna} onChange={(e) => setClaveColumna(e.target.value)}>
                        <option value="">Sin columnas (solo el total)</option>
                        {DIMENSIONES.filter((d) => d.value !== claveFila).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </select>
                </label>
                <div className="ml-auto flex flex-col gap-1 text-xs font-bold text-gray-600">
                    Mostrar
                    <div role="group" aria-label="Qué mostrar en cada celda" className="inline-flex rounded-xl bg-gray-50 p-1 ring-1 ring-inset ring-gray-200">
                        {MEDIDAS.map((m) => (
                            <button key={m.value} type="button" aria-pressed={medida === m.value} onClick={() => setMedida(m.value)}
                                className={cn('rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
                                    medida === m.value ? 'bg-brand-primary text-white shadow-sm' : 'text-gray-600 hover:text-brand-primary')}>
                                {m.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {t.total === 0 ? (
                <p className="p-10 text-center text-sm text-gray-500">No hay socios con los filtros puestos. Quita alguno para ver el cruce.</p>
            ) : (
                <div className="overflow-x-auto p-4">
                    <table className="w-full border-separate text-sm" style={{ borderSpacing: 2 }}>
                        <caption className="sr-only">Socios por {dimFila?.label}{dimCol ? ` y ${dimCol.label}` : ''}</caption>
                        <thead>
                            <tr>
                                <th scope="col" className="rounded-lg bg-brand-dark px-3 py-2 text-left text-xs font-bold text-white">
                                    {dimFila?.label}{dimCol && <span className="font-medium text-white/70"> / {dimCol.label}</span>}
                                </th>
                                {t.columnas.map((c, j) => (
                                    <th key={c} scope="col" className="rounded-lg bg-brand-primary p-0 text-xs font-bold text-white">
                                        {dimCol ? (
                                            <button type="button" onClick={() => onCelda({ [claveColumna]: c })}
                                                className="w-full rounded-lg px-3 py-2 text-center hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
                                                title={`Ver en la tabla: ${dimCol.label} ${c} (${t.totalesColumna[j]})`}>
                                                {c}
                                            </button>
                                        ) : <span className="block px-3 py-2 text-center">{c}</span>}
                                    </th>
                                ))}
                                {dimCol && <th scope="col" className="rounded-lg bg-brand-dark px-3 py-2 text-center text-xs font-bold text-white">Total</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {t.filas.map((r) => (
                                <tr key={r.valor}>
                                    <th scope="row" className="rounded-lg bg-brand-primary/10 p-0 text-left font-semibold text-brand-dark">
                                        <button type="button" onClick={() => onCelda({ [claveFila]: r.valor })}
                                            className="w-full rounded-lg px-3 py-2 text-left hover:bg-brand-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                                            title={`Ver en la tabla: ${dimFila?.label} ${r.valor} (${r.total})`}>
                                            {r.valor}
                                        </button>
                                    </th>
                                    {r.cuentas.map((n, j) => (
                                        <td key={t.columnas[j]} className="p-0 text-center">
                                            {n ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onCelda(dimCol ? { [claveFila]: r.valor, [claveColumna]: t.columnas[j] } : { [claveFila]: r.valor })}
                                                    style={fondoCelda(n, t.maximo)}
                                                    aria-label={`${r.valor}${dimCol ? ` y ${t.columnas[j]}` : ''}: ${n} ${n === 1 ? 'socio' : 'socios'}. Ver en la tabla.`}
                                                    className="w-full min-w-[4rem] rounded-lg px-3 py-2 font-bold tabular-nums transition-shadow hover:shadow-[inset_0_0_0_2px_#fbbf24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
                                                >
                                                    {mostrar(n, r.total)}
                                                </button>
                                            ) : (
                                                <span className="block rounded-lg bg-gray-50 px-3 py-2 tabular-nums text-gray-300" aria-label="Ninguno">0</span>
                                            )}
                                        </td>
                                    ))}
                                    {dimCol && (
                                        <td className="rounded-lg bg-gray-100 px-3 py-2 text-center font-bold tabular-nums text-gray-800">
                                            {medida === 'cuenta' ? r.total : medida === 'total' ? pct(r.total, t.total) : '100%'}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <th scope="row" className="rounded-lg bg-gray-100 px-3 py-2 text-left font-bold text-gray-800">Total</th>
                                {t.totalesColumna.map((n, j) => (
                                    <td key={t.columnas[j]} className="rounded-lg bg-gray-100 px-3 py-2 text-center font-bold tabular-nums text-gray-800">
                                        {medida === 'cuenta' ? n : pct(n, t.total)}
                                    </td>
                                ))}
                                {dimCol && (
                                    <td className="rounded-lg bg-brand-dark px-3 py-2 text-center font-black tabular-nums text-white">
                                        {medida === 'cuenta' ? t.total : '100%'}
                                    </td>
                                )}
                            </tr>
                        </tfoot>
                    </table>
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-500">
                        <MousePointerClick className="h-3.5 w-3.5 text-brand-primary" aria-hidden="true" />
                        Toca una celda, una fila o una columna para ver esos socios en la tabla. Más oscuro, más socios.
                    </p>
                </div>
            )}
        </section>
    );
}

const ClientListPage = () => {
    const { toast } = useUi();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    const [clients, setClients] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Filtros: uno por dato (mismas dimensiones que la tabla dinámica), más búsqueda y tipo de dato por revisar.
    // `?status=` (enlaces desde otras pantallas) llega como filtro de Estatus.
    const [filtros, setFiltros] = useState(() => {
        const inicial = searchParams.get('status');
        return { ...filtrosVacios(), estatus: inicial && inicial !== 'Todos' ? [inicial] : [] };
    });
    const ponerFiltro = (clave, valor) => setFiltros((f) => ({ ...f, [clave]: valor }));
    const alternarFiltro = (clave, valor) => setFiltros((f) => ({
        ...f, [clave]: f[clave].includes(valor) ? f[clave].filter((v) => v !== valor) : [...f[clave], valor],
    }));

    const submenu = useSubmenu('listaSocios'); // ?vista=tabla | dinamica
    const vista = submenu.activa;
    const [claveFila, setClaveFila] = useState('ciudad');
    const [claveColumna, setClaveColumna] = useState('estatus');

    const [currentPage, setCurrentPage] = useState(1);
    const [porPagina, setPorPagina] = useState(20);
    const [masColumnas, setMasColumnas] = useState(false);

    const [confirmTarget, setConfirmTarget] = useState(null); // { client, action }
    const [confirmLoading, setConfirmLoading] = useState(false);

    // Todos los socios de una vez: el filtrado, el orden y la paginación son en el navegador (el padrón es pequeño).
    const fetchClients = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await apiWithRetry(() => api.get('/admin/clients/list'));
            if (res.data && res.data.ok) setClients(res.data.data);
            else throw new Error(res.data?.error || 'Respuesta inesperada del servidor');
        } catch (err) {
            console.error('Error fetching client list:', err);
            setError(err.message || 'Error al conectar con el servidor');
            setClients([]);
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { fetchClients(); }, [fetchClients]);

    const filas = useMemo(
        () => filasTabla(clients, { hoy: hoyISO() }).map((f) => ({ ...f, nRevisar: f.revisar.length })),
        [clients],
    );
    const visibles = useMemo(() => filtrarTabla(filas, filtros), [filas, filtros]);
    const r = useMemo(() => resumenTabla(visibles), [visibles]);
    const opciones = useMemo(() => Object.fromEntries(DIMENSIONES.map((d) => [d.value, opcionesDe(filas, d.value)])), [filas]);
    const opcionesRevisar = useMemo(() => REVISIONES.map((o) => {
        const n = filas.filter((f) => f.revisar.some((x) => x.tipo === o.value)).length;
        return { ...o, hint: `${n} ${n === 1 ? 'socio' : 'socios'}` };
    }).filter((o) => !o.hint.startsWith('0 ')), [filas]);

    const activos = cuantosFiltros(filtros);

    // Limpiar deja la lista como al entrar: sin filtros, página 1 y sin el `?status=` con que se pudo llegar.
    const clearFilters = () => {
        setFiltros(filtrosVacios());
        setCurrentPage(1);
        if (searchParams.has('status')) {
            const next = new URLSearchParams(searchParams);
            next.delete('status');
            setSearchParams(next, { replace: true });
        }
    };

    useEffect(() => { setCurrentPage(1); }, [filtros, porPagina]);

    const { sortedData, sortConfig, handleSort } = useSortTable(visibles, 'customerId', 'asc');
    const totalPages = porPagina ? Math.max(1, Math.ceil(sortedData.length / porPagina)) : 1;
    const pagina = Math.min(currentPage, totalPages);
    const paginados = useMemo(
        () => (porPagina ? sortedData.slice((pagina - 1) * porPagina, pagina * porPagina) : sortedData),
        [sortedData, pagina, porPagina],
    );
    const desde = sortedData.length ? (porPagina ? (pagina - 1) * porPagina + 1 : 1) : 0;
    const hasta = porPagina ? Math.min(pagina * porPagina, sortedData.length) : sortedData.length;

    const columnas = masColumnas ? [...COLUMNAS.slice(0, 1), ...COLUMNAS_EXTRA.slice(0, 1), ...COLUMNAS.slice(1), ...COLUMNAS_EXTRA.slice(1)] : COLUMNAS;

    const goToDetail = (client) => navigate(`/admin/clients/${client.id}`);
    const goToEdit = (client) => navigate(`/admin/clients/${client.id}?edit=1`);

    // Tocar la tabla dinámica: deja exactamente ese cruce como filtro y muestra los socios.
    const verCruce = (cruce) => {
        setFiltros((f) => ({ ...f, ...Object.fromEntries(Object.entries(cruce).map(([k, v]) => [k, [v]])) }));
        submenu.cambiar('tabla');
    };

    const requestToggle = (client, action) => setConfirmTarget({ client, action });
    const runToggle = async () => {
        if (!confirmTarget) return;
        const { client, action } = confirmTarget;
        setConfirmLoading(true);
        try {
            if (action === 'deactivate') {
                await api.delete(`/admin/clients/${client.id}`); // soft-delete: desactiva
                toast.success(`${client.nombre} desactivado.`);
            } else {
                await api.put(`/admin/clients/${client.id}`, { estatus: 'Activo' });
                toast.success(`${client.nombre} reactivado.`);
            }
            setConfirmTarget(null);
            await fetchClients();
        } catch (err) {
            toast.error(err.response?.data?.error || 'No se pudo actualizar el estado del socio.');
        } finally {
            setConfirmLoading(false);
        }
    };

    const handleExport = () => {
        if (visibles.length === 0) {
            toast.error('No hay socios para exportar con estos filtros.');
            return;
        }
        const { success, error: exportErr } = exportToExcel(sortedData.map(filaExcel), 'Tabla_Clientes', 'Socios', { '% Prestamo': '0.00"%"' });
        if (success) toast.success(`Exportados ${visibles.length} socios a Tabla_Clientes.xlsx`);
        else toast.error(exportErr || 'No se pudo exportar.');
    };

    // ——— Cargando ———
    if (loading && clients.length === 0) {
        return (
            <div className="space-y-6" aria-busy="true">
                <div className="h-8 w-64 animate-pulse rounded bg-gray-200" />
                <Card>
                    <CardContent className="space-y-4 p-6">
                        {[...Array(8)].map((_, i) => (
                            <div key={i} className="flex items-center gap-4">
                                <div className="h-4 w-40 animate-pulse rounded bg-gray-200" />
                                <div className="h-4 w-20 animate-pulse rounded bg-gray-100" />
                                <div className="h-4 flex-1 animate-pulse rounded bg-gray-100" />
                                <div className="h-4 w-20 animate-pulse rounded bg-gray-200" />
                            </div>
                        ))}
                    </CardContent>
                </Card>
            </div>
        );
    }

    // ——— Error ———
    if (error) {
        return (
            <div className="space-y-6">
                <h1 className="text-2xl font-bold text-brand-dark">Socios</h1>
                <Card>
                    <CardContent className="p-12 text-center">
                        <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-red-100">
                            <AlertTriangle className="h-8 w-8 text-red-500" />
                        </div>
                        <h3 className="mb-2 text-lg font-semibold text-gray-900">No se pudo cargar la lista de socios</h3>
                        <p className="mx-auto mb-6 max-w-md text-gray-500">{error}</p>
                        <Button onClick={fetchClients} className="bg-brand-primary hover:bg-brand-dark">
                            <RefreshCw className="mr-2 h-4 w-4" /> Reintentar
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const etiquetaFiltro = (clave) => (clave === 'revisar' ? 'Por revisar' : dimension(clave)?.label || clave);
    const chips = [
        ...(filtros.busqueda.trim() ? [{ clave: 'busqueda', valor: filtros.busqueda.trim(), texto: `«${filtros.busqueda.trim()}»` }] : []),
        ...['revisar', ...DIMENSIONES.map((d) => d.value)].flatMap((clave) => (filtros[clave] || []).map((v) => ({
            clave, valor: v, texto: clave === 'revisar' ? REVISIONES.find((o) => o.value === v)?.label || v : v,
        }))),
    ];
    const quitarChip = (c) => (c.clave === 'busqueda' ? ponerFiltro('busqueda', '') : alternarFiltro(c.clave, c.valor));

    return (
        <div className="space-y-5">
            <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
                <div className="flex items-center gap-3">
                    <div className="hidden h-10 w-10 items-center justify-center rounded-lg bg-brand-primary/10 sm:flex">
                        <Users className="h-5 w-5 text-brand-primary" />
                    </div>
                    <ListHeader totalCount={clients.length} filteredCount={visibles.length} loading={loading} className="mb-0" />
                </div>
            </div>

            <SubmenuPagina sub={submenu} />

            {/* Todos los filtros en una barra, arriba (regla de CLAUDE.md). Sirven a las dos vistas. */}
            <BarraFiltros
                activos={activos}
                onLimpiar={clearFilters}
                className="relative z-40"
                nota={`${visibles.length} de ${clients.length} socios`}
                acciones={(
                    <>
                        <Button variant="secondary" onClick={handleExport} title="Exportar a Excel los socios filtrados" className="h-9 px-3">
                            <Download className="h-4 w-4 sm:mr-2" />
                            <span className="hidden sm:inline">Exportar</span>
                        </Button>
                        <Button variant="ghost" onClick={fetchClients} title="Recargar datos" aria-label="Recargar datos" className="h-9 px-2.5">
                            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                        </Button>
                    </>
                )}
            >
                <CampoBusqueda value={filtros.busqueda} onChange={(v) => ponerFiltro('busqueda', v)} placeholder="Nombre, cédula, ID, correo…" label="Buscar socio" />
                {DIMENSIONES.filter((d) => d.value !== 'datos').map((d) => (
                    <MultiSelect
                        key={d.value}
                        label={d.label}
                        icon={ICONOS_DIM[d.value]}
                        options={opciones[d.value] || []}
                        selected={filtros[d.value]}
                        onChange={(v) => ponerFiltro(d.value, v)}
                        searchable={(opciones[d.value] || []).length > 8}
                    />
                ))}
                <MultiSelect
                    label="Por revisar"
                    icon={ShieldAlert}
                    options={opcionesRevisar}
                    selected={filtros.revisar}
                    onChange={(v) => ponerFiltro('revisar', v)}
                />
            </BarraFiltros>

            {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2" aria-label="Filtros puestos">
                    {chips.map((c) => (
                        <button key={`${c.clave}-${c.valor}`} type="button" onClick={() => quitarChip(c)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-brand-primary/10 px-3 py-1 text-xs font-semibold text-brand-dark ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/20"
                            aria-label={`Quitar filtro ${etiquetaFiltro(c.clave)}: ${c.texto}`}>
                            <span className="text-brand-primary/80">{c.clave === 'busqueda' ? 'Busca' : etiquetaFiltro(c.clave)}:</span> {c.texto}
                            <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                    ))}
                </div>
            )}

            <PanelTema sub={submenu} id={vista} className="space-y-5">
            {/* Tarjetas: cuentan los mismos socios que se ven; las que filtran se marcan al tocarlas. */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
                <KpiCard
                    title="Socios" icon={Users} color="text-brand-primary"
                    value={`${r.socios}`} numero={r.socios} formato={(n) => `${Math.round(n)}`}
                    description={`${r.activos} activos · ${r.desactivados} desactivados${r.otroEstatus ? ` · ${r.otroEstatus} con otro estatus` : ''}`}
                    progress={r.socios ? r.activos / r.socios : 0}
                />
                <KpiCard
                    title="Activos" icon={UserCheck} color="text-emerald-600"
                    value={`${r.activos}`} numero={r.activos} formato={(n) => `${Math.round(n)}`}
                    description="Estatus Activo"
                    onClick={() => alternarFiltro('estatus', 'Activo')} active={filtros.estatus.includes('Activo')}
                />
                <KpiCard
                    title="Fundadores" icon={Award} color="text-amber-600"
                    value={`${r.fundadores}`} numero={r.fundadores} formato={(n) => `${Math.round(n)}`}
                    description="Ingresaron hasta el 31 dic 2024"
                    onClick={() => alternarFiltro('fundador', 'Fundador')} active={filtros.fundador.includes('Fundador')}
                />
                <KpiCard
                    title="Sin tasa asignada" icon={Percent} color="text-rose-600"
                    value={`${r.sinTasa}`} numero={r.sinTasa} formato={(n) => `${Math.round(n)}`}
                    description={r.tasaDistinta ? `${r.tasaDistinta} más con préstamo a otra tasa` : 'Tasa de perfil vacía'}
                    onClick={() => alternarFiltro('tasa', 'Sin tasa asignada')} active={filtros.tasa.includes('Sin tasa asignada')}
                />
                <KpiCard
                    className="col-span-2 lg:col-span-1"
                    title="Datos por revisar" icon={ShieldAlert} color="text-amber-600"
                    value={`${r.porRevisar}`} numero={r.porRevisar} formato={(n) => `${Math.round(n)}`}
                    description="Con las reglas del formulario de alta"
                    onClick={() => alternarFiltro('datos', 'Por revisar')} active={filtros.datos.includes('Por revisar')}
                />
            </div>

            {vista === 'dinamica' ? (
                <VistaDinamica
                    filas={visibles}
                    claveFila={claveFila}
                    claveColumna={claveColumna}
                    setClaveFila={setClaveFila}
                    setClaveColumna={setClaveColumna}
                    onCelda={verCruce}
                />
            ) : visibles.length === 0 ? (
                <Card>
                    <CardContent className="p-12 text-center">
                        <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
                            <Inbox className="h-8 w-8 text-gray-400" />
                        </div>
                        <h3 className="mb-1 text-lg font-semibold text-gray-900">Sin socios para mostrar</h3>
                        <p className="text-sm text-gray-500">
                            {activos > 0 ? 'Ningún socio cumple todos los filtros puestos.' : 'Todavía no hay socios registrados.'}
                        </p>
                        {activos > 0 && (
                            <Button variant="ghost" onClick={clearFilters} className="mt-4 text-brand-primary hover:text-brand-dark">Quitar los filtros</Button>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <section aria-label="Tabla de socios" className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
                        <p className="text-sm text-gray-600">
                            Mostrando <span className="font-bold text-gray-900 tabular-nums">{desde}–{hasta}</span> de <span className="font-bold text-gray-900 tabular-nums">{sortedData.length}</span> socios. Toca una fila para abrir la ficha.
                        </p>
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={() => setMasColumnas((m) => !m)} aria-pressed={masColumnas}
                                className={cn('inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold ring-1 ring-inset transition-colors',
                                    masColumnas ? 'bg-brand-primary/10 text-brand-primary ring-brand-primary/40' : 'text-gray-600 ring-gray-200 hover:text-brand-primary')}>
                                <Columns3 className="h-4 w-4" aria-hidden="true" />{masColumnas ? 'Menos columnas' : 'Correo, referido y baja'}
                            </button>
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                                Por página
                                <select value={porPagina} onChange={(e) => setPorPagina(Number(e.target.value))}
                                    className="h-9 rounded-xl border border-gray-200 bg-white px-2 text-xs font-bold text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40">
                                    {TAMANOS.map((n) => <option key={n} value={n}>{n || 'Todos'}</option>)}
                                </select>
                            </label>
                        </div>
                    </div>

                    <div className="p-2 md:hidden print:hidden">
                        <ListaMovil
                            etiqueta="Socios"
                            filas={paginados}
                            orden={{ opciones: [{ key: 'customerId', label: 'ID' }, ...COLUMNAS, ...COLUMNAS_EXTRA], config: sortConfig, alOrdenar: handleSort }}
                            aTarjeta={(f) => ({
                                alAbrir: () => goToDetail(f),
                                titulo: f.nombre,
                                subtitulo: `C.C. ${f.cedula || '—'} · ID ${f.customerId || '—'}`,
                                valor: <TasaCelda fila={f} />,
                                nota: 'tasa de préstamo',
                                franja: f.nRevisar > 0 ? '#fbbf24' : 'transparent',
                                insignia: <><EstadoBadge fila={f} /><DatosCelda fila={f} onEditar={goToEdit} /></>,
                                mas: [...COLUMNAS, ...COLUMNAS_EXTRA]
                                    .filter((c) => !['nombre', 'estatus', 'tasaPerfil', 'nRevisar'].includes(c.key) && (c.key === 'fundador' || conDato(f[c.key])))
                                    .map((c) => ({ etiqueta: c.label, valor: c.render ? c.render(f) : f[c.key], ancho: c.key === 'email' })),
                                acciones: <>
                                    <AccionMovil icon={Pencil} label={`Editar a ${f.nombre}`} onClick={() => goToEdit(f)} className="text-blue-600" />
                                    {f.estado === 'activo'
                                        ? <AccionMovil icon={PowerOff} label={`Desactivar a ${f.nombre}`} onClick={() => requestToggle(f, 'deactivate')} className="text-red-600" />
                                        : <AccionMovil icon={Power} label={`Reactivar a ${f.nombre}`} onClick={() => requestToggle(f, 'reactivate')} className="text-emerald-700" />}
                                </>,
                            })}
                        />
                    </div>
                    <div className="hidden max-h-[70vh] overflow-auto md:block print:block">
                        <table className="w-full text-sm" id="clients-list-table">
                            <thead>
                                <tr>
                                    {columnas.map((col) => (
                                        <th key={col.key} scope="col"
                                            aria-sort={sortConfig.key === col.key ? (sortConfig.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                                            className="sticky top-0 z-10 bg-brand-primary p-0 text-xs font-bold text-white first:sticky first:left-0 first:z-20"
                                            style={{ minWidth: col.minWidth }}>
                                            <button type="button" onClick={() => handleSort(col.key)}
                                                className={cn('flex w-full items-center gap-1 px-3 py-3 transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold',
                                                    col.align === 'center' ? 'justify-center' : 'justify-start')}>
                                                {col.label}<SortIcon colKey={col.key} sortConfig={sortConfig} />
                                            </button>
                                        </th>
                                    ))}
                                    <th scope="col" className="sticky top-0 z-10 bg-brand-primary px-3 py-3 text-center text-xs font-bold text-white" style={{ minWidth: '70px' }}>
                                        <span className="sr-only">Acciones</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {paginados.map((f, i) => (
                                    <tr
                                        key={f.id ?? f.customerId}
                                        onClick={() => goToDetail(f)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) goToDetail(f); }}
                                        tabIndex={0}
                                        aria-label={`${f.nombre}: abrir ficha`}
                                        className={cn('group cursor-pointer transition-colors hover:bg-emerald-50 focus-visible:bg-emerald-50 focus-visible:outline-none',
                                            i % 2 ? 'bg-gray-50' : 'bg-white')}
                                    >
                                        {columnas.map((col) => (
                                            <td key={col.key}
                                                className={cn('px-3 py-2.5 align-middle',
                                                    col.align === 'center' ? 'text-center' : 'text-left',
                                                    col.key === 'nombre' && cn('sticky left-0 z-[1] border-l-4 border-transparent group-hover:border-brand-primary group-hover:bg-emerald-50 group-focus-visible:border-brand-primary', i % 2 ? 'bg-gray-50' : 'bg-white'))}
                                                style={{ minWidth: col.minWidth }}>
                                                {col.key === 'nRevisar' ? <DatosCelda fila={f} onEditar={goToEdit} />
                                                    : col.render ? col.render(f)
                                                        : (f[col.key] ? <span className="text-gray-700">{f[col.key]}</span> : <span className="text-xs text-gray-300">—</span>)}
                                            </td>
                                        ))}
                                        <td className="px-3 text-center">
                                            <RowActions client={f} onView={goToDetail} onEdit={goToEdit} onToggleStatus={requestToggle} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {totalPages > 1 && (
                        <nav aria-label="Páginas" className="flex flex-wrap items-center justify-center gap-1.5 border-t border-gray-100 px-4 py-3">
                            <button type="button" onClick={() => setCurrentPage(Math.max(1, pagina - 1))} disabled={pagina === 1}
                                className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-primary ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/10 disabled:text-gray-300 disabled:ring-gray-200">
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Anterior
                            </button>
                            {paginasVisibles(pagina, totalPages).map((p, i) => (p === '…' ? (
                                <span key={`e${i}`} className="px-1 text-gray-400">…</span>
                            ) : (
                                <button key={p} type="button" onClick={() => setCurrentPage(p)} aria-current={p === pagina ? 'page' : undefined}
                                    className={cn('h-9 min-w-[2.25rem] rounded-xl px-2 text-sm font-bold tabular-nums transition-colors',
                                        p === pagina ? 'bg-brand-primary text-white shadow-sm' : 'text-gray-700 hover:bg-brand-primary/10')}>
                                    {p}
                                </button>
                            )))}
                            <button type="button" onClick={() => setCurrentPage(Math.min(totalPages, pagina + 1))} disabled={pagina === totalPages}
                                className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-brand-primary ring-1 ring-inset ring-brand-primary/25 hover:bg-brand-primary/10 disabled:text-gray-300 disabled:ring-gray-200">
                                Siguiente <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </nav>
                    )}
                </section>
            )}
            </PanelTema>

            <ConfirmDialog
                open={!!confirmTarget}
                title={confirmTarget?.action === 'deactivate' ? 'Desactivar socio' : 'Reactivar socio'}
                message={
                    confirmTarget?.action === 'deactivate'
                        ? `Se marcará a ${confirmTarget?.client?.nombre || 'este socio'} como Desactivado. Su historial se conserva y podrás reactivarlo después.`
                        : `Se reactivará a ${confirmTarget?.client?.nombre || 'este socio'} (estatus Activo).`
                }
                confirmLabel={confirmTarget?.action === 'deactivate' ? 'Desactivar' : 'Reactivar'}
                variant={confirmTarget?.action === 'deactivate' ? 'danger' : 'primary'}
                loading={confirmLoading}
                onConfirm={runToggle}
                onClose={() => !confirmLoading && setConfirmTarget(null)}
            />
        </div>
    );
};

export default ClientListPage;
