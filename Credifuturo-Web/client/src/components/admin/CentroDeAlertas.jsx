import React, { useMemo } from 'react';
import { AlertTriangle, Info, CheckCircle2 } from 'lucide-react';
import { pesos } from '../../utils/pesos';

/**
 * Centro de Alertas — semáforo operativo del fondo.
 *
 * Vivía dentro de ExecutivePanelPage, con las reglas mezcladas en el `useMemo`
 * gigante de esa página y el JSX a 350 líneas de distancia. Al moverlo a "Mi
 * Panel" se extrae aquí entero (reglas + pintura) en vez de duplicarlo: si
 * mañana se ajusta un umbral, se ajusta una sola vez.
 *
 * Recibe la respuesta cruda de /admin/executive-stats. Ese endpoint está en
 * READ_ONLY_FOR_ALL, así que cualquier socio autenticado puede pedirlo; para un
 * socio el backend omite `concentracion` (el desglose nominal por deudor) y
 * manda solo los agregados top3/top3Pct ya calculados — de ahí que las reglas
 * lean primero esos campos y solo caigan al detalle si viene.
 */

const fmt = pesos;

const TONOS = {
    ok:   { caja: 'bg-emerald-50 border-emerald-200 text-emerald-800', icono: 'text-emerald-500' },
    warn: { caja: 'bg-amber-50 border-amber-200 text-amber-800',       icono: 'text-amber-500' },
    risk: { caja: 'bg-red-50 border-red-200 text-red-800',             icono: 'text-red-500' },
    info: { caja: 'bg-blue-50 border-blue-200 text-blue-800',          icono: 'text-blue-500' },
};

/** Reglas sobre los datos reales. Exportada aparte para poder probarla sin montar el componente. */
export function construirAlertas(exec) {
    if (!exec) return [];

    const cartera = exec.cartera || {};
    const conc = exec.concentracion || [];
    const top3 = exec.top3 ?? conc.slice(0, 3).reduce((s, d) => s + (d.saldo || 0), 0);
    const top3Pct = exec.top3Pct ?? (cartera.total > 0 ? (top3 / cartera.total) * 100 : 0);
    const pen = exec.penetracion || { conCredito: 0, activos: 0 };
    const penPct = pen.activos > 0 ? (pen.conCredito / pen.activos) * 100 : 0;

    const alertas = [];

    // Cartera vencida graduada por su peso en la cartera (PAR, con los rangos del glosario): antes un solo peso
    // vencido ya era «crítica», así que la alerta roja salía casi siempre y dejaba de distinguir lo grave.
    const vencida = Number(cartera.vencida) || 0;
    const parPct = cartera.parPct != null ? Number(cartera.parPct) : (cartera.total > 0 ? (vencida / cartera.total) * 100 : 0);
    if (vencida > 0 && parPct > 5) {
        alertas.push({ tone: 'risk', icon: AlertTriangle, texto: `Cartera vencida por ${fmt(vencida)} (${parPct.toFixed(1)}% de lo que se debe al fondo, por encima del 5%). Conviene priorizar el cobro.` });
    } else if (vencida > 0 && parPct >= 3) {
        alertas.push({ tone: 'warn', icon: Info, texto: `Cartera vencida por ${fmt(vencida)} (${parPct.toFixed(1)}% de lo que se debe al fondo, entre 3% y 5%). Vigilar y recordar las cuotas atrasadas.` });
    } else if (vencida > 0) {
        alertas.push({ tone: 'info', icon: Info, texto: `Hay ${fmt(vencida)} en cuotas vencidas (${parPct.toFixed(1)}% de lo que se debe al fondo). Nivel sano, por debajo del 3%.` });
    }

    // Cuotas con más de 90 días vencidas: lo que un fondo da por difícil de recuperar y para lo que reserva.
    const mas90 = Number(cartera.antiguedad?.mas90?.valor) || 0;
    if (mas90 > 0) {
        const provision = Number(cartera.provisionSugerida) || 0;
        alertas.push({ tone: 'warn', icon: Info, texto: `Hay ${fmt(mas90)} en cuotas con más de 90 días vencidas. Se sugiere reservar ${fmt(provision)} de la ganancia por si no se recuperan.` });
    }

    if (top3Pct > 60) {
        alertas.push({ tone: 'risk', icon: AlertTriangle, texto: `Concentración crítica: el top 3 de deudores acumula el ${top3Pct.toFixed(0)}% de la cartera.` });
    } else if (top3Pct > 40) {
        alertas.push({ tone: 'warn', icon: Info, texto: `Concentración a vigilar: el top 3 de deudores acumula el ${top3Pct.toFixed(0)}% de la cartera (${fmt(top3)}). Diversificar los próximos préstamos.` });
    }

    const efic = exec.recaudoYtd?.eficienciaPct;
    if (efic != null && efic < 90) {
        alertas.push({ tone: 'risk', icon: AlertTriangle, texto: `Eficiencia de recaudo en ${efic}% — por debajo del umbral del 90%.` });
    } else if (efic != null && efic < 95) {
        alertas.push({ tone: 'warn', icon: Info, texto: `Eficiencia de recaudo en ${efic}% — vigilar cuotas próximas.` });
    }

    if (penPct < 50 && pen.activos > 0) {
        alertas.push({ tone: 'info', icon: Info, texto: `Oportunidad: ${pen.activos - pen.conCredito} socios activos sin crédito vigente (penetración ${penPct.toFixed(0)}%). Los intereses son el motor de ingresos del fondo.` });
    }

    // El mensaje verde se antepone solo si no hay ningún riesgo, y dice la verdad: si hay puntos a vigilar no
    // afirma que «todo está dentro de los umbrales» (antes lo decía aunque viniera una alerta amarilla debajo).
    const riesgos = alertas.filter(a => a.tone === 'risk').length;
    const vigilar = alertas.filter(a => a.tone === 'warn').length;
    if (riesgos === 0) {
        alertas.unshift({
            tone: 'ok',
            icon: CheckCircle2,
            texto: vigilar === 0
                ? 'Sin alertas críticas: cartera y recaudo dentro de los umbrales.'
                : `Sin alertas críticas, pero hay ${vigilar} ${vigilar === 1 ? 'punto' : 'puntos'} a vigilar abajo.`,
        });
    }

    return alertas;
}

