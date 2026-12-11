import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, amortizacionDePrestamo, ticksBonitos } from '../../utils/graficos';
import { EtiquetaBarraPesos, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// «¿Cómo se paga mi crédito?» — cada barra es una cuota: abajo el capital que devuelves, arriba los intereses. El estado
// no depende solo del tono: una cuota PAGADA es un relleno sólido; una POR PAGAR es un relleno claro con contorno del
// color de la serie. Capital en el azul de «préstamo» (el de todas las pantallas) e intereses en el oro de marca (el
// tono oscuro: el dorado claro no llega a 3:1 sobre blanco; el par pasó el validador de paletas, ΔE 32 bajo
// daltonismo). Solo se pintan créditos VIGENTES (el estado real del préstamo, no la copia que trae cada cuota).
const VIVOS = ['vigente', 'activo', 'desembolsado'];
const AZUL = COLOR_CONCEPTO.prestamo.hex;
const ORO = COLOR_MARCA.oro;
const ORDEN = ['capitalPagado', 'capitalPendiente', 'interesPagado', 'interesPendiente'];

const segmentoDe = (serie, color, claro) => crearSegmento({ serie, orden: ORDEN, relleno: () => color, pendiente: () => claro });
const SEG = {
    capitalPagado: segmentoDe('capitalPagado', AZUL, false),
    capitalPendiente: segmentoDe('capitalPendiente', AZUL, true),
    interesPagado: segmentoDe('interesPagado', ORO, false),
    interesPendiente: segmentoDe('interesPendiente', ORO, true),
};

// El valor de la cuota se escribe UNA sola vez por barra, sobre una serie extra de altura cero (`techo`) que queda
// siempre en lo alto de la pila. Etiquetar una serie real no sirve: cada serie dibuja su etiqueta en la cima de lo que
// tenga debajo, y las cuotas por pagar salían con el valor duplicado y encimado.

const TooltipCuota = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={`Cuota ${d.n} · ${d.etiqueta} · ${d.pagada ? 'pagada' : 'por pagar'}`}
        filas={[{ color: AZUL, etiqueta: 'Capital', valor: fmt(d.capital) }, { color: ORO, etiqueta: 'Intereses', valor: fmt(d.interes) }]}
        pie={{ etiqueta: 'Cuota', valor: fmt(d.valor) }} />;
};

const Dato = ({ etiqueta, valor, marca }) => (
    <div className="rounded-lg bg-gray-50 p-2.5">
        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">{marca && <span className="h-2 w-2 rounded-sm" style={{ background: marca }} />}{etiqueta}</div>
        <div className="text-base font-semibold tracking-tight text-gray-900">{valor}</div>
    </div>
);

export default function AmortizacionCredito({ payments }) {
    const porCredito = useMemo(() => {
        const mapa = new Map();
        for (const p of payments || []) {
            if (!VIVOS.includes(String(p.estadoPrestamoVivo ?? '').trim().toLowerCase())) continue;
            const id = String(p.idVm ?? '').trim();
            if (!id) continue;
            if (!mapa.has(id)) mapa.set(id, []);
            mapa.get(id).push(p);
        }
        return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
    }, [payments]);

    const [elegido, setElegido] = useState(null);
    const idActivo = porCredito.some(([id]) => id === elegido) ? elegido : porCredito[porCredito.length - 1]?.[0];
    const cuotas = porCredito.find(([id]) => id === idActivo)?.[1];
    const datos = useMemo(() => (cuotas ? amortizacionDePrestamo(cuotas) : null), [cuotas]);
    if (!datos || datos.total === 0) return null;

    // 1 peso, no 0: Recharts no dibuja la etiqueta de una barra en cero exacto; con 1 peso la barra mide ~0 px y la etiqueta sí sale.
    const barrasConTecho = datos.barras.map(b => ({ ...b, techo: 1 }));
    const { ticks, tope } = ticksBonitos(Math.max(0, ...datos.barras.map(b => b.valor)));
    const conEtiquetas = datos.barras.length <= 12;

    return (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex flex-col gap-3" aria-label="Cómo se paga tu crédito">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900">Cómo se paga tu crédito {idActivo}</h3>
                    <p className="text-[11px] text-gray-500">Cada barra es una cuota: capital que devuelves e intereses. Pesos COP.</p>
                </div>
                {porCredito.length > 1 && (
                    <div className="flex gap-1 flex-wrap" role="tablist" aria-label="Crédito">
                        {porCredito.map(([id]) => (
                            <button key={id} type="button" role="tab" aria-selected={id === idActivo} onClick={() => setElegido(id)}
                                className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${id === idActivo ? 'text-white border-transparent' : 'text-gray-600 border-gray-200 bg-white'}`}
                                style={id === idActivo ? { background: COLOR_MARCA.primario } : undefined}>{id}</button>
                        ))}
                    </div>
                )}
            </div>
            <div className="grid grid-cols-3 gap-2">
                <Dato etiqueta="Cuotas pagadas" valor={`${datos.pagadas} de ${datos.total}`} />
                <Dato etiqueta="Capital por pagar" valor={fmt(datos.capitalPendiente)} marca={AZUL} />
                <Dato etiqueta="Intereses por pagar" valor={fmt(datos.interesPendiente)} marca={ORO} />
            </div>
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={barrasConTecho} margin={{ top: 30, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                        <CartesianGrid {...PROPS_GRILLA} />
                        <XAxis dataKey="etiqueta" interval={datos.barras.length > 12 ? 1 : 0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                        <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} {...PROPS_EJE_Y} />
                        <Tooltip content={<TooltipCuota />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                        <Bar dataKey="capitalPagado" stackId="c" maxBarSize={24} isAnimationActive={false} shape={SEG.capitalPagado} />
                        <Bar dataKey="capitalPendiente" stackId="c" maxBarSize={24} isAnimationActive={false} shape={SEG.capitalPendiente} />
                        <Bar dataKey="interesPagado" stackId="c" maxBarSize={24} isAnimationActive={false} shape={SEG.interesPagado} />
                        <Bar dataKey="interesPendiente" stackId="c" maxBarSize={24} isAnimationActive={false} shape={SEG.interesPendiente} />
                        <Bar dataKey="techo" stackId="c" maxBarSize={24} isAnimationActive={false} fill="transparent">
                            {conEtiquetas && <LabelList dataKey="valor" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={barrasConTecho.length} />} />}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL }} />Capital</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: ORO }} />Intereses</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-[3px] bg-gray-500" />Pagada (relleno sólido)</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-[3px] border border-gray-500 bg-gray-500/20" />Por pagar (claro, con contorno)</span>
            </div>
            <TablaDeDatos
                columnas={[{ clave: 'n', etiqueta: 'Cuota' }, { clave: 'mes', etiqueta: 'Mes' }, { clave: 'capital', etiqueta: 'Capital', alinear: 'der' }, { clave: 'interes', etiqueta: 'Intereses', alinear: 'der' }, { clave: 'valor', etiqueta: 'Valor', alinear: 'der' }, { clave: 'estado', etiqueta: 'Estado' }]}
                filas={datos.barras.map(b => ({ n: b.n, mes: b.etiqueta, capital: fmt(b.capital), interes: fmt(b.interes), valor: fmt(b.valor), estado: b.pagada ? 'Pagada' : 'Por pagar' }))} />
        </section>
    );
}
