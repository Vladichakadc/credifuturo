import React, { useEffect, useMemo, useState } from 'react';
import { X, Save, AlertTriangle, CheckCircle2, UploadCloud, UserCircle2, CalendarDays, Calculator, Landmark, FileText, Wallet } from 'lucide-react';
import api from '../../config/api';
import { useUi } from '../../context/UiContext';
import { Button } from '../ui/Button';
import { Input, Label, FormField } from '../ui/Input';
// La cabecera de sección salió de aquí a ui/FormSection para que la compartan los dos formularios.
import { FormSectionHeader as SectionHeader } from '../ui/FormSection';
import { COLOMBIAN_BANKS_WITH_OTHER } from '../../utils/banks';
import { MONTH_NAMES, calcularAhorro, autoIncrementId, esDevolucionAhorrosAnuales, calcularDescuento, ESTADOS_DE_CONCEPTO, anioDeLaCuota, anioCuotaValido } from '../../utils/savingsCalculations';
import { hoyISO } from '../../utils/fechas';
import { pesos } from '../../utils/pesos';
import { PesosInput } from '../ui/PesosInput';

const emptyForm = () => ({
    id: '',
    clientId: '',
    amount: '',
    date: hoyISO(),
    type: 'Mensual',
    banco: '',
    numeroTransaccion: '',
    origen: '',
    penalizacion: 'NO',
    diasPenalizacion: '0',
    valorAhorrado: '0',
    valorAPenalizar: '0',
    mesAbonado: new Date().getMonth() + 1,
    anioAbonado: new Date().getFullYear(),
    year: new Date().getFullYear(),
    month: MONTH_NAMES[new Date().getMonth()],
    monthInt: new Date().getMonth() + 1,
    externalId: '',
    status: 'Abono',
    itemQuantity: '1',
    observaciones: ''
});

