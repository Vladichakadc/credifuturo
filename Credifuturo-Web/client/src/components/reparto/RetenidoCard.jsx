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
 * registro se pone al día al volver a guardar el reparto.
 *
 * `refrescar` cambia cuando PanelJunta acaba de registrar una retención, para
 * volver a leer la tabla sin recargar la página.
 */
export default function RetenidoCard({ anio, retenidoEnVivo = 0, refrescar = 0, esAnioActual = true }) {
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let vivo = true;
        api.get('/admin/reparto/retenciones')
            .then((r) => { if (vivo) { setDatos(r.data); setError(''); } })
            .catch((e) => { if (vivo) setError(e.response?.data?.error || 'No se pudo leer lo retenido.'); });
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
    // Solo se compara en el año en curso: la cifra «en vivo» sale siempre de la
    // ganancia de HOY, así que frente al registro de un año cerrado siempre
    // diferiría, y el aviso de «se actualiza al volver a guardar» sería falso —
    // un año cerrado ya no se puede volver a registrar.
    const difiere = esAnioActual && delAnio && Math.round(retenidoEnVivo) !== delAnio.montoRetenido;
    const otrosAnios = datos.porAnio.filter((f) => f.anio !== anio);

    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                    <div className="bg-slate-100 rounded-lg p-1.5"><Archive className="h-4 w-4 text-slate-600" /></div>
                    <div>
                        <h3 className="text-sm font-bold text-gray-800">
                            Total retenido{datos.porAnio.length > 1 && <span className="font-normal text-gray-400"> · todos los años</span>}
                        </h3>
                        <p className="text-[11px] text-gray-500">Lo descontado antes de repartir, tal como quedó registrado.</p>
                    </div>
                </div>
                <div className="text-right">
                    <p className="text-2xl font-black tabular-nums text-slate-800 leading-none">{fmt(datos.totalRetenido)}</p>
                    <p className="text-[10px] text-gray-400 mt-1">
                        {datos.porAnio.length === 0 ? 'Nada registrado todavía'
                            : datos.porAnio.length === 1 ? `en ${datos.porAnio[0].anio}`
                                : `en ${datos.porAnio.length} años`}
                    </p>
                </div>
            </div>

            {delAnio ? (
                <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Ganancia {anio}</p>
                            <p className="text-sm font-black tabular-nums text-gray-800">{fmt(delAnio.ganancia)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">− Retenido</p>
                            <p className="text-sm font-black tabular-nums text-amber-700">{fmt(delAnio.montoRetenido)}</p>
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">= Para repartir</p>
                            <p className="text-sm font-black tabular-nums text-emerald-700">{fmt(delAnio.aRepartir)}</p>
                        </div>
                    </div>
                    <p className="text-[11px] text-gray-600 mt-2">
                        <strong>Destino:</strong> {delAnio.destino || <em className="text-gray-400">sin destino escrito</em>}
                        <span className="text-gray-400"> · {reglaEnTexto(delAnio)} · registrado el {fechaCorta(delAnio.fechaRegistro)}</span>
                    </p>
                    {difiere && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2 py-1 mt-2">
                            Con la ganancia y la regla de hoy se retendrían {fmt(retenidoEnVivo)}. El registro se actualiza
                            cuando el gerente vuelve a guardar el reparto.
                        </p>
                    )}
                </div>
            ) : (
                <p className="mt-3 text-[11px] text-gray-500">
                    No hay retención registrada para {anio}. Se registra cuando el gerente guarda el reparto con un valor o % a descontar.
                </p>
            )}

            {otrosAnios.length > 0 && (
                <ul className="mt-3 divide-y divide-gray-100 text-[11px]">
                    {otrosAnios.map((f) => (
                        <li key={f.anio} className="flex items-baseline justify-between gap-2 py-1.5">
                            <span className="text-gray-600"><strong>{f.anio}</strong> · {f.destino || 'sin destino escrito'}</span>
                            <span className="tabular-nums font-bold text-gray-800">{fmt(f.montoRetenido)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
