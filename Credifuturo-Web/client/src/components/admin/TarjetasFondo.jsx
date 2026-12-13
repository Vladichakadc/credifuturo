import { useMemo } from 'react';
import { PiggyBank, Database, CheckCircle, AlertCircle, TrendingUp, Clock, DollarSign, Percent, Scale } from 'lucide-react';
import TarjetaInteligente from './TarjetaInteligente';
import nuLogo from '../../assets/nu-logo.png';
import { pesos } from '../../utils/pesos';
import { COLOR_CONCEPTO } from '../../utils/graficos';
import { hoyISO } from '../../utils/fechas';
import { DIA_LIMITE_AHORRO } from '../../utils/miCuenta';
import { estadoAhorroMes, indicadoresFondo, motivoEstado, pct, textoPct } from '../../utils/nuestroFondo';
import { actividadCredito } from '../../utils/inteligenciaFiltros';
import { TerminoAyuda } from './GlosarioFondo';

/**
 * Las tarjetas inteligentes del Panel Principal del administrador, traídas a «Nuestro Fondo» (pedido de Vladi,
 * 13 dic 2026). Son las mismas cuentas de DashboardHome (utils/nuestroFondo.js), sin lo que es solo del
 * administrador: ningún clic lleva a listados con nombres o cédulas, y no se repite lo que «El fondo hoy» ya muestra
 * arriba (socios, patrimonio, disponible y cartera pendiente).
 *
 * Las de crédito viven dentro de CreditoFondo; aquí van las de ahorro y las de rentabilidad.
 */

const cargando = (loading, v) => (loading ? '...' : v);

/** «Ahorro y movimiento»: de dónde viene la plata y la disciplina de ahorro del mes. */
export const TarjetasAhorro = ({ stats, loading = false }) => {
    const ind = useMemo(() => indicadoresFondo(stats), [stats]);
    if (!stats && !loading) return null;
    const hoy = hoyISO();
    const mes = new Date(`${hoy}T00:00:00`).toLocaleDateString('es-CO', { month: 'long' });
    const estadoAhorro = estadoAhorroMes(ind.sociosAlDia.pct, Number(hoy.slice(8, 10)), DIA_LIMITE_AHORRO);
    const diasRetraso = Number(stats?.totalPenaltyDays) || 0;
    return (
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
            <TarjetaInteligente
                title="Ahorros mensuales"
                value={cargando(loading, pesos(stats?.totalSavings || 0))}
                description={`${textoPct(pct(stats?.totalSavings, stats?.totalAhorradoGeneral), 0)} del patrimonio · socios activos · todos los años`}
                icon={PiggyBank}
                color={COLOR_CONCEPTO.ahorro.texto}
                progreso={(() => { const p = pct(stats?.totalSavings, stats?.totalAhorradoGeneral); return p == null ? null : p / 100; })()}
            />
            <TarjetaInteligente
                title="Base patrimonial"
                value={cargando(loading, pesos(stats?.totalInitialContributions || 0))}
                description={`Aportes iniciales · ${textoPct(pct(stats?.totalInitialContributions, stats?.totalAhorradoGeneral), 0)} del patrimonio`}
                icon={Database}
                color={COLOR_CONCEPTO.aporte.texto}
                progreso={(() => { const p = pct(stats?.totalInitialContributions, stats?.totalAhorradoGeneral); return p == null ? null : p / 100; })()}
            />
            <TarjetaInteligente
                title={`Al día con el ahorro de ${mes}`}
                value={cargando(loading, `${ind.sociosAlDia.count} de ${ind.sociosAlDia.total}`)}
                description={estadoAhorro === 'plazo-abierto'
                    ? `Socios activos que ya abonaron · el plazo vence el día ${DIA_LIMITE_AHORRO}`
                    : `Socios activos que ya abonaron · ${textoPct(ind.sociosAlDia.pct, 0)}`}
                icon={CheckCircle}
                color={COLOR_CONCEPTO.ahorro.texto}
                estado={estadoAhorro}
                motivo={motivoEstado('ahorroMes', estadoAhorro)}
                conPlazoAbierto
                progreso={ind.sociosAlDia.pct == null ? null : ind.sociosAlDia.pct / 100}
            />
            <TarjetaInteligente
                title="Días en retraso"
                value={cargando(loading, diasRetraso)}
                description="Días de mora en el pago del ahorro · año en curso"
                icon={AlertCircle}
                color={COLOR_CONCEPTO.mora.texto}
                textColor={diasRetraso > 0 ? COLOR_CONCEPTO.mora.texto : 'text-gray-900'}
                estado={loading ? undefined : (diasRetraso > 0 ? 'atencion' : 'ok')}
                motivo={motivoEstado('diasRetraso', diasRetraso > 0 ? 'atencion' : 'ok')}
            />
        </div>
    );
};

