import { CalendarDays } from 'lucide-react';
import { pesos } from '../../utils/pesos';
import { COLOR_CONCEPTO, COLOR_MARCA } from '../../utils/graficos';

/**
 * Plan de pagos de la solicitud: una fila por cuota con cuánto va a capital,
 * cuánto es interés y cuánto se paga en total.
 *
 * Reemplaza, en «Solicitud de Préstamos», a la tabla «Lista Estado Préstamos» del
 * admin. Esa tabla sirve para seguir cuotas reales (filtros, estado, valor
 * pagado) y en una simulación dejaba dos dudas sin responder: si el «Valor
 * cuota» ya traía el interés y cuánto de cada cuota era capital. Aquí las tres
 * columnas están a la vista y la fila de totales cierra la cuenta:
 * capital (= el monto pedido) + intereses = total a pagar.
 *
 * `plan` es el resultado de planDePagos (utils/planPagos.js).
 */

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaCorta = (iso) => {
    const [a, m, d] = String(iso).split('-').map(Number);
    return `${d} ${MESES[m - 1]} ${a}`;
};

const COLOR_CAPITAL = COLOR_CONCEPTO.prestamo.hex; // lo prestado: azul de «préstamo»
const COLOR_INTERES = COLOR_MARCA.oro;            // lo que cuesta: tono oscuro del dorado

const Punto = ({ color }) => <span className="inline-block h-2 w-2 rounded-sm shrink-0" style={{ background: color }} aria-hidden="true" />;

export default function PlanPagosTabla({ plan, paso = null }) {
    if (!plan) return null;
    const primera = plan.filas[0];

    return (
        <section aria-labelledby="plan-pagos-titulo" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                    <h2 id="plan-pagos-titulo" className="text-base font-bold text-gray-900 flex items-center gap-2">
                        {paso
                            ? <span className="h-6 w-6 rounded-full bg-brand-primary text-white text-xs font-bold flex items-center justify-center" aria-hidden="true">{paso}</span>
                            : <CalendarDays className="h-4 w-4 text-brand-primary" />}
                        Revisa tu plan de pagos
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                        {pesos(plan.monto)} en {plan.cuotas} cuota{plan.cuotas !== 1 ? 's' : ''} mensual{plan.cuotas !== 1 ? 'es' : ''} al {(plan.tasaMensual * 100).toFixed(1).replace('.', ',')} % mensual
                    </p>
                </div>
            </div>

            {/* Cómo se forma cada cuota, con las cifras de la primera */}
            <div className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 mb-4 text-sm text-gray-700 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-gray-900">Cada cuota = abono a capital + interés.</span>
                <span className="text-gray-600">
                    La primera: <b className="tabular-nums" style={{ color: COLOR_CAPITAL }}>{pesos(primera.capital)}</b>
                    {' + '}<b className="tabular-nums" style={{ color: COLOR_INTERES }}>{pesos(primera.interes)}</b>
                    {' = '}<b className="tabular-nums text-gray-900">{pesos(primera.cuota)}</b>.
                </span>
                <span className="text-gray-500 text-xs basis-full">
                    El abono a capital es el mismo todos los meses; el interés se calcula sobre lo que aún debes, por eso la cuota baja.
                </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-100 max-h-[520px] overflow-y-auto">
                <table className="w-full min-w-[720px] text-xs border-collapse">
                    <caption className="sr-only">Plan de pagos cuota a cuota: abono a capital, interés y cuota a pagar</caption>
                    <thead className="sticky top-0 z-10 bg-gray-50 text-gray-600 border-b border-gray-200">
                        <tr className="text-left">
                            <th scope="col" className="px-3 py-2.5 font-semibold sticky left-0 bg-gray-50">Cuota</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">Fecha estimada</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Debes antes de pagar</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5"><Punto color={COLOR_CAPITAL} />Abono a capital</span>
                            </th>
                            <th scope="col" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5"><Punto color={COLOR_INTERES} />Interés</span>
                            </th>
                            <th scope="col" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap text-gray-900">Cuota a pagar</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Debes después</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {plan.filas.map((f) => (
                            <tr key={f.n} className="hover:bg-brand-primary/5">
                                <th scope="row" className="px-3 py-2 font-semibold text-gray-700 whitespace-nowrap tabular-nums sticky left-0 bg-white">
                                    {f.n} de {plan.cuotas}
                                </th>
                                <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                                <td className="px-3 py-2 text-right text-gray-500 tabular-nums">{pesos(f.saldoInicial)}</td>
                                <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR_CAPITAL }}>{pesos(f.capital)}</td>
                                <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR_INTERES }}>{pesos(f.interes)}</td>
                                <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900 bg-gray-50/70">{pesos(f.cuota)}</td>
                                <td className="px-3 py-2 text-right text-gray-500 tabular-nums">{pesos(f.saldoFinal)}</td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-white border-t-2 border-gray-200">
                        <tr>
                            <th scope="row" colSpan={3} className="px-3 py-2.5 text-left font-bold text-gray-900 sticky left-0 bg-white">Total del crédito</th>
                            <td className="px-3 py-2.5 text-right tabular-nums font-bold" style={{ color: COLOR_CAPITAL }}>{pesos(plan.totalCapital)}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-bold" style={{ color: COLOR_INTERES }}>{pesos(plan.totalInteres)}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-black text-gray-900 bg-gray-50/70">{pesos(plan.totalAPagar)}</td>
                            <td className="px-3 py-2.5 text-right text-gray-500 tabular-nums">{pesos(0)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            <p className="text-[11px] text-gray-500 mt-2 leading-snug">
                Las fechas cuentan desde hoy; las reales se fijan con el día del desembolso (nunca antes del 10 de cada mes).
                Los valores se muestran sin centavos, por eso una fila puede diferir en $1 de la suma a la vista; los totales son exactos.
            </p>
        </section>
    );
}
