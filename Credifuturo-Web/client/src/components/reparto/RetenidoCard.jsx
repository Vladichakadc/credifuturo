import React, { useEffect, useState } from 'react';
import { Archive, Loader2, AlertTriangle } from 'lucide-react';
import api from '../../config/api';
import { fmt } from '../../utils/savingsSeries';
const MESES = ['', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaCorta = (iso) => {
    if (!iso) return '';
    const [a, m, d] = String(iso).slice(0, 10).split('-');
    return `${Number(d)} ${MESES[Number(m)] || ''} ${a}`;
};
const reglaEnTexto = (f) => {
    const cuanto = f.tipo === 'porcentaje' ? `${String(Number(f.valor)).replace('.', ',')}%` : fmt(f.valor);
    return f.alcance === 'porSocio' ? `${cuanto} de cada socio` : `${cuanto} de la ganancia`;
};

/**
 * «Total retenido»: la suma de lo que el fondo dejó de repartir, leída de la
 * tabla RetencionesReparto (no recalculada en la pantalla).
 *
 * La regla de retención que se edita arriba es la de HOY y se sobrescribe; esta
 * tarjeta muestra lo que quedó REGISTRADO cada vez que el gerente guardó el
 * reparto: cuánto se retuvo, de qué ganancia, para qué destino y cuándo. Es la
 * cifra que se cita en un acta. Por eso enseña la resta completa —ganancia,
 * menos lo retenido, igual a lo que queda para repartir— y no solo el total.
 *
 * Si lo que se ve en vivo (la ganancia del año en curso sigue creciendo, o la
 * regla se cambió sin guardar) ya no coincide con lo registrado, se avisa: el
 * registro se pone al día al guardar el reparto o, solo, cuando el gerente abre la pantalla.
 *
 * `refrescar` cambia cuando PanelJunta acaba de registrar una retención, para
 * volver a leer la tabla sin recargar la página.
 */
export default function RetenidoCard({ anio, retenidoEnVivo = 0, gananciaEnVivo = null, refrescar = 0, esAnioActual = true, prevista = false }) {
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let vivo = true;
        api.get('/admin/reparto/retenciones')
            .then((r) => { if (vivo) { setDatos(r.data); setError(''); } })
            .catch((e) => { if (vivo) setError(e.response?.data?.error || 'No se pudo leer la reserva del fondo.'); });
        return () => { vivo = false; };
    }, [refrescar]);

    if (error) {
        return (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 text-xs text-gray-500 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-500" /> {error}
            </div>
        );
    }
    if (!datos) {
        return (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 flex justify-center">
                <Loader2 className="h-4 w-4 animate-spin text-gray-300" />
            </div>
        );
    }

    const delAnio = datos.porAnio.find((f) => f.anio === anio) || null;
    const otrosAnios = datos.porAnio.filter((f) => f.anio !== anio);
    // En el año en curso la tarjeta lee la MISMA ganancia que el resto de la
    // pantalla (la de hoy) y hace la resta con la regla de hoy, igual que el
    // servidor al registrar: retenido = mín(ganancia, retención + aportes).
    // Así no se queda congelada en la cifra del último «Guardar reparto».
    // Un año cerrado ya no cambia: se muestra tal como quedó registrado.
    const enVivo = esAnioActual && gananciaEnVivo != null;
    const vivo = enVivo ? (() => {
        const ganancia = Math.max(0, Math.round(Number(gananciaEnVivo) || 0));
        const montoRetenido = Math.min(ganancia, Math.max(0, Math.round(Number(retenidoEnVivo) || 0)));
        return { ganancia, montoRetenido, aRepartir: ganancia - montoRetenido };
    })() : null;
    const cifras = vivo || delAnio;
    const total = otrosAnios.reduce((s, f) => s + f.montoRetenido, 0) + (cifras ? cifras.montoRetenido : 0);
    const cuentaEsteAnio = Boolean(delAnio) || Boolean(vivo && vivo.montoRetenido > 0);
    const nAnios = otrosAnios.length + (cuentaEsteAnio ? 1 : 0);
    // El registro (lo que se cita en un acta) se pone al día solo cuando el
    // gerente abre esta pantalla; si aún no coincide con lo de hoy, se dice con sus cifras.
    const difiere = vivo && delAnio && (vivo.ganancia !== delAnio.ganancia || vivo.montoRetenido !== delAnio.montoRetenido);

    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                    <div className="bg-slate-100 rounded-lg p-1.5"><Archive className="h-4 w-4 text-slate-600" /></div>
                    <div>
                        <h3 className="text-sm font-bold text-gray-800">
                            Total en reserva{nAnios > 1 && <span className="font-normal text-gray-400"> · todos los años</span>}
                        </h3>
                        <p className="text-[11px] text-gray-500">{vivo ? `Lo que el fondo guarda antes de repartir, con la ganancia de hoy${otrosAnios.length ? ' y lo registrado en años cerrados' : ''}.` : 'Lo que el fondo guardó antes de repartir, tal como quedó registrado.'}</p>
                    </div>
                </div>
                <div className="text-right">
                    <p className="text-2xl font-black tabular-nums text-slate-800 leading-none">{fmt(total)}</p>
                    <p className="text-[10px] text-gray-400 mt-1">
                        {nAnios === 0 ? 'Nada en reserva todavía'
                            : nAnios === 1 ? `en ${cuentaEsteAnio ? anio : otrosAnios[0].anio}`
                                : `en ${nAnios} años`}
                    </p>
                </div>
            </div>

            {cifras ? (
                <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Ganancia {anio}</p>
                            <p className="text-sm font-black tabular-nums text-gray-800">{fmt(cifras.ganancia)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">− Reserva</p>
                            <p className="text-sm font-black tabular-nums text-amber-700">{fmt(cifras.montoRetenido)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">= Para repartir</p>
                            <p className="text-sm font-black tabular-nums text-emerald-700">{fmt(cifras.aRepartir)}</p>
                        </div>
                    </div>
                    {delAnio ? (
                        <p className="text-[11px] text-gray-600 mt-2">
                            <strong>Para:</strong> {delAnio.destino || <em className="text-gray-400">sin escribir para qué es</em>}
                            <span className="text-gray-400"> · {reglaEnTexto(delAnio)} · registrado el {fechaCorta(delAnio.fechaRegistro)}</span>
                        </p>
                    ) : (
                        <p className="text-[11px] text-gray-500 mt-2">{prevista ? `La reserva de ${anio} se aplica al final del año: hoy no se descuenta nada.` : `Cifras de hoy. Aún no hay reserva registrada para ${anio}: se registra sola cuando el gerente abre esta pantalla.`}</p>
                    )}
                    {difiere && (
                        <p className="text-[11px] text-slate-600 bg-slate-100 rounded-lg px-2 py-1 mt-2">
                            En el registro del {fechaCorta(delAnio.fechaRegistro)} quedó una ganancia de {fmt(delAnio.ganancia)} y
                            {' '}{fmt(delAnio.montoRetenido)} en reserva. Arriba van las cifras de hoy; el registro se pone al día
                            solo cada vez que el gerente abre esta pantalla.
                        </p>
                    )}
                </div>
            ) : (
                <p className="mt-3 text-[11px] text-gray-500">
                    No hay reserva registrada para {anio}. Se registra cuando el gerente guarda el reparto con un valor o % para la reserva.
                </p>
            )}

            {otrosAnios.length > 0 && (
                <ul className="mt-3 divide-y divide-gray-100 text-[11px]">
                    {otrosAnios.map((f) => (
                        <li key={f.anio} className="flex items-baseline justify-between gap-2 py-1.5">
                            <span className="text-gray-600"><strong>{f.anio}</strong> · {f.destino || 'sin escribir para qué es'}</span>
                            <span className="tabular-nums font-bold text-gray-800">{fmt(f.montoRetenido)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