/**
 * «Rentabilidad»: de dónde sale cada peso. Los intereses siguen el filtro de años (salen de las mismas series por
 * año que «Crédito y cartera», así las dos secciones nunca dan cifras distintas); los recargos y la cuenta NU son del
 * año en curso, como la ganancia de abajo.
 */
/** Texto de la rentabilidad sobre aportes: anualizada si ya hay meses suficientes, y frente al año anterior. */
const textoRentabilidad = (ind) => {
    const partes = [];
    if (ind?.rentabilidadAportesAnual != null) partes.push(`${textoPct(ind.rentabilidadAportesAnual, 1)} al ritmo de un año`);
    if (ind?.rentabilidadAportesPrev != null) partes.push(`${textoPct(ind.rentabilidadAportesPrev, 1)} el año pasado`);
    partes.push('ganancia del año ÷ lo aportado');
    return partes.join(' · ');
};

export const TarjetasRentabilidad = ({ stats, exec, ind = null, selectedYears = [], loading = false }) => {
    const act = useMemo(() => actividadCredito(exec, selectedYears), [exec, selectedYears]);
    if (!stats && !loading) return null;
    const totalIntereses = act.interesesCobrados + act.interesesAgendados;
    const avance = totalIntereses > 0 ? act.interesesCobrados / totalIntereses : null;
    const periodo = selectedYears.length ? selectedYears.join(', ') : 'todos los años';
    const sinExec = !exec;
    const rent = ind?.rentabilidadAportes ?? null;
    const rentPrev = ind?.rentabilidadAportesPrev ?? null;
    const rentAnual = ind?.rentabilidadAportesAnual ?? null;
    // Verde si al ritmo de un año ya iguala o supera lo del año anterior; amarillo si va por debajo.
    const estadoRent = rentAnual == null || rentPrev == null ? undefined : rentAnual >= rentPrev ? 'ok' : 'atencion';
    const dif = ind?.diferencialPuntos ?? null;
    const estadoDif = dif == null ? undefined : dif >= 10 ? 'ok' : dif > 0 ? 'atencion' : 'alerta';
    return (
        <div className="space-y-4">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
            <TarjetaInteligente
                title="Intereses cobrados"
                value={cargando(loading || sinExec, pesos(act.interesesCobrados))}
                description={avance == null
                    ? `Cuotas pagadas o abonadas · ${periodo}`
                    : `${textoPct(avance * 100, 0)} de los intereses de ${periodo} ya está en caja`}
                icon={TrendingUp}
                color="text-brand-primary"
                progreso={avance}
            />
            <TarjetaInteligente
                title="Intereses por cobrar"
                value={cargando(loading || sinExec, pesos(act.interesesAgendados))}
                description={`Cuotas agendadas que aún no se pagan · ${periodo}`}
                icon={Clock}
                color="text-gray-500"
                customBg="linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%)"
            />
            <TarjetaInteligente
                title="Recargos por mora"
                value={cargando(loading, pesos(stats?.totalPenaltyValue || 0))}
                description="Cobros por pagar tarde el ahorro · año en curso"
                icon={DollarSign}
                color={COLOR_CONCEPTO.ganancia.texto}
            />
            <TarjetaInteligente
                title="Rendimiento cuenta NU"
                value={cargando(loading, pesos(stats?.rentabilidadCajaNU || 0))}
                description="Valor único del fondo · no cambia con los filtros"
                icon={nuLogo}
                customBg="linear-gradient(135deg, #f7fee7 0%, #ecfccb 100%)"
            />
        </div>
        {ind && (
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
                <TarjetaInteligente
                    title="Rentabilidad sobre aportes"
                    value={cargando(loading, rent == null ? '—' : textoPct(rent, 1))}
                    description={rent == null ? 'Aún no hay ganancia del año para medir' : `En lo que va del año · ${textoRentabilidad(ind)}`}
                    icon={Percent}
                    color={COLOR_CONCEPTO.ganancia.texto}
                    estado={estadoRent}
                    motivo={motivoEstado('rentabilidad', estadoRent)}
                    ayuda={<TerminoAyuda termino="rentabilidadAportes" />}
                />
                <TarjetaInteligente
                    title="Diferencial préstamos vs caja"
                    value={cargando(loading || sinExec, dif == null ? '—' : `${dif > 0 ? '+' : ''}${dif.toFixed(1).replace('.', ',')} puntos`)}
                    description={dif == null
                        ? 'Falta la tasa de los préstamos o el rendimiento de la caja para calcularlo'
                        : `Préstamos ${textoPct(ind.tasaPrestamoAnual, 1)} al año · caja NU ${textoPct(ind.rendimientoCajaAnual, 1)} estimado`}
                    icon={Scale}
                    color="text-brand-primary"
                    estado={estadoDif}
                    motivo={motivoEstado('diferencial', estadoDif)}
                    ayuda={<TerminoAyuda termino="diferencial" />}
                />
            </div>
        )}
        </div>
    );
};
