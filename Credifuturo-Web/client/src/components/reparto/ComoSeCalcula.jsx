import { pesos } from '../../utils/pesos';

// «Cómo se calcula» del Reparto de Utilidades. Es el mismo texto para la Junta y para el socio (MiRepartoPage), así
// que vive en un solo sitio.
export default function ComoSeCalcula({ dias = 365, totalRetenido = 0 }) {
    return (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
            <h2 className="font-bold text-sm text-gray-800 mb-2">Cómo se calcula</h2>
            <p className="text-xs text-gray-600 leading-relaxed">
                Cada ahorro se multiplica por los <strong>días que ese dinero alcanza a trabajar</strong> en el año,
                dividido entre los {dias} días del año. Es el método con el que los bancos y las entidades de
                ahorro reparten rendimientos. La suma de todo eso es tu <strong>capital ponderado</strong>; tu
                participación es tu capital ponderado dividido por el de todos, y tu parte es esa participación
                aplicada a la ganancia del fondo.
            </p>
            <ul className="mt-3 space-y-1.5 text-[11px] text-gray-500 leading-snug">
                <li>· El peso baja <strong>día a día</strong>, no mes a mes: el 1 de enero pesa 100%, el 1 de abril 75%, el <strong>1 de julio 50%</strong>, el 1 de octubre 25% y el 31 de diciembre 0%. Abonar el 1 de un mes rinde más que abonarlo el 30, porque el fondo tiene ese dinero rindiendo desde el día que entra.</li>
                <li>· Se usa la <strong>fecha de pago</strong> de cada abono, no el mes que acredita. Quien paga en enero las cuotas de todo el año tiene ese dinero trabajando desde enero, y así se cuenta.</li>
                <li>· El <strong>aporte inicial cuenta como capital</strong>: ese dinero también está en el fondo prestándose.</li>
                <li>· Lo que traías de años anteriores y <strong>no retiraste</strong> pesa el año completo, porque estuvo desde el primer día.</li>
                <li>· Un retiro —total o parcial— <strong>descuenta con el peso de su propio mes</strong>: hasta ese mes ese dinero sí estuvo trabajando.</li>
                <li>· Las <strong>utilidades que el fondo te abonó</strong> cuentan como capital tuyo <strong>siempre y cuando no retires</strong> tus ahorros durante el año. Si retiras —total o parcialmente— dejan de contar en este reparto.</li>
                <li>· Si un socio tiene una <strong>cuota de ahorro atrasada</strong>, su penalización se descuenta de su utilidad (nunca más de lo que le corresponde) y esa plata se suma a lo que se reparte entre todos. La cuota atrasada sigue pendiente.</li>
                <li>· Con el <strong>Aporte Anual</strong>, el socio puede dejar parte de su utilidad como aporte del año siguiente: el resto queda en su ahorro como distribución. Es un movimiento interno, no entra ni sale plata de la caja.</li>
                <li>· Los pesos que sobran del redondeo se reparten uno a uno, así que la suma de todas las partes da exactamente lo que se reparte, sin sobrar ni faltar un peso.</li>
                {totalRetenido > 0 && (
                    <li>· De la ganancia, <strong>{pesos(totalRetenido)}</strong> se quedan en el fondo y se reparte el resto. Ahí está la <strong>reserva del fondo</strong>: lo que se guarda para sus gastos antes de repartir. No sale de tu ahorro.</li>
                )}
            </ul>
        </div>
    );
}
