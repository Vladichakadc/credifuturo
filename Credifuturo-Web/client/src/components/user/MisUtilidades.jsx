import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Info } from 'lucide-react';
import api from '../../config/api';
import { fmt, fmtCorto } from '../../utils/savingsSeries';
import { COLOR_MARCA, TEMA_GRAFICO, ticksBonitos } from '../../utils/graficos';
import { NOMBRE_MES } from '../../utils/reparto';
import { computeFundProjection } from '../../utils/fundProjection';
import { hoyISO } from '../../utils/fechas';
import { EtiquetaBarraPesos, Medidor, PROPS_EJE_X, PROPS_EJE_Y, PROPS_GRILLA, TablaDeDatos, TooltipGrafico, crearSegmento } from '../charts/ChartKit';

// «Tu parte de las utilidades» — lo que le corresponde a ESTE socio del reparto y cómo se forma. Solo ve lo suyo: la ruta
// `GET /admin/my/utilidades` reparte en el servidor con las bases de todos pero devuelve únicamente la fila del que
// pregunta y totales del fondo. La ganancia a repartir es la «Ganancia total del fondo» del Panel de Administración
// (utils/fundProjection.js), la misma fuente que usa la pantalla del gerente y la Junta, así que las dos cifras coinciden.
// Es una ESTIMACIÓN al cierre del año, no un pago: se dice con todas sus letras en la propia tarjeta. El comité decide
// cuándo se muestra (sección `miPanel.tuParteUtilidades` en «Cambios»); mientras esté oculta, la ruta no entrega datos.
const SegmentoMes = crearSegmento({ serie: 'ponderado', orden: ['ponderado'], relleno: () => COLOR_MARCA.primario });
const pct = (v, dec = 1) => `${(v * 100).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`;

const TooltipMes = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return <TooltipGrafico titulo={d.etiqueta}
        filas={[{ color: COLOR_MARCA.primario, etiqueta: 'Aporta al reparto', valor: fmt(d.ponderado) }, { color: TEMA_GRAFICO.cursor, etiqueta: 'Lo que ahorraste', valor: fmt(d.ahorro + d.fondo) }]}
        pie={{ etiqueta: 'Peso de ese dinero', valor: pct(d.peso, 0) }} />;
};

