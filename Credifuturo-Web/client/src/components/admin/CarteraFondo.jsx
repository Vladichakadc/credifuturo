import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../../config/api';
import { MESES, fmt, fmtCorto } from '../../utils/savingsSeries';
import { cuadreFondo } from '../../utils/cuadreFondo';
import { nuEnCuenta } from '../../utils/disponible';
import { COLOR_CONCEPTO, COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { EtiquetaBarraPesos, BarraSegmentada, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// Dos preguntas que la banda de cifras no contesta: ¿dónde está el dinero del fondo? y ¿cuánto se espera cobrar los
// próximos meses? Las dos leen `GET /admin/fund/cartera` (definiciones en services/carteraFondo.js); la caja viene de
// `stats.saldoEnBanco`, la misma cifra de la tarjeta «Caja Disponible».
// Colores validados contra la superficie blanca con el validador de paletas: azul de préstamo + oro de marca (el tono
// oscuro `oro`: el dorado claro de la marca no llega a 3:1 como relleno) + rojo de mora para lo vencido.
const COLOR_CAPITAL = COLOR_CONCEPTO.prestamo.hex;
const COLOR_INTERES = COLOR_MARCA.oro;
const COLOR_VENCIDO = COLOR_CONCEPTO.mora.hex;
const ORDEN = ['capital', 'interes'];

const SegmentoCapital = crearSegmento({ serie: 'capital', orden: ORDEN, relleno: (d) => (d.vencido ? COLOR_VENCIDO : COLOR_CAPITAL) });
const SegmentoInteres = crearSegmento({ serie: 'interes', orden: ORDEN, relleno: () => COLOR_INTERES });

// A nivel de módulo: definido dentro del componente se remontaría en cada render.
const TooltipRecaudo = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.etiqueta}
        filas={[{ color: d.vencido ? COLOR_VENCIDO : COLOR_CAPITAL, etiqueta: 'Capital', valor: fmt(d.capital) }, { color: COLOR_INTERES, etiqueta: 'Intereses', valor: fmt(d.interes) }]}
        pie={{ etiqueta: `Total · ${d.n} cuota${d.n === 1 ? '' : 's'}`, valor: fmt(d.total) }} />;
};

