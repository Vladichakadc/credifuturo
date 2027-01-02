import ListaMovil from '../ui/ListaMovil';
import { pesos } from '../../utils/pesos';
import { fechaCorta } from '../../utils/fechas';

// Los préstamos con cuotas pendientes, en el teléfono. La usan el Analizador y la capacidad de préstamo: su tabla de siete
// u ocho columnas se cortaba en 390 px. Mismas filas y mismo orden que la tabla.
export default function PrestamosVigentesMovil({ filas, orden, analysis }) {
    return (
        <div className="p-2 md:hidden print:hidden">
            <ListaMovil
                etiqueta="Préstamos con cuotas pendientes"
                filas={filas.map((l) => ({ ...l, id: l.idVm }))}
                orden={orden}
                aTarjeta={(l) => ({
                    titulo: l.idVm,
                    subtitulo: `${l.cuotasPendientesCount + l.cuotasMoraEPCount} cuotas por pagar${l.cuotas ? ` de ${l.cuotas}` : ''}`,
                    valor: <span className={l.enMoraEP ? 'text-red-600' : undefined}>{pesos(l.saldoPendiente)}</span>,
                    nota: 'saldo pendiente',
                    franja: l.enMoraEP ? '#fb7185' : 'transparent',
                    insignia: <>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${l.enMoraEP ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {l.enMoraEP ? `En mora: ${l.cuotasMoraEPCount} vencida(s)` : 'Al día'}
                        </span>
                        {l.aplicaCompromisoNoRetiro && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">No retirar ahorros</span>}
                    </>,
                    datos: [
                        { etiqueta: 'Prestado', valor: l.valorPrestado > 0 ? pesos(l.valorPrestado) : '—' },
                        { etiqueta: 'Suma de cuotas pendientes', valor: pesos(l.valorCuotasPendientes) },
                        { etiqueta: 'Interés mensual', valor: l.interesMensual > 0 ? `${l.interesMensual.toFixed(2)} %` : '—' },
                        ...(l.fechaUltimaCuota ? [{ etiqueta: 'Termina', valor: fechaCorta(l.fechaUltimaCuota) }] : []),
                    ],
                })}
            />
            <p className="mt-2 rounded-xl bg-gray-100 p-3 text-sm font-semibold text-gray-700">
                Total pendiente: {pesos(analysis.totalDeudaPendiente)} · en cuotas {pesos(analysis.prestamosVigentes.reduce((s, l) => s + l.valorCuotasPendientes, 0))}
            </p>
        </div>
    );
}