export default function MisUtilidades() {
    const [d, setD] = useState(null);
    const [estado, setEstado] = useState('cargando');

    useEffect(() => {
        let vivo = true;
        (async () => {
            try {
                const anio = Number(hoyISO().slice(0, 4));
                const [stats, exec] = await Promise.allSettled([api.get('/admin/dashboard-stats'), api.get('/admin/executive-stats')]);
                let monto;
                if (stats.status === 'fulfilled') {
                    const s = stats.value.data;
                    const proy = computeFundProjection({ exec: exec.status === 'fulfilled' ? exec.value.data : null, stats: s, anioActual: anio });
                    monto = Math.round(proy?.gananciaRealYtd ?? ((s.totalInteresesPagados || 0) + (s.rentabilidadCajaNU || 0) + (s.totalPenaltyValue || 0)));
                }
                const r = await api.get('/admin/my/utilidades', { params: monto != null ? { monto } : {} });
                if (!vivo) return;
                if (r.data?.oculto || !r.data?.miParte) { setEstado('nada'); return; }
                setD(r.data); setEstado('ok');
            } catch { if (vivo) setEstado('error'); }
        })();
        return () => { vivo = false; };
    }, []);

    const meses = useMemo(() => (d?.miParte?.porMes || [])
        .filter((m) => m.ahorro !== 0 || m.fondo !== 0 || m.ponderado !== 0)
        .map((m) => ({ ...m, etiqueta: m.mes === 0 ? 'Años anteriores' : NOMBRE_MES[m.mes], techo: 1 })), [d]);

    if (estado === 'cargando') return <div className="h-48 rounded-2xl bg-gray-100 animate-pulse" aria-hidden="true" />;
    if (estado !== 'ok' && estado !== 'error') return null;
    if (estado === 'error') return <p className="text-xs text-gray-500 bg-white rounded-2xl border border-gray-200 p-4">No se pudo calcular tu parte de las utilidades. Inténtalo de nuevo más tarde.</p>;

    const { miParte: mi, fondo, parametros } = d;
    const anio = d.periodo.anio;
    const sinGanancia = !(fondo?.ganancia > 0);
    const { ticks, tope } = ticksBonitos(Math.max(0, ...meses.map((m) => m.ponderado)));
    const sobreAhorrado = mi.capitalBase > 0 && mi.utilidad != null ? mi.utilidad / mi.capitalBase : null;
    const ret = parametros?.retencion;
    const hayRetencion = Number(ret?.valor) > 0;

    return (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-card p-4 lg:p-5 flex flex-col gap-4" aria-label="Tu parte de las utilidades">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <h3 className="text-sm font-semibold text-gray-900">Tu parte de las utilidades de {anio}</h3>
                    <p className="text-[11px] text-gray-500">Lo que te correspondería hoy del reparto. Pesos COP.</p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-0.5 text-amber-800 bg-amber-50"><Info className="h-3 w-3" aria-hidden="true" />Estimado</span>
            </div>

            {sinGanancia ? (
                <p className="text-sm text-gray-600">Aún no hay utilidades acumuladas para repartir este año.</p>
            ) : (
                <div>
                    <div className="text-[32px] leading-tight font-semibold tracking-tight text-gray-900">{fmt(mi.utilidad)}</div>
                    <p className="text-xs text-gray-500 mt-1">
                        {pct(mi.participacion, 2)} del reparto, sobre {fmt(fondo.aRepartir)} que se repartirían entre {fondo.socios} socios.
                    </p>
                    {mi.descuento > 0 && (
                        <p className="text-xs text-gray-600 mt-2 rounded-lg bg-gray-50 px-3 py-2">
                            Tu parte antes del descuento: <b className="text-gray-900">{fmt(mi.utilidadBruta)}</b> − descuento <b className="text-gray-900">{fmt(mi.descuento)}</b>
                            {mi.descuentoMotivo ? <> ({mi.descuentoMotivo})</> : mi.aporteGeneral > 0 ? <> (aporte acordado por la asamblea)</> : null}.
                        </p>
                    )}
                </div>
            )}

            <p className="text-[11px] text-gray-500 leading-snug -mt-1">
                Es una proyección al cierre del año con lo recaudado hasta hoy, no un pago definitivo: la cifra final la decide la asamblea.
                {hayRetencion && <> La asamblea ha previsto retener {ret.tipo === 'porcentaje' ? `${ret.valor} %` : fmt(ret.valor)}{ret.destino ? ` para ${ret.destino}` : ''}{ret.alcance === 'porSocio' ? ' de la parte de cada socio' : ' de la ganancia antes de repartir'}.</>}
            </p>

            {meses.length > 0 && (
                <div>
                    <h4 className="text-xs font-semibold text-gray-900">Cómo pesa tu dinero mes a mes</h4>
                    <p className="text-[11px] text-gray-500 mb-2">Cada peso cuenta según los días que trabajará hasta el 31 de diciembre: el de enero casi completo, el de diciembre casi nada.</p>
                    <div className="h-48">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={meses} margin={{ top: 30, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
                                <CartesianGrid {...PROPS_GRILLA} />
                                <XAxis dataKey="etiqueta" interval={0} {...PROPS_EJE_X} tick={{ fontSize: 10, fill: TEMA_GRAFICO.ejeTexto }} />
                                <YAxis ticks={ticks} domain={[0, tope]} tickFormatter={fmtCorto} {...PROPS_EJE_Y} />
                                <Tooltip content={<TooltipMes />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                                <Bar dataKey="ponderado" maxBarSize={24} isAnimationActive={false} shape={SegmentoMes}>
                                    <LabelList dataKey="ponderado" content={<EtiquetaBarraPesos tamano={10} peso={600} color={TEMA_GRAFICO.tinta} cuantos={meses.length} />} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <TablaDeDatos
                        columnas={[{ clave: 'mes', etiqueta: 'Mes' }, { clave: 'ahorro', etiqueta: 'Ahorraste', alinear: 'der' }, { clave: 'peso', etiqueta: 'Peso', alinear: 'der' }, { clave: 'aporta', etiqueta: 'Aporta al reparto', alinear: 'der' }]}
                        filas={meses.map((m) => ({ mes: m.etiqueta, ahorro: fmt(m.ahorro + m.fondo), peso: pct(m.peso, 0), aporta: fmt(m.ponderado) }))} />
                </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
                <div>
                    <Medidor etiqueta="Cuánto del año trabajó tu dinero" cifra={pct(mi.pesoEfectivo, 0)} ratio={mi.pesoEfectivo} color={COLOR_MARCA.primario}
                        titulo="100 % significa que tu dinero estuvo en el fondo desde el 1 de enero" />
                    <p className="text-[11px] text-gray-500 mt-1">100 % = tu dinero estuvo en el fondo desde enero.</p>
                </div>
                {sobreAhorrado != null && fondo?.rendimiento != null && (
                    <p className="text-xs text-gray-600 leading-snug self-center">
                        Tu parte equivale al <b className="text-gray-900">{pct(sobreAhorrado)}</b> de lo que ahorraste; el fondo rindió <b className="text-gray-900">{pct(fondo.rendimiento)}</b> sobre el capital que trabajó. La diferencia depende de cuándo llegó tu dinero.
                    </p>
                )}
            </div>

            {mi.huboRetiro && mi.distribucionNoContada > 0 && (
                <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-3 py-2 leading-snug">
                    Retiraste ahorros este año, así que la distribución de utilidades que se te acreditó ({fmt(mi.distribucionNoContada)}) no cuenta como capital para este reparto.
                </p>
            )}
        </section>
    );
}
