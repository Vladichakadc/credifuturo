import ListaMovil, { conDato } from '../../components/ui/ListaMovil';
import { fechaCorta } from '../../utils/fechas';
import SubmenuPagina, { useSubmenu, Tema as PanelTema } from '../../components/layout/SubmenuPagina';
import MultiSelect from '../../components/ui/MultiSelect';
import React, { useState, useEffect, useMemo } from 'react';
import api from '../../config/api';
import { useUi } from '../../context/UiContext';
import { History, Loader2, ShieldAlert, LogIn, LogOut, KeyRound, RefreshCw, Clock, Ban, Globe, Filter } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import BarraFiltros, { contarFiltros, CampoBusqueda } from '../../components/ui/BarraFiltros';

const EVENT_META = {
    LOGIN_SUCCESS: { label: 'Inicio de sesión exitoso', variant: 'success', icon: LogIn },
    LOGIN_FAIL_USER_NOT_FOUND: { label: 'Intento fallido (usuario no existe)', variant: 'error', icon: LogOut },
    LOGIN_FAIL_BAD_PASSWORD: { label: 'Intento fallido (contraseña incorrecta)', variant: 'error', icon: LogOut },
    LOGIN_FAIL_DEACTIVATED: { label: 'Intento de socio inactivo', variant: 'warning', icon: LogOut },
    ALERT_BRUTE_FORCE_SUSPECTED: { label: 'Alerta: posible fuerza bruta', variant: 'error', icon: ShieldAlert },
    ALERT_RATE_LIMIT_LOGIN: { label: 'Bloqueo por límite de intentos (login)', variant: 'error', icon: Ban },
    ALERT_RATE_LIMIT_RESET: { label: 'Bloqueo por límite de solicitudes (recuperación)', variant: 'warning', icon: Ban },
    PASSWORD_CHANGED: { label: 'Cambio de contraseña', variant: 'info', icon: KeyRound },
    PASSWORD_CHANGE_FAIL_BAD_CURRENT: { label: 'Cambio de contraseña fallido', variant: 'warning', icon: KeyRound },
    PASSWORD_RESET_REQUESTED: { label: 'Solicitud de recuperación', variant: 'info', icon: KeyRound },
    PASSWORD_RESET_BY_ADMIN: { label: 'Restablecida por administrador', variant: 'secondary', icon: KeyRound },
    PASSWORD_RESET_CODE_SENT: { label: 'Código de recuperación enviado', variant: 'info', icon: KeyRound },
    PASSWORD_RESET_CODE_FAIL: { label: 'Código de recuperación inválido', variant: 'warning', icon: KeyRound },
    PASSWORD_RESET_CODE_THROTTLED: { label: 'Demasiados códigos pedidos', variant: 'warning', icon: Ban },
    PASSWORD_RESET_TO_ADMIN: { label: 'Recuperación pasada al administrador', variant: 'secondary', icon: KeyRound },
    PASSWORD_RESET_SELF: { label: 'Clave recuperada por el socio', variant: 'success', icon: KeyRound },
    ALERT_RATE_LIMIT_RESET_VERIFY: { label: 'Bloqueo por límite de intentos (código)', variant: 'error', icon: Ban },
};

const SEVERITY_META = {
    alta: { label: 'Alta', variant: 'error' },
    media: { label: 'Media', variant: 'warning' },
    baja: { label: 'Baja', variant: 'secondary' },
};

const FILTERS = [
    { value: 'LOGIN_SUCCESS', label: 'Ingresos exitosos' },
    { value: 'LOGIN_FAIL', label: 'Intentos fallidos' },
    { value: 'ALERT_BRUTE_FORCE_SUSPECTED', label: 'Alertas' },
    { value: 'PASSWORD', label: 'Contraseñas' },
];

const ATTACK_FILTERS = [
    { value: 'LOGIN_FAIL', label: 'Fallos de login' },
    { value: 'ALERT_BRUTE_FORCE_SUSPECTED', label: 'Fuerza bruta' },
    { value: 'ALERT_RATE_LIMIT', label: 'Bloqueos rate-limit' },
    { value: 'PASSWORD_CHANGE_FAIL_BAD_CURRENT', label: 'Contraseña' },
];

// Selección múltiple: pasa si coincide con cualquiera de los tipos marcados. Estos tres agrupan varios eventos.
const FAMILIAS = ['LOGIN_FAIL', 'PASSWORD', 'ALERT_RATE_LIMIT'];
const esDeTipo = (evento, tipos) => !tipos.length
    || tipos.some((t) => (FAMILIAS.includes(t) ? evento.startsWith(t) : evento === t));

