import { CalendarCheck, BarChart3, PieChart, ShieldCheck, ShieldAlert } from 'lucide-react';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { pctCo } from '../../utils/repartoIndicadores';
import { fmtVariacion } from '../../utils/fondoIndicadores';

const pct1 = (x) => `${(Number(x) || 0).toFixed(1).replace('.', ',')}%`;

const Caja = ({ icono: Icono, etiqueta, ayuda, children }) => (
    <div title={ayuda} className="rounded-xl border border-gray-100 bg-gray-50/60 px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-gray-400">
            <Icono className="h-3.5 w-3.5" />
            <span className="text-[10px] font-black uppercase tracking-wider">{etiqueta}</span>
        </div>
        {children}
    </div>
);

const Valor = ({ children, color = 'text-gray-900' }) =>
    <p className={`text-xl font-black mt-0.5 tabular-nums leading-tight ${color}`}>{children}</p>;

const Pie = ({ children, aviso = false }) =>
    <p className={`text-[10px] leading-snug tabular-nums ${aviso ? 'text-amber-600 font-bold' : 'text-gray-500'}`}>{children}</p>;

const COLOR_FUENTE = { intereses: 'bg-brand-primary', nu: 'bg-brand-gold', mora: 'bg-gray-400' };
const NIVEL = {
    bajo: { texto: 'riesgo bajo', color: 'text-emerald-600' },
    aceptable: { texto: 'riesgo aceptable', color: 'text-blue-600' },
    atencion: { texto: 'requiere atención', color: 'text-red-600' },
};

/**
 * «Cómo va el año del fondo»: cuatro tarjetas de la vista de administración
 * del reparto. Los datos llegan ya preparados por utils/repartoFondo.js, que a
 * su vez los toma de las mismas fuentes que el Panel Principal y el Ejecutivo.
 *
 * Solo tienen sentido para el año en curso: la proyección, el comparativo y la
 * mora se miden hoy. En un año cerrado se dice en una línea, en vez de pintar
 * cifras de este año bajo el selector de otro.
 */
