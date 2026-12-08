import { fmt } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, repartoDelCupo } from '../../utils/graficos';

// El cupo máximo (3× tu ahorro) partido en lo que YA debes y lo que AÚN puedes pedir. Antes solo se pintaba lo
// disponible y la deuda era un número suelto debajo; una barra con las dos partes se lee de un vistazo y la suma
// siempre cierra con el cupo. Deuda en el azul de «préstamo»; disponible en el verde de la marca.
export default function CupoCredito({ cupo, deuda }) {
    const r = repartoDelCupo(cupo, deuda);
    if (r.sinCupo) {
        return <p className="text-xs text-gray-500 mt-3 leading-snug">Aún no tienes ahorro que respalde un cupo. {r.excedido > 0 && <>Tu deuda actual es <b className="text-gray-700">{fmt(r.excedido)}</b>.</>}</p>;
    }
    return (
        <div className="mt-3">
            <div className="flex h-7 rounded-lg overflow-hidden bg-gray-100" role="img"
                aria-label={`Del cupo de ${fmt(r.cupo)}, ${r.pctDeuda.toFixed(0)} por ciento ya está en deuda y ${r.pctDisponible.toFixed(0)} por ciento está disponible`}>
                {r.pctDeuda > 0 && (
                    <div style={{ width: `${r.pctDeuda}%`, background: COLOR_CONCEPTO.prestamo.hex }} className="flex items-center justify-center text-[11px] font-black text-white">
                        {r.pctDeuda >= 14 ? `${r.pctDeuda.toFixed(0)} %` : ''}
                    </div>
                )}
                {r.pctDisponible > 0 && (
                    <div style={{ width: `${r.pctDisponible}%`, background: `linear-gradient(90deg, ${COLOR_MARCA.primario}, ${COLOR_MARCA.lima})` }} className="flex items-center justify-center text-[11px] font-black text-white">
                        {r.pctDisponible >= 14 ? `${r.pctDisponible.toFixed(0)} %` : ''}
                    </div>
                )}
            </div>
            <dl className="grid grid-cols-3 gap-2 mt-2 text-[11px]">
                <div><dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_CONCEPTO.prestamo.hex }} />Ya debes</dt><dd className="font-black font-mono tabular-nums text-gray-800">{fmt(r.deuda)}</dd></div>
                <div><dt className="flex items-center gap-1 text-gray-500"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_MARCA.primario }} />Disponible</dt><dd className="font-black font-mono tabular-nums text-gray-800">{fmt(r.disponible)}</dd></div>
                <div><dt className="text-gray-500">Cupo 3× tu ahorro</dt><dd className="font-black font-mono tabular-nums text-gray-800">{fmt(r.cupo)}</dd></div>
            </dl>
            {r.excedido > 0 && <p className="text-[11px] text-red-600 font-semibold mt-1.5">Tu deuda supera el cupo en {fmt(r.excedido)}: por ahora no hay cupo disponible.</p>}
        </div>
    );
}
