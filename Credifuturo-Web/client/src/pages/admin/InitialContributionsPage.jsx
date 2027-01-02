import React, { useState, useEffect, useMemo } from 'react';
import api from '../../config/api';
import { notifyUpdate } from '../../utils/sync';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ArrowLeft, Save, PiggyBank, UserRound, CalendarDays, Landmark, AlertTriangle, CheckCircle2, Hash,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input, FormField } from '../../components/ui/Input';
import { Card, CardContent } from '../../components/ui/Card';
import { useUi } from '../../context/UiContext';
import { COLOMBIAN_BANKS_WITH_OTHER } from '../../utils/banks';
import { MONTH_NAMES as monthNames } from '../../utils/savingsCalculations';
import { hoyISO } from '../../utils/fechas';
import { pesos } from '../../utils/pesos';
import { PesosInput } from '../../components/ui/PesosInput';
import {
    ESTADOS_APORTE, FECHA_CONSTITUCION, CANTIDAD_MAX, TRANSACCION_MAX, CUENTA_MAX,
    aniosDelAporte, anioSugerido, normalizarAporte, validarAporte,
    ESTADO_APORTE_ANUAL, valorDeIngreso, valorDelAporte, limiteAporteAnual, esEstadoAporteAnual, conceptoSugerido,
} from '../../utils/datosAporte';

/**
 * «Registrar aporte» y «Editar aporte» (antes «Ingreso de Aportes Iniciales»).
 *
 * Dos conceptos (Vladi, 2 ene 2027): el APORTE ANUAL de $100.000 que cada socio abona antes del 10 de enero, y el
 * INGRESO de un socio nuevo, nivelado con los demás ($700.000 en 2027). Al elegir el socio se propone el que le toca
 * y su valor; los dos se pueden cambiar. El anual se guarda con estado «Aporte Anual»; el de ingreso, «Activo».
 *
 * Cada campo se valida con las mismas reglas que el servidor (utils/datosAporte.js ↔
 * server/services/datosAporte.js) y el error sale debajo de su campo. Al lado se ve un
 * resumen con lo que va a quedar registrado antes de guardar.
 *
 *  - Id: lo asigna el servidor al guardar (continúa la serie del estado elegido). El que se
 *    ve es el que devuelve GET /admin/savings/siguiente-id, no uno inventado aquí (antes se
 *    mostraba «AI042» y se guardaba «AI42»).
 *  - Año del aporte: el de la fecha de pago o el siguiente. El aporte anual se paga desde
 *    diciembre del año anterior (los de 2026 se pagaron del 5 dic 2025 en adelante).
 *  - Mes: el de la fecha de pago, como en la tabla de aportes.
 */

const SECCION = 'rounded-xl border border-gray-200 bg-white p-5 shadow-card space-y-4';
const SELECT = 'flex h-10 w-full rounded-md border bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/20 focus-visible:border-brand-primary disabled:cursor-not-allowed disabled:opacity-50';
const SOLO_LECTURA = 'bg-gray-50 text-gray-600';

const TituloSeccion = ({ icon: Icono, numero, titulo, detalle }) => (
    <div className="flex items-center gap-3 border-b border-gray-100 pb-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-primary/10 text-brand-primary">
            <Icono className="h-4 w-4" />
        </span>
        <div>
            <h2 className="text-sm font-semibold text-brand-dark">{numero}. {titulo}</h2>
            {detalle && <p className="text-xs text-gray-500">{detalle}</p>}
        </div>
    </div>
);

const FilaResumen = ({ etiqueta, children, className = 'text-gray-800' }) => (
    <div className="flex justify-between gap-3">
        <dt className="text-gray-500">{etiqueta}</dt>
        <dd className={`text-right font-medium ${className}`}>{children}</dd>
    </div>
);

const nombreCompleto = (c) => [c?.name, c?.surname1, c?.surname2]
    .filter(Boolean).map(s => String(s).trim()).join(' ');
