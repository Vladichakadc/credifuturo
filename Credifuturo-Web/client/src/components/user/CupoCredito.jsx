import { fmt } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, repartoDelCupo } from '../../utils/graficos';
import { BarraSegmentada } from '../charts/ChartKit';

// El cupo máximo (3× tu ahorro) partido en lo que YA debes y lo que AÚN puedes pedir: una barra segmentada alta (un todo
// en dos partes) con sus porcentajes y una leyenda con las cifras. Deuda en el azul de «préstamo»; disponible en el
// verde de la marca (par validado: ΔE 27 bajo daltonismo, contraste ≥ 3:1). Rellenos sólidos, sin degradado.
export default function CupoCredito({ cupo, deuda }) {
    const r = repartoDelCupo(cupo, deuda);
    if (r.sinCupo) {
        return <p className="text-xs text-gray-500 mt-3 leading-snug">Aún no tienes ahorro que respalde un cupo. {r.excedido > 0 && <>Tu deuda actual es <b className="text-gray-800">{fmt(r.excedido)}</b>.</>}</p>;
    }
    return (
        <div className="mt-3">
            <BarraSegmentada formato={fmt}
                ariaLabel={`Del cupo de ${fmt(r.cupo)}, ${r.pctDeuda.toFixed(0)} por ciento ya está en deuda y ${r.pctDisponible.toFixed(0)} por ciento está disponible`}
                partes={[
                    { clave: 'deuda', etiqueta: 'Ya debes', valor: r.deuda, color: COLOR_CONCEPTO.prestamo.hex },
                    { clave: 'disponible', etiqueta: 'Disponible', valor: r.disponible, color: COLOR_MARCA.primario },
                ]} />
            <p className="text-[11px] text-gray-500 mt-2">Cupo total (3× tu ahorro): <b className="text-gray-800">{fmt(r.cupo)}</b></p>
            {r.excedido > 0 && <p className="text-[11px] text-red-700 font-semibold mt-1">Tu deuda supera el cupo en {fmt(r.excedido)}: por ahora no hay cupo disponible.</p>}
        </div>
    );
}
