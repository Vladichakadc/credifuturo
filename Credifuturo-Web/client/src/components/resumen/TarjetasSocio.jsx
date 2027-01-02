import { ArrowDownRight, ArrowUpRight, CheckCircle2, Coins, PiggyBank, ShieldAlert, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { pesos } from '../../utils/pesos';

// ─── Las tarjetas «inteligentes» de la ficha del socio ─────────────────────────
// Cada tarjeta dice UNA cifra, una lectura de esa cifra («la mayor fuente es…», «el aporte anual fue el 24 % de su
// utilidad») y, si se toca, deja la pantalla mirando justo lo que la compone (marca el filtro correspondiente). Todas
// salen de `resumenIngresos`, la misma tabla que ve el socio, así que no pueden contradecirla. El estado nunca va solo en
// el color: lleva ícono y palabra (Al día / Atención / Alerta; Sube / Baja).

const TONOS = {
    verde: { icono: 'bg-brand-primary/10 text-brand-primary', borde: 'border-gray-100 hover:border-brand-primary/40' },
    oro: { icono: 'bg-amber-100 text-amber-700', borde: 'border-gray-100 hover:border-amber-300' },
    teal: { icono: 'bg-cyan-50 text-cyan-700', borde: 'border-gray-100 hover:border-cyan-300' },
    rojo: { icono: 'bg-red-50 text-red-600', borde: 'border-gray-100 hover:border-red-300' },
    gris: { icono: 'bg-gray-100 text-gray-600', borde: 'border-gray-100 hover:border-gray-300' },
};

function Tarjeta({ titulo, valor, lectura, estado, icono: Icono, tono = 'verde', activa, onClick, destacada }) {
    const t = TONOS[tono];
    const Raiz = onClick ? 'button' : 'div';
    return (
        <Raiz type={onClick ? 'button' : undefined} onClick={onClick} aria-pressed={onClick ? !!activa : undefined}
            className={`flex w-full flex-col gap-1.5 rounded-2xl border-2 bg-white p-3 text-left sm:p-4 transition-[box-shadow,border-color,background-color] print:break-inside-avoid
                ${activa ? 'border-brand-primary bg-brand-primary/5 shadow-md shadow-brand-primary/10' : `${t.borde} ${destacada ? 'bg-brand-primary/[0.04]' : ''}`} ${onClick ? 'hover:shadow-sm' : ''}`}>
            <span className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${t.icono}`}><Icono className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <span className="text-[11px] font-bold uppercase leading-tight tracking-wide text-gray-500">{titulo}</span>
            </span>
            <span className="text-lg font-black leading-tight tabular-nums text-gray-900 sm:text-2xl">{valor}</span>
            {estado && <span className="inline-flex w-fit items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">{estado}</span>}
            {lectura && <span className="text-[10px] leading-snug text-gray-600 sm:text-[11px]">{lectura}</span>}
        </Raiz>
    );
}

/**
 * @param {object} p
 * @param {object} p.resumen          salida de resumenIngresos (filas ya filtradas)
 * @param {object} p.crecimiento      de crecimientoMismoTramo
 * @param {number} p.promedioMensual
 * @param {number} p.mesesConAhorro
 * @param {string} p.periodo          texto del filtro («Todo el historial», «2026 · Ene»…)
 * @param {{sentidos:string[], conceptos:string[]}} p.filtros
 * @param {(cambios:object)=>void} p.onFiltros   aplica `{sentidos?, conceptos?}` (reemplaza; [] los quita)
 * @param {boolean} p.cargando
 */
export default function TarjetasSocio({ resumen, crecimiento, promedioMensual, mesesConAhorro, periodo, filtros, onFiltros, soloPenalizadas, onPenalizadas, cargando, mio = false }) {
    const v = (x) => (cargando ? '…' : x);
    const { ingresos, salidas, neto, mayorFuente, ultimoReparto: u, penalizacion } = resumen;
    const igual = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const cre = crecimiento;
    const sube = cre.pct !== null && cre.pct > 0.05;
    const baja = cre.pct !== null && cre.pct < -0.05;
    const sem = penalizacion.dias <= 0 && penalizacion.recargos <= 0
        ? { txt: 'Al día', Icono: CheckCircle2 } : penalizacion.dias <= 10 ? { txt: 'Atención', Icono: ShieldAlert } : { txt: 'Alerta', Icono: ShieldAlert };

    return (
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 print:grid-cols-3" aria-label="Resumen del socio">
            <Tarjeta destacada titulo="Ahorro neto" icono={PiggyBank} valor={v(pesos(neto))}
                lectura={`Entra ${pesos(ingresos)} y sale ${pesos(Math.abs(salidas))} · ${periodo}`}
                onClick={() => onFiltros({ sentidos: [], conceptos: [] })} />
            <Tarjeta titulo="Lo que entra" icono={ArrowUpRight} tono="verde" valor={v(pesos(ingresos))}
                lectura={mayorFuente ? `${mio ? 'Tu' : 'Su'} mayor fuente: ${mayorFuente.etiqueta.toLowerCase()}, el ${Math.round(mayorFuente.parte * 100)} % de lo que entra.` : 'Todavía no entra nada en este período.'}
                activa={igual(filtros.sentidos, ['entra'])} onClick={() => onFiltros({ sentidos: igual(filtros.sentidos, ['entra']) ? [] : ['entra'], conceptos: [] })} />
            <Tarjeta titulo="Lo que sale" icono={ArrowDownRight} tono={salidas < 0 ? 'rojo' : 'gris'} valor={v(salidas < 0 ? `−${pesos(Math.abs(salidas))}` : pesos(0))}
                estado={salidas < 0 ? undefined : <><CheckCircle2 className="h-3 w-3" aria-hidden="true" />Sin salidas</>}
                lectura={salidas < 0 ? 'Devoluciones de ahorro y descuentos por penalización.' : 'Sin devoluciones ni descuentos en este período.'}
                activa={igual(filtros.sentidos, ['sale'])} onClick={salidas < 0 ? () => onFiltros({ sentidos: igual(filtros.sentidos, ['sale']) ? [] : ['sale'], conceptos: [] }) : undefined} />
            <Tarjeta titulo={u ? `${mio ? 'Tu' : 'Su'} utilidad ${u.anio}` : `${mio ? 'Tu' : 'Su'} utilidad`} icono={Coins} tono="teal" valor={v(u ? pesos(u.utilidad) : '—')}
                lectura={u
                    ? (u.aporteAnual > 0
                        ? `${pesos(u.distribucion)} como distribución + ${pesos(u.aporteAnual)} de aporte anual (${Math.round(u.pctAporte * 100)} %).`
                        : `${pesos(u.distribucion)} como distribución; sin aporte anual.`)
                    : 'Todavía no tiene reparto de utilidades en este período.'}
                activa={igual(filtros.conceptos, ['distribucion', 'aporteAnual'])}
                onClick={u ? () => onFiltros({ conceptos: igual(filtros.conceptos, ['distribucion', 'aporteAnual']) ? [] : ['distribucion', 'aporteAnual'], sentidos: [] }) : undefined} />
            <Tarjeta titulo="Penalización" icono={ShieldAlert} tono={sem.txt === 'Al día' ? 'verde' : 'oro'} valor={v(pesos(penalizacion.recargos))}
                estado={<><sem.Icono className="h-3 w-3" aria-hidden="true" />{sem.txt}</>}
                lectura={penalizacion.dias > 0 ? `${penalizacion.dias} día(s) de retraso en cuotas del período. Toca para ver las cuotas.` : 'Ninguna cuota con retraso en este período.'}
                activa={soloPenalizadas} onClick={penalizacion.dias > 0 || penalizacion.recargos > 0 ? onPenalizadas : undefined} />
            <Tarjeta titulo={`Crecimiento ${cre.anio} vs ${cre.anioPrevio}`} icono={sube ? TrendingUp : baja ? TrendingDown : Minus} tono={baja ? 'rojo' : 'verde'}
                valor={v(cre.prematuro ? 'Muy pronto' : cre.pct === null ? 'Sin base' : `${cre.pct >= 0 ? '+' : ''}${cre.pct.toFixed(1).replace('.', ',')} %`)}
                estado={cre.pct === null ? undefined : (sube ? 'Sube' : baja ? 'Baja' : 'Igual')}
                lectura={cre.prematuro ? `${cre.anio} apenas empieza: se compara desde febrero.` : cre.pct === null ? `Sin ahorro en ${cre.anioPrevio} para comparar.` : `Mismo tramo (${cre.tramo}). Promedio ${pesos(promedioMensual)} por mes en ${mesesConAhorro} mes(es) con ahorro.`} />
        </section>
    );
}