// Una cifra del resumen «ahorro actual − descuento = ahorro final».
const CajaCifra = ({ etiqueta, valor, tono = 'gris', destacada = false }) => {
    const colores = {
        gris: 'border-gray-200 bg-white text-gray-900',
        rojo: 'border-red-200 bg-red-50 text-red-700',
        verde: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    };
    return (
        <div className={`rounded-lg border px-3 py-2.5 ${colores[tono]} ${destacada ? 'ring-2 ring-offset-1 ring-brand-primary/30' : ''}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">{etiqueta}</p>
            <p className="mt-0.5 font-mono text-lg font-black tabular-nums">{valor}</p>
        </div>
    );
};

// Dice en una línea qué se está registrando cuando la cuota no es del año de la fecha de pago.
const AvisoPeriodo = ({ anioCuota, anioFecha, mes }) => {
    if (!anioFecha) return null;
    if (!anioCuota) {
        return <p role="alert" className="mt-3 text-xs font-semibold text-red-700">Escribe el Año Pago (de 2000 a 2100).</p>;
    }
    if (anioCuota === anioFecha) return null;
    const adelantado = anioCuota > anioFecha;
    return (
        <p role="status" className={`mt-3 text-xs ${adelantado ? 'text-blue-800' : 'text-amber-800'}`}>
            Se registra la cuota de <strong>{mes} {anioCuota}</strong> pagada en <strong>{anioFecha}</strong>
            {adelantado ? ' (pago adelantado).' : ' (pago atrasado).'}
        </p>
    );
};

const SavingFormModal = ({ isOpen, onClose, isEditing, initialSaving, clients, savings, onSaved }) => {
    const { toast } = useUi();
    const [form, setForm] = useState(emptyForm());
    const [soporteFile, setSoporteFile] = useState(null);
    const [saving, setSavingState] = useState(false);
    // Lo que el servidor dice del Id_VM que toca (continúa la serie del estado) y el ahorro real del socio.
    const [idInfo, setIdInfo] = useState(null);
    const [saldoSocio, setSaldoSocio] = useState(null);
    const [cargandoSaldo, setCargandoSaldo] = useState(false);
    // «Año Pago» es el año de la CUOTA y se escribe a mano: un socio puede pagar en 2026 la cuota de
    // 2027. Mientras nadie lo toque sigue al año de «Fecha Pago»; en cuanto el administrador lo
    // escribe, cambiar la fecha ya no lo pisa. Al editar se respeta el año guardado.
    const [anioEditado, setAnioEditado] = useState(false);

    // «Devolución Ahorros Anuales» DESCUENTA del ahorro. Al editar, solo si la fila ya es un descuento
    // (importe negativo): una fila histórica positiva con ese texto se edita como siempre.
    const esFilaDescuento = isEditing && Number(initialSaving?.amount) < 0;
    const modoDescuento = esDevolucionAhorrosAnuales(form.status) && (!isEditing || esFilaDescuento);

    // Inicializa el formulario únicamente al abrir el modal — evita pisar lo que
    // el admin está escribiendo si `savings`/`clients` se refrescan en segundo plano.
    useEffect(() => {
        if (!isOpen) return;
        if (isEditing && initialSaving) {
            setForm({
                ...initialSaving,
                // Se conserva la fecha de pago guardada (antes se reemplazaba por la de hoy al editar,
                // lo que cambiaba la fecha y la penalización de la fila sin que nadie lo pidiera).
                date: initialSaving.date ? String(initialSaving.date).slice(0, 10) : hoyISO(),
                // El año de la cuota es el período acreditado; las filas viejas sin él usan `year`.
                year: anioDeLaCuota(initialSaving) ?? new Date().getFullYear(),
                // Un descuento está guardado en negativo; el formulario trabaja con lo que se descuenta.
                amount: Number(initialSaving.amount) < 0 && esDevolucionAhorrosAnuales(initialSaving.status)
                    ? Math.abs(Number(initialSaving.amount))
                    : initialSaving.amount,
            });
        } else {
            setForm({ ...emptyForm(), externalId: autoIncrementId(savings, { prefix: 'AM', start: 339 }) });
        }
        setAnioEditado(Boolean(isEditing && initialSaving));
        setSoporteFile(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const selectedClient = useMemo(
        () => clients.find(c => String(c.id) === String(form.clientId)),
        [clients, form.clientId]
    );

    const uniqueStatuses = useMemo(() => {
        const statuses = savings.map(s => s.status).filter(st => st && st.trim() !== '');
        const existentes = [...new Set(statuses)];
        // Los estados de concepto se ofrecen aunque aún no tengan filas; si ya existen (aunque con otra
        // tilde o mayúsculas) no se duplican.
        const clave = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const yaEsta = new Set(existentes.map(clave));
        const nuevos = ESTADOS_DE_CONCEPTO.filter(e => !yaEsta.has(clave(e)));
        return [...existentes, ...nuevos].sort();
    }, [savings]);

    // ——— Cálculo automático de penalización / valor neto ahorrado ———
    const calculo = useMemo(() => {
        if (!isOpen || !form.date) return null;
        const base = calcularAhorro({
            date: form.date,
            month: form.month,
            // El período que se acredita es «Mes Pago» + «Año Pago».
            anioAbonado: form.year,
            amount: form.amount,
            clientId: form.clientId,
            isEditing,
            externalId: form.externalId,
            fechaIngresoCliente: selectedClient?.fechaIngreso,
            savings
        });
        // Un descuento lo mueve el fondo, no es un abono que se «pague tarde»: sin recargo, sin avisos de
        // mora, y el valor acreditado es exactamente lo que se resta.
        if (modoDescuento) {
            return {
                ...base, penalizacion: 'NO', diasPenalizacion: 0, valorAPenalizar: 0,
                valorAhorrado: -(parseFloat(form.amount) || 0), pagoAdicionalInfo: null, moraDescontadaInfo: null, dormantInfo: null,
            };
        }
        return base;
    }, [isOpen, form.date, form.amount, form.month, form.year, form.clientId, form.externalId, isEditing, selectedClient, savings, modoDescuento]);

    // Al elegir el estado, el Id_VM pasa a ser el siguiente de la serie de ESE estado. Lo calcula el
    // servidor —el mismo que lo asigna al guardar—, no esta lista, que no ve todos los ahorros.
    useEffect(() => {
        if (!isOpen || isEditing) return undefined;
        let vigente = true;
        api.get('/admin/savings/siguiente-id', { params: { status: form.status || 'Abono' } })
            .then((res) => {
                if (!vigente || !res.data?.ok) return;
                setIdInfo({ anterior: res.data.anterior, origen: res.data.origen, prefijo: res.data.prefijo });
                setForm((prev) => (prev.externalId === res.data.externalId ? prev : { ...prev, externalId: res.data.externalId }));
            })
            .catch(() => { if (vigente) setIdInfo(null); }); // se conserva el Id_VM local de respaldo
        return () => { vigente = false; };
    }, [isOpen, isEditing, form.status]);

    // El ahorro REAL del socio (aporte inicial incluido) para mostrar saldo → valor → saldo final.
    useEffect(() => {
        if (!isOpen || !modoDescuento || !form.clientId) { setSaldoSocio(null); return undefined; }
        let vigente = true;
        setCargandoSaldo(true);
        api.get(`/admin/savings/saldo/${form.clientId}`, { params: isEditing && form.id ? { excluir: form.id } : {} })
            .then((res) => { if (vigente) setSaldoSocio(res.data?.ok ? Number(res.data.saldo) : null); })
            .catch(() => { if (vigente) setSaldoSocio(null); })
            .finally(() => { if (vigente) setCargandoSaldo(false); });
        return () => { vigente = false; };
    }, [isOpen, modoDescuento, form.clientId, isEditing, form.id]);

    // Aplica el resultado del cálculo al formulario sin pisar lo que el usuario edita.
    useEffect(() => {
        if (!calculo) return;
        setForm(prev => {
            const next = {
                ...prev,
                // «Año Abonado» refleja «Año Pago» (como «Mes Abonado» refleja «Mes Pago»).
                anioAbonado: prev.year,
                mesAbonado: calculo.mesAbonado,
                penalizacion: calculo.penalizacion,
                diasPenalizacion: calculo.diasPenalizacion,
                valorAPenalizar: calculo.valorAPenalizar.toFixed(2),
                valorAhorrado: calculo.valorAhorrado.toFixed(2)
            };
            const changed = Object.keys(next).some(k => String(next[k]) !== String(prev[k]));
            return changed ? next : prev;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [calculo]);

    if (!isOpen) return null;

    const descuento = calcularDescuento(saldoSocio, form.amount);
    const pagoAdicionalInfo = calculo?.pagoAdicionalInfo;
    const dormantInfo = calculo?.dormantInfo;
    const moraDescontada = calculo?.moraDescontadaInfo;
    const clientName = selectedClient ? `${selectedClient.name} ${selectedClient.surname1}` : 'El socio seleccionado';

    const handleSubmit = async (e) => {
        e.preventDefault();

        const cleanNumber = (val) => {
            if (val === undefined || val === null || val === '') return 0;
            const cleaned = String(val).replace(/\$/g, '').replace(/\s/g, '').replace(/\./g, '').replace(/,/g, '.');
            const parsed = Number(cleaned);
            return isNaN(parsed) ? 0 : parsed;
        };

        const anioCuota = anioCuotaValido(form.year);
        if (!anioCuota) {
            toast.error('⚠️ El Año Pago debe ser un año de 4 cifras entre 2000 y 2100');
            return;
        }

        const monto = cleanNumber(form.amount);
        const valorAhorrado = cleanNumber(form.valorAhorrado);
        const valorAPenalizar = cleanNumber(form.valorAPenalizar);

        if (!monto || monto <= 0) {
            toast.error(modoDescuento ? '⚠️ El valor a devolver debe ser mayor a 0' : '⚠️ El monto debe ser mayor a 0');
            return;
        }
        if (modoDescuento && saldoSocio !== null && monto > saldoSocio + 0.005) {
            toast.error(`⚠️ La devolución (${pesos(monto)}) supera el ahorro del socio (${pesos(saldoSocio)}).`);
            return;
        }
        // (En un descuento el valor acreditado es negativo a propósito: no es un déficit de penalización.)
        if (!modoDescuento && valorAhorrado < 0) {
            toast.error(`⚠️ MONTO INSUFICIENTE\n\nEl monto ingresado no cubre la penalización.\n\nMonto: ${pesos(monto)}\nPenalización: ${pesos(valorAPenalizar)}\nDéficit: ${pesos(Math.abs(valorAhorrado))}`);
            return;
        }

        const sanitizedForm = {
            ...form,
            clientId: form.clientId ? parseInt(form.clientId, 10) : null,
            amount: monto,
            valorAhorrado: modoDescuento ? -monto : valorAhorrado,
            valorAPenalizar: modoDescuento ? 0 : valorAPenalizar,
            // El servidor pone el signo: el formulario manda lo que se descuenta, en positivo.
            ...(modoDescuento ? { descuento: true } : {}),
            diasPenalizacion: form.diasPenalizacion ? parseInt(form.diasPenalizacion, 10) : 0,
            mesAbonado: form.mesAbonado ? parseInt(form.mesAbonado, 10) : new Date().getMonth() + 1,
            // Un solo año: el de la cuota. Lo usan la Lista de Ahorros, los filtros por año, las
            // tarjetas y los extractos; la fecha de pago queda tal cual para el reparto de utilidades.
            anioAbonado: anioCuota,
            year: anioCuota,
            monthInt: form.monthInt ? parseInt(form.monthInt, 10) : new Date().getMonth() + 1,
            itemQuantity: form.itemQuantity ? parseInt(form.itemQuantity, 10) : 1
        };

        setSavingState(true);
        try {
            let savingId;
            let successMessage = '';

            // Lo que el servidor dice del ahorro del socio antes y después del descuento.
            const resumenDescuento = (sal) => (sal
                ? `\nAhorro anterior: ${pesos(sal.antes)}\nDevolución: − ${pesos(sal.descuento)}\nAhorro final: ${pesos(sal.despues)}`
                : '');

            if (isEditing) {
                const respuesta = await api.put(`/admin/savings/${form.id}`, sanitizedForm);
                savingId = form.id;
                successMessage = modoDescuento
                    ? `✅ Devolución actualizada${resumenDescuento(respuesta.data?._saldo)}`
                    : '✅ Ahorro actualizado exitosamente';
            } else {
                const response = await api.post(`/admin/savings`, sanitizedForm);
                savingId = response.data.id;
                const calc = response.data._calculado;
                // El Id_VM lo asigna el servidor: se dice cuál quedó.
                const idGuardado = response.data.externalId ? `\nID: ${response.data.externalId}` : '';
                successMessage = modoDescuento
                    ? `✅ Devolución registrada${idGuardado}${resumenDescuento(response.data._saldo)}\nQueda en Lista de Ahorros y en Devoluciones de Ahorros.`
                    : calc
                        ? `✅ Ahorro registrado${idGuardado}\n\n${calc.mensaje}\nValor Ahorrado: ${pesos(parseFloat(calc.valorAhorrado))}`
                        : `✅ Ahorro registrado exitosamente${idGuardado}`;
            }

            if (soporteFile && savingId) {
                const formData = new FormData();
                formData.append('soporte', soporteFile);
                try {
                    await api.post(`/admin/savings/${savingId}/soporte`, formData, {
                        headers: { 'Content-Type': 'multipart/form-data' }
                    });
                    successMessage += '\n📎 Soporte adjunto guardado';
                } catch (errFile) {
                    console.error('Error subiendo soporte:', errFile);
                    toast.error('Ahorro guardado, pero falló la subida del soporte adjunto');
                }
            }

            toast.success(successMessage);
            onSaved();
            onClose();
        } catch (err) {
            console.error('Error saving saving:', err);
            const serverDetail = err.response?.data?.error || err.message;
            toast.error(`❌ ERROR DE BASE DE DATOS\n\n${serverDetail}`);
        } finally {
            setSavingState(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl my-8 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center p-6 border-b border-gray-200 bg-gray-50 sticky top-0 z-10">
                    <h2 className="text-xl font-bold text-brand-primary">
                        {isEditing ? 'Editar Ahorro' : 'Registrar Nuevo Ahorro'}
                    </h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 transition-colors">
                        <X className="h-6 w-6" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-6">
                    {/* ——— Socio ——— */}
                    <div>
                        <SectionHeader icon={UserCircle2} title="Socio" subtitle="A quién se le registra el ahorro" />
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <FormField label="ID (automático)">
                                    <Input value={form.externalId} readOnly className="bg-gray-50 font-bold text-brand-primary" />
                                </FormField>
                                {!isEditing && idInfo && (
                                    <p className="mt-1 text-[11px] leading-snug text-gray-500">
                                        {idInfo.origen === 'estado' && idInfo.anterior
                                            ? <>Continúa la serie de «{form.status}» (último: <strong>{idInfo.anterior}</strong>)</>
                                            : <>«{form.status}» aún no tiene ID: empieza la serie {idInfo.prefijo || 'AM'}</>}
                                    </p>
                                )}
                            </div>
                            <div className="md:col-span-2">
                                <Label>Socio</Label>
                                <select
                                    aria-label="Socio"
                                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none"
                                    value={form.clientId}
                                    onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                                    required
                                >
                                    <option value="">-- Seleccionar Socio --</option>
                                    {clients.map(c => (
                                        <option key={c.id} value={c.id}>{c.customerId} - {c.name} {c.surname1}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    {pagoAdicionalInfo && (
                        <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-md flex gap-3">
                            <CheckCircle2 className="h-5 w-5 text-emerald-500 flex-shrink-0" />
                            <div>
                                <h3 className="text-sm font-medium text-emerald-800">✅ Pago adicional detectado — Sin penalización</h3>
                                <div className="mt-2 text-sm text-emerald-700 space-y-1">
                                    <p><strong>{clientName}</strong> ya tiene un ahorro registrado en <strong>{form.month} {form.year}</strong> (ID: {pagoAdicionalInfo.existingId}).</p>
                                    <p>Este pago adicional <strong>no genera penalización</strong> ya que la cuota del mes ya fue cubierta.</p>
                                </div>
                            </div>
                        </div>
                    )}

                    {moraDescontada && (
                        <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded-md flex gap-3">
                            <CheckCircle2 className="h-5 w-5 text-blue-500 flex-shrink-0" />
                            <div>
                                <h3 className="text-sm font-medium text-blue-800">Parte de la penalización ya se cobró</h3>
                                <p className="mt-2 text-sm text-blue-700">
                                    A <strong>{clientName}</strong> ya se le descontaron de sus ganancias <strong>{moraDescontada.dias} día(s)</strong> de
                                    atraso, hasta el {moraDescontada.hasta.split('-').reverse().join('/')}. {calculo.diasPenalizacion > 0
                                        ? <>Ahora solo se cobran <strong>{calculo.diasPenalizacion} día(s): {pesos(calculo.valorAPenalizar)}</strong>.</>
                                        : 'No queda nada por cobrar.'}
                                </p>
                            </div>
                        </div>
                    )}

                    {dormantInfo && (
                        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-md flex gap-3">
                            <AlertTriangle className="h-5 w-5 text-red-500 flex-shrink-0" />
                            <div>
                                <h3 className="text-sm font-medium text-red-800">Atención: Sin registros en {calculo?.anioFecha ?? form.year}</h3>
                                <div className="mt-2 text-sm text-red-700 space-y-1">
                                    <p><strong>{clientName}</strong> no tiene ahorros registrados en este año.</p>
                                    <p><strong>Meses adeudados:</strong> {dormantInfo.months}</p>
                                    <p className="font-bold">Penalización Acumulada: {pesos(dormantInfo.penalty)}</p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ——— Periodo del pago ——— */}
                    <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
                        <SectionHeader icon={CalendarDays} title="Periodo del Pago" subtitle="Fecha real de pago y mes que se está abonando" />
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <FormField label="Estado">
                                <select
                                    aria-label="Estado"
                                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none"
                                    value={form.status}
                                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                                    required
                                >
                                    <option value="">-- Seleccionar Estado --</option>
                                    {uniqueStatuses.map(st => <option key={st} value={st}>{st}</option>)}
                                </select>
                            </FormField>
                            <FormField label="Fecha Pago">
                                <Input
                                    type="date"
                                    value={form.date}
                                    onChange={(e) => {
                                        const fecha = e.target.value;
                                        const anioFecha = parseInt(String(fecha).slice(0, 4), 10);
                                        setForm({
                                            ...form,
                                            date: fecha,
                                            // Sugerencia: mientras no se haya escrito a mano, el año sigue a la fecha.
                                            year: !anioEditado && anioFecha >= 2000 ? anioFecha : form.year,
                                        });
                                    }}
                                    required
                                    className="text-gray-800"
                                />
                            </FormField>
                            <FormField label="Año Pago">
                                <Input
                                    type="number"
                                    inputMode="numeric"
                                    min={2000}
                                    max={2100}
                                    step={1}
                                    value={form.year}
                                    onChange={(e) => { setAnioEditado(true); setForm({ ...form, year: e.target.value }); }}
                                    required
                                    className="bg-white font-mono text-gray-800"
                                />
                            </FormField>
                            <FormField label="Mes Pago">
                                <select
                                    aria-label="Mes de pago"
                                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none"
                                    value={form.month}
                                    onChange={(e) => setForm({ ...form, month: e.target.value })}
                                >
                                    {MONTH_NAMES.map(m => <option key={m} value={m}>{m}</option>)}
                                </select>
                            </FormField>
                        </div>
                        <AvisoPeriodo anioCuota={anioCuotaValido(form.year)} anioFecha={calculo?.anioFecha} mes={form.month} />
                    </div>

                    {/* ——— Cálculo de penalización (automático) ——— */}
                    <div className="bg-green-50 p-4 rounded-lg border border-green-100">
                        <SectionHeader
                            icon={modoDescuento ? Wallet : Calculator}
                            title={modoDescuento ? 'Devolución de Ahorros' : 'Monto y Penalización'}
                            subtitle={modoDescuento
                                ? 'Se devuelven ahorros (sin intereses): el valor se resta del ahorro del socio y queda en Lista de Ahorros y en Devoluciones'
                                : 'Se calcula automáticamente al cambiar fecha, mes o monto'}
                        />
                        {modoDescuento ? (
                            <div className="space-y-4">
                                {/* Etiqueta enlazada de forma explícita: FormField solo asocia cuando su único hijo ES el control. */}
                                <div>
                                    <Label htmlFor="valor-descuento">Valor a devolver</Label>
                                    <PesosInput
                                        id="valor-descuento"
                                        value={form.amount}
                                        onChange={(e) => setForm({ ...form, amount: e.target.value })}
                                        className="font-bold text-lg text-red-700"
                                        required
                                    />
                                </div>

                                <div role="status" aria-live="polite" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    <CajaCifra etiqueta="Ahorro actual" valor={descuento.saldo === null ? (cargandoSaldo ? '…' : '—') : pesos(descuento.saldo)} />
                                    <CajaCifra etiqueta="Valor a devolver" valor={`− ${pesos(descuento.descuento)}`} tono="rojo" />
                                    <CajaCifra
                                        etiqueta="Ahorro final"
                                        valor={descuento.saldoFinal === null ? '—' : pesos(descuento.saldoFinal)}
                                        tono={descuento.excede ? 'rojo' : 'verde'}
                                        destacada
                                    />
                                </div>

                                {!form.clientId && (
                                    <p className="text-sm text-gray-500">Selecciona un socio para ver su ahorro actual.</p>
                                )}
                                {descuento.excede && (
                                    <p role="alert" className="text-sm font-semibold text-red-700">
                                        La devolución supera el ahorro del socio: no se puede guardar.
                                    </p>
                                )}
                            </div>
                        ) : (<>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <FormField label="Valor Mensual (monto)">
                                <PesosInput
                                    value={form.amount}
                                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                                    className="font-bold text-lg text-green-700"
                                    required
                                />
                            </FormField>
                            <FormField label="Penalización (SI/NO)">
                                <Input
                                    value={form.penalizacion}
                                    readOnly
                                    className={`bg-white font-bold ${form.penalizacion === 'SI' ? 'text-red-600' : 'text-green-700'}`}
                                />
                            </FormField>
                            <FormField label="Días de Penalización">
                                <Input value={form.diasPenalizacion} readOnly className="bg-white text-gray-700" />
                            </FormField>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-4 border-t border-green-200">
                            <FormField label="Valor a Penalizar">
                                <Input
                                    value={pesos(parseFloat(form.valorAPenalizar))}
                                    readOnly
                                    className="bg-white text-red-600 font-bold"
                                />
                            </FormField>
                            <FormField label="Valor Ahorrado (neto)">
                                <Input
                                    value={pesos(parseFloat(form.valorAhorrado))}
                                    readOnly
                                    className="bg-white text-green-700 font-bold"
                                />
                            </FormField>
                        </div>
                        </>)}
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-green-200">
                            <FormField label="Mes Abonado (#)">
                                <Input value={form.mesAbonado} readOnly className="bg-white text-gray-700" />
                            </FormField>
                            <FormField label="Año de la cuota (automático)">
                                {/* Es el «Año Pago» de arriba: un solo año de la cuota, no dos que puedan diferir. */}
                                <Input value={form.year} readOnly className="bg-white text-gray-700" />
                            </FormField>
                            <FormField label="Cantidad">
                                <Input
                                    type="number"
                                    value={form.itemQuantity}
                                    onChange={(e) => setForm({ ...form, itemQuantity: e.target.value })}
                                    className="text-gray-800 bg-white"
                                />
                            </FormField>
                            <FormField label="Tipo de Ahorro">
                                <select
                                    aria-label="Tipo de ahorro"
                                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none"
                                    value={form.type}
                                    onChange={(e) => setForm({ ...form, type: e.target.value })}
                                >
                                    <option value="Mensual">Mensual</option>
                                    <option value="Aporte Inicial">Aporte Inicial</option>
                                </select>
                            </FormField>
                        </div>
                    </div>

                    {/* ——— Información bancaria ——— */}
                    <div>
                        <SectionHeader icon={Landmark} title="Información Bancaria" />
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <FormField label="Banco">
                                <select
                                    aria-label="Banco"
                                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none"
                                    value={form.banco}
                                    onChange={(e) => setForm({ ...form, banco: e.target.value })}
                                    required
                                >
                                    <option value="">-- Seleccionar Banco --</option>
                                    {COLOMBIAN_BANKS_WITH_OTHER.map(bank => (
                                        <option key={bank} value={bank}>{bank}</option>
                                    ))}
                                </select>
                            </FormField>
                            <FormField label="# Transacción">
                                <Input
                                    value={form.numeroTransaccion}
                                    onChange={(e) => setForm({ ...form, numeroTransaccion: e.target.value })}
                                    className="text-gray-800"
                                />
                            </FormField>
                            <FormField label="Desde Cuenta de Ahorros">
                                <Input
                                    value={form.origen}
                                    onChange={(e) => setForm({ ...form, origen: e.target.value })}
                                    placeholder="Ej: Cuenta externa..."
                                    className="text-gray-800"
                                />
                            </FormField>
                            <FormField label="Observaciones">
                                <Input
                                    value={form.observaciones}
                                    onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                                    className="text-gray-800"
                                />
                            </FormField>
                        </div>
                    </div>

                    {/* ——— Soporte de pago ——— */}
                    <div className="border border-dashed border-brand-primary/50 bg-brand-primary/[0.02] p-4 rounded-xl">
                        <SectionHeader icon={FileText} title="Soporte de Pago" subtitle="Opcional — comprobante de la transacción" />
                        <label htmlFor="dropzone-file" className="flex flex-col items-center justify-center w-full h-32 rounded-lg cursor-pointer bg-white hover:bg-gray-50 border-2 border-dashed border-gray-300">
                            <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                <UploadCloud className="w-8 h-8 mb-3 text-gray-400" />
                                <p className="mb-2 text-sm text-gray-500"><span className="font-semibold">Click para subir</span> o arrastra y suelta</p>
                                <p className="text-xs text-gray-500">JPG, PNG o PDF (máx. 10MB)</p>
                            </div>
                            <input
                                id="dropzone-file"
                                type="file"
                                className="hidden"
                                accept=".jpg,.jpeg,.png,.pdf,.webp"
                                onChange={(e) => {
                                    if (e.target.files && e.target.files[0]) setSoporteFile(e.target.files[0]);
                                }}
                            />
                        </label>
                        {soporteFile && (
                            <div className="mt-3 p-3 bg-green-50 text-green-700 rounded-lg text-sm flex justify-between items-center border border-green-200">
                                <span className="font-medium truncate mr-2">📎 {soporteFile.name} ({(soporteFile.size / 1024 / 1024).toFixed(2)} MB)</span>
                                <button type="button" onClick={() => setSoporteFile(null)} className="text-red-500 hover:text-red-700">Eliminar</button>
                            </div>
                        )}
                    </div>

                    <div className="flex justify-end gap-3 pt-6 border-t border-gray-200">
                        <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
                            Cancelar
                        </Button>
                        <Button type="submit" size="lg" disabled={saving || (modoDescuento && descuento.excede)}>
                            <Save className="mr-2 h-4 w-4" />
                            {saving ? 'Guardando...' : isEditing ? 'Guardar Cambios' : modoDescuento ? 'Registrar Devolución' : 'Registrar Ahorro'}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default SavingFormModal;
