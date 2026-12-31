import { useEffect, useMemo, useState } from 'react';
import { Search, ExternalLink } from 'lucide-react';
import Modal from '../ui/Modal';
import { Button } from '../ui/Button';
import DetalleSocioMovimientosModal from './DetalleSocioMovimientosModal';
import api from '../../config/api';
import { pesos } from '../../utils/pesos';

// Ventana de detalle de una tarjeta del Panel Principal (Vladi, 31 dic 2026): el valor de cada socio y la suma total.
// Las cifras las calcula el servidor (GET /admin/dashboard-stats/detalle-socios) con los mismos filtros y definiciones
// que la tarjeta, así que el total de aquí es el de la tarjeta, al peso. Solo admin: lleva nombres y cédulas.
const normaliza = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const DetalleTarjetaModal = ({ tarjeta, titulo, subtitulo, status, years, icono, onVerLista, onClose }) => {
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState(null);
    const [buscar, setBuscar] = useState('');
    const [socioAbierto, setSocioAbierto] = useState(null);
    // Solo ahorros y aportes tienen segundo nivel: son los que se componen de movimientos del socio.
    const conMovimientos = tarjeta === 'ahorros' || tarjeta === 'aportes';

    useEffect(() => {
        let vivo = true;
        const anios = years && years.length ? `&years=${years.join(',')}` : '';
        api.get(`/admin/dashboard-stats/detalle-socios?tarjeta=${encodeURIComponent(tarjeta)}&status=${encodeURIComponent(status || 'Todos')}${anios}`)
            .then((r) => { if (vivo) setDatos(r.data); })
            .catch((e) => { if (vivo) setError(e?.response?.data?.error || 'No se pudo cargar el detalle.'); });
        return () => { vivo = false; };
    }, [tarjeta, status, years]);

    const filas = useMemo(() => {
        const q = normaliza(buscar);
        const todas = datos?.socios || [];
        return q ? todas.filter((s) => normaliza(`${s.nombre} ${s.cedula}`).includes(q)) : todas;
    }, [datos, buscar]);

    const esCantidad = datos?.tipo === 'cantidad';
    const esAlDia = datos?.tipo === 'alDia';
    const totalVisible = filas.reduce((t, s) => t + (s.valor || 0), 0);
    const filtrado = buscar.trim() !== '' && datos && filas.length !== datos.socios.length;

    const pie = (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                    {esCantidad ? 'Total de socios' : esAlDia ? `Abonado este mes · ${datos?.alDia ?? 0} de ${datos?.cantidad ?? 0} al día` : 'Suma total de la tarjeta'}
                </p>
                <p className="text-xl font-black text-gray-900 tabular-nums">
                    {!datos ? '…' : esCantidad ? datos.total : pesos(datos.total)}
                </p>
                {filtrado && <p className="text-[11px] text-gray-500">Lo que ves ({filas.length}): {esCantidad ? filas.length : pesos(totalVisible)}</p>}
            </div>
            <div className="flex gap-2">
                {onVerLista && <Button variant="secondary" onClick={onVerLista}><ExternalLink className="mr-1.5 h-4 w-4" />Ver lista completa</Button>}
                <Button onClick={onClose}>Cerrar</Button>
            </div>
        </div>
    );

    return (
        <>
        {/* Con el detalle de un socio encima, Escape y la X cierran solo esa ventana: la de abajo no debe irse con ella. */}
        <Modal onClose={socioAbierto ? () => {} : onClose} title={titulo} subtitle={subtitulo} icon={icono} footer={pie} size="max-w-3xl">
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {!error && !datos && <div className="h-40 animate-pulse rounded-lg bg-gray-100" aria-label="Cargando detalle" />}
            {datos && (
                <div className="space-y-3">
                    <label className="relative block">
                        <span className="sr-only">Buscar socio</span>
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre o cédula"
                            className="h-10 w-full rounded-lg border border-gray-200 pl-9 pr-3 text-sm outline-none focus:border-brand-primary" />
                    </label>
                    {conMovimientos && filas.length > 0 && <p className="text-[11px] text-gray-500">Pulsa Enter (o toca) sobre un socio para ver los movimientos que forman su suma.</p>}
                    {filas.length === 0 ? (
                        <p className="py-8 text-center text-sm text-gray-500">{datos.socios.length === 0 ? 'Ningún socio aporta a esta tarjeta con los filtros actuales.' : 'Ningún socio coincide con la búsqueda.'}</p>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border border-gray-100">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
                                    <tr>
                                        <th className="px-3 py-2 font-semibold">#</th>
                                        <th className="px-3 py-2 font-semibold">Socio</th>
                                        <th className="hidden px-3 py-2 font-semibold sm:table-cell">Cédula</th>
                                        {(esCantidad || esAlDia) && <th className="px-3 py-2 font-semibold">{esAlDia ? 'Ahorro del mes' : 'Estatus'}</th>}
                                        {!esCantidad && !esAlDia && <th className="px-3 py-2 text-right font-semibold">Cuotas / mov.</th>}
                                        {!esCantidad && <th className="px-3 py-2 text-right font-semibold">{esAlDia ? 'Abonado' : 'Valor'}</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {filas.map((s, i) => (
                                        <tr key={s.clientId}
                                            {...(conMovimientos ? {
                                                tabIndex: 0, role: 'button', 'aria-label': `Ver movimientos de ${s.nombre}`,
                                                onClick: () => setSocioAbierto(s),
                                                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSocioAbierto(s); } },
                                            } : {})}
                                            className={conMovimientos ? 'cursor-pointer hover:bg-gray-50/60 focus:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary' : 'hover:bg-gray-50/60'}>
                                            <td className="px-3 py-2 text-gray-400 tabular-nums">{i + 1}</td>
                                            <td className="px-3 py-2 font-medium text-gray-900">{s.nombre}</td>
                                            <td className="hidden px-3 py-2 text-gray-500 tabular-nums sm:table-cell">{s.cedula}</td>
                                            {(esCantidad || esAlDia) && (
                                                <td className="px-3 py-2">
                                                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.estatus === 'Falta abonar' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>{s.estatus}</span>
                                                </td>
                                            )}
                                            {!esCantidad && !esAlDia && <td className="px-3 py-2 text-right text-gray-500 tabular-nums">{s.n}</td>}
                                            {!esCantidad && <td className="px-3 py-2 text-right font-semibold text-gray-900 tabular-nums">{pesos(s.valor)}</td>}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
        </Modal>
        {socioAbierto && (
            <DetalleSocioMovimientosModal tarjeta={tarjeta} socio={socioAbierto} status={status} years={years} onClose={() => setSocioAbierto(null)} />
        )}
        </>
    );
};

export default DetalleTarjetaModal;