// Por qué el total de arriba no es igual al patrimonio de los socios, renglón por renglón.
const CuadrePatrimonio = ({ c }) => {
    const Fila = ({ etiqueta, valor, fuerte, signo }) => (
        <div className={`flex items-baseline justify-between gap-3 ${fuerte ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
            <dt>{etiqueta}</dt>
            <dd className="tabular-nums whitespace-nowrap">{signo ? `${valor < 0 ? '−' : '+'} ${fmt(Math.abs(valor))}` : fmt(valor)}</dd>
        </div>
    );
    return (
        <div className="rounded-lg bg-gray-50 border border-gray-100 p-3">
            <p className="text-xs font-semibold text-gray-900 mb-1.5">¿Por qué no es igual al patrimonio de los socios?</p>
            <dl className="space-y-1 text-[11px]">
                <Fila etiqueta="Patrimonio de los socios" valor={c.patrimonio} />
                {c.filas.map((f) => <Fila key={f.clave} etiqueta={f.etiqueta} valor={f.valor} signo />)}
                {c.porAclarar !== 0 && <Fila etiqueta="Por aclarar" valor={c.porAclarar} signo />}
                <div className="border-t border-gray-200 pt-1"><Fila etiqueta="Total del fondo" valor={c.total} fuerte /></div>
            </dl>
            <p className="text-[11px] text-gray-500 leading-snug mt-1.5">
                {c.porAclarar === 0 ? 'Cuadra: no falta ni sobra dinero.' : 'Hay una parte que estos renglones no explican: conviene revisarla.'}
            </p>
        </div>
    );
};

export default function CarteraFondo({ stats }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(false);
    // «meses»: los próximos 6 meses, mes a mes. «anios»: todo lo que falta por cobrar, año por año hasta la
    // última cuota (hoy 2028), para ver la cartera completa y no solo el semestre.
    const [vista, setVista] = useState('meses');
    useEffect(() => {
        api.get('/admin/fund/cartera').then(r => setData(r.data)).catch(() => setError(true));
    }, []);

    const caja = Math.max(0, Number(stats?.saldoEnBanco) || 0);
    const capital = Number(data?.capitalEnLaCalle?.capital) || 0;
    const nu = Math.max(0, nuEnCuenta(stats));
    const total = caja + nu + capital;
    const cuadre = data ? cuadreFondo(stats, capital) : null;

    const porAnio = data?.recaudoPorAnio && data.recaudoPorAnio.anios?.length ? data.recaudoPorAnio : null;
    const enAnios = vista === 'anios' && porAnio;
    const barras = useMemo(() => {
        if (!data?.recaudo) return [];
        if (enAnios) {
            const { vencido, anios } = porAnio;
            return [
                ...(vencido.total > 0 ? [{ ...vencido, etiqueta: 'Vencido', vencido: true }] : []),
                ...anios.map(a => ({ ...a, etiqueta: `${a.anio}`, vencido: false })),
            ];
        }
        const { vencido, meses } = data.recaudo;
        return [
            ...(vencido.total > 0 ? [{ ...vencido, etiqueta: 'Vencido', vencido: true }] : []),
            ...meses.map(m => ({ ...m, etiqueta: `${MESES[m.mes - 1]} ${String(m.anio).slice(2)}`, vencido: false })),
        ];
    }, [data, enAnios, porAnio]);
    const primerAnio = porAnio ? porAnio.anios[0].anio : null;
    const ultimoAnio = porAnio ? porAnio.ultimoAnio : null;
    const { ticks, tope } = ticksBonitos(Math.max(0, ...barras.map(b => b.total)));
    const totalEsperado = barras.filter(b => !b.vencido).reduce((t, b) => t + b.total, 0);

    if (error) {
        return <div className="text-xs text-gray-500 bg-white rounded-xl border border-gray-100 p-4">No se pudo cargar la cartera del fondo. Recarga la página para intentarlo de nuevo.</div>;
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <section className="lg:col-span-2 bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-3 min-w-0" aria-label="Dónde está el dinero del fondo">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900">Dónde está el dinero del fondo</h3>
                    <p className="text-[11px] text-gray-500">En caja, en la cuenta NU y prestado a los socios. Saldos de hoy, en pesos COP.</p>
                </div>
                {data ? (
                    <>
                        {total > 0 && (
                            <p className="text-lg font-bold leading-snug text-gray-900">De cada $100 del fondo, ${Math.round((capital / total) * 100)} están prestados a los socios</p>
                        )}
                        <div className="flex items-baseline justify-between gap-2 border-b border-gray-100 pb-2">
                            <span className="text-xs font-medium text-gray-600">Total del fondo (caja + NU + prestado)</span>
                            <span className="text-lg font-semibold text-gray-900">{fmt(total)}</span>
                        </div>
                        <BarraSegmentada formato={fmt}
                            ariaLabel={`Caja ${fmt(caja)}, prestado ${fmt(capital)} y cuenta NU ${fmt(nu)}, total ${fmt(total)}`}
                            partes={[{ clave: 'caja', etiqueta: 'En caja', valor: caja, color: COLOR_MARCA.primario }, { clave: 'prestado', etiqueta: 'Prestado (capital)', valor: capital, color: COLOR_CAPITAL }, { clave: 'nu', etiqueta: 'Rendimientos en NU', valor: nu, color: COLOR_CONCEPTO.nu.hex }]} />
                        <p className="text-[11px] text-gray-500 leading-snug">
                            El capital prestado es lo que los socios deben hoy, sin los intereses por cobrar.
                            {data.capitalEnLaCalle.estimados > 0 && ` ${data.capitalEnLaCalle.estimados} préstamo${data.capitalEnLaCalle.estimados === 1 ? '' : 's'} sin cuotas cargadas cuenta${data.capitalEnLaCalle.estimados === 1 ? '' : 'n'} por lo prestado.`}
                        </p>
                        <TablaDeDatos
                            columnas={[{ clave: 'parte', etiqueta: 'Parte' }, { clave: 'monto', etiqueta: 'Monto', alinear: 'der' }]}
                            filas={[{ parte: 'En caja', monto: fmt(caja) }, { parte: 'Prestado (capital)', monto: fmt(capital) }, { parte: 'Rendimientos en NU', monto: fmt(nu) }, { parte: 'Total', monto: fmt(total) }]} />
                        {cuadre && <CuadrePatrimonio c={cuadre} />}
                    </>
                ) : <div className="h-24 rounded-lg bg-gray-100 animate-pulse" />}
            </section>

            <section className="lg:col-span-3 bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-2 min-w-0" aria-label="Recaudo esperado">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                        <h3 className="text-sm font-semibold text-gray-900">
                            {enAnios ? `Recaudo esperado por año, hasta ${ultimoAnio}` : 'Recaudo esperado, próximos 6 meses'}
                        </h3>
                        <p className="text-[11px] text-gray-500">
                            {enAnios
                                ? 'Cuotas sin pagar de préstamos vigentes, por año de vencimiento (el año en curso, desde este mes). Pesos COP.'
                                : 'Cuotas sin pagar de préstamos vigentes, por mes de vencimiento. Pesos COP.'}
                        </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                        {porAnio && ultimoAnio > primerAnio && (
                            <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-[11px] font-semibold" role="group" aria-label="Ver el recaudo por">
                                <button type="button" onClick={() => setVista('meses')} aria-pressed={!enAnios}
                                    className={`px-2.5 py-1 rounded-md transition-colors ${!enAnios ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>6 meses</button>
                                <button type="button" onClick={() => setVista('anios')} aria-pressed={!!enAnios}
                                    className={`px-2.5 py-1 rounded-md transition-colors ${enAnios ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>Por año hasta {ultimoAnio}</button>
                            </div>
                        )}
                        {data && <span className="text-sm font-semibold text-gray-900">{fmtCorto(totalEsperado)} <span className="text-xs font-normal text-gray-500">{enAnios ? `de ${primerAnio} a ${ultimoAnio}` : 'en 6 meses'}</span></span>}
                    </div>
                </div>
                {data ? (
                    <>
                        <div className="h-48">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={barras} margin={{ top: 30, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                                    <CartesianGrid {...PROPS_GRILLA} />
                                    <XAxis dataKey="etiqueta" {...PROPS_EJE_X} />
                                    <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} {...PROPS_EJE_Y} />
                                    <Tooltip content={<TooltipRecaudo />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                                    <Bar dataKey="capital" stackId="a" maxBarSize={24} isAnimationActive={false} shape={SegmentoCapital} />
                                    <Bar dataKey="interes" stackId="a" maxBarSize={24} isAnimationActive={false} shape={SegmentoInteres}>
                                        {/* Etiqueta = el TOTAL del mes, encima de la pila: se lee sin pasar el cursor. */}
                                        <LabelList dataKey="total" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={barras.length} />} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_CAPITAL }} />Capital</span>
                            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_INTERES }} />Intereses</span>
                            {data.recaudo.vencido.total > 0 && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR_VENCIDO }} />Vencido: {fmt(data.recaudo.vencido.total)} en {data.recaudo.vencido.n} cuota{data.recaudo.vencido.n === 1 ? '' : 's'}, ya debió llegar</span>}
                            {!enAnios && data.recaudo.masAdelante.total > 0 && <span>Más adelante (hasta {ultimoAnio || 'la última cuota'}): {fmt(data.recaudo.masAdelante.total)}</span>}
                            {data.recaudo.sinUbicar > 0 && <span className="text-amber-700">{data.recaudo.sinUbicar} cuota{data.recaudo.sinUbicar === 1 ? '' : 's'} con fecha ilegible no se cuenta{data.recaudo.sinUbicar === 1 ? '' : 'n'}</span>}
                        </div>
                        <TablaDeDatos
                            columnas={[{ clave: 'mes', etiqueta: enAnios ? 'Año' : 'Mes' }, { clave: 'capital', etiqueta: 'Capital', alinear: 'der' }, { clave: 'interes', etiqueta: 'Intereses', alinear: 'der' }, { clave: 'total', etiqueta: 'Total', alinear: 'der' }, { clave: 'n', etiqueta: 'Cuotas', alinear: 'der' }]}
                            filas={barras.map(b => ({ mes: b.etiqueta, capital: fmt(b.capital), interes: fmt(b.interes), total: fmt(b.total), n: b.n }))} />
                    </>
                ) : <div className="h-48 rounded-lg bg-gray-100 animate-pulse" />}
            </section>
        </div>
    );
}
