import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import api from '../../config/api';
import { Button } from '../ui/Button';
import { Input, FormField } from '../ui/Input';
import { useUi } from '../../context/UiContext';
import { hoyISO } from '../../utils/fechas';
import {
    normalizarSocio, validarSocio, tasaADecimal, nombrePropio, limpiarCorreo,
    GENEROS, ESTATUS, CEDULA_MAX, NOMBRE_MAX, TEXTO_MAX, CORREO_MAX, TASA_MAX_PCT,
} from '../../utils/datosSocio';

// Campos editables del socio, espejo de ALLOWED_CLIENT_FIELDS en el backend.
//
// `porcentajePrestamo` (la tasa de perfil que usa el Simulador) estaba excluido
// con el argumento de que "se gestiona desde el flujo de préstamos". No es así:
// la tasa del préstamo desembolsado es histórica y propia de ese préstamo,
// mientras que esta es la del PERFIL del socio, la que el Simulador aplica a una
// solicitud nueva. Al faltar aquí, la única forma de tocarla era el formulario
// antiguo de /admin/clients — desde la ficha del socio no había manera.
//
// El formato de cada campo (cédula solo dígitos, nombres con mayúscula inicial,
// fechas, tasa…) es el mismo del alta y del servidor: utils/datosSocio.js.

const emptyErrors = {};

/**
 * Formulario de edición de un socio en modal. Validación inline con el slot
 * `error` de FormField. Hace PUT /admin/clients/:id y devuelve el socio
 * actualizado por onSaved.
 *
 * Props: open, client, onClose, onSaved
 */
