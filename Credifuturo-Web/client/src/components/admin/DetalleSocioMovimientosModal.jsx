import { useEffect, useState } from 'react';
import Modal from '../ui/Modal';
import { Button } from '../ui/Button';
import api from '../../config/api';
import { pesos } from '../../utils/pesos';

// Segundo nivel de «Ahorros Mensuales por socio» y «Base Patrimonial por socio» (Vladi, 31 dic 2026): los movimientos
// que forman la cifra de un socio. Los trae el servidor con las mismas filas y el mismo valor bruto que la tarjeta,
// así que la suma de aquí es el valor de la fila del socio en la ventana de arriba.
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
// Las fechas son texto «AAAA-MM-DD»: se leen como texto, nunca como Date (un día-fecha pasa por la zona horaria y se corre).
const fechaCorta = (f) => {
    const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};
const periodo = (m) => (m.mes && m.anio ? `${MESES[m.mes - 1] || m.mes} ${m.anio}` : m.anio ? String(m.anio) : '—');

const DetalleSocioMovimientosModal = ({ tarjeta, socio, status, years, onClose }) => {
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let vivo = true;
        const anios = years && years.length ? `&years=${years.join(',')}` : '';
        api.get(`/admin/dashboard-stats/detalle-socios?tarjeta=${encodeURIComponent(tarjeta)}&clientId=${socio.clientId}&status=${encodeURIComponent(status || 'Todos')}${anios}`)
            .then((r) => { if (vivo) setDatos(r.data); })
            .catch((e) => { if (vivo) setError(e?.response?.data?.error || 'No se pudo cargar el detalle del socio.'); });
        return () => { vivo = false; };
    }, [tarjeta, socio.clientId, status, years]);

    const pie = (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Suma de {socio.nombre}</p>
                <p className="text-xl font-black text-gray-900 tabular-nums">{datos ? pesos(datos.total) : '…'}</p>
                {datos && <p className="text-[11px] text-gray-500">{datos.cantidad} {datos.cantidad === 1 ? 'movimiento' : 'movimientos'}</p>}
            </div>
            <Button onClick={onClose}>Cerrar</Button>
        </div>
    );

    return (
        <Modal onClose={onClose} title={socio.nombre} subtitle={`${tarjeta === 'aportes' ? 'Aportes iniciales' : 'Ahorros mensuales'} · C.C. ${socio.cedula || '—'}`} footer={pie} size="max-w-3xl">
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {!error && !datos && <div className="h-32 animate-pulse rounded-lg bg-gray-100" aria-label="Cargando movimientos" />}
            {datos && (datos.movimientos.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-500">Este socio no tiene movimientos con los filtros actuales.</p>
            ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-100">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
                            <tr>
                                <th className="px-3 py-2 font-semibold">Fecha de pago</th>
                                <th className="px-3 py-2 font-semibold">Periodo</th>
                                <th className="hidden px-3 py-2 font-semibold sm:table-cell">Id</th>
                                <th className="hidden px-3 py-2 font-semibold md:table-cell">Estado</th>
                                <th className="hidden px-3 py-2 font-semibold md:table-cell">Banco</th>
                                <th className="px-3 py-2 text-right font-semibold">Valor</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {datos.movimientos.map((m) => (
                                <tr key={m.id} className="hover:bg-gray-50/60">
                                    <td className="px-3 py-2 text-gray-700 tabular-nums">{fechaCorta(m.fecha)}</td>
                                    <td className="px-3 py-2 text-gray-700">{periodo(m)}</td>
                                    <td className="hidden px-3 py-2 text-gray-500 sm:table-cell">{m.idVm || '—'}</td>
                                    <td className="hidden px-3 py-2 text-gray-500 md:table-cell">{m.estado || '—'}</td>
                                    <td className="hidden px-3 py-2 text-gray-500 md:table-cell">{m.banco || '—'}</td>
                                    <td className="px-3 py-2 text-right font-semibold text-gray-900 tabular-nums">{pesos(m.valor)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
        </Modal>
    );
};

export default DetalleSocioMovimientosModal;