const CentroDeAlertas = ({ exec, className = '' }) => {
    const alertas = useMemo(() => construirAlertas(exec), [exec]);

    // Sin datos no se pinta un encabezado huérfano: en Mi Panel esto va entre
    // el saludo y el patrimonio, y una caja vacía ahí solo mete ruido.
    if (alertas.length === 0) return null;

    const criticas = alertas.filter(a => a.tone === 'risk').length;
    const aVigilar = alertas.filter(a => a.tone === 'warn').length;

    return (
        <section className={`bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden ${className}`}>
            <header className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-gray-100 bg-gray-50">
                <h2 className="text-sm sm:text-base font-extrabold text-gray-900 flex items-center gap-2 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-brand-primary flex-shrink-0" />
                    <span className="truncate">Centro de Alertas</span>
                </h2>
                <span
                    className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full flex-shrink-0 ${
                        criticas > 0 ? 'bg-red-100 text-red-700' : aVigilar > 0 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                    }`}
                >
                    {criticas > 0 ? `${criticas} crítica${criticas > 1 ? 's' : ''}` : aVigilar > 0 ? `${aVigilar} a vigilar` : 'Todo en orden'}
                </span>
            </header>

            <div className="p-3 sm:p-4 space-y-2">
                {alertas.map((a, i) => {
                    const AIcon = a.icon;
                    const tono = TONOS[a.tone] || TONOS.info;
                    return (
                        <div key={i} className={`flex items-start gap-2.5 border rounded-xl px-3 sm:px-4 py-2.5 sm:py-3 text-[13px] sm:text-sm ${tono.caja}`}>
                            <AIcon className={`h-4 w-4 mt-0.5 flex-shrink-0 ${tono.icono}`} />
                            <p className="leading-snug">{a.texto}</p>
                        </div>
                    );
                })}
            </div>
        </section>
    );
};

export default CentroDeAlertas;