const ClientForm = ({ open, client, onClose, onSaved }) => {
    const { toast } = useUi();
    const [form, setForm] = useState({});
    // El socio como se abrió: solo se valida lo que cambia respecto a esto.
    const [inicial, setInicial] = useState({});
    const [errors, setErrors] = useState(emptyErrors);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (client) {
            const cargado = {
                cedula: client.cedula ?? '',
                name: client.name ?? '',
                surname1: client.surname1 ?? '',
                surname2: client.surname2 ?? '',
                email: client.email ?? '',
                genero: client.genero ?? '',
                pais: client.pais ?? '',
                ciudad: client.ciudad ?? '',
                tipoCliente: client.tipoCliente ?? '',
                socioFundador: client.socioFundador ?? '',
                referido: client.referido ?? '',
                cargo: client.cargo ?? '',
                fechaIngreso: (client.fechaIngreso || '').toString().split('T')[0],
                fechaBaja: (client.fechaBaja || '').toString().split('T')[0],
                estatus: client.estatus ?? 'Activo',
                // Se guarda en decimal (0.015) y se edita en porcentaje (1.5),
                // igual que en el formulario de alta. El toFixed(4) evita que
                // 0.015 * 100 salga como 1.4999999999999998.
                porcentajePrestamo: client.porcentajePrestamo != null
                    ? String(parseFloat((client.porcentajePrestamo * 100).toFixed(4)))
                    : '',
            };
            setForm(cargado);
            setInicial(cargado);
            setErrors(emptyErrors);
        }
    }, [client, open]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose?.(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open, saving, onClose]);

    if (!open || !client) return null;

    const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

    const validate = () => {
        const datos = normalizarSocio(form);
        const e = validarSocio(datos, { hoy: hoyISO(), tasaEnPorcentaje: true, original: inicial });
        setForm(datos);
        setErrors(e);
        return Object.keys(e).length === 0 ? datos : null;
    };
    const alSalir = (k, formatear) => () => setForm(f => ({ ...f, [k]: formatear(f[k]) }));

    const handleSave = async () => {
        const datos = validate();
        if (!datos) return;
        setSaving(true);
        try {
            const payload = { ...datos };
            if (!payload.email?.trim()) payload.email = null;
            if (!payload.fechaBaja?.trim()) payload.fechaBaja = null;
            // De porcentaje a decimal (1.5 → 0.015). Vacío significa "sin tasa
            // asignada" (null), no 0% — que sería una tasa real de cero.
            payload.porcentajePrestamo = tasaADecimal(payload.porcentajePrestamo);
            const res = await api.put(`/admin/clients/${client.id}`, payload);
            toast.success('Socio actualizado.');
            onSaved?.(res.data);
            onClose?.();
        } catch (err) {
            const msg = err.response?.data?.error || 'No se pudo guardar el socio.';
            // Errores por campo del servidor (mismas llaves) o de unicidad
            if (err.response?.data?.errores) setErrors(err.response.data.errores);
            else if (/cédula|cedula/i.test(msg)) setErrors(e => ({ ...e, cedula: msg }));
            else if (/email|correo/i.test(msg)) setErrors(e => ({ ...e, email: msg }));
            else toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const inputCls = 'h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary';

    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !saving && onClose?.()} />
            <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-gray-100">
                <div className="sticky top-0 flex items-center justify-between border-b border-gray-100 bg-white/95 backdrop-blur px-6 py-4">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Editar socio</h3>
                        <p className="text-xs text-gray-500">{client.name} {client.surname1} · CC {client.cedula}</p>
                    </div>
                    <button onClick={() => !saving && onClose?.()} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField label="Cédula *" error={errors.cedula}>
                        <Input value={form.cedula} error={!!errors.cedula} inputMode="numeric" maxLength={CEDULA_MAX} onChange={(e) => set('cedula', e.target.value.replace(/\D/g, ''))} />
                    </FormField>
                    <FormField label="Nombre *" error={errors.name}>
                        <Input value={form.name} error={!!errors.name} maxLength={NOMBRE_MAX} onBlur={alSalir('name', nombrePropio)} onChange={(e) => set('name', e.target.value)} />
                    </FormField>
                    <FormField label="1er Apellido" error={errors.surname1}>
                        <Input value={form.surname1} error={!!errors.surname1} maxLength={NOMBRE_MAX} onBlur={alSalir('surname1', nombrePropio)} onChange={(e) => set('surname1', e.target.value)} />
                    </FormField>
                    <FormField label="2do Apellido" error={errors.surname2}>
                        <Input value={form.surname2} error={!!errors.surname2} maxLength={NOMBRE_MAX} onBlur={alSalir('surname2', nombrePropio)} onChange={(e) => set('surname2', e.target.value)} />
                    </FormField>
                    <FormField label="Correo" error={errors.email}>
                        <Input type="email" value={form.email} error={!!errors.email} maxLength={CORREO_MAX} onBlur={alSalir('email', limpiarCorreo)} onChange={(e) => set('email', e.target.value)} placeholder="socio@credifuturo.com" />
                    </FormField>
                    <FormField label="Género" error={errors.genero}>
                        {/* Era texto libre; en la base solo hay M y F, y el alta ofrece M/F/O. */}
                        <select className={inputCls} value={form.genero || ''} onChange={(e) => set('genero', e.target.value)}>
                            {!GENEROS.some(g => g.valor === form.genero) && <option value={form.genero || ''}>{form.genero || '—'}</option>}
                            {GENEROS.map(g => <option key={g.valor} value={g.valor}>{g.etiqueta}</option>)}
                        </select>
                    </FormField>
                    <FormField label="País" error={errors.pais}>
                        <Input value={form.pais} error={!!errors.pais} maxLength={NOMBRE_MAX} onBlur={alSalir('pais', nombrePropio)} onChange={(e) => set('pais', e.target.value)} />
                    </FormField>
                    <FormField label="Ciudad" error={errors.ciudad}>
                        <Input value={form.ciudad} error={!!errors.ciudad} maxLength={NOMBRE_MAX} onBlur={alSalir('ciudad', nombrePropio)} onChange={(e) => set('ciudad', e.target.value)} />
                    </FormField>
                    <FormField label="Tipo Cliente">
                        <Input value={form.tipoCliente} onChange={(e) => set('tipoCliente', e.target.value)} />
                    </FormField>
                    <FormField label="Socio Fundador">
                        <select className={inputCls} value={form.socioFundador} onChange={(e) => set('socioFundador', e.target.value)}>
                            <option value="">—</option>
                            <option value="SI">SI</option>
                            <option value="NO">NO</option>
                        </select>
                    </FormField>
                    <FormField label="Referido" error={errors.referido}>
                        <Input value={form.referido} error={!!errors.referido} maxLength={TEXTO_MAX} onBlur={alSalir('referido', nombrePropio)} onChange={(e) => set('referido', e.target.value)} />
                    </FormField>
                    <FormField label="Cargo" error={errors.cargo}>
                        <Input value={form.cargo} error={!!errors.cargo} maxLength={TEXTO_MAX} onBlur={alSalir('cargo', nombrePropio)} onChange={(e) => set('cargo', e.target.value)} />
                    </FormField>
                    <FormField label="Fecha Ingreso" error={errors.fechaIngreso}>
                        <Input type="date" value={form.fechaIngreso} error={!!errors.fechaIngreso} max={hoyISO()} onChange={(e) => set('fechaIngreso', e.target.value)} />
                    </FormField>
                    <FormField label="Fecha Baja" error={errors.fechaBaja}>
                        <Input type="date" value={form.fechaBaja} error={!!errors.fechaBaja} max={hoyISO()} onChange={(e) => set('fechaBaja', e.target.value)} />
                    </FormField>
                    <FormField label="Estatus" error={errors.estatus}>
                        <select className={inputCls} value={form.estatus} onChange={(e) => set('estatus', e.target.value)}>
                            {ESTATUS.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </FormField>
                    <FormField
                        label="% Interés Mensual — Tasa de Perfil (Simulador)"
                        error={errors.porcentajePrestamo}
                    >
                        <div className="relative">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                max={TASA_MAX_PCT}
                                inputMode="decimal"
                                value={form.porcentajePrestamo ?? ''}
                                onChange={(e) => set('porcentajePrestamo', e.target.value)}
                                placeholder="Ej: 1.5"
                                className="pr-8"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">%</span>
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1">
                            Tasa del perfil del socio, la que ve en el Simulador al pedir un préstamo nuevo. Déjala vacía si aún no tiene una asignada.
                        </p>
                    </FormField>
                </div>

                <div className="sticky bottom-0 flex justify-end gap-3 border-t border-gray-100 bg-white/95 backdrop-blur px-6 py-4">
                    <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
                    <Button variant="primary" onClick={handleSave} isLoading={saving}>Guardar cambios</Button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default ClientForm;