export default function TarjetasFondo({ datos, esAnioActual = true, anioActual }) {
    if (!esAnioActual) {
        return (
            <p className="text-[11px] text-gray-500">
                La proyección, el comparativo y el riesgo miden el año en curso. Para verlos, elige {anioActual} arriba.
            </p>
        );
    }
    if (!datos) {
        return <p className="text-[11px] text-gray-500">No se pudieron leer los indicadores del fondo. Prueba con el botón de actualizar.</p>;
    }
    const { proyeccion: py, comparativo: cp, fuentes, riesgo } = datos;
    const nivel = NIVEL[riesgo.nivel];

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1 · Proyección al cierre */}
            <Caja icono={CalendarCheck} etiqueta="Proyección al cierre"
                ayuda={py ? `Escenario prudente de la proyección del Panel de Administración: supone que se cobra el ${py.recaudoPrudentePct}% de los intereses que faltan este año.` : undefined}>
                {py ? (
                    <>
                        <Valor color="text-brand-primary">{fmtCorto(py.prudente)}</Valor>
                        <Pie>{fmt(py.prudente)} al 31 de diciembre, en el escenario prudente</Pie>
                        {py.rentabilidad != null && <Pie>rendiría {pctCo(py.rentabilidad)} sobre el capital del año</Pie>}
                        {py.optimista > py.prudente && <Pie>hasta {fmtCorto(py.optimista)} si el cobro mejora</Pie>}
                    </>
                ) : (
                    <>
                        <Valor>—</Valor>
                        <Pie>El Panel Ejecutivo no cargó, así que no hay proyección por ahora.</Pie>
                    </>
                )}
            </Caja>

            {/* 2 · Comparativo con el año anterior */}
            <Caja icono={BarChart3} etiqueta={`Frente a ${cp.anioPrev}`}
                ayuda={`Ganancia de este año comparada con la de ${cp.anioPrev} a la misma altura del calendario: su total repartido en los días que llevamos, la misma regla del Panel Principal.`}>
                {cp.sinDatos ? (
                    <>
                        <Valor>—</Valor>
                        <Pie>No hay ganancia registrada de {cp.anioPrev} para comparar.</Pie>
                    </>
                ) : cp.prematura ? (
                    <>
                        <Valor>—</Valor>
                        <Pie>Todavía es pronto en el año para comparar.</Pie>
                        <Pie>{cp.anioPrev} cerró en {fmt(cp.gananciaPrev)}</Pie>
                    </>
                ) : (
                    <>
                        <Valor color={cp.variacion != null && cp.variacion < 0 ? 'text-red-600' : 'text-emerald-600'}>{fmtVariacion(cp.variacion)}</Valor>
                        {cp.diferencia != null && (
                            <Pie>{fmt(Math.abs(cp.diferencia))} {cp.diferencia >= 0 ? 'más' : 'menos'} que a esta altura de {cp.anioPrev}</Pie>
                        )}
                        <Pie>{cp.anioPrev} cerró en {fmt(cp.gananciaPrev)}</Pie>
                        {cp.cierreVsPrev != null && <Pie>el cierre prudente quedaría {fmtVariacion(cp.cierreVsPrev)} frente a ese año</Pie>}
                    </>
                )}
            </Caja>

            {/* 3 · De dónde sale la ganancia */}
            <Caja icono={PieChart} etiqueta="De dónde sale la ganancia"
                ayuda="Las tres fuentes que suman la Ganancia del fondo de arriba.">
                {fuentes.total > 0 && (
                    <div className="flex h-2 rounded-full overflow-hidden bg-gray-200 mt-2 mb-1.5">
                        {fuentes.filas.filter(f => f.valor > 0).map(f => (
                            <div key={f.clave} className={COLOR_FUENTE[f.clave]} style={{ width: `${f.parte * 100}%` }} />
                        ))}
                    </div>
                )}
                <div className="space-y-0.5 mt-1">
                    {fuentes.filas.map(f => (
                        <div key={f.clave} className="flex items-center gap-1.5 text-[11px] tabular-nums">
                            <span className={`h-2 w-2 rounded-full flex-shrink-0 ${COLOR_FUENTE[f.clave]}`} />
                            <span className="text-gray-600 flex-1 truncate">{f.etiqueta}</span>
                            <span className="font-bold text-gray-800">{fmtCorto(f.valor)}</span>
                            <span className="text-gray-400 w-10 text-right">{pctCo(f.parte, 0)}</span>
                        </div>
                    ))}
                </div>
                <Pie aviso={fuentes.aproximado}>
                    {fuentes.aproximado
                        ? 'Aproximación: el Panel Ejecutivo no cargó.'
                        : `Suman ${fmt(fuentes.total)}, la ganancia del fondo.`}
                </Pie>
            </Caja>

            {/* 4 · Riesgo que afecta la ganancia */}
            <Caja icono={riesgo.nivel === 'atencion' ? ShieldAlert : ShieldCheck} etiqueta="Riesgo para la ganancia"
                ayuda="Cuotas de crédito vencidas sin pagar sobre el capital del fondo: el mismo índice de riesgo del Panel Principal.">
                <Valor color={nivel.color}>{fmtCorto(riesgo.cuotasVencidas)}</Valor>
                <Pie>en cuotas vencidas, {pct1(riesgo.pctCapital)} del capital · {nivel.texto}</Pie>
                {riesgo.interesesPorCobrar != null && riesgo.interesesPorCobrar > 0 && (
                    <Pie>faltan por cobrar {fmt(riesgo.interesesPorCobrar)} de intereses este año</Pie>
                )}
                {riesgo.sociosAtrasadosAhorro > 0 && (
                    <Pie aviso>{riesgo.sociosAtrasadosAhorro} {riesgo.sociosAtrasadosAhorro === 1 ? 'socio tiene' : 'socios tienen'} el ahorro atrasado</Pie>
                )}
            </Caja>
        </div>
    );
}