const formatFecha = (ts) => fechaCorta(ts ? new Date(ts) : null);

const formatHora = (ts) => {
    if (!ts) return '—';
    return new Date(ts).toLocaleTimeString('es-CO', {
        timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
};

const formatDuracion = (mins) => {
    if (mins === null || mins === undefined) return null;
    if (mins < 1) return '< 1 min';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min`;
    return `${h}h ${m}min`;
};

const detalleTexto = (entry) => {
    const { event, extra } = entry;
    if (event === 'ALERT_BRUTE_FORCE_SUSPECTED') {
        const objetivo = extra?.target === 'ip' ? 'IP' : 'cédula';
        return `${extra?.failuresInWindow || '?'} fallos en ${extra?.windowMinutes || '?'} min (objetivo: ${objetivo})`;
    }
    if (event === 'LOGIN_SUCCESS' && entry.mustChangePassword) {
        return 'Debe cambiar contraseña';
    }
    if (event === 'PASSWORD_RESET_REQUESTED') {
        return extra?.matched === false ? 'No se encontró cuenta asociada' : 'Solicitud registrada';
    }
    if (event === 'ALERT_RATE_LIMIT_LOGIN') {
        return 'Se superó el límite de 10 intentos de inicio de sesión en 15 minutos';
    }
    if (event === 'PASSWORD_RESET_TO_ADMIN') {
        return extra?.motivo === 'correo_fallo' ? 'No se pudo enviar el código por correo' : 'El socio no tiene correo real registrado';
    }
    if (event === 'PASSWORD_RESET_CODE_FAIL') {
        const motivos = { incorrecto: 'Código incorrecto', vencido: 'Código vencido', agotado: 'Sin intentos', usado: 'Código ya usado', sin_codigo: 'No había código vigente', sin_socio: 'No se encontró cuenta asociada', desactivado: 'Socio desactivado' };
        return motivos[extra?.motivo] || '—';
    }
    if (event === 'ALERT_RATE_LIMIT_RESET') {
        return 'Se superó el límite de 5 solicitudes de recuperación en 1 hora';
    }
    return '—';
};

const AccessLogsPage = () => {
    const { toast } = useUi();
    const submenu = useSubmenu('accesos');

    const [logs, setLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState([]);

    const [attackLogs, setAttackLogs] = useState([]);
    const [attackLoading, setAttackLoading] = useState(true);
    const [attackSearch, setAttackSearch] = useState('');
    const [attackFilter, setAttackFilter] = useState([]);

    const fetchLogs = async () => {
        setLoading(true);
        try {
            const res = await api.get('/admin/logs/access');
            setLogs(res.data.data || []);
        } catch (err) {
            toast.error('Error al cargar los registros de acceso.');
        } finally {
            setLoading(false);
        }
    };

    const fetchAttackLogs = async () => {
        setAttackLoading(true);
        try {
            const res = await api.get('/admin/logs/security-events');
            setAttackLogs(res.data.data || []);
        } catch (err) {
            toast.error('Error al cargar los eventos de seguridad.');
        } finally {
            setAttackLoading(false);
        }
    };

    const refreshActive = () => {
        fetchLogs();
        fetchAttackLogs();
    };

    useEffect(() => { fetchLogs(); fetchAttackLogs(); }, []);

    const filtered = useMemo(() => {
        return logs.filter((l) => {
            if (!esDeTipo(l.event, filter)) return false;
            if (search.trim()) {
                const q = search.trim().toLowerCase();
                const haystack = `${l.nombre || ''} ${l.cedula || ''} ${l.customerId || ''} ${l.ip || ''}`.toLowerCase();
                if (!haystack.includes(q)) return false;
            }
            return true;
        });
    }, [logs, search, filter]);

    // Las tarjetas cuentan lo mismo que la tabla: siguen la búsqueda y el tipo de evento (pedido del gerente,
    // 12 dic 2026). Sin filtros dan los totales de siempre.
    const kpis = useMemo(() => {
        const total = filtered.length;
        const exitosos = filtered.filter(l => l.event === 'LOGIN_SUCCESS').length;
        const fallidos = filtered.filter(l => l.event.startsWith('LOGIN_FAIL')).length;
        const alertas = filtered.filter(l => l.event === 'ALERT_BRUTE_FORCE_SUSPECTED').length;
        const conectados = filtered.filter(l => l.online).length;
        return { total, exitosos, fallidos, alertas, conectados };
    }, [filtered]);

    const filtrosAcceso = contarFiltros(search, filter);
    const limpiarAcceso = () => { setSearch(''); setFilter([]); };
    const filtrosAtaque = contarFiltros(attackSearch, attackFilter);
    const limpiarAtaque = () => { setAttackSearch(''); setAttackFilter([]); };

    const attackFiltered = useMemo(() => {
        return attackLogs.filter((l) => {
            if (!esDeTipo(l.event, attackFilter)) return false;
            if (attackSearch.trim()) {
                const q = attackSearch.trim().toLowerCase();
                const haystack = `${l.nombre || ''} ${l.cedula || ''} ${l.customerId || ''} ${l.ip || ''}`.toLowerCase();
                if (!haystack.includes(q)) return false;
            }
            return true;
        });
    }, [attackLogs, attackSearch, attackFilter]);

    // Las tarjetas siguen los filtros de la pestaña; la insignia de la pestaña sigue contando todo lo
    // registrado (avisa de que hay eventos aunque los filtros los oculten).
    const attackKpis = useMemo(() => {
        const total = attackFiltered.length;
        const bruteForce = attackFiltered.filter(l => l.event === 'ALERT_BRUTE_FORCE_SUSPECTED').length;
        const rateLimit = attackFiltered.filter(l => l.event.startsWith('ALERT_RATE_LIMIT')).length;
        const ipsUnicas = new Set(attackFiltered.map(l => l.ip).filter(Boolean)).size;
        return { total, bruteForce, rateLimit, ipsUnicas };
    }, [attackFiltered]);
    const attackTotal = attackLogs.length;

    const botonActualizar = (
        <Button variant="secondary" size="sm" onClick={refreshActive} disabled={loading || attackLoading} className="h-9">
            <RefreshCw className={`h-4 w-4 mr-1 ${(loading || attackLoading) ? 'animate-spin' : ''}`} />
            Actualizar
        </Button>
    );

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                    <p className="text-gray-500 text-sm mt-1">
                        Auditoría de ingresos al portal y eventos de seguridad (intentos de vulnerar el sistema).
                        No incluye contraseñas: el logger ya las redacta antes de escribir al archivo.
                    </p>
                </div>
            </div>

            <SubmenuPagina sub={submenu} insignias={{ ataques: attackTotal }} />

            <PanelTema sub={submenu} id="acceso">
                    {/* Filtros arriba de las tarjetas: mandan sobre las tarjetas y la tabla. */}
                    <BarraFiltros
                        activos={filtrosAcceso}
                        onLimpiar={limpiarAcceso}
                        acciones={botonActualizar}
                        nota={loading ? null : `${filtered.length} de ${logs.length} registros`}
                    >
                        <CampoBusqueda
                            value={search}
                            onChange={setSearch}
                            placeholder="Nombre, cédula, código o IP..."
                            label="Buscar en los accesos"
                        />
                        <MultiSelect label="Evento" icon={Filter} selected={filter} onChange={setFilter} options={FILTERS} />
                    </BarraFiltros>

                    {/* KPIs */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Eventos totales</p>
                            <p className="text-2xl font-bold text-gray-800 mt-1">{kpis.total}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Ingresos exitosos</p>
                            <p className="text-2xl font-bold text-emerald-600 mt-1">{kpis.exitosos}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Intentos fallidos</p>
                            <p className="text-2xl font-bold text-red-600 mt-1">{kpis.fallidos}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Alertas de seguridad</p>
                            <p className="text-2xl font-bold text-orange-600 mt-1">{kpis.alertas}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Conectados ahora</p>
                            <p className="text-2xl font-bold text-blue-600 mt-1">{kpis.conectados}</p>
                        </div>
                    </div>

                    {/* Tabla */}
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
                            <p className="text-sm font-semibold text-gray-700">
                                {loading ? 'Cargando...' : `${filtered.length} registro(s)`}
                            </p>
                        </div>
                        {loading ? (
                            <div className="py-12 flex items-center justify-center gap-2 text-gray-400">
                                <Loader2 className="h-5 w-5 animate-spin" /> Cargando...
                            </div>
                        ) : filtered.length === 0 ? (
                            <div className="py-12 text-center text-gray-400 text-sm">
                                No hay registros que coincidan con el filtro.
                            </div>
                        ) : (
                            <>
                            <div className="p-2 md:hidden print:hidden">
                                <ListaMovil
                                    etiqueta="Registros"
                                    filas={filtered}
                                    aTarjeta={(l) => {
                                        const meta = EVENT_META[l.event] || { label: l.event, variant: 'secondary', icon: History };
                                        const Icon = meta.icon;
                                        return {
                                            titulo: l.nombre || l.cedula || 'Sin identificar',
                                            subtitulo: l.cedula ? `C.C. ${l.cedula}` : null,
                                            valor: <span className="text-sm">{formatFecha(l.ts)}</span>,
                                            nota: formatHora(l.ts),
                                            insignia: <>
                                                <Badge variant={meta.variant} className="flex w-fit items-center gap-1"><Icon className="h-3 w-3" />{meta.label}</Badge>
                                                {l.event === 'LOGIN_SUCCESS' && l.sessionDurationMin !== null && (
                                                    <Badge variant={l.online ? 'success' : 'secondary'} className="flex w-fit items-center gap-1"><Clock className="h-3 w-3" />{l.online ? 'En línea · ' : ''}{formatDuracion(l.sessionDurationMin)}</Badge>
                                                )}
                                            </>,
                                            mas: [['IP', l.ip], ['ID socio', l.customerId], ['Detalle', detalleTexto(l)]]
                                                .filter(([, v]) => conDato(v) && v !== '—').map(([etiqueta, valor]) => ({ etiqueta, valor, ancho: etiqueta === 'Detalle' })),
                                        };
                                    }}
                                />
                            </div>
                            <div className="hidden overflow-x-auto md:block print:block">
                                <table className="w-full text-xs">
                                    <thead className="bg-gray-100 text-gray-500 uppercase text-[10px] font-bold">
                                        <tr>
                                            <th className="px-3 py-2 text-left">Fecha</th>
                                            <th className="px-3 py-2 text-left">Hora</th>
                                            <th className="px-3 py-2 text-left">Evento</th>
                                            <th className="px-3 py-2 text-left">Socio</th>
                                            <th className="px-3 py-2 text-left">Código</th>
                                            <th className="px-3 py-2 text-left">Cédula</th>
                                            <th className="px-3 py-2 text-left">IP</th>
                                            <th className="px-3 py-2 text-left">Tiempo conectado</th>
                                            <th className="px-3 py-2 text-left">Detalle</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.map((l, i) => {
                                            const meta = EVENT_META[l.event] || { label: l.event, variant: 'secondary', icon: History };
                                            const Icon = meta.icon;
                                            return (
                                                <tr key={i} className={`border-t border-gray-100 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}>
                                                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{formatFecha(l.ts)}</td>
                                                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap font-mono">{formatHora(l.ts)}</td>
                                                    <td className="px-3 py-2.5">
                                                        <Badge variant={meta.variant} className="flex items-center gap-1 w-fit">
                                                            <Icon className="h-3 w-3" />
                                                            {meta.label}
                                                        </Badge>
                                                    </td>
                                                    <td className="px-3 py-2.5 font-semibold text-gray-700">{l.nombre || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500">{l.customerId || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500">{l.cedula || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500 font-mono">{l.ip || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500">
                                                        {l.event !== 'LOGIN_SUCCESS' || l.sessionDurationMin === null ? (
                                                            '—'
                                                        ) : l.online ? (
                                                            <Badge variant="success" className="flex items-center gap-1 w-fit">
                                                                <Clock className="h-3 w-3" />
                                                                En línea · {formatDuracion(l.sessionDurationMin)}
                                                            </Badge>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Clock className="h-3 w-3 text-gray-400" />
                                                                {formatDuracion(l.sessionDurationMin)}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-gray-500">{detalleTexto(l)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            </>
                        )}
                    </div>
            </PanelTema>

            <PanelTema sub={submenu} id="ataques">
                    <BarraFiltros
                        activos={filtrosAtaque}
                        onLimpiar={limpiarAtaque}
                        acciones={botonActualizar}
                        nota={attackLoading ? null : `${attackFiltered.length} de ${attackLogs.length} eventos`}
                    >
                        <CampoBusqueda
                            value={attackSearch}
                            onChange={setAttackSearch}
                            placeholder="Nombre, cédula, código o IP..."
                            label="Buscar en los eventos de seguridad"
                        />
                        <MultiSelect label="Evento" icon={Filter} selected={attackFilter} onChange={setAttackFilter} options={ATTACK_FILTERS} />
                    </BarraFiltros>

                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-2 text-sm text-amber-800">
                        <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
                        <p>
                            Eventos que indican un posible intento de vulnerar el sistema: logins fallidos, cambios de
                            contraseña rechazados, alertas de fuerza bruta y bloqueos por límite de intentos (rate-limit).
                        </p>
                    </div>

                    {/* KPIs */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Eventos de ataque</p>
                            <p className="text-2xl font-bold text-gray-800 mt-1">{attackKpis.total}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Alertas de fuerza bruta</p>
                            <p className="text-2xl font-bold text-red-600 mt-1">{attackKpis.bruteForce}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">Bloqueos por rate-limit</p>
                            <p className="text-2xl font-bold text-orange-600 mt-1">{attackKpis.rateLimit}</p>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                            <p className="text-xs text-gray-500 uppercase font-bold">IPs involucradas</p>
                            <p className="text-2xl font-bold text-blue-600 mt-1">{attackKpis.ipsUnicas}</p>
                        </div>
                    </div>

                    {/* Tabla */}
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                        <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
                            <p className="text-sm font-semibold text-gray-700">
                                {attackLoading ? 'Cargando...' : `${attackFiltered.length} evento(s)`}
                            </p>
                        </div>
                        {attackLoading ? (
                            <div className="py-12 flex items-center justify-center gap-2 text-gray-400">
                                <Loader2 className="h-5 w-5 animate-spin" /> Cargando...
                            </div>
                        ) : attackFiltered.length === 0 ? (
                            <div className="py-12 text-center text-gray-400 text-sm">
                                No hay eventos de seguridad que coincidan con el filtro.
                            </div>
                        ) : (
                            <>
                            <div className="p-2 md:hidden print:hidden">
                                <ListaMovil
                                    etiqueta="Registros"
                                    filas={attackFiltered}
                                    aTarjeta={(l) => {
                                        const meta = EVENT_META[l.event] || { label: l.event, variant: 'secondary', icon: History };
                                        const Icon = meta.icon;
                                        return {
                                            titulo: l.nombre || l.cedula || 'Sin identificar',
                                            subtitulo: l.cedula ? `C.C. ${l.cedula}` : null,
                                            valor: <span className="text-sm">{formatFecha(l.ts)}</span>,
                                            nota: formatHora(l.ts),
                                            insignia: <>
                                                <Badge variant={meta.variant} className="flex w-fit items-center gap-1"><Icon className="h-3 w-3" />{meta.label}</Badge>
                                                <Badge variant={(SEVERITY_META[l.severity] || SEVERITY_META.media).variant} className="w-fit">{(SEVERITY_META[l.severity] || SEVERITY_META.media).label}</Badge>
                                            </>,
                                            mas: [['IP', l.ip], ['Detalle', detalleTexto(l)]]
                                                .filter(([, v]) => conDato(v) && v !== '—').map(([etiqueta, valor]) => ({ etiqueta, valor, ancho: etiqueta === 'Detalle' })),
                                        };
                                    }}
                                />
                            </div>
                            <div className="hidden overflow-x-auto md:block print:block">
                                <table className="w-full text-xs">
                                    <thead className="bg-gray-100 text-gray-500 uppercase text-[10px] font-bold">
                                        <tr>
                                            <th className="px-3 py-2 text-left">Fecha</th>
                                            <th className="px-3 py-2 text-left">Hora</th>
                                            <th className="px-3 py-2 text-left">Evento</th>
                                            <th className="px-3 py-2 text-left">Severidad</th>
                                            <th className="px-3 py-2 text-left">Socio</th>
                                            <th className="px-3 py-2 text-left">Cédula</th>
                                            <th className="px-3 py-2 text-left">
                                                <span className="inline-flex items-center gap-1"><Globe className="h-3 w-3" /> IP</span>
                                            </th>
                                            <th className="px-3 py-2 text-left">Detalle</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {attackFiltered.map((l, i) => {
                                            const meta = EVENT_META[l.event] || { label: l.event, variant: 'secondary', icon: ShieldAlert };
                                            const Icon = meta.icon;
                                            const sev = SEVERITY_META[l.severity] || SEVERITY_META.media;
                                            return (
                                                <tr key={i} className={`border-t border-gray-100 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}>
                                                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{formatFecha(l.ts)}</td>
                                                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap font-mono">{formatHora(l.ts)}</td>
                                                    <td className="px-3 py-2.5">
                                                        <Badge variant={meta.variant} className="flex items-center gap-1 w-fit">
                                                            <Icon className="h-3 w-3" />
                                                            {meta.label}
                                                        </Badge>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <Badge variant={sev.variant} className="w-fit">{sev.label}</Badge>
                                                    </td>
                                                    <td className="px-3 py-2.5 font-semibold text-gray-700">{l.nombre || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500">{l.cedula || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500 font-mono">{l.ip || '—'}</td>
                                                    <td className="px-3 py-2.5 text-gray-500">{detalleTexto(l)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            </>
                        )}
                    </div>
            </PanelTema>
        </div>
    );
};

export default AccessLogsPage;
