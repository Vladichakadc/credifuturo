// La tabla de «Gestión de Ahorros». Desde el 2 ene 2027 es la única (antes había otra, casi igual, en «Lista de
// Ahorros»): en el computador, tabla con las columnas esenciales o todas; en el teléfono, una tarjeta por registro.
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns3, Download, Pencil, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import ListaMovil, { AccionMovil, conDato } from '../ui/ListaMovil';
import { formatDate } from '../../utils/excelUtils';
import { comoPorcentaje } from '../../utils/porcentaje';
import { useSortTable, SortIcon } from '../../utils/useSortTable';
import { netoDeAhorro, tieneRecargo } from '../../utils/gestionAhorros';
import { pesos } from '../../utils/pesos';

// Configuración de columnas — 1-orders_table_ahorro_mensual
// NOTA DE ARQUITECTURA:
//   - 'id'            → ID autoincremental interno de DB (técnico, NO usar como identificador de negocio)
//   - 'externalId'    → AM## — consecutivo funcional del ahorro (identificador del registro)
//   - 'clientCustomerId' → Customer_id del negocio (PK oficial de clientes)
const TABLE_COLUMNS = [
    { key: 'externalId', label: 'ID', align: 'center', minWidth: '100px', highlight: true },
    { key: 'clientCustomerId', label: 'ID socio', align: 'center', minWidth: '110px', highlight: true },
    { key: 'clientName', label: 'Nombre', align: 'left', minWidth: '140px' },
    { key: 'clientSurname', label: 'Apellido', align: 'left', minWidth: '140px' },
    { key: 'status', label: 'Estado', align: 'center', minWidth: '130px', isTypeBadge: true },
    { key: 'cuotaNum', texto: 'cuota', label: 'Cuota', align: 'center', minWidth: '130px' },
    { key: 'date', label: 'Fecha de pago', align: 'center', minWidth: '130px', isDate: true },
    { key: 'year', label: 'Año pago (registro)', align: 'center', minWidth: '80px', isNumber: true },
    { key: 'month', label: 'Mes pago (registro)', align: 'center', minWidth: '110px' },
    { key: 'penalizacion', label: 'Con recargo', align: 'center', minWidth: '120px', isPenBadge: true },
    { key: 'diasPenalizacion', label: 'Días de retraso', align: 'center', minWidth: '110px', isNumber: true },
    { key: 'amount', label: 'Valor pagado', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'valorAPenalizar', label: 'Recargo', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'valorAhorrado', label: 'Ahorrado (neto)', align: 'right', minWidth: '130px', isCurrency: true },
    { key: 'mesAbonado', label: 'Mes de la cuota', align: 'center', minWidth: '110px' },
    { key: 'anioAbonado', label: 'Año de la cuota', align: 'center', minWidth: '110px' },
    { key: 'itemQuantity', label: 'Cantidad', align: 'center', minWidth: '100px', isNumber: true },
    { key: 'banco', label: 'Banco', align: 'left', minWidth: '140px' },
    { key: 'numeroTransaccion', label: '# Transacción', align: 'left', minWidth: '140px' },
    { key: 'origen', label: 'Cuenta de origen', align: 'left', minWidth: '190px' },
    { key: 'type', label: 'Tipo', align: 'center', minWidth: '130px' },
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

const ESENCIALES = new Set(['externalId', 'clientName', 'clientSurname', 'status', 'cuotaNum', 'date', 'amount', 'valorAPenalizar', 'valorAhorrado', 'soporte']);
const EN_TARJETA = new Set(['externalId', 'clientName', 'clientSurname', 'status', 'cuotaNum', 'date', 'valorAhorrado', 'soporte']);
const TAMANOS = [25, 50, 100, 0]; // 0 = todos
const CLAVE_COLUMNAS = 'credifuturo:ahorros-columnas';
const leer = () => { try { return localStorage.getItem(CLAVE_COLUMNAS) === 'completa' ? 'completa' : 'esencial'; } catch { return 'esencial'; } };

const BotonSoporte = ({ fila, onDescargar }) => (fila.soporte ? (
    <button type="button" onClick={() => onDescargar(fila)} title={`Descargar ${fila.soporte.name}`} aria-label={`Descargar ${fila.soporte.name}`}
        className="inline-flex items-center justify-center rounded-md p-1.5 text-brand-primary transition-colors hover:bg-brand-primary/10">
        <Download className="h-5 w-5" />
    </button>
) : <span className="text-gray-300">—</span>);

/** `filas` llegan filtradas y con los datos del socio ya puestos; `filtroClave` cambia con los filtros y vuelve a la página 1. */
export default function TablaAhorros({ filas, total, filtroClave, onEditar, onEliminar, onDescargar }) {
    const { sortedData, sortConfig, handleSort } = useSortTable(filas);
    const [vista, setVista] = useState(leer);
    const [tamano, setTamano] = useState(25);
    const [pagina, setPagina] = useState(1);
    useEffect(() => { setPagina(1); }, [filtroClave, tamano, sortConfig]);
    useEffect(() => { try { localStorage.setItem(CLAVE_COLUMNAS, vista); } catch { /* sin almacenamiento */ } }, [vista]);

    const paginas = tamano ? Math.max(1, Math.ceil(sortedData.length / tamano)) : 1;
    const actual = Math.min(pagina, paginas);
    const visibles = tamano ? sortedData.slice((actual - 1) * tamano, actual * tamano) : sortedData;
    const columnas = vista === 'completa' ? TABLE_COLUMNS : TABLE_COLUMNS.filter((c) => ESENCIALES.has(c.key));
    const nombre = (s) => `${s.clientName} ${s.clientSurname}`.trim() || 'Sin socio';

    return (
        <div className="space-y-3">
            <div className="hidden items-center justify-end gap-2 md:flex print:hidden" role="group" aria-label="Columnas de la tabla">
                <Columns3 className="h-4 w-4 text-gray-400" aria-hidden="true" />
                <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs font-semibold">
                    {[['esencial', 'Esenciales'], ['completa', `Todas (${TABLE_COLUMNS.length})`]].map(([k, t]) => (
                        <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
                            className={`rounded-md px-3 py-1 transition-colors ${vista === k ? 'bg-brand-primary text-white shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>{t}</button>
                    ))}
                </div>
            </div>

            <ListaMovil
                etiqueta="Ahorros"
                filas={visibles}
                orden={{ opciones: TABLE_COLUMNS.filter((c) => !c.isSoporte), config: sortConfig, alOrdenar: handleSort }}
                aTarjeta={(s) => {
                    const neto = netoDeAhorro(s);
                    return {
                        titulo: nombre(s),
                        subtitulo: `Cuota de ${s.cuota} · ${s.externalId || '—'}`,
                        valor: <span className={neto < 0 ? 'text-red-600' : undefined}>{pesos(neto)}</span>,
                        nota: `pagado ${formatDate(s.date)}`,
                        franja: neto < 0 ? '#fb7185' : tieneRecargo(s) ? '#fbbf24' : 'transparent',
                        insignia: <>
                            <TypeBadge value={s.status} />
                            {parseFloat(s.valorAPenalizar) > 0 && (
                                <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Recargo {pesos(parseFloat(s.valorAPenalizar))}</span>
                            )}
                        </>,
                        mas: TABLE_COLUMNS.filter((c) => !EN_TARJETA.has(c.key) && conDato(s[c.key]))
                            .map((c) => ({ etiqueta: c.label, valor: <CellValue column={c} value={s[c.key]} />, ancho: c.key === 'observaciones' })),
                        acciones: <>
                            {s.soporte && <AccionMovil icon={Download} label={`Descargar ${s.soporte.name}`} onClick={() => onDescargar(s)} />}
                            <AccionMovil icon={Pencil} label={`Editar ${s.externalId || 'registro'}`} onClick={() => onEditar(s)} className="text-blue-600" />
                            <AccionMovil icon={Trash2} label={`Eliminar ${s.externalId || 'registro'}`} onClick={() => onEliminar(s)} className="text-red-600" />
                        </>,
                    };
                }}
            />

            <div className="table-container hidden max-h-[70vh] overflow-y-auto md:block print:block">
                <table className="premium-table" id="savings-list-table">
                    <thead>
                        <tr>
                            {columnas.map((col) => (
                                <th key={col.key} className="sticky top-0 z-10 bg-brand-primary" style={{ textAlign: col.align, minWidth: col.minWidth }}
                                    aria-sort={col.isSoporte ? undefined : sortConfig.key === col.key ? (sortConfig.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                                    {col.isSoporte ? col.label : (
                                        <button type="button" onClick={() => handleSort(col.key)} className="inline-flex items-center gap-1 rounded uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/70">
                                            {col.label}<SortIcon colKey={col.key} sortConfig={sortConfig} />
                                        </button>
                                    )}
                                </th>
                            ))}
                            <th className="sticky top-0 z-10 bg-brand-primary" style={{ textAlign: 'center', minWidth: '90px' }}>Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibles.map((s, i) => (
                            <tr key={s.id} className={`${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/70'} hover:bg-emerald-50`}>
                                {columnas.map((col) => (
                                    <td key={col.key} style={{ textAlign: col.align, minWidth: col.minWidth }}>
                                        {col.isSoporte ? <BotonSoporte fila={s} onDescargar={onDescargar} /> : <CellValue column={col} value={s[col.texto || col.key]} />}
                                    </td>
                                ))}
                                <td style={{ textAlign: 'center' }}>
                                    <div className="flex items-center justify-center gap-1">
                                        <button type="button" onClick={() => onEditar(s)} title="Editar" aria-label={`Editar ${s.externalId || 'registro'}`} className="rounded-lg p-1.5 hover:bg-blue-50"><Pencil className="h-4 w-4 text-blue-500" /></button>
                                        <button type="button" onClick={() => onEliminar(s)} title="Eliminar" aria-label={`Eliminar ${s.externalId || 'registro'}`} className="rounded-lg p-1.5 hover:bg-red-50"><Trash2 className="h-4 w-4 text-red-500" /></button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500 print:hidden">
                <p><span className="font-semibold text-gray-900">{filas.length}</span> de {total} registros</p>
                <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5">Mostrar
                        <select value={tamano} onChange={(e) => setTamano(Number(e.target.value))} className="h-10 rounded-lg border border-gray-200 bg-white px-2 text-base font-semibold text-gray-700 sm:text-sm">
                            {TAMANOS.map((n) => <option key={n} value={n}>{n || 'Todos'}</option>)}
                        </select>
                    </label>
                    {paginas > 1 && <>
                        <Button variant="outline" size="sm" className="h-10 w-10 p-0" aria-label="Página anterior" onClick={() => setPagina(actual - 1)} disabled={actual === 1}><ChevronLeft className="h-4 w-4" /></Button>
                        <span className="tabular-nums">{actual} / {paginas}</span>
                        <Button variant="outline" size="sm" className="h-10 w-10 p-0" aria-label="Página siguiente" onClick={() => setPagina(actual + 1)} disabled={actual === paginas}><ChevronRight className="h-4 w-4" /></Button>
                    </>}
                </div>
            </div>
        </div>
    );
}