const fechaLarga = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
    const [a, m, d] = iso.split('-').map(Number);
    return `${d} de ${monthNames[m - 1].toLowerCase()} de ${a}`;
};
/** La base guarda «N/A» cuando un dato opcional venía vacío: en el formulario es vacío. */
const vacioNA = (v) => (v === null || v === undefined || /^n\/?a$/i.test(String(v).trim()) ? '' : String(v));

const InitialContributionsPage = () => {
    const { toast } = useUi();
    const navigate = useNavigate();

    const { id } = useParams();
    const isEdit = !!id;

    const [clients, setClients] = useState([]);
    const [aportes, setAportes] = useState([]);
    const [loading, setLoading] = useState(true);
    const [guardando, setGuardando] = useState(false);
    const [errores, setErrores] = useState({});
    const [idSiguiente, setIdSiguiente] = useState('');

    const emptyForm = () => {
        const hoy = hoyISO();
        return {
            externalId: '',
            clientId: '',
            concepto: 'anual',
            status: 'Activo',
            estadoGuardado: '',
            date: hoy,
            year: String(anioSugerido(hoy)),
            amount: String(valorDelAporte('anual', anioSugerido(hoy))),
            itemQuantity: '1',
            banco: '',
            numeroTransaccion: '',
            origen: '',
        };
    };

    const [form, setForm] = useState(emptyForm);

    // --- Datos ---
    useEffect(() => {
        const cargar = async () => {
            setLoading(true);
            try {
                const [resClients, resAportes] = await Promise.all([
                    api.get('/admin/clients'),
                    api.get('/admin/savings?type=Aporte Inicial'),
                ]);
                const lista = Array.isArray(resAportes.data) ? resAportes.data : [];
                setClients(Array.isArray(resClients.data) ? resClients.data : []);
                setAportes(lista);

                if (isEdit) {
                    const a = lista.find(s => String(s.id) === String(id));
                    if (!a) {
                        toast.error('Aporte no encontrado');
                        navigate('/admin/initial-contributions/list');
                        return;
                    }
                    if (a.origen === 'AjusteGanancias') {
                        toast.error('Este aporte salió de las utilidades del socio. Se cambia en Reparto de Utilidades → Ajustes de ganancias.', 9000);
                        navigate('/admin/initial-contributions/list');
                        return;
                    }
                    const anioA = Number(a.year) || anioSugerido(a.date);
                    // Se carga lo GUARDADO. Antes la fecha se ponía en la de hoy y, con ella, el
                    // año y el mes: abrir un aporte de 2024 y guardarlo lo movía a hoy.
                    setForm({
                        externalId: a.externalId || '',
                        clientId: a.clientId ? String(a.clientId) : '',
                        concepto: esEstadoAporteAnual(a.status) ? 'anual' : conceptoSugerido({
                            tieneAportePrevio: lista.some(s => s.clientId === a.clientId && s.status !== 'Desactivado' && Number(s.year) < anioA), anio: anioA,
                        }),
                        status: esEstadoAporteAnual(a.status) ? 'Activo' : (a.status || 'Activo'),
                        // El estado con que estaba: si no se toca el concepto ni el estado, se guarda igual.
                        estadoGuardado: a.status || 'Activo',
                        date: a.date || '',
                        year: a.year ? String(a.year) : String(anioSugerido(a.date) || ''),
                        amount: a.amount ?? '',
                        itemQuantity: a.itemQuantity ? String(a.itemQuantity) : '1',
                        banco: vacioNA(a.banco),
                        numeroTransaccion: vacioNA(a.numeroTransaccion),
                        origen: vacioNA(a.origen),
                    });
                }
            } catch (err) {
                console.error('Error fetching data:', err);
                toast.error('Error al cargar datos');
            } finally {
                setLoading(false);
            }
        };
        cargar();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    // --- Lo que se guarda en `status`: «Aporte Anual» es el estado del anual activo ---
    const estadoFinal = form.estadoGuardado
        || (form.concepto === 'anual' && form.status === 'Activo' ? ESTADO_APORTE_ANUAL : form.status);

    // --- Id que asignará el servidor (sigue la serie del estado elegido) ---
    useEffect(() => {
        if (isEdit || !estadoFinal) return undefined;
        let vigente = true;
        api.get('/admin/savings/siguiente-id', { params: { status: estadoFinal } })
            .then(res => { if (vigente) setIdSiguiente(res.data?.externalId || ''); })
            .catch(() => { if (vigente) setIdSiguiente(''); });
        return () => { vigente = false; };
    }, [estadoFinal, isEdit]);

    // --- Socio elegido ---
    const socio = useMemo(
        () => clients.find(c => String(c.id) === String(form.clientId)) || null,
        [clients, form.clientId]
    );
    const ordenados = useMemo(() => {
        const porId = (a, b) => (Number(a.customerId) || 0) - (Number(b.customerId) || 0);
        return {
            activos: clients.filter(c => c.estatus !== 'Desactivado').sort(porId),
            desactivados: clients.filter(c => c.estatus === 'Desactivado').sort(porId),
        };
    }, [clients]);

    // Aviso (no bloquea): el socio ya tiene un aporte de ese año.
    const repetido = useMemo(() => {
        if (!form.clientId || !form.year) return null;
        return aportes.find(a => String(a.clientId) === String(form.clientId)
            && String(a.year) === String(form.year)
            && String(a.id) !== String(id || '')) || null;
    }, [aportes, form.clientId, form.year, id]);

    // El socio ya venía de antes (le toca el anual) o es nuevo (le toca el de ingreso).
    const conceptoDelSocio = (clientId, anio) => {
        const c = clients.find(x => String(x.id) === String(clientId));
        if (!c || !anio) return null;
        return conceptoSugerido({
            tieneAportePrevio: aportes.some(a => String(a.clientId) === String(clientId) && String(a.id) !== String(id || '')
                && a.status !== 'Desactivado' && Number(a.year) < Number(anio)),
            fechaIngreso: c.fechaIngreso, anio,
        });
    };
    const leToca = conceptoDelSocio(form.clientId, form.year);
    const esperado = form.year ? valorDelAporte(form.concepto, form.year) : 0;

    const anios = aniosDelAporte(form.date);
    const mesPago = /^\d{4}-\d{2}-\d{2}$/.test(form.date) ? monthNames[Number(form.date.slice(5, 7)) - 1] : '';
    // Un banco guardado con otro nombre («Nubank», «GNB Sudameris») se sigue viendo al editar.
    const bancos = useMemo(() => (
        form.banco && !COLOMBIAN_BANKS_WITH_OTHER.includes(form.banco)
            ? [form.banco, ...COLOMBIAN_BANKS_WITH_OTHER]
            : COLOMBIAN_BANKS_WITH_OTHER
    ), [form.banco]);

    // --- Cambios ---
    const cambiar = (campo, valor) => {
        setForm(prev => {
            const sig = { ...prev, [campo]: valor };
            // Al elegir el socio, el estado del aporte toma el del socio.
            if (campo === 'clientId' && !isEdit) {
                const c = clients.find(x => String(x.id) === String(valor));
                if (c && ESTADOS_APORTE.includes(c.estatus)) sig.status = c.estatus;
            }
            if (campo === 'concepto' || campo === 'status') sig.estadoGuardado = '';
            // Si la nueva fecha ya no admite el año elegido, se propone el que corresponde.
            if (campo === 'date' && !aniosDelAporte(valor).includes(Number(prev.year))) {
                const a = anioSugerido(valor);
                sig.year = a ? String(a) : '';
            }
            // Al registrar, el concepto y el valor siguen al socio y al año, mientras el valor sea el propuesto.
            if (!isEdit && ['clientId', 'concepto', 'date', 'year'].includes(campo) && sig.year) {
                const propuesto = !prev.amount || Number(prev.amount) === valorDelAporte(prev.concepto, prev.year);
                if (campo !== 'concepto' && (campo === 'clientId' || sig.year !== prev.year)) sig.concepto = conceptoDelSocio(sig.clientId, sig.year) || sig.concepto;
                if (propuesto) sig.amount = String(valorDelAporte(sig.concepto, sig.year));
            }
            return sig;
        });
        if (errores[campo]) setErrores(prev => { const e = { ...prev }; delete e[campo]; return e; });
    };
    // Al salir de un campo se revisa solo ese campo.
    const alSalir = (campo) => {
        const e = validarAporte(form, { hoy: hoyISO() });
        setErrores(prev => {
            const sig = { ...prev };
            if (e[campo]) sig[campo] = e[campo]; else delete sig[campo];
            return sig;
        });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const datos = normalizarAporte({ ...form, status: estadoFinal });
        const encontrados = validarAporte(datos, { hoy: hoyISO() });
        setForm(prev => ({ ...prev, ...datos, status: prev.status }));
        setErrores(encontrados);
        if (Object.keys(encontrados).length) {
            toast.error('Revisa los campos marcados en rojo.');
            return;
        }

        const payload = {
            clientId: Number(datos.clientId),
            status: datos.status,
            date: datos.date,
            year: Number(datos.year),
            month: mesPago,
            type: 'Aporte Inicial',
            amount: Number(datos.amount),
            itemQuantity: Number(datos.itemQuantity),
            mesAbonado: Number(datos.date.slice(5, 7)),
            anioAbonado: Number(datos.year),
            banco: datos.banco,
            numeroTransaccion: datos.numeroTransaccion,
            origen: datos.origen,
        };

        setGuardando(true);
        try {
            if (isEdit) {
                await api.put(`/admin/savings/${id}`, payload);
                toast.success(`Aporte ${form.externalId} actualizado.`);
            } else {
                const res = await api.post('/admin/savings', payload);
                toast.success(res.data?.externalId ? `Aporte ${res.data.externalId} registrado.` : 'Aporte registrado.');
            }
            notifyUpdate('savings');
            navigate('/admin/initial-contributions/list');
        } catch (err) {
            console.error('Error saving contribution:', err);
            // El servidor devuelve los errores por campo con las mismas llaves.
            if (err.response?.data?.errores) setErrores(err.response.data.errores);
            toast.error('No se guardó: ' + (err.response?.data?.error || err.message));
        } finally {
            setGuardando(false);
        }
    };

    if (loading) return <div className="p-8 text-center text-gray-500">Cargando...</div>;

    const hayErrores = Object.keys(errores).length > 0;
    const borde = (campo) => (errores[campo] ? 'border-state-error' : 'border-gray-300');
    const valor = Number(form.amount);

    return (
        <div className="space-y-6 max-w-6xl mx-auto">
            {/* Encabezado */}
            <div className="flex flex-col gap-3 border-b border-gray-200 pb-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-4">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200">
                        <PiggyBank className="h-6 w-6" />
                    </span>
                    <div>
                        <h1 className="text-2xl font-bold text-brand-dark">
                            {isEdit ? 'Editar aporte' : 'Registrar aporte'}
                        </h1>
                        <p className="text-sm text-gray-500">
                            {isEdit
                                ? `Modificando el aporte ${form.externalId || ''}`
                                : 'El aporte anual de cada socio o el aporte de ingreso de un socio nuevo.'}
                        </p>
                    </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
                    <ArrowLeft className="h-4 w-4 mr-2" /> Volver
                </Button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="grid gap-6 lg:grid-cols-3">
                <div className="space-y-6 lg:col-span-2">
                    {/* 1. Socio */}
                    <section className={SECCION}>
                        <TituloSeccion icon={UserRound} numero={1} titulo="Socio" detalle="Quién hizo el aporte." />
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <FormField label="Socio *" error={errores.clientId} className="md:col-span-2">
                                <select
                                    className={`${SELECT} ${borde('clientId')}`}
                                    value={form.clientId}
                                    onChange={(e) => cambiar('clientId', e.target.value)}
                                    onBlur={() => alSalir('clientId')}
                                    aria-invalid={!!errores.clientId}
                                >
                                    <option value="">Elige un socio…</option>
                                    <optgroup label="Activos">
                                        {ordenados.activos.map(c => (
                                            <option key={c.id} value={String(c.id)}>{c.customerId} · {nombreCompleto(c)}</option>
                                        ))}
                                    </optgroup>
                                    {ordenados.desactivados.length > 0 && (
                                        <optgroup label="Desactivados">
                                            {ordenados.desactivados.map(c => (
                                                <option key={c.id} value={String(c.id)}>{c.customerId} · {nombreCompleto(c)}</option>
                                            ))}
                                        </optgroup>
                                    )}
                                </select>
                            </FormField>
                            <FormField label="Estado del aporte *" error={errores.status}>
                                <select
                                    className={`${SELECT} ${borde('status')}`}
                                    value={form.status}
                                    onChange={(e) => cambiar('status', e.target.value)}
                                    aria-invalid={!!errores.status}
                                >
                                    {form.status && !ESTADOS_APORTE.includes(form.status) && (
                                        <option value={form.status}>{form.status}</option>
                                    )}
                                    {ESTADOS_APORTE.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </FormField>
                        </div>
                        {socio && (
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg bg-gray-50 px-4 py-3 text-sm">
                                <span className="font-semibold text-gray-800">{nombreCompleto(socio)}</span>
                                <span className="text-gray-500">Socio N.º {socio.customerId}</span>
                                {socio.fechaIngreso && <span className="text-gray-500">Ingresó el {fechaLarga(socio.fechaIngreso)}</span>}
                                <span className={socio.estatus === 'Desactivado' ? 'text-red-600' : 'text-emerald-700'}>
                                    {socio.estatus || 'Activo'}
                                </span>
                            </div>
                        )}
                        <fieldset>
                            <legend className="mb-1.5 text-sm font-medium text-gray-700">Concepto *</legend>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {[
                                    ['anual', 'Aporte anual', `Lo abona cada socio antes del 10 de enero.`],
                                    ['ingreso', 'Ingreso de socio nuevo', 'Lo nivela con lo que ya aportaron los demás.'],
                                ].map(([valorC, titulo, ayuda]) => (
                                    <label key={valorC} className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition-colors focus-within:ring-2 focus-within:ring-brand-primary/30 ${form.concepto === valorC ? 'border-brand-primary bg-brand-primary/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                                        <input type="radio" name="concepto" value={valorC} checked={form.concepto === valorC}
                                            onChange={() => cambiar('concepto', valorC)} className="mt-1 accent-brand-primary" />
                                        <span className="min-w-0 flex-1">
                                            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                                                <span className="text-sm font-semibold text-gray-900">{titulo}</span>
                                                {form.year && <span className="text-sm font-bold tabular-nums text-brand-primary">{pesos(valorDelAporte(valorC, form.year))}</span>}
                                            </span>
                                            <span className="block text-xs text-gray-500">{ayuda}</span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        {leToca && leToca !== form.concepto && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>
                                    {leToca === 'anual'
                                        ? 'Este socio ya venía de años anteriores: lo normal es que le corresponda el aporte anual.'
                                        : `Este socio es nuevo y no tiene aportes de años anteriores: lo normal es el aporte de ingreso, ${pesos(valorDeIngreso(form.year))}.`}
                                </span>
                            </div>
                        )}
                        {repetido && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>
                                    Este socio ya tiene el aporte {repetido.externalId} del {repetido.year} por {pesos(repetido.amount)}.
                                    Revisa que no sea el mismo pago antes de guardar.
                                </span>
                            </div>
                        )}
                    </section>

                    {/* 2. Pago */}
                    <section className={SECCION}>
                        <TituloSeccion icon={CalendarDays} numero={2} titulo="Pago" detalle="Cuándo se pagó, a qué año corresponde y por cuánto." />
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <FormField label="Fecha de pago *" error={errores.date}>
                                <Input
                                    type="date"
                                    min={FECHA_CONSTITUCION}
                                    max={hoyISO()}
                                    value={form.date}
                                    onChange={(e) => cambiar('date', e.target.value)}
                                    onBlur={() => alSalir('date')}
                                    error={errores.date}
                                    aria-invalid={!!errores.date}
                                />
                            </FormField>
                            <FormField label="Año del aporte *" error={errores.year}>
                                <select
                                    className={`${SELECT} ${borde('year')}`}
                                    value={form.year}
                                    onChange={(e) => cambiar('year', e.target.value)}
                                    disabled={!anios.length}
                                    aria-invalid={!!errores.year}
                                >
                                    {form.year && !anios.includes(Number(form.year)) && <option value={form.year}>{form.year}</option>}
                                    {anios.map(a => <option key={a} value={String(a)}>{a}</option>)}
                                </select>
                            </FormField>
                            <FormField label="Mes de pago">
                                <Input value={mesPago || '—'} readOnly tabIndex={-1} className={SOLO_LECTURA} />
                            </FormField>
                        </div>
                        <p className="-mt-1 text-xs text-gray-500">
                            El aporte anual vence el 10 de enero y se puede pagar desde diciembre del año anterior: un pago de diciembre de 2026 es el aporte de 2027.
                        </p>
                        {form.concepto === 'anual' && form.year && form.date > limiteAporteAnual(form.year) && (
                            <p className="text-xs font-medium text-amber-700">Este pago es posterior al 10 de enero de {form.year}. No tiene recargo.</p>
                        )}
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <FormField label="Valor del aporte *" error={errores.amount} className="md:col-span-2">
                                <PesosInput
                                    value={form.amount}
                                    onChange={(e) => cambiar('amount', e.target.value)}
                                    onBlur={() => alSalir('amount')}
                                    placeholder="$0"
                                    error={errores.amount}
                                    aria-invalid={!!errores.amount}
                                    className="text-base font-semibold"
                                />
                            </FormField>
                            <FormField label="Cantidad *" error={errores.itemQuantity}>
                                <Input
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    max={CANTIDAD_MAX}
                                    step="1"
                                    value={form.itemQuantity}
                                    onChange={(e) => cambiar('itemQuantity', e.target.value)}
                                    onBlur={() => alSalir('itemQuantity')}
                                    error={errores.itemQuantity}
                                    aria-invalid={!!errores.itemQuantity}
                                />
                            </FormField>
                        </div>
                        {valor > 0 && esperado > 0 && valor !== esperado && (
                            <p className="text-xs font-medium text-amber-700">
                                El {form.concepto === 'anual' ? 'aporte anual' : 'ingreso de un socio nuevo'} {form.year} es de {pesos(esperado)}: {valor < esperado ? `faltan ${pesos(esperado - valor)}` : `hay ${pesos(valor - esperado)} de más`}. Puedes guardarlo así.
                            </p>
                        )}
                    </section>

                    {/* 3. Comprobante */}
                    <section className={SECCION}>
                        <TituloSeccion icon={Landmark} numero={3} titulo="Comprobante" detalle="Opcional. Ayuda a ubicar el pago en el extracto." />
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <FormField label="Banco" error={errores.banco}>
                                <select
                                    className={`${SELECT} ${borde('banco')}`}
                                    value={form.banco}
                                    onChange={(e) => cambiar('banco', e.target.value)}
                                >
                                    <option value="">Sin banco</option>
                                    {bancos.map(b => <option key={b} value={b}>{b}</option>)}
                                </select>
                            </FormField>
                            <FormField label="# Transacción" error={errores.numeroTransaccion}>
                                <Input
                                    value={form.numeroTransaccion}
                                    maxLength={TRANSACCION_MAX + 10}
                                    onChange={(e) => cambiar('numeroTransaccion', e.target.value)}
                                    onBlur={() => alSalir('numeroTransaccion')}
                                    placeholder="Ej.: 52F88"
                                    autoComplete="off"
                                    error={errores.numeroTransaccion}
                                    aria-invalid={!!errores.numeroTransaccion}
                                />
                            </FormField>
                            <FormField label="Desde cuenta de ahorros" error={errores.origen}>
                                <Input
                                    value={form.origen}
                                    inputMode="numeric"
                                    maxLength={CUENTA_MAX + 5}
                                    onChange={(e) => cambiar('origen', e.target.value)}
                                    onBlur={() => alSalir('origen')}
                                    placeholder="Ej.: 9763"
                                    autoComplete="off"
                                    error={errores.origen}
                                    aria-invalid={!!errores.origen}
                                />
                            </FormField>
                        </div>
                    </section>
                </div>

                {/* Resumen antes de guardar */}
                <aside className="lg:col-span-1">
                    <Card className="overflow-hidden border-amber-200 lg:sticky lg:top-6">
                        <div className="bg-brand-dark px-5 py-4 text-white">
                            <p className="text-xs uppercase tracking-wide text-white/70">Resumen del aporte</p>
                            <p className="mt-1 font-mono text-3xl font-bold text-brand-gold">
                                {Number.isFinite(valor) && valor > 0 ? pesos(valor) : '$0'}
                            </p>
                        </div>
                        <CardContent className="space-y-3 p-5 text-sm">
                            <dl className="space-y-2">
                                <FilaResumen etiqueta={<span className="flex items-center gap-1.5"><Hash className="h-3.5 w-3.5" />Id</span>}>
                                    {isEdit ? form.externalId : (idSiguiente || 'Se asigna al guardar')}
                                </FilaResumen>
                                <FilaResumen etiqueta="Socio">{socio ? nombreCompleto(socio) : '—'}</FilaResumen>
                                <FilaResumen etiqueta="Concepto">{form.concepto === 'anual' ? 'Aporte anual' : 'Ingreso de socio nuevo'}</FilaResumen>
                                <FilaResumen etiqueta="Aporte del año">{form.year || '—'}</FilaResumen>
                                <FilaResumen etiqueta="Pagado el">{fechaLarga(form.date)}</FilaResumen>
                                <FilaResumen etiqueta="Banco">{form.banco || '—'}</FilaResumen>
                                <FilaResumen
                                    etiqueta="Estado"
                                    className={form.status === 'Desactivado' ? 'text-red-600' : 'text-emerald-700'}
                                >
                                    {form.status}
                                </FilaResumen>
                            </dl>
                            <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                <strong>Este dinero es del socio, no del fondo.</strong> Se suma completo a lo que tiene ahorrado, sin recargo por mora, y ayuda a fortalecer el fondo mientras sea socio.
                            </div>
                            {hayErrores ? (
                                <p className="flex items-center gap-1.5 text-xs font-medium text-state-error">
                                    <AlertTriangle className="h-3.5 w-3.5" /> Corrige los campos en rojo para guardar.
                                </p>
                            ) : (form.clientId && valor > 0 && (
                                <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Listo para guardar.
                                </p>
                            ))}
                            <div className="flex flex-col gap-2 pt-2">
                                <Button type="submit" disabled={guardando} className="w-full">
                                    <Save className="h-4 w-4 mr-2" />
                                    {guardando ? 'Guardando…' : (isEdit ? 'Guardar cambios' : 'Guardar aporte')}
                                </Button>
                                <Button type="button" variant="outline" className="w-full" onClick={() => navigate('/admin/initial-contributions/list')}>
                                    Cancelar
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                </aside>
            </form>
        </div>
    );
};

export default InitialContributionsPage;
