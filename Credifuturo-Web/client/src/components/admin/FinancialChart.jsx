// Extraído de DashboardHome.jsx (Panel Principal) para poder reutilizarlo tal
// cual en pages/admin/FinancialIntelligencePage.jsx — la página dedicada para
// socios que muestra este mismo análisis sin el resto del Panel Principal
// (StatCards, modales de mora, exportación de informe) alrededor. Recibe
// exactamente los mismos props que antes, así que ambos lugares muestran
// siempre las mismas cifras: nunca dos lecturas distintas del mismo dato.
import React, { useState } from 'react';
import {
    DollarSign, AlertTriangle, BarChart3, TrendingUp, TrendingDown, Activity, ShieldCheck,
    ActivitySquare, Maximize2, Edit2, LineChart as LineChartIcon
} from 'lucide-react';
import ChartExpandModal, { analyzeComparativeChart, analyzeIncomeDistribution } from '../ChartExpandModal';
import { computeFundProjection } from '../../utils/fundProjection';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import logo from '../../assets/logo.jpg';
import YearComparisonChart from './YearComparisonChart';
import YearProgressCard from './YearProgressCard';
import { pesos } from '../../utils/pesos';
import { seVe } from '../../utils/inteligenciaFiltros';
import { computeFondoIndicadores } from '../../utils/fondoIndicadores';
import { COLOR_FUENTE_GANANCIA } from '../../utils/graficos';
import VeredictoFondo from './VeredictoFondo';
import { calcularVeredicto, FRACCION_MINIMA } from '../../utils/veredictoIndicador';
import { disponibleTotal } from '../../utils/disponible';
import { patrimonioBase, notaAhorroConReparto } from '../../utils/patrimonio';

// `slotRiesgo` se pinta justo bajo el veredicto ejecutivo: es el detalle que
// explica esa franja de color ("Alerta Operativa" / "Fondo Saludable") antes
// de que el lector baje a las cifras. Es un slot y no un import fijo porque el
// Panel Principal ya trae esas tarjetas en su propia sección de indicadores
// por área, y no debe mostrarlas dos veces.
// `secciones` e `indicadores` (13 dic 2026): los filtros de selección múltiple de la página de Inteligencia
// Financiera. Vacíos = se ve todo, que es lo que sigue recibiendo el Panel Principal (no los pasa). Solo
// muestran u ocultan bloques: ninguna cifra cambia por ellos.
// `unificado` (13 dic 2026): la página «Inteligencia financiera» unificada pinta el veredicto, la liquidez y
// la mora una sola vez arriba (VeredictoFondo y «El fondo hoy») y usa este componente por temas. Con
// `unificado` se omiten aquí esas tres piezas para no repetirlas; el Panel Principal no lo pasa y queda igual.
const FinancialChart = ({ stats, execStats, yearCmp, yearCmpError = false, selectedYears = [], onEditMeta, slotRiesgo = null, secciones = [], indicadores = [], unificado = false, ind = null }) => {
    const ver = (clave) => seVe(secciones, clave);
    const verInd = (clave) => seVe(indicadores, clave);
    // Etiqueta del período que cubren las cifras (regla de gobernanza: declarar el período)
    const periodoLabel = selectedYears.length > 0 ? selectedYears.join(' – ') : 'todos los años';
    const [expandDonut, setExpandDonut] = useState(false);
    // Fuente de la ganancia señalada (dona y tarjetas van sincronizadas): null = todas.
    const [fuenteActiva, setFuenteActiva] = useState(null);
    const [expandComp, setExpandComp] = useState(null);
    // Fuente elegida en «¿Vamos mejor que el año pasado?»: el recuadro de la izquierda compara esa fuente.
    const [fuenteGanancia, setFuenteGanancia] = useState('total');
    // Indicador destacado en «Resultados del año»: null = todas las tarjetas por igual.
    const [focoResultado, setFocoResultado] = useState(null);

    if (!stats) return null;

    // Calcular valores principales
    const disponible = disponibleTotal(stats);
    const mora = stats.moraCarteraEP || 0;
    // carteraDia viene del backend: cuotas Pendiente en el rango de años cuya fechaPagoMax >= hoy
    const prestadoVigente = stats.carteraDia || 0;

    const total = disponible + prestadoVigente;

    // (Se eliminaron aquí el array `data` y el componente `CustomTooltip`: restos de
    // un PieChart retirado hace tiempo, sin ninguna referencia en el render. Además
    // definían una paleta —Disponible púrpura, Cartera azul— que contradecía la que
    // sí se pinta en la leyenda del KPI de Capital Total.)

    // Mora medida como cartera en riesgo (PAR): cuotas vencidas sobre todo lo que se le debe al fondo, la misma
    // regla del veredicto (fondoIndicadores.js). Antes se dividía por el capital, caja incluida.
    const riskIndex = (prestadoVigente + mora) > 0 ? ((mora / (prestadoVigente + mora)) * 100).toFixed(1) : 0;
    const liquidity = total > 0 ? ((disponible / total) * 100).toFixed(1) : 0;
    // Banda sana de liquidez: 20% a 40% del capital (ver fondoIndicadores.js).
    const liqNum = parseFloat(liquidity);
    const liquidezSana = liqNum >= 20 && liqNum <= 40;


    // Baselines del año anterior — calculados por el backend desde la BD y AppSettings
    // (plan de mejora de gráficas: sin cifras congeladas en el código; los valores
    // 2025 quedan como semilla por defecto en dashboard-stats si AppSettings está vacío).
    // Sin respaldo fijo: había cifras de 2025 escritas aquí, y al pasar a 2027 aparecían rotuladas como de 2026.
    const baselinePrestamos = Number(stats?.baselines?.prestamos) || 0;
    const baselinePatrimonio = Number(stats?.baselines?.patrimonio) || 0;
    const baselineIntereses = Number(stats?.baselines?.intereses) || 0;
    const baselineAnio = stats?.baselines?.anio || (new Date().getFullYear() - 1);
    // NU: sin serie histórica por año (saldo único editado manualmente) — gobernado
    // por AppSetting rentabilidadCajaNUCierre{año}, igual patrón que patrimonioCierre.
    // Mora: sí tiene serie histórica real (Saving.valorAPenalizar por año) — dinámico.
    const baselineNU = Number(stats?.baselines?.nu) || 0;
    const baselineMora = Number(stats?.baselines?.mora) || 0;
    // Ganancia REAL del año anterior = suma de los 3 baselines de arriba. Distinto,
    // a propósito, de "rentabilidad2025"/metaGanancia más abajo — esa es la META del
    // comité para el año EN CURSO, no el resultado real del año anterior; mezclarlas
    // hacía que "Ganancia total del fondo · 2025" no coincidiera con la suma real de
    // sus 3 filas apenas alguno de los 3 baselines dejara de ser el valor congelado.
    const gananciaReal2025 = baselineIntereses + baselineNU + baselineMora;

    // ── Ganancia del año en curso (YTD) ───────────────────────────────────────
    // Se toma de fundProjection.js, la fuente ÚNICA del fondo, igual que hacen el
    // Panel Ejecutivo y el Ranking de Ahorro. Antes este panel sumaba sus propios
    // campos, lo que arrastraba dos errores: contaba intereses de cuotas de 2027 ya
    // pagadas (el selector de años de la página trae [año actual, año siguiente]) y
    // usaba solo estado 'Pago' mientras el baseline del año anterior usa
    // ('Pago','Abono'). El fallback conserva el cálculo anterior por si la serie del
    // Panel Ejecutivo no cargó.
    // El año en curso lo dice el servidor (calendario de Colombia): el de la referencia más uno.
    const anioActualProyeccion = yearCmp?.corte?.anioActual || Number(baselineAnio) + 1;
    const proyeccionFondo = computeFundProjection({ exec: execStats, stats, anioActual: anioActualProyeccion });
    const rentabilidadActual = proyeccionFondo?.gananciaRealYtd
        ?? ((stats.totalInteresesPagados || 0) + (stats.rentabilidadCajaNU || 0)
            + (stats.totalPenaltyValue || 0) + (stats.descuentoAnualVigente || 0));

    // ── Retorno del Capital ─────────────────────────────────────────────────
    //
    // Dos correcciones, las dos del mismo tipo: una cifra que se calculaba dos
    // veces en la misma pantalla y salía distinta.
    //
    // EL NUMERADOR. Esta tarjeta sumaba por su cuenta
    // `totalInteresesPagados + rentabilidadCajaNU + totalPenaltyValue`, mientras
    // que la fila "Ganancia total del fondo" de la tabla de abajo —en este mismo
    // archivo— usa `gananciaRealYtd`. No son lo mismo: `totalPenaltyValue`
    // EXCLUYE el "Descuento Total Anual Penalizacion", que en 2025 fue el 100%
    // de la mora del año. El panel mostraba dos ganancias distintas a unos
    // centímetros una de otra. Ahora las dos leen `rentabilidadActual`, que sale
    // de utils/fundProjection.js — la fuente única.
    //
    // EL DENOMINADOR. Dividir entre el patrimonio responde "cuánto rindió el
    // dinero que los socios TIENEN"; dividir entre el capital ponderado responde
    // "cuánto rindió el que el fondo TUVO PARA PRESTAR". El segundo es el
    // retorno sobre el capital medio, que es lo que reporta un fondo: el dinero
    // que entró en noviembre engorda el patrimonio sin haber podido generar casi
    // nada, y computarlo entero subestima el rendimiento. El servidor lo calcula
    // con el mismo services/reparto.js que el Reparto de Utilidades, así que las
    // dos pantallas no pueden discrepar. Si no llega, se cae al patrimonio y la
    // tarjeta lo dice.
    const rentabilidadTotalActual = rentabilidadActual;
    const capitalPonderadoFondo = Number(stats.capitalPonderadoTotal) || 0;
    const baseRetorno = capitalPonderadoFondo > 0 ? capitalPonderadoFondo : (patrimonioBase(stats) || 1);
    const baseRetornoEsPonderada = capitalPonderadoFondo > 0;
    const retornoCapital = (rentabilidadTotalActual / baseRetorno) * 100;

    // ── Comparación honesta contra el año anterior ────────────────────────────
    // El error que esto corrige: se dividía la ganancia ACUMULADA del año en curso
    // (unos pocos meses) entre la ganancia COMPLETA de 12 meses del año anterior. Con
    // el fondo rindiendo exactamente igual que el año pasado, ese cociente marca
    // "-40%" en agosto y solo llegaría a 0% el 31 de diciembre: medía el calendario,
    // no el desempeño. Ahora se compara contra el MISMO CORTE del año anterior
    // (enero → mes actual), que es la única comparación entre iguales.
    //
    // Intereses y mora tienen serie mensual real, así que su corte es medido. El
    // rendimiento de la cuenta NU no tiene histórico mensual (el admin edita un único
    // saldo), así que se prorratea su cierre anual y se declara como estimado en la UI
    // en vez de fingir un dato que no existe.
    const cmpCorte = yearCmp?.corte || null;
    const fraccionAnio = cmpCorte?.fraccionAnio ?? null;
    const seriePrev = yearCmp?.series?.find(s => Number(s.anio) === Number(baselineAnio)) || null;

    // ── Base de comparación: el RITMO del año anterior ────────────────────────
    // Se compara la ganancia acumulada de este año contra la del año anterior
    // prorrateada a la misma fracción de calendario transcurrida.
    //
    // Por qué no se usa el tramo ene–<mes> MEDIDO del año anterior: porque cuando
    // ese tramo es pequeño el porcentaje se dispara y deja de informar. Caso real
    // de este fondo: en 2025 casi todo el interés venció en el segundo semestre,
    // así que su tramo hasta agosto fue de apenas ~$127 mil frente a ~$1,5 M del
    // año completo. Dividir la ganancia de este año entre esa base daba +2.308%:
    // aritméticamente cierto, pero ilegible y alarmante sin motivo.
    //
    // El prorrateo del año COMPLETO da una base estable (nunca cerca de cero) y
    // responde justo lo que la tarjeta promete: si el fondo va por encima o por
    // debajo del ritmo con que cerró el año pasado. Además usa `gananciaReal2025`,
    // la misma cifra que la tabla muestra en la columna del año completo, así que
    // no puede desalinearse con ella (antes el NU del comparador podía valer 0 si
    // faltaba su AppSetting de cierre, mientras la tabla mostraba el valor de
    // respaldo — dos números distintos para lo mismo).
    const gananciaPrevRitmo = (gananciaReal2025 > 0 && fraccionAnio !== null)
        ? gananciaReal2025 * fraccionAnio
        : null;
    // Avance sobre el TOTAL del año anterior: sigue siendo útil ("llevamos el 65% de lo
    // que ganamos en todo 2025"), pero es un porcentaje de avance, nunca una caída.
    const avanceSobreAnioCompleto = gananciaReal2025 > 0 ? (rentabilidadActual / gananciaReal2025) * 100 : null;
    // Delta en pesos contra el año anterior COMPLETO (distinto del delta contra el
    // RITMO de arriba): mientras el año esté en curso, casi siempre será negativo —
    // eso es normal, no una caída, así que se lee "faltan $X" en vez de "-$X".
    // Solo se vuelve positivo si el fondo ya superó en lo que va del año la ganancia
    // de los 12 meses completos del año anterior.
    const diferenciaVsAnioCompleto = gananciaReal2025 > 0 ? rentabilidadActual - gananciaReal2025 : null;
    // % de crecimiento vs el año anterior COMPLETO — el dato principal que pide el
    // comité para "Resultado total". A diferencia de growthVsPrevYtd (que compara
    // contra el RITMO prorrateado y por eso puede evaluarse como "bien/mal"), este
    // será negativo la mayor parte del año por pura aritmética de calendario —
    // comparar un acumulado parcial contra 12 meses completos — así que NUNCA se
    // pinta en rojo ni se lee como desempeño débil; ver el uso más abajo.
    const crecimientoVsAnioCompleto = gananciaReal2025 > 0 ? ((rentabilidadActual / gananciaReal2025) - 1) * 100 : null;
    const nombreMesCorte = cmpCorte
        ? new Date(cmpCorte.anioActual, cmpCorte.mes - 1, cmpCorte.dia).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })
        : null;

    // Cortes por fuente. `null` significa "no hay serie para comparar" — se propaga
    // hasta la UI para mostrar "—" en vez de un 0 que se leería como una caída total.
    const interesesPrevYtd = seriePrev ? seriePrev.ytdAlCorte.intereses : null;
    const serieActual = yearCmp?.series?.find(s => s.esAnioEnCurso) || null;
    // Intereses de préstamos — bug real detectado y corregido: esta celda usaba
    // serieActual.ytdAlCorte.intereses, que corta las cuotas por su FECHA DE
    // VENCIMIENTO (fechaPagoMax) hasta el día de hoy. LoanPayment no guarda
    // fecha de pago real, solo la de vencimiento — así que cuando un socio paga
    // por adelantado una cuota con vencimiento posterior a hoy, ese corte la
    // excluye aunque el dinero YA esté cobrado. Consecuencia verificada: la fila
    // de la tabla mostraba $1.642.748 mientras "Ganancia total del fondo" (que sí
    // usa intCobradosAnio, sin cortar por día) sumaba $3.051.668 — las filas no
    // cuadraban con el total de su propia tabla, por $343.266 exactos: el valor
    // de las cuotas futuras ya pagadas. Se prioriza ahora intCobradosAnio (lo
    // realmente cobrado este año), que es lo que la columna promete ("lo que
    // llevamos") y lo mismo que ya usa el encabezado de ganancia — así ambas
    // cifras vuelven a sumar exacto. ytdAlCorte queda de respaldo si el endpoint
    // de comparación no cargó.
    const interesesActualYtd = proyeccionFondo?.intCobradosAnio
        ?? serieActual?.ytdAlCorte.intereses
        ?? (stats.totalInteresesPagados || 0);
    const moraActualYtd = serieActual?.ytdAlCorte.mora
        ?? proyeccionFondo?.moraYtdReal
        ?? (stats.totalPenaltyValue || 0);
    const colocacionPrevYtd = seriePrev ? seriePrev.ytdAlCorte.colocacion : null;
    const colocacionActualYtd = serieActual ? serieActual.ytdAlCorte.colocacion : (stats.totalPrestamos || 0);

    // Ahorro: mismo criterio que Préstamos/Intereses — el año anterior siempre
    // está cerrado (12 meses) y el año en curso es naturalmente parcial mientras
    // dure el año, así que ahorroPorAnio ya trae exactamente lo que
    // YearProgressCard espera sin necesidad de un corte adicional.
    const ahorroPorAnioArr = stats.ahorroPorAnio || [];
    const ahorroFilaPrev = ahorroPorAnioArr.find(a => Number(a.anio) === baselineAnio);
    const ahorroFilaActual = ahorroPorAnioArr.find(a => Number(a.anio) === baselineAnio + 1);
    const ahorroPrevTotal = ahorroFilaPrev?.total || 0;
    const ahorroActualTotal = ahorroFilaActual?.total || 0;
    const ahorroComposicionNota = (() => {
        if (!ahorroFilaActual || !ahorroFilaActual.total) return null;
        const mensualPct = Math.round((ahorroFilaActual.mensual / ahorroFilaActual.total) * 100);
        const aportesPct = 100 - mensualPct;
        return aportesPct > 0
            ? `${mensualPct}% es ahorro mensual recurrente y ${aportesPct}% son aportes iniciales de socios nuevos.`
            : 'El 100% proviene del ahorro mensual recurrente de los socios — la señal más sana de disciplina de ahorro.';
    })();
    // ── Años siguientes (2027, 2028…): lo que YA existe, como referencia extra de cada tarjeta ──────────────────
    // No es un resultado, es lo registrado o agendado. Hay cuotas agendadas hasta 2028, así que el servidor manda
    // un elemento por año futuro hasta el último con algo registrado (`siguientesAnios`), y cada tarjeta y la
    // tabla «Fuente de ingreso» pintan uno por año. Solo en las tarjetas que tienen un valor para esos años: el
    // patrimonio es un saldo a una fecha y la mora se acredita por período, y se dice en la nota de la sección.
    const anioSig = baselineAnio + 2;
    const sigs = (Array.isArray(yearCmp?.siguientesAnios) && yearCmp.siguientesAnios.length
        ? yearCmp.siguientesAnios
        : (yearCmp?.siguienteAnio ? [yearCmp.siguienteAnio] : []))
        .filter(x => x && Number(x.anio) >= anioSig)
        .sort((a, b) => a.anio - b.anio);
    // El primero tiene que ser el año que toca (baseline + 2); si el servidor habla de otro, no se pinta nada.
    const sig = sigs[0]?.anio === anioSig ? sigs[0] : null;
    const sigsValidos = sig ? sigs : [];
    const anioSigUltimo = sigsValidos.length ? sigsValidos[sigsValidos.length - 1].anio : anioSig;
    const rotuloSig = anioSigUltimo > anioSig ? `${anioSig}–${anioSigUltimo}` : `${anioSig}`;
    const aniosFuturos = sigsValidos.length ? sigsValidos.map(x => x.anio) : [anioSig];
    const fmtMonto = pesos;
    const siguienteAhorro = sigsValidos.map(x => ({
        anio: x.anio, valor: ahorroPorAnioArr.find(a => Number(a.anio) === x.anio)?.total || 0,
        etiqueta: 'ya acreditado', nota: 'ahorro de socios que ya pagaron por adelantado ese año',
    }));
    const siguientePrestamos = sigsValidos.map(x => ({
        anio: x.anio, valor: x.colocacion, etiqueta: 'ya desembolsado', nota: 'créditos con fecha de ese año',
    }));
    const siguienteIntereses = sigsValidos.map(x => ({
        anio: x.anio, valor: x.intereses.total, etiqueta: 'agendado',
        nota: `${fmtMonto(x.intereses.agendado)} por cobrar en cuotas que vencen ese año y ${fmtMonto(x.intereses.cobrado)} ya cobrados por adelantado`,
    }));
    const siguienteNU = sigsValidos.filter(x => x.nu !== null).map(x => ({
        anio: x.anio, valor: x.nu, etiqueta: 'cierre guardado', nota: 'el cierre de ese año que el administrador ya registró',
    }));
    // El numerador es la MISMA cifra que la tarjeta muestra en grande (la ganancia
    // acumulada del año, incluida la cuenta NU), para que el porcentaje y el monto
    // no puedan contar historias distintas.
    //
    // Guarda de arranque de año: en enero la fracción transcurrida es tan pequeña
    // que cualquier cociente se dispara. Antes de que haya un mes corrido no se
    // muestra porcentaje, se dice que aún es pronto.
    const baseComparableValida = gananciaPrevRitmo !== null
        && gananciaPrevRitmo > 0
        && fraccionAnio >= FRACCION_MINIMA;
    const growthVsPrevYtd = baseComparableValida
        ? ((rentabilidadActual / gananciaPrevRitmo) * 100 - 100)
        : null;
    const comparacionPrematura = fraccionAnio !== null && fraccionAnio < FRACCION_MINIMA;
    // Un crecimiento enorme se comunica mejor como múltiplo: "3,4× el ritmo de 2025"
    // en vez de "+240,0%", que a partir de cierto tamaño se lee como un error.
    // Ritmo del año anterior para una magnitud dada: su total prorrateado al
    // calendario transcurrido. Es la base que usan las tarjetas y los análisis.
    const ritmoPrev = (totalAnterior) => (fraccionAnio > 0 ? totalAnterior * fraccionAnio : totalAnterior);
    const fmtVariacion = (pct) => pct >= 200
        ? `${(1 + pct / 100).toFixed(1).replace('.', ',')}×`
        : `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`;

    // Dos % de cumplimiento por fila de la tabla "Fuente de ingreso", pedidos
    // explícitamente por el comité para no depender solo de las cifras en pesos:
    //
    // 1. "vs ritmo {año anterior}": compara lo que llevamos contra el RITMO del
    //    año anterior (su total prorrateado a la fracción de calendario ya
    //    transcurrida) — el mismo criterio "manzana con manzana" que usa el resto
    //    del panel, nunca contra el año anterior completo. `masEsMejor=false`
    //    invierte el color en Mora, donde crecer es una mala señal, no un logro.
    // (La segunda lectura —«% del estimado ya en caja»— se retiró junto con la columna de proyección: esa columna ahora
    // muestra lo ya registrado del año siguiente, que no tiene un «porcentaje cumplido».)
    const badgeRitmo = (actual, baseline, masEsMejor = true) => {
        const base = ritmoPrev(baseline);
        if (!(base > 0) || comparacionPrematura) return null;
        const pct = ((actual / base) - 1) * 100;
        const favorable = masEsMejor ? pct >= 0 : pct < 0;
        return (
            <span className={`block text-[10px] font-bold mt-0.5 ${favorable ? 'text-emerald-600' : 'text-red-600'}`}>
                {pct >= 0 ? '▲' : '▼'} {fmtVariacion(pct)} vs ritmo {baselineAnio}
            </span>
        );
    };

    const rentabilidad2025 = Number(stats?.baselines?.metaGanancia) || 2448052;
    const achievement = (rentabilidadActual / rentabilidad2025) * 100; // Porcentaje de cumplimiento de la meta
    // El color mira si la ganancia va a tiempo, no cuánto falta para diciembre: en enero, el 1% de la meta no es una alerta.
    const estadoMeta = achievement >= 100 ? achievement : comparacionPrematura ? 80 : Math.min(99, fraccionAnio > 0 ? achievement / fraccionAnio : achievement);
    const growthValue = achievement - 100; // Avance sobre la meta anual (NO es "vs año anterior")

    let growthBgClass = "bg-gray-50 border-gray-200 text-gray-500";
    let growthTextClass = "text-gray-900";
    let growthLabelClass = "text-gray-500";

    if (estadoMeta < 80) {
        growthBgClass = "bg-red-50 border-red-100"; // Rojo muy suave (estilo Cartera en Mora)
        growthTextClass = "text-red-700";
        growthLabelClass = "text-red-600/70";
    } else if (estadoMeta >= 80 && estadoMeta < 100) {
        growthBgClass = "bg-orange-50 border-orange-100"; // Naranja suave
        growthTextClass = "text-orange-700";
        growthLabelClass = "text-orange-600/70";
    } else {
        growthBgClass = "bg-emerald-50 border-emerald-100"; // Verde suave
        growthTextClass = "text-emerald-700";
        growthLabelClass = "text-emerald-600/70";
    }

    // --- ESTIMADO AL CIERRE DE AÑO — mismo modelo que ExecutivePanelPage.jsx (utils/fundProjection.js) ---
    // Antes: proyeccionIntereses = stats.totalIntereses * 0.95, donde totalIntereses suma
    // TODOS los intereses agendados en el rango del selector de años de esta página (por
    // defecto año actual + año siguiente) — es decir, mezclaba intereses de 2027 en la
    // "proyección de cierre 2026" apenas alguien tocara ese filtro, o incluso por defecto
    // si hay cuotas ya agendadas para el año siguiente. El nuevo modelo usa únicamente
    // cobrado/agendado del año calendario en curso (independiente del selector de arriba)
    // más la tasa de recaudo real observada — igual que en el Panel Ejecutivo, para que
    // ambos paneles nunca muestren cifras distintas de "cuánto ganará el fondo este año".
    // Se muestra el escenario conservador (no "base"/optimista) en todas las
    // filas por decisión explícita: un solo número prudente, sin rangos ni notas.
    // (anioActualProyeccion y proyeccionFondo se calculan arriba, junto a la ganancia YTD)
    const proyeccionIntereses = proyeccionFondo?.intereses?.conservador ?? 0;
    const proyeccionCajaNU = proyeccionFondo?.nu?.conservador ?? 0;
    const proyeccionPenalidad = proyeccionFondo?.penalidad?.conservador ?? 0;
    const proyeccionTotal = proyeccionFondo?.total?.conservador ?? 0;

    // `ind` (13 dic 2026): la página «Nuestro Fondo» pasa los indicadores con que pinta su veredicto, para que el
    // diagnóstico lea exactamente las mismas cifras. Sin él (Panel Principal) se calculan aquí, como antes.
    const indFondo = ind || computeFondoIndicadores({ stats, execStats, yearCmp });


    return (
        <div className="flex flex-col w-full">
            {/* ── VEREDICTO EJECUTIVO ──────────────────────────────────────────────
                Un solo semáforo en toda la app: sale de computeFondoIndicadores, igual
                que el de la página unificada. Antes este componente contaba las cinco
                señales por su cuenta y, con datos de borde, podía dar otro color. */}
            {!unificado && <VeredictoFondo ind={indFondo} incrustado />}

            {slotRiesgo}

            {/* ── KPIs EJECUTIVOS — 5 métricas con delta vs 2025 ────────────────── */}
            {/* Con `slotRiesgo` arriba, "Mora Cartera" repetiría el mismo número que
                la tarjeta "Índice de Mora" a dos centímetros de distancia. Se quita
                aquí —no en el Panel Principal, donde esas tarjetas quedan mucho más
                abajo y el KPI sí adelanta información— y la fila pasa a cinco
                columnas para no dejar un hueco. */}
            {ver('kpis') && (
            <div id="fi-kpis" className={`scroll-mt-24 grid border-b border-gray-100 ${unificado ? 'grid-cols-1 sm:grid-cols-3' : slotRiesgo ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5'}`}>
                {/* KPI 1: Capital Total */}
                <div className="bg-gradient-to-br from-emerald-50 to-white relative p-5 flex transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:z-10 flex-col gap-3 border-b md:border-b-0 border-r border-gray-100">
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Capital Total</p>
                        <div className="bg-emerald-100 p-1.5 rounded-xl"><DollarSign className="h-3.5 w-3.5 text-emerald-600" /></div>
                    </div>
                    <p className="text-[22px] font-black text-gray-900 font-mono leading-none">
                        {pesos(total)}
                    </p>
                    {/* Aquí SÍ es válido comparar contra el año completo: el capital es un
                        saldo a una fecha (un stock), no un acumulado del período. Contrastar
                        el saldo de hoy con el saldo de cierre del año anterior compara dos
                        fotos equivalentes. Solo se corrige el año fijo en el texto. */}
                    {(() => {
                        const ref = baselinePatrimonio;
                        const pct = ((total / ref) * 100 - 100).toFixed(1);
                        const up = total >= ref;
                        return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start ${up ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{up ? '▲' : '▼'} {Math.abs(pct)}% vs cierre {baselineAnio}</span>;
                    })()}
                    <div>
                        <div className="flex h-1.5 rounded-full overflow-hidden gap-px">
                            <div className="bg-lime-500 rounded-l-full" style={{ width: `${total > 0 ? (disponible / total) * 100 : 0}%` }} />
                            <div className="bg-emerald-700 rounded-r-full flex-1" />
                        </div>
                        <div className="flex items-center gap-2 mt-1.5 text-[10px] font-bold">
                            <span className="text-lime-600">● Disponible</span>
                            <span className="text-emerald-700">● Cartera</span>
                        </div>
                    </div>
                </div>

                {/* KPI 2: Liquidez — paleta semántica: verde = salud financiera, ámbar = atención.
                    En la página unificada la liquidez ya está en el veredicto y en «El fondo hoy». */}
                {!unificado && (
                <div className={`relative p-5 flex transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:z-10 flex-col gap-3 border-b md:border-b-0 border-r border-gray-100 ${liquidezSana ? 'bg-gradient-to-br from-emerald-50 to-white' : 'bg-gradient-to-br from-amber-50 to-white'}`}>
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Liquidez</p>
                        <div className={`p-1.5 rounded-xl ${liquidezSana ? 'bg-emerald-100' : 'bg-amber-100'}`}>
                            <ActivitySquare className={`h-3.5 w-3.5 ${liquidezSana ? 'text-emerald-600' : 'text-amber-600'}`} />
                        </div>
                    </div>
                    <p className="text-[26px] font-black text-gray-900 font-mono leading-none">
                        {liquidity}<span className="text-sm font-bold text-gray-400 ml-0.5">%</span>
                    </p>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start ${liquidezSana ? 'bg-emerald-100 text-emerald-700' : liqNum > 40 ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
                        {liquidezSana ? '● En la banda sana' : liqNum > 40 ? '● Plata quieta' : '▲ Ajustada'}
                    </span>
                    <div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${liquidezSana ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${liquidity}%` }} />
                        </div>
                        <p className="text-[10px] text-gray-500 font-bold mt-1">{pesos(disponible)} disponibles</p>
                    </div>
                </div>

                )}

                {/* KPI 3: Mora en Cartera — se omite cuando el detalle de mora ya
                    está pintado justo arriba (ver el comentario de la rejilla). */}
                {!slotRiesgo && !unificado && (
                <div className={`relative p-5 flex transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:z-10 flex-col gap-3 border-b md:border-b-0 border-r border-gray-100 ${parseFloat(riskIndex) > 5 ? 'bg-gradient-to-br from-red-50 to-white' : 'bg-gradient-to-br from-blue-50 to-white'}`}>
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Mora Cartera</p>
                        <div className={`p-1.5 rounded-xl ${parseFloat(riskIndex) > 5 ? 'bg-red-100' : 'bg-blue-100'}`}>
                            {parseFloat(riskIndex) > 5 ? <AlertTriangle className="h-3.5 w-3.5 text-red-600" /> : <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />}
                        </div>
                    </div>
                    <p className="text-[26px] font-black text-gray-900 font-mono leading-none">
                        {riskIndex}<span className="text-sm font-bold text-gray-400 ml-0.5">%</span>
                    </p>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start ${parseFloat(riskIndex) <= 3 ? 'bg-emerald-100 text-emerald-700' : parseFloat(riskIndex) <= 5 ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>
                        {parseFloat(riskIndex) <= 3 ? '● Bajo' : parseFloat(riskIndex) <= 5 ? '● Aceptable' : '⚠ Atención'}
                    </span>
                    <div>
                        <div className="relative flex h-1.5 rounded-full overflow-hidden">
                            <div className="bg-emerald-400 w-[33%]" />
                            <div className="bg-amber-400 w-[17%]" />
                            <div className="bg-red-400 flex-1" />
                            <div className="absolute top-0 bottom-0 w-0.5 bg-gray-900 rounded-full" style={{ left: `${Math.min(parseFloat(riskIndex) * 2, 98)}%` }} />
                        </div>
                        <p className="text-[10px] text-gray-500 font-bold mt-1">{pesos(mora)} en mora</p>
                    </div>
                </div>
                )}

                {/* KPI 4: Ganancia YTD */}
                <div className={`relative p-5 flex transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:z-10 flex-col gap-3 border-b md:border-b-0 border-r border-gray-100 bg-gradient-to-br ${estadoMeta >= 100 ? 'from-emerald-50' : estadoMeta >= 80 ? 'from-amber-50' : 'from-red-50'} to-white`}>
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Ganancia {new Date().getFullYear()}</p>
                        <div className={`p-1.5 rounded-xl ${estadoMeta >= 80 ? 'bg-emerald-100' : 'bg-amber-100'}`}>
                            <TrendingUp className={`h-3.5 w-3.5 ${estadoMeta >= 80 ? 'text-emerald-600' : 'text-amber-600'}`} />
                        </div>
                    </div>
                    <p className="text-[19px] font-black text-gray-900 font-mono leading-none">
                        {pesos(rentabilidadActual)}
                    </p>
                    {/* Antes esta insignia decía "vs {año anterior}" pero dividía entre la META
                        anual, no entre lo ganado el año anterior: dos tarjetas del panel podían
                        mostrar porcentajes distintos con la misma etiqueta. Ahora compara contra
                        el año anterior AL MISMO CORTE, que es lo que la etiqueta promete. */}
                    {growthVsPrevYtd !== null ? (
                        <span
                            title={`Ganancia acumulada de este año frente al ritmo de ${baselineAnio}: se compara contra el resultado de ese año prorrateado al ${fraccionAnio !== null ? (fraccionAnio * 100).toFixed(0) : '—'}% del calendario ya transcurrido.`}
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start border ${growthVsPrevYtd >= 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-red-50 text-red-700 border-red-100'}`}>
                            {growthVsPrevYtd >= 0 ? '▲' : '▼'} {growthVsPrevYtd >= 200 ? fmtVariacion(growthVsPrevYtd) : `${Math.abs(growthVsPrevYtd).toFixed(1)}%`} vs ritmo {baselineAnio}
                        </span>
                    ) : (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full self-start border bg-gray-50 text-gray-600 border-gray-200">
                            {comparacionPrematura ? 'Aún es pronto para comparar' : `Sin comparativo de ${baselineAnio}`}
                        </span>
                    )}
                    <div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${estadoMeta >= 100 ? 'bg-emerald-500' : estadoMeta >= 80 ? 'bg-amber-500' : 'bg-red-500'}`}
                                style={{ width: `${Math.min(achievement, 100)}%` }} />
                        </div>
                        {onEditMeta ? (
                            <button onClick={onEditMeta} className="text-[10px] text-gray-500 font-bold mt-1 hover:text-brand-primary transition-colors flex items-center gap-1" title="Editar meta anual">
                                {achievement.toFixed(0)}% de la meta de {pesos(rentabilidad2025)} <Edit2 className="w-2.5 h-2.5" />
                            </button>
                        ) : (
                            <p className="text-[10px] text-gray-500 font-bold mt-1">{achievement.toFixed(0)}% de la meta de {pesos(rentabilidad2025)}</p>
                        )}
                    </div>
                </div>

                {/* La tarjeta «Proyección al Cierre» se quitó el 13 dic 2026 (pedido de Vladi al
                    unificar Inteligencia financiera con el Panel ejecutivo): era un estimado al
                    cierre del año, lo mismo que el gerente pidió quitar de los paneles el 8 dic.
                    El botón para editar la meta del comité pasó a la tarjeta de Ganancia. */}

                {/* KPI 6: Retorno del Capital — subida aquí desde "Indicadores de Riesgo y
                    Rendimiento" (más abajo en la página) para que quede al lado de la
                    proyección de cierre: responde la pregunta que sigue naturalmente a
                    "¿cuánto vamos a ganar?" — "¿y qué tan bien está rindiendo el capital
                    de los socios?". Mismo cálculo que RiskReturnIndicators.jsx, así que no
                    puede mostrar un número distinto al que ya vio el socio más abajo. */}
                <div className={`relative p-5 flex transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:z-10 flex-col gap-3 bg-gradient-to-br ${retornoCapital >= 5 ? 'from-emerald-50' : retornoCapital >= 2 ? 'from-amber-50' : 'from-gray-50'} to-white`}>
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Retorno del Capital</p>
                        <div className={`p-1.5 rounded-xl ${retornoCapital >= 5 ? 'bg-emerald-100' : retornoCapital >= 2 ? 'bg-amber-100' : 'bg-gray-100'}`}>
                            <TrendingUp className={`h-3.5 w-3.5 ${retornoCapital >= 5 ? 'text-emerald-600' : retornoCapital >= 2 ? 'text-amber-600' : 'text-gray-500'}`} />
                        </div>
                    </div>
                    <p className="text-[22px] font-black text-gray-900 font-mono leading-none">
                        {retornoCapital.toFixed(1)}<span className="text-sm font-bold text-gray-400 ml-0.5">%</span>
                    </p>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start ${retornoCapital >= 5 ? 'bg-emerald-100 text-emerald-700' : retornoCapital >= 2 ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
                        {retornoCapital >= 5 ? '▲ Saludable' : retornoCapital >= 2 ? '● Moderado' : comparacionPrematura ? 'El año apenas empieza' : '▼ Revisar'}
                    </span>
                    <div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${retornoCapital >= 5 ? 'bg-emerald-500' : retornoCapital >= 2 ? 'bg-amber-500' : 'bg-gray-300'}`}
                                style={{ width: `${Math.min(retornoCapital * 10, 100)}%` }} />
                        </div>
                        <p className="text-[10px] text-gray-500 font-bold mt-1">
                            {pesos(rentabilidadTotalActual)} ganancia / {pesos(baseRetorno)} {baseRetornoEsPonderada ? 'capital que trabajó' : 'patrimonio'}
                        </p>
                    </div>
                </div>
            </div>
            )}

            {/* Gráficos — 3 columnas */}
            {ver('composicion') && (
            <div id="fi-composicion" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 border-b border-gray-100">

                {/* Chart 2: Capital del Fondo — composición patrimonial */}
                {(() => {
                    const aportes = stats.totalInitialContributions || 0;
                    const ahorros = Math.max(0, (stats.totalSavings || 0) - (stats.totalPenaltyValue || 0));
                    const tf = aportes + ahorros;
                    const ahorroPct = tf > 0 ? ((ahorros / tf) * 100) : 0;
                    const aportePct = tf > 0 ? ((aportes / tf) * 100) : 0;

                    const diagnostico = ahorroPct >= 60
                        ? { signal: '✓ Fondeo sano', color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-100', txt: `El ahorro recurrente (${ahorroPct.toFixed(0)}%) sostiene el capital — la base más robusta para una cooperativa. Cada peso de ahorro mensual adicional se traduce directamente en mayor cupo crediticio para los socios.` }
                        : ahorroPct >= 40
                        ? { signal: '● Fondeo mixto', color: 'text-blue-700', bg: 'bg-blue-50 border-blue-100', txt: `Balance entre ahorros (${ahorroPct.toFixed(0)}%) y aportes (${aportePct.toFixed(0)}%). Incrementar el ahorro mensual ampliaría la capacidad prestable de forma sostenible.` }
                        : { signal: '▲ Revisar fondeo', color: 'text-amber-700', bg: 'bg-amber-50 border-amber-100', txt: `Los aportes dominan (${aportePct.toFixed(0)}%). Fortalecer el ahorro mensual es la palanca de crecimiento más importante — convierte el fondo de capitalización puntual a acumulación continua.` };

                    return (
                        <div className="p-6 flex flex-col gap-4">
                            {/* Encabezado */}
                            <div>
                                <h3 className="text-[12px] font-black text-gray-800">Capital del Fondo</h3>
                                <p className="text-[10px] text-gray-400 mt-0.5">Composición del patrimonio · socios activos · ahorro neto de recargos por mora</p>
                            </div>

                            {/* Patrimonio total centrado */}
                            <div className="text-center py-2">
                                <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest mb-1">Patrimonio Total</p>
                                <p className="text-[26px] font-black text-gray-900 font-mono leading-none">
                                    {pesos(tf)}
                                </p>
                                {notaAhorroConReparto(stats) && <p className="text-[10px] text-gray-500 mt-1">{notaAhorroConReparto(stats)}</p>}
                            </div>

                            {/* Barra de composición apilada */}
                            <div>
                                <div className="flex h-7 rounded-full overflow-hidden shadow-inner">
                                    <div className="bg-amber-400 flex items-center justify-center transition-all"
                                        style={{ width: `${aportePct}%` }}>
                                        {aportePct >= 15 && <span className="text-[11px] font-black text-white">{aportePct.toFixed(0)}%</span>}
                                    </div>
                                    <div className="bg-emerald-500 flex items-center justify-center flex-1 transition-all">
                                        <span className="text-[11px] font-black text-white">{ahorroPct.toFixed(0)}%</span>
                                    </div>
                                </div>
                                <div className="flex justify-between mt-2 text-[11px] font-bold">
                                    <span className="flex items-center gap-1 text-amber-600"><span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />Base Patrimonial</span>
                                    <span className="flex items-center gap-1 text-emerald-600">Ahorro Recurrente<span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /></span>
                                </div>
                            </div>

                            {/* Stat cards */}
                            <div className="grid grid-cols-2 gap-2">
                                <div className="bg-amber-50 border border-amber-100 rounded-xl p-3">
                                    <p className="text-[11px] font-black text-amber-600 uppercase tracking-wider">Aportes Iniciales</p>
                                    <p className="text-[13px] font-black text-amber-800 font-mono mt-0.5">{pesos(aportes)}</p>
                                    <p className="text-[11px] text-amber-600/70 mt-0.5">{aportePct.toFixed(0)}% del capital</p>
                                </div>
                                <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3">
                                    <p className="text-[11px] font-black text-emerald-600 uppercase tracking-wider">Ahorros Mensuales</p>
                                    <p className="text-[13px] font-black text-emerald-800 font-mono mt-0.5">{pesos(ahorros)}</p>
                                    <p className="text-[11px] text-emerald-600/70 mt-0.5">{ahorroPct.toFixed(0)}% del capital</p>
                                </div>
                            </div>

                            {/* Diagnóstico condensado */}
                            <div className={`rounded-xl px-3 py-2.5 border mt-auto ${diagnostico.bg}`}>
                                <div className="flex items-center gap-1.5 mb-1">
                                    <span className={`text-[11px] font-black uppercase tracking-widest ${diagnostico.color}`}>{diagnostico.signal}</span>
                                </div>
                                <p className={`text-[10px] leading-relaxed ${diagnostico.color.replace('700', '600')}`}>{diagnostico.txt}</p>
                            </div>
                        </div>
                    );
                })()}


                {/* Chart 3: Rentabilidad — col-span-2, nuevo layout: titular → donut izq + cards der */}
                <div className="lg:col-span-2 flex flex-col">
                    {(() => {
                        // Las tres fuentes del AÑO EN CURSO, con la misma cuenta que la tarjeta
                        // «Ganancia» (fundProjection.gananciaRealYtd): intereses cobrados este año,
                        // rendimiento NU y recargos por mora del año. Antes la dona sumaba los
                        // intereses de los años marcados en el filtro y la tarjeta solo los de este
                        // año, así que «Ganancia total» y «Ganancia {año}» daban dos cifras distintas
                        // a centímetros. Colores fijos por concepto (utils/graficos.js).
                        const interesesDona = proyeccionFondo?.intCobradosAnio ?? (stats.totalInteresesPagados || 0);
                        const moraDona = proyeccionFondo?.moraYtdReal ?? (stats.totalPenaltyValue || 0);
                        const nuDona = stats.rentabilidadCajaNU || 0;
                        // Colores corporativos de Credifuturo (utils/graficos.js · COLOR_FUENTE_GANANCIA), validados para
                        // daltonismo; el texto va siempre en tinta gris y el color solo lo lleva la marca de la serie.
                        const rentSources = [
                            { clave: 'intereses', label: 'Intereses de préstamos', corto: 'Intereses', value: interesesDona, hex: COLOR_FUENTE_GANANCIA.intereses },
                            { clave: 'nu',        label: 'Rendimiento cuenta NU',  corto: 'Cta. NU',   value: nuDona,        hex: COLOR_FUENTE_GANANCIA.nu },
                            { clave: 'mora',      label: 'Cobros por mora',        corto: 'Mora',      value: moraDona,      hex: COLOR_FUENTE_GANANCIA.mora },
                        ];
                        const totalRent = rentSources.reduce((s, x) => s + x.value, 0);
                        const activa = rentSources.find((x) => x.clave === fuenteActiva) || null;
                        const alternar = (clave) => setFuenteActiva((a) => (a === clave ? null : clave));
                        const opacidad = (clave) => (fuenteActiva == null || fuenteActiva === clave ? 1 : 0.3);
                        const sorted = [...rentSources].sort((a, b) => b.value - a.value);
                        const topPct = totalRent > 0 ? ((sorted[0].value / totalRent) * 100).toFixed(0) : 0;
                        const secondPct = totalRent > 0 ? ((sorted[1].value / totalRent) * 100).toFixed(0) : 0;

                        const analysisTexts = {
                            'Intereses de préstamos': <>La <strong>cartera crediticia</strong> lidera los ingresos con el {topPct}% — la estructura más sana para una cooperativa. Esta concentración es deseable pero concentra el riesgo: <strong>una caída en colocación o aumento de mora impacta el flujo directamente</strong>. El rendimiento NU ({secondPct}%) complementa como buffer. <strong>Acción clave:</strong> mora &lt;5%, sostener colocación y explorar instrumentos complementarios.</>,
                            'Rendimiento cuenta NU': <><strong className="text-amber-700">Señal de alerta:</strong> el NU lidera ({topPct}%) sobre la cartera ({secondPct}%). En una cooperativa sana el NU es complementario (15–25%), no estructural. Capital estacionado pierde la diferencia de 12–20 puntos entre tasa activa y rendimiento NU. <strong>Acción prioritaria:</strong> revisar política de aprobación y fijar meta mensual de colocación.</>,
                            'Cobros por mora': <><strong className="text-red-700">Alerta crítica:</strong> mora lidera ingresos ({topPct}%). Las penalidades no son sostenibles — erosionan la confianza y ocultan deterioro patrimonial. <strong>Plan urgente:</strong> auditar cartera vencida, cobro preventivo 15 días antes del vencimiento y revisar criterios de aprobación.</>,
                        };

                        return (
                            <>
                            {/* HOOK: Titular ganancia total */}
                            <div className="px-6 pt-5 pb-4 border-b border-gray-100 flex items-center justify-between gap-4">
                                <div>
                                    <h3 className="text-[12px] font-black text-gray-800">¿Cuánto está ganando el fondo?</h3>
                                    {/* El período es el AÑO EN CURSO, no el selector de años de la página:
                                        esta cifra viene de fundProjection.js, que siempre acota al año
                                        calendario vigente. Antes el rótulo decía "2026 – 2027" y sugería
                                        que la ganancia incluía el año siguiente. */}
                                    <p className="text-[10px] text-gray-400 mt-0.5">
                                        Intereses y recargos de {anioActualProyeccion} al {new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })} · Cta. NU: valor acumulado ingresado manualmente
                                    </p>
                                    {unificado && (
                                        <p className="text-[10px] font-bold text-gray-500 mt-1">Año en curso · no cambia con los filtros</p>
                                    )}
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="text-right">
                                        <p className="text-[11px] font-black text-emerald-600 uppercase tracking-widest">Ganancia Total</p>
                                        <p className="text-[26px] font-black text-emerald-700 font-mono leading-none">
                                            {pesos(totalRent)}
                                        </p>
                                    </div>
                                    <button onClick={() => setExpandDonut(true)} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-400 hover:text-gray-700 flex-shrink-0" title="Ampliar y analizar">
                                        <Maximize2 className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>

                            {/* BODY: Donut izquierda + fuentes derecha */}
                            <div className="flex flex-col md:flex-row flex-1">
                                {/* Donut — LEFT (visual principal) */}
                                <div className="md:w-[45%] flex items-center justify-center p-4 border-b md:border-b-0 md:border-r border-gray-100">
                                    <div className="relative w-full" style={{ height: 260 }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <PieChart margin={{ top: 8, right: 40, bottom: 8, left: 40 }}>
                                                <Pie
                                                    data={rentSources}
                                                    cx="50%" cy="50%"
                                                    innerRadius="44%" outerRadius="70%"
                                                    dataKey="value" nameKey="label"
                                                    startAngle={90} endAngle={-270} paddingAngle={3}
                                                    onMouseEnter={(_, i) => setFuenteActiva(rentSources[i]?.clave ?? null)}
                                                    onMouseLeave={() => setFuenteActiva(null)}
                                                    onClick={(_, i) => alternar(rentSources[i]?.clave)}
                                                    cursor="pointer"
                                                    label={({ cx, cy, midAngle, outerRadius, payload, percent }) => {
                                                        const RADIAN = Math.PI / 180;
                                                        const r = outerRadius + 18;
                                                        const x = cx + r * Math.cos(-midAngle * RADIAN);
                                                        const y = cy + r * Math.sin(-midAngle * RADIAN);
                                                        const anchor = x > cx ? 'start' : 'end';
                                                        if (percent < 0.04) return null;
                                                        return (
                                                            <g opacity={opacidad(payload.clave)}>
                                                                <text x={x} y={y - 12} textAnchor={anchor} fill="#1f2937" fontSize={12} fontWeight="800">{payload.corto}</text>
                                                                <text x={x} y={y + 2} textAnchor={anchor} fill="#6b7280" fontSize={11} fontWeight="700">{(percent * 100).toFixed(0)}%</text>
                                                                <text x={x} y={y + 15} textAnchor={anchor} fill="#9ca3af" fontSize={10} fontWeight="600">{pesos(payload.value)}</text>
                                                            </g>
                                                        );
                                                    }}
                                                    labelLine={{ stroke: '#d1d5db', strokeWidth: 1.5 }}
                                                >
                                                    {rentSources.map((s) => (
                                                        <Cell
                                                            key={s.clave}
                                                            fill={s.hex}
                                                            fillOpacity={opacidad(s.clave)}
                                                            stroke="#ffffff"
                                                            strokeWidth={fuenteActiva === s.clave ? 3 : 0}
                                                        />
                                                    ))}
                                                </Pie>
                                                <Tooltip content={({ active, payload }) => {
                                                    if (active && payload?.length) {
                                                        const d = payload[0];
                                                        const pct = totalRent > 0 ? ((d.value / totalRent) * 100).toFixed(1) : 0;
                                                        return (
                                                            <div className="bg-white p-2 border border-gray-100 shadow-lg rounded-lg text-xs">
                                                                <p className="font-bold text-gray-700">{d.payload.label}</p>
                                                                <p className="flex items-center gap-1.5 font-mono font-black text-gray-900"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: d.payload.hex }} aria-hidden="true" />{pesos(d.value)}</p>
                                                                <p className="text-gray-400">{pct}% del total</p>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }} />
                                            </PieChart>
                                        </ResponsiveContainer>
                                        {/* El centro dice la fuente señalada; sin ninguna, el total del año. */}
                                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none" aria-live="polite">
                                            <span className="text-[11px] font-black text-gray-500 uppercase tracking-widest">{activa ? activa.corto : 'Total'}</span>
                                            <span className="text-[17px] font-black text-gray-900 font-mono leading-tight">{pesos(activa ? activa.value : totalRent)}</span>
                                            <span className="text-[11px] text-gray-400 font-bold">
                                                {activa ? (totalRent > 0 ? `${((activa.value / totalRent) * 100).toFixed(0)}% del total` : '—') : new Date().getFullYear()}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Fuentes + análisis — RIGHT */}
                                <div className="md:w-[55%] p-5 flex flex-col gap-3">
                                    <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Desglose por Fuente</p>

                                    {/* Source bars — compactos */}
                                    <div className="space-y-2">
                                        {sorted.map((item, idx) => {
                                            const pct = totalRent > 0 ? (item.value / totalRent) * 100 : 0;
                                            const sel = fuenteActiva === item.clave;
                                            return (
                                                <button
                                                    type="button"
                                                    key={item.clave}
                                                    onMouseEnter={() => setFuenteActiva(item.clave)}
                                                    onMouseLeave={() => setFuenteActiva(null)}
                                                    onFocus={() => setFuenteActiva(item.clave)}
                                                    onBlur={() => setFuenteActiva(null)}
                                                    onClick={() => alternar(item.clave)}
                                                    aria-pressed={sel}
                                                    className={`w-full text-left rounded-xl p-2.5 bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${sel ? 'shadow-md' : ''}`}
                                                    style={{
                                                        border: `${sel || idx === 0 ? 2 : 1}px solid ${item.hex}${sel ? '' : idx === 0 ? '60' : '30'}`,
                                                        opacity: opacidad(item.clave) === 1 ? 1 : 0.6,
                                                    }}
                                                >
                                                    <div className="flex items-center justify-between mb-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.hex }} aria-hidden="true" />
                                                            {idx === 0 && <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-gray-900 text-white">#1</span>}
                                                            <span className="text-[11px] font-black text-gray-800 uppercase tracking-wide">{item.label}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-bold text-gray-500">{pct.toFixed(0)}%</span>
                                                            <span className="text-[11px] font-black text-gray-900 font-mono">{pesos(item.value)}</span>
                                                        </div>
                                                    </div>
                                                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                                        <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${pct}%`, backgroundColor: item.hex }} />
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Análisis del experto */}
                                    <div className="rounded-xl px-3 py-2.5 bg-gray-50 border border-gray-100 mt-auto">
                                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest mb-1">Análisis del Experto</p>
                                        <p className="text-[11px] text-gray-600 leading-relaxed">
                                            {analysisTexts[sorted[0].label] || analysisTexts['Intereses de préstamos']}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <ChartExpandModal
                                isOpen={expandDonut}
                                onClose={() => setExpandDonut(false)}
                                title="¿Cuánto está ganando el fondo? — Distribución de Ingresos"
                                analysisResult={analyzeIncomeDistribution({ totalInteresesPagados: interesesDona, rentabilidadCajaNU: nuDona, totalPenaltyValue: moraDona })}
                            >
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie data={rentSources} cx="50%" cy="50%" innerRadius="35%" outerRadius="60%" dataKey="value" nameKey="label" paddingAngle={3}
                                            label={({ cx, cy, midAngle, outerRadius, payload, percent }) => {
                                                const RADIAN = Math.PI / 180;
                                                const r = outerRadius + 22;
                                                const x = cx + r * Math.cos(-midAngle * RADIAN);
                                                const y = cy + r * Math.sin(-midAngle * RADIAN);
                                                const anchor = x > cx ? 'start' : 'end';
                                                return (
                                                    <g>
                                                        <text x={x} y={y - 7} textAnchor={anchor} fill="#1f2937" fontSize={13} fontWeight="800">{payload.corto}</text>
                                                        <text x={x} y={y + 9} textAnchor={anchor} fill="#6b7280" fontSize={12} fontWeight="700">{(percent * 100).toFixed(0)}%</text>
                                                    </g>
                                                );
                                            }}
                                            labelLine={{ stroke: '#d1d5db', strokeWidth: 1.5 }}
                                        >
                                            {rentSources.map((s) => <Cell key={s.clave} fill={s.hex} strokeWidth={0} />)}
                                        </Pie>
                                        <Tooltip formatter={(value) => `${pesos(value)}`} contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
                                    </PieChart>
                                </ResponsiveContainer>
                            </ChartExpandModal>
                            </>
                        );
                    })()}
                </div>
            </div>
            )}

            {/* Fila Inferior: ¿Cuánto está ganando el fondo? */}
            {ver('ganancia') && (
            <div id="fi-ganancia" className="scroll-mt-24 p-4 bg-gray-50/50 border-t border-gray-100">
                {(() => {
                    // La tercera columna ya no es una proyección: es lo que YA existe del año siguiente
                    // (cuotas que vencen ese año en préstamos vigentes + lo cobrado por adelantado, y el NU
                    // solo si el administrador guardó su cierre). Lo que no se puede saber de antemano
                    // —los recargos por mora— se dice «no se conoce», no se inventa un número.
                    const peso = pesos;
                    // Una columna por año futuro con algo registrado (hoy 2027 y 2028); sin datos, una sola
                    // columna para el año siguiente que lo dice.
                    const colsFuturas = sigsValidos.length ? sigsValidos : [{ anio: anioSig, vacio: true }];
                    const sinSig = (x) => ({ vacio: `Sin datos de ${x.anio}` });
                    const filas = [
                        {
                            clave: 'intereses', corto: 'Intereses', titulo: 'Intereses de préstamos', sub: 'Lo que pagan los socios por sus préstamos',
                            prev: baselineIntereses, actual: interesesActualYtd, color: 'text-gray-900', marca: COLOR_FUENTE_GANANCIA.intereses,
                            badge: badgeRitmo(interesesActualYtd, baselineIntereses),
                            futuro: (x) => (x.vacio ? sinSig(x) : { valor: x.intereses.total, detalle: `${peso(x.intereses.agendado)} por cobrar · ${peso(x.intereses.cobrado)} ya cobrados` }),
                        },
                        {
                            clave: 'nu', corto: 'Cuenta NU', titulo: 'Rendimiento cuenta NU', sub: 'Intereses que genera el dinero guardado en NU',
                            prev: baselineNU, actual: stats.rentabilidadCajaNU || 0, color: 'text-gray-900', marca: COLOR_FUENTE_GANANCIA.nu,
                            badge: badgeRitmo(stats.rentabilidadCajaNU || 0, baselineNU),
                            futuro: (x) => (x.vacio ? sinSig(x)
                                : x.nu !== null ? { valor: x.nu, detalle: 'Con el cierre que ya guardó el administrador' }
                                    : { vacio: 'Sin cierre guardado todavía' }),
                        },
                        {
                            clave: 'mora', corto: 'Recargos', titulo: 'Cobros por pagos tardíos', sub: 'Recargo aplicado a socios con cuotas vencidas',
                            prev: baselineMora, actual: moraActualYtd, color: 'text-gray-900', marca: COLOR_FUENTE_GANANCIA.mora,
                            badge: badgeRitmo(moraActualYtd, baselineMora, false), futuro: () => ({ vacio: 'No se conoce de antemano' }),
                        },
                        {
                            clave: 'total', corto: 'Ganancia total', total: true, titulo: 'Ganancia total del fondo',
                            prev: gananciaReal2025, actual: rentabilidadActual, color: 'text-emerald-700',
                            badge: badgeRitmo(rentabilidadActual, gananciaReal2025),
                            futuro: (x) => (x.vacio ? sinSig(x) : {
                                valor: Number(x.intereses.total) + (x.nu !== null ? Number(x.nu) : 0),
                                detalle: `Solo lo ya registrado: sin recargos por mora${x.nu === null ? ' ni NU' : ''}`,
                            }),
                        },
                    ];
                    // Recuadro de la izquierda: compara la fuente elegida (por defecto la ganancia total) contra el año
                    // anterior completo. Para la ganancia total usa exactamente las cifras de siempre; para una fuente
                    // aplica la misma cuenta con su propia fila de la tabla, así nunca dicen cosas distintas.
                    const sel = filas.find((f) => f.clave === fuenteGanancia) || filas[filas.length - 1];
                    const esTotal = !!sel.total;
                    const prevSel = Number(sel.prev) || 0;
                    const actSel = Number(sel.actual) || 0;
                    const masEsMejorSel = sel.clave !== 'mora';
                    const crec = esTotal ? crecimientoVsAnioCompleto : (prevSel > 0 ? ((actSel / prevSel) - 1) * 100 : null);
                    const dif = esTotal ? diferenciaVsAnioCompleto : (prevSel > 0 ? actSel - prevSel : null);
                    const avance = esTotal ? avanceSobreAnioCompleto : (prevSel > 0 ? (actSel / prevSel) * 100 : null);
                    const ritmoBase = esTotal ? gananciaPrevRitmo : ((prevSel > 0 && fraccionAnio !== null) ? prevSel * fraccionAnio : null);
                    const ritmoPct = esTotal ? growthVsPrevYtd
                        : ((ritmoBase > 0 && !comparacionPrematura) ? (actSel / ritmoBase) * 100 - 100 : null);
                    const growthOk = ritmoPct === null || (masEsMejorSel ? ritmoPct >= 0 : ritmoPct < 0);
                    // En recargos por mora crecer no es un logro (son cuotas pagadas tarde): el recuadro queda neutro.
                    const tonoCaja = (crec === null || comparacionPrematura) ? 'gris' : (crec >= 0 && masEsMejorSel) ? 'verde' : 'azul';
                    const CAJA = {
                        gris: { caja: 'bg-gray-50 border-gray-200', rotulo: 'text-gray-500', cifra: 'text-gray-900', dif: 'text-gray-700', nota: 'text-gray-500' },
                        verde: { caja: 'bg-emerald-50 border-emerald-100', rotulo: 'text-emerald-600/70', cifra: 'text-emerald-700', dif: 'text-emerald-700/90', nota: 'text-emerald-700/80' },
                        azul: { caja: 'bg-blue-50 border-blue-100', rotulo: 'text-blue-700/70', cifra: 'text-blue-800', dif: 'text-blue-800/90', nota: 'text-blue-800/80' },
                    }[tonoCaja];
                    const fraseCaja = crec === null
                        ? `Sin datos de ${baselineAnio} para comparar`
                        : comparacionPrematura
                            ? `Empezamos ${baselineAnio + 1} en ceros: la comparación con ${baselineAnio} se muestra cuando corra un mes`
                        : !masEsMejorSel
                            ? (dif >= 0 ? `Ya hay más recargos que en todo ${baselineAnio}: más cuotas pagadas tarde` : `Menos recargos que en todo ${baselineAnio} hasta hoy`)
                            : dif >= 0
                                ? `Ya superamos ${esTotal ? 'toda la ganancia' : `todo lo de ${sel.corto.toLowerCase()}`} de ${baselineAnio}`
                                : `Vamos construyendo hacia igualar todo ${baselineAnio}`;
                    const elegir = (clave) => setFuenteGanancia(clave);
                    const alTeclado = (clave) => (e) => {
                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(clave); }
                    };

                    return (
                        <div className="flex flex-col md:flex-row items-start justify-between gap-4">
                            <div className="w-full md:w-1/4">
                                {/* El título "¿Cuánto está ganando el fondo?" ya encabeza el bloque del
                                    donut, unas líneas más arriba dentro de esta misma tarjeta. Aquí se
                                    nombra lo que realmente hace esta sección: comparar contra el año
                                    anterior, en vez de repetir la misma pregunta dos veces. */}
                                <h3 className="text-base font-extrabold text-gray-900">¿Vamos mejor que el año pasado?</h3>
                                <p className="inline-block mt-1 text-[11px] font-bold text-blue-800 bg-blue-100 px-2 py-0.5 rounded-md uppercase tracking-wide">
                                    vs {baselineAnio} completo
                                </p>

                                {/* "Resultado total" — a pedido explícito, el dato PRINCIPAL de esta
                                    tarjeta es la comparación contra el año anterior COMPLETO (12
                                    meses): las dos cifras crudas, el delta en pesos y el % de
                                    crecimiento, todo en un solo lugar. El ritmo (que compara contra
                                    el año anterior prorrateado a lo transcurrido) queda como nota de
                                    contexto más abajo, no como titular — sigue siendo útil para saber
                                    si vamos "a tiempo", pero no es lo que se pidió como dato principal.
                                    Por eso este bloque NUNCA se pinta en rojo cuando el % es negativo:
                                    mientras el año esté en curso, ir por debajo del total del año
                                    anterior es lo normal (se compara un acumulado parcial contra 12
                                    meses enteros) — no es una señal de que algo va mal. */}
                                {/* Selector de fuente: elige qué se compara en el recuadro de abajo. Las filas de la
                                    tabla (o las tarjetas en el teléfono) hacen lo mismo al tocarlas. */}
                                <div role="radiogroup" aria-label="Fuente a comparar con el año pasado" className="mt-3 flex flex-wrap gap-1.5">
                                    {filas.map((f) => {
                                        const activa = f.clave === sel.clave;
                                        return (
                                            <button key={f.clave} type="button" role="radio" aria-checked={activa}
                                                onClick={() => elegir(f.clave)}
                                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 ${activa ? 'border-brand-primary bg-brand-primary text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-brand-primary/40 hover:text-gray-900'}`}>
                                                <span className="h-2 w-2 rounded-full ring-1 ring-white/70" style={{ backgroundColor: f.marca || '#111827' }} aria-hidden="true" />
                                                {f.corto}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* "Resultado total" — el dato PRINCIPAL es la comparación contra el año anterior
                                    COMPLETO (12 meses): las dos cifras crudas, el delta en pesos y el % de
                                    crecimiento. Con la ganancia total elegida son las cifras de siempre; con una
                                    fuente, las de su fila. Nunca se pinta en rojo cuando el % es negativo: mientras
                                    el año esté en curso, ir por debajo del total del año anterior es lo normal. */}
                                <div aria-live="polite" className={`mt-3 border rounded-xl p-4 flex flex-col items-center justify-center shadow-sm transition-all duration-500 ${CAJA.caja}`}>
                                    <span className={`text-[10px] font-black uppercase tracking-widest mb-1 ${CAJA.rotulo}`}>{esTotal ? 'Resultado total' : sel.titulo}</span>
                                    <span className={`text-3xl font-black font-mono ${CAJA.cifra}`}>
                                        {comparacionPrematura ? pesos(actSel) : crec === null ? '—' : `${crec >= 0 ? '▲' : '▼'} ${fmtVariacion(crec)}`}
                                    </span>
                                    {dif !== null && !comparacionPrematura && (
                                        <span className={`text-sm font-black font-mono mt-0.5 ${CAJA.dif}`}>
                                            {dif >= 0 ? '+' : '−'}{pesos(Math.abs(dif))}
                                        </span>
                                    )}
                                    <span className={`text-[10px] mt-1 font-semibold text-center leading-snug ${CAJA.nota}`}>{fraseCaja}</span>

                                    {/* Las dos cifras crudas, siempre a la vista — nada implícito. */}
                                    {prevSel > 0 && (
                                        <div className="mt-2.5 w-full flex items-center justify-between gap-2 text-[11px] border-t border-black/5 pt-2.5">
                                            <div className="text-left">
                                                <p className="text-gray-400 font-bold uppercase tracking-wide text-[9px]">{baselineAnio} completo</p>
                                                <p className="font-black font-mono text-gray-700">{pesos(prevSel)}</p>
                                            </div>
                                            <span className="text-gray-300">→</span>
                                            <div className="text-right">
                                                <p className="text-gray-400 font-bold uppercase tracking-wide text-[9px]">{baselineAnio + 1} a hoy</p>
                                                <p className="font-black font-mono text-gray-900">{pesos(actSel)}</p>
                                            </div>
                                        </div>
                                    )}
                                    {avance !== null && (
                                        <div className="mt-2 w-full h-2 bg-white/60 rounded-full overflow-hidden">
                                            <div className={`h-full rounded-full transition-all duration-700 ${avance >= 100 && masEsMejorSel ? 'bg-emerald-500' : 'bg-blue-400'}`}
                                                style={{ width: `${Math.min(avance, 100)}%` }} />
                                        </div>
                                    )}

                                    {/* Ritmo: contexto secundario ("¿vamos a tiempo respecto a como cerró el año
                                        pasado?"), no el titular. */}
                                    {ritmoBase !== null && !comparacionPrematura && (
                                        <p className="mt-2.5 w-full text-[10px] text-gray-500 font-semibold text-center leading-snug border-t border-black/5 pt-2">
                                            Ajustado al {fraccionAnio !== null ? `${(fraccionAnio * 100).toFixed(0)}% del año transcurrido` : 'ritmo'} (comparación vs. el ritmo de {baselineAnio}):{' '}
                                            <span className={`font-black ${growthOk ? 'text-emerald-700' : 'text-amber-700'}`}>
                                                {ritmoPct === null ? '—' : fmtVariacion(ritmoPct)}
                                            </span>
                                        </p>
                                    )}
                                </div>
                            </div>

                            <div className="w-full md:w-3/4 bg-white rounded-xl p-1 border border-gray-200 shadow-sm">
                                {(() => {
                                    // Lo registrado del año siguiente va en gris pizarra, el mismo color de su barra en las tarjetas
                                    // de «Resultados del Año»: todavía no es un resultado.
                                    const celdaFuturo = (f, grande) => (f.vacio
                                        ? <span className="text-xs font-semibold text-gray-400">{f.vacio}</span>
                                        : <>
                                            <span className={`font-black text-slate-600 ${grande ? 'text-lg' : ''}`}>{peso(f.valor)}</span>
                                            <span className="block text-[10px] font-semibold text-gray-400 mt-0.5 leading-snug">{f.detalle}</span>
                                        </>);
                                    return (
                                        <>
                                            {/* Tabla: de `sm` en adelante, donde cabe sin desplazarse de lado */}
                                            <div className="hidden sm:block overflow-x-auto">
                                                <table className={`w-full text-sm border-collapse ${colsFuturas.length > 1 ? 'min-w-[760px]' : 'min-w-[600px]'}`}>
                                                    <thead>
                                                        <tr className="bg-gray-100 text-gray-800 uppercase tracking-wider text-[11px]">
                                                            <th className="text-left font-extrabold p-3 rounded-tl-lg">Fuente de ingreso</th>
                                                            <th className="text-right font-extrabold p-3">{baselineAnio} completo</th>
                                                            <th className="text-right font-extrabold p-3">Lo que llevamos en {baselineAnio + 1}</th>
                                                            {colsFuturas.map((x, i) => (
                                                                <th key={x.anio} className={`text-right font-extrabold p-3 text-slate-600 ${i === colsFuturas.length - 1 ? 'rounded-tr-lg' : ''}`}>{x.anio} · ya registrado</th>
                                                            ))}
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-gray-100">
                                                        {filas.map((f) => f.total ? (
                                                            <tr key={f.clave} tabIndex={0} aria-selected={sel.clave === f.clave}
                                                                onClick={() => elegir(f.clave)} onKeyDown={alTeclado(f.clave)}
                                                                className={`bg-emerald-50 border-t-2 border-emerald-300 cursor-pointer transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary/50 ${sel.clave === f.clave ? 'shadow-[inset_4px_0_0_#166534]' : ''}`}>
                                                                <td className="p-3 text-emerald-900 font-black text-base uppercase tracking-wider">{f.titulo}</td>
                                                                <td className="p-3 text-right text-gray-500 font-bold text-base">{peso(f.prev)}</td>
                                                                <td className={`p-3 text-right font-black text-lg border-l ${f.color}`}>{peso(f.actual)}{f.badge}</td>
                                                                {colsFuturas.map((x, i) => (
                                                                    <td key={x.anio} className={`p-3 text-right border-l ${i === colsFuturas.length - 1 ? 'rounded-br-lg' : ''}`}>{celdaFuturo(f.futuro(x), true)}</td>
                                                                ))}
                                                            </tr>
                                                        ) : (
                                                            <tr key={f.clave} tabIndex={0} aria-selected={sel.clave === f.clave}
                                                                onClick={() => elegir(f.clave)} onKeyDown={alTeclado(f.clave)}
                                                                style={sel.clave === f.clave ? { boxShadow: `inset 4px 0 0 ${f.marca}` } : undefined}
                                                                className={`cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary/50 ${sel.clave === f.clave ? 'bg-emerald-50/60' : 'hover:bg-gray-50'} ${sel.clave !== 'total' && sel.clave !== f.clave ? 'opacity-60 hover:opacity-100' : ''}`}>
                                                                <td className="p-3 text-gray-900 font-bold"><span className="inline-flex items-center gap-1.5">{f.marca && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: f.marca }} aria-hidden="true" />}{f.titulo}</span><p className="text-[10px] text-emerald-700 font-semibold">{f.sub}</p></td>
                                                                <td className="p-3 text-right text-gray-500 font-bold bg-gray-50/50">{peso(f.prev)}</td>
                                                                <td className={`p-3 text-right font-black border-l ${f.color}`}>{peso(f.actual)}{f.badge}</td>
                                                                {colsFuturas.map((x) => (
                                                                    <td key={x.anio} className="p-3 text-right border-l">{celdaFuturo(f.futuro(x))}</td>
                                                                ))}
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                            {/* Teléfono: una tarjeta por fuente. La tabla de cuatro columnas medía 600 px y obligaba a
                                                arrastrarla de lado, justo para llegar a la columna que se quería leer. */}
                                            <div className="sm:hidden flex flex-col gap-2 p-1">
                                                {filas.map((f) => (
                                                    <div key={f.clave} role="button" tabIndex={0} aria-pressed={sel.clave === f.clave}
                                                        onClick={() => elegir(f.clave)} onKeyDown={alTeclado(f.clave)}
                                                        className={`rounded-lg border p-3 cursor-pointer transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 ${f.total ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-gray-200'} ${sel.clave === f.clave ? 'ring-2 ring-brand-primary/60' : ''}`}>
                                                        <p className={`font-black ${f.total ? 'text-emerald-900 uppercase tracking-wider text-sm' : 'text-gray-900 text-sm'}`}>{f.titulo}</p>
                                                        {f.sub && <p className="text-[10px] text-emerald-700 font-semibold">{f.sub}</p>}
                                                        <dl className="mt-2 flex flex-col gap-1.5 text-xs">
                                                            <div className="flex items-baseline justify-between gap-3"><dt className="text-gray-500">{baselineAnio} completo</dt><dd className="font-bold text-gray-600">{peso(f.prev)}</dd></div>
                                                            <div className="flex items-baseline justify-between gap-3"><dt className="text-gray-500">Llevamos en {baselineAnio + 1}</dt><dd className={`text-right font-black ${f.color}`}>{peso(f.actual)}{f.badge}</dd></div>
                                                            {colsFuturas.map((x, i) => (
                                                                <div key={x.anio} className={`flex items-baseline justify-between gap-3 ${i === 0 ? 'border-t border-black/5 pt-1.5' : ''}`}><dt className="text-gray-500">{x.anio} · ya registrado</dt><dd className="text-right">{celdaFuturo(f.futuro(x))}</dd></div>
                                                            ))}
                                                        </dl>
                                                    </div>
                                                ))}
                                            </div>
                                        </>
                                    );
                                })()}
                                <p className="text-[11px] text-gray-500 font-semibold px-3 py-2 leading-snug">
                                    Toca una fila para ver esa fuente en el recuadro de la izquierda.{' '}
                                    La columna de {baselineAnio} es el año <strong>completo</strong> (12 meses); la del año
                                    en curso es lo acumulado hasta hoy, así que aún le faltan meses. El porcentaje bajo cada
                                    fila de <strong>"lo que llevamos"</strong> compara contra el <strong>ritmo</strong> de
                                    {' '}{baselineAnio} (su resultado completo prorrateado a lo que ha transcurrido del año) —
                                    nunca contra el año anterior completo, que siempre marcaría "por debajo" hasta diciembre.
                                    {aniosFuturos.length > 1 ? 'Las de ' : 'La de '}<strong>{aniosFuturos.join(' y ')}</strong> muestra{aniosFuturos.length > 1 ? 'n' : ''} solo lo que <strong>ya está registrado o agendado</strong>
                                    para {aniosFuturos.length > 1 ? 'cada año' : 'ese año'} (aún no es un resultado): las cuotas que vencen entonces en préstamos vigentes más lo
                                    cobrado por adelantado, y el rendimiento NU solo si ya se guardó su cierre. Los recargos por mora
                                    no se conocen de antemano.
                                </p>
                            </div>
                        </div>
                    );
                })()}
            </div>
            )}

            {/* ── Comparador interanual ─────────────────────────────────────── */}
            {ver('comparador') && (
            <div id="fi-comparador" className="scroll-mt-24 p-6 bg-white border-t border-gray-200" data-pdf-section="true">
                <div className="flex items-start gap-3 mb-5">
                    <div className="p-2 bg-brand-primary rounded-lg shadow-lg shadow-brand-primary/20 shrink-0">
                        <LineChartIcon className="h-5 w-5 text-white" />
                    </div>
                    <div>
                        <h3 className="text-lg font-black text-gray-900 leading-tight">Comparar con años anteriores</h3>
                        <p className="text-xs text-gray-500 font-semibold mt-1 leading-snug">
                            Elige el indicador y los años que quieras contrastar. Cada año se dibuja sobre los mismos
                            meses, así la comparación siempre es entre períodos equivalentes.
                        </p>
                    </div>
                </div>
                <YearComparisonChart data={yearCmp} error={yearCmpError} />
            </div>
            )}

            {/* Resultados del Año */}
            {(ver('resultados') || ver('diagnostico')) && (
            <div className="p-6 bg-slate-50/80 border-t border-gray-200" data-pdf-section="true">
                {ver('resultados') && (<>
                <div id="fi-resultados" className="scroll-mt-24 flex items-center gap-3 mb-6">
                    <div className="p-2 bg-brand-primary rounded-lg shadow-lg shadow-brand-primary/20">
                        <BarChart3 className="h-5 w-5 text-white" />
                    </div>
                    <div>
                        <h3 className="text-lg font-black text-gray-900 leading-none">Resultados del Año — Fondo Credifuturo</h3>
                        <p className="text-[11px] text-gray-500 font-bold uppercase tracking-tighter mt-1">
                            {nombreMesCorte
                                ? `Año en curso frente a ${baselineAnio}, medido hasta el ${nombreMesCorte} en ambos años`
                                : `¿Cómo vamos comparado con ${baselineAnio}?`}
                            {sig && ` · En gris, lo que ya está registrado o agendado para ${rotuloSig} (aún no es un resultado). El patrimonio y los cobros por pagos tardíos no tienen valor de esos años.`}
                        </p>
                    </div>
                </div>

                {/* Resumen interactivo: cómo va cada indicador frente a {baselineAnio}, con el mismo veredicto que su
                    tarjeta. Tocar uno destaca su tarjeta y atenúa las demás; tocarlo otra vez lo suelta. */}
                {(() => {
                    const items = [
                        { clave: 'ahorro', corto: 'Ahorro', totalPrev: ahorroPrevTotal, actual: ahorroActualTotal },
                        { clave: 'prestamos', corto: 'Préstamos', totalPrev: baselinePrestamos, actual: colocacionActualYtd },
                        { clave: 'patrimonio', corto: 'Patrimonio', totalPrev: baselinePatrimonio, actual: total, tipo: 'saldo' },
                        { clave: 'intereses', corto: 'Intereses', totalPrev: baselineIntereses, actual: interesesActualYtd },
                        { clave: 'nu', corto: 'Cuenta NU', totalPrev: baselineNU, actual: stats.rentabilidadCajaNU || 0 },
                        { clave: 'mora', corto: 'Recargos por mora', totalPrev: baselineMora, actual: moraActualYtd, masEsMejor: false },
                    ].filter((it) => verInd(it.clave))
                        .map((it) => ({ ...it, v: calcularVeredicto({ ...it, fraccionAnio }) }));
                    if (items.length < 2) return null;
                    const bien = items.filter((it) => it.v.bueno === true).length;
                    const conDato = items.filter((it) => it.v.bueno !== null).length;
                    return (
                        <div className="mb-5 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
                            <p className="text-xs font-bold text-gray-700">
                                {conDato
                                    ? <><span className="font-black text-gray-900">{bien} de {conDato}</span> indicadores van mejor que {baselineAnio}. Toca uno para destacar su tarjeta.</>
                                    : `Toca un indicador para destacar su tarjeta.`}
                            </p>
                            <div role="radiogroup" aria-label="Destacar un indicador" className="mt-2 flex flex-wrap gap-1.5">
                                {items.map((it) => {
                                    const activo = focoResultado === it.clave;
                                    const tono = it.v.bueno === null ? 'text-gray-500' : it.v.bueno ? 'text-emerald-700' : 'text-red-700';
                                    const IconoV = it.v.bueno === null ? null : it.v.bueno ? TrendingUp : TrendingDown;
                                    return (
                                        <button key={it.clave} type="button" role="radio" aria-checked={activo}
                                            onClick={() => setFocoResultado((f) => (f === it.clave ? null : it.clave))}
                                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 ${activo ? 'border-brand-primary bg-emerald-50 shadow-sm' : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'}`}>
                                            <span className="text-gray-800">{it.corto}</span>
                                            <span className={`inline-flex items-center gap-0.5 font-black ${tono}`}>
                                                {IconoV && <IconoV className="h-3.5 w-3.5" aria-hidden="true" />}
                                                {it.v.cambio === null ? (it.v.prematuro ? 'aún es pronto' : 'sin dato') : fmtVariacion(it.v.cambio)}
                                            </span>
                                        </button>
                                    );
                                })}
                                {focoResultado && (
                                    <button type="button" onClick={() => setFocoResultado(null)}
                                        className="rounded-full px-3 py-1.5 text-xs font-bold text-gray-500 hover:text-gray-800 underline-offset-2 hover:underline">
                                        Ver todas
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {verInd('ahorro') && <YearProgressCard
                        destacada={focoResultado === 'ahorro'}
                        atenuada={focoResultado !== null && focoResultado !== 'ahorro'}
                        title="Ahorro de los Socios"
                        subtitle="Ahorro mensual + aportes iniciales, por año"
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={ahorroPrevTotal}
                        actual={ahorroActualTotal}
                        fraccionAnio={fraccionAnio}
                        nota={ahorroComposicionNota}
                        siguiente={siguienteAhorro}
                        onExpand={() => setExpandComp('ahorro')}
                    />}
                    {verInd('prestamos') && <YearProgressCard
                        destacada={focoResultado === 'prestamos'}
                        atenuada={focoResultado !== null && focoResultado !== 'prestamos'}
                        title="Préstamos Entregados"
                        subtitle="Dinero colocado en créditos a los socios"
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={baselinePrestamos}
                        actual={colocacionActualYtd}
                        fraccionAnio={fraccionAnio}
                        siguiente={siguientePrestamos}
                        onExpand={() => setExpandComp('prestamos')}
                    />}
                    {/* El patrimonio es un SALDO a una fecha, no un acumulado del
                        período: comparar la foto de hoy con la del cierre anterior sí
                        es válido, y la noción de "ritmo" no aplica. */}
                    {verInd('patrimonio') && <YearProgressCard
                        destacada={focoResultado === 'patrimonio'}
                        atenuada={focoResultado !== null && focoResultado !== 'patrimonio'}
                        title="Patrimonio del Fondo"
                        subtitle="Cuánto vale el fondo hoy"
                        tipo="saldo"
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={baselinePatrimonio}
                        actual={total}
                        fraccionAnio={fraccionAnio}
                        onExpand={() => setExpandComp('patrimonio')}
                    />}
                    {verInd('intereses') && <YearProgressCard
                        destacada={focoResultado === 'intereses'}
                        atenuada={focoResultado !== null && focoResultado !== 'intereses'}
                        title="Ganancias por Intereses"
                        subtitle="Lo que pagan los socios por sus préstamos"
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={baselineIntereses}
                        actual={interesesActualYtd}
                        fraccionAnio={fraccionAnio}
                        siguiente={siguienteIntereses}
                        nota={`Además hay ${pesos(Math.max(0, (stats.totalIntereses || 0) - (stats.totalInteresesPagados || 0)))} en intereses por cobrar: cuotas que los socios aún no han pagado. Cuando se paguen, se sumarán a esta cifra.`}
                        onExpand={() => setExpandComp('intereses')}
                    />}
                    {/* NU no tiene serie mensual (el admin edita un único saldo), pero
                        sí un cierre anual guardado — se compara igual que Intereses. */}
                    {verInd('nu') && <YearProgressCard
                        destacada={focoResultado === 'nu'}
                        atenuada={focoResultado !== null && focoResultado !== 'nu'}
                        title="Rendimiento Cuenta NU"
                        subtitle="Interés que genera el dinero guardado en NU"
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={baselineNU}
                        actual={stats.rentabilidadCajaNU || 0}
                        fraccionAnio={fraccionAnio}
                        siguiente={siguienteNU}
                        nota="Saldo actualizado a mano por el administrador según el extracto más reciente — no tiene registro mensual, por eso el estimado de cierre es una extrapolación simple."
                        onExpand={() => setExpandComp('nu')}
                    />}
                    {/* Mora: tono rojo y masEsMejor=false — aquí crecer es una mala señal. */}
                    {verInd('mora') && <YearProgressCard
                        destacada={focoResultado === 'mora'}
                        atenuada={focoResultado !== null && focoResultado !== 'mora'}
                        title="Cobros por Pagos Tardíos"
                        subtitle="Recargo aplicado a socios con cuotas vencidas"
                        tono="rojo"
                        masEsMejor={false}
                        anioPrev={baselineAnio}
                        anioActual={baselineAnio + 1}
                        totalPrev={baselineMora}
                        actual={moraActualYtd}
                        fraccionAnio={fraccionAnio}
                        onExpand={() => setExpandComp('mora')}
                    />}
                </div>

                {/* ── Modales de expansión de gráficas comparativas ── */}
                <ChartExpandModal isOpen={expandComp === 'ahorro'} onClose={() => setExpandComp(null)}
                    title={`Ahorro de los Socios — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ prematuro: comparacionPrematura, title: 'Ahorro de los Socios', historic: ritmoPrev(ahorroPrevTotal), current: ahorroActualTotal, progressPct: Math.min((ahorroActualTotal / (ritmoPrev(ahorroPrevTotal) || 1)) * 100, 150) })}>
                    <YearProgressCard compact title="Ahorro de los Socios" subtitle="Ahorro mensual + aportes iniciales, por año" anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={ahorroPrevTotal} actual={ahorroActualTotal} fraccionAnio={fraccionAnio} siguiente={siguienteAhorro} />
                </ChartExpandModal>
                <ChartExpandModal isOpen={expandComp === 'prestamos'} onClose={() => setExpandComp(null)}
                    title={`Préstamos Entregados — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ prematuro: comparacionPrematura, title: 'Préstamos Entregados', historic: ritmoPrev(baselinePrestamos), current: colocacionActualYtd, progressPct: Math.min((colocacionActualYtd / (ritmoPrev(baselinePrestamos) || 1)) * 100, 150) })}>
                    <YearProgressCard compact title="Préstamos Entregados" subtitle="Dinero colocado en créditos a los socios" anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={baselinePrestamos} actual={colocacionActualYtd} fraccionAnio={fraccionAnio} siguiente={siguientePrestamos} />
                </ChartExpandModal>
                <ChartExpandModal isOpen={expandComp === 'patrimonio'} onClose={() => setExpandComp(null)}
                    title={`Patrimonio del Fondo — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ title: 'Patrimonio del Fondo', historic: baselinePatrimonio, current: total, projectedYearEnd: baselinePatrimonio + proyeccionTotal, progressPct: Math.min((total / (baselinePatrimonio || 1)) * 100, 150) })}>
                    <YearProgressCard compact title="Patrimonio del Fondo" subtitle="Cuánto vale el fondo hoy" tipo="saldo" anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={baselinePatrimonio} actual={total} fraccionAnio={fraccionAnio} />
                </ChartExpandModal>
                <ChartExpandModal isOpen={expandComp === 'intereses'} onClose={() => setExpandComp(null)}
                    title={`Ganancias por Intereses — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ prematuro: comparacionPrematura, title: 'Ganancias por Intereses', historic: ritmoPrev(baselineIntereses), current: interesesActualYtd, projectedYearEnd: proyeccionIntereses, progressPct: Math.min((interesesActualYtd / (ritmoPrev(baselineIntereses) || 1)) * 100, 150) })}>
                    <YearProgressCard compact title="Ganancias por Intereses" subtitle="Lo que pagan los socios por sus préstamos" anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={baselineIntereses} actual={interesesActualYtd} fraccionAnio={fraccionAnio} siguiente={siguienteIntereses} />
                </ChartExpandModal>
                <ChartExpandModal isOpen={expandComp === 'nu'} onClose={() => setExpandComp(null)}
                    title={`Rendimiento Cuenta NU — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ prematuro: comparacionPrematura, title: 'Rendimiento Cuenta NU', historic: ritmoPrev(baselineNU), current: stats.rentabilidadCajaNU || 0, projectedYearEnd: proyeccionCajaNU, progressPct: Math.min(((stats.rentabilidadCajaNU || 0) / (ritmoPrev(baselineNU) || 1)) * 100, 150) })}>
                    <YearProgressCard compact title="Rendimiento Cuenta NU" subtitle="Interés que genera el dinero guardado en NU" anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={baselineNU} actual={stats.rentabilidadCajaNU || 0} fraccionAnio={fraccionAnio} siguiente={siguienteNU} />
                </ChartExpandModal>
                <ChartExpandModal isOpen={expandComp === 'mora'} onClose={() => setExpandComp(null)}
                    title={`Cobros por Pagos Tardíos — Análisis vs ${baselineAnio}`}
                    analysisResult={analyzeComparativeChart({ prematuro: comparacionPrematura, title: 'Cobros por Pagos Tardíos', historic: ritmoPrev(baselineMora), current: moraActualYtd, projectedYearEnd: proyeccionPenalidad, progressPct: Math.min((moraActualYtd / (ritmoPrev(baselineMora) || 1)) * 100, 150), masEsMejor: false })}>
                    <YearProgressCard compact title="Cobros por Pagos Tardíos" subtitle="Recargo aplicado a socios con cuotas vencidas" tono="rojo" masEsMejor={false} anioPrev={baselineAnio} anioActual={baselineAnio + 1} totalPrev={baselineMora} actual={moraActualYtd} fraccionAnio={fraccionAnio} />
                </ChartExpandModal>
                </>)}

                {/* ── Diagnóstico Financiero — 3 Insight Cards ─────────────────── */}
                {ver('diagnostico') && (() => {
                    // Revisión del 13 dic 2026 («¿todo coincide?»): el diagnóstico usa ahora las mismas reglas y cifras
                    // que el veredicto de arriba (utils/fondoIndicadores.js), para que nunca digan cosas distintas.
                    //  - Ahorro: año en curso frente al año base (`baselineAnio`), verde desde el 85%. Antes tomaba
                    //    las dos últimas filas de ahorroPorAnio (que pueden ser el año siguiente, recién empezado) y
                    //    pedía 95%, así que podía decir «REVISAR» con el veredicto en verde.
                    //  - Préstamos e intereses: lo del año en curso frente al RITMO del año base (su total prorrateado
                    //    al corte del calendario). Antes comparaba el acumulado de los años del filtro contra un año
                    //    completo y decía «nivel 2025» fijo.
                    // Dentro del diagnóstico mandan las cifras del veredicto (mismos nombres, a propósito).
                    // La mora del diagnóstico es la cartera en riesgo (PAR), la misma que mide el veredicto.
                    const riskIndex = Number(indFondo.parPct || 0).toFixed(1);
                    const liquidity = Number(indFondo.liquidity || 0).toFixed(1);
                    const nivelLiquidez = indFondo.liquidezNivel || 'sana';
                    const mora = indFondo.mora;
                    const disponible = indFondo.disponible;
                    const rentabilidadActual = indFondo.gananciaYtd;
                    const achievement = rentabilidad2025 > 0 ? (rentabilidadActual / rentabilidad2025) * 100 : 0;
                    const { baselineAnio, baselinePrestamos, baselineIntereses, colocacionActualYtd, interesesActualYtd, fraccionAnio, comparacionPrematura, ritmoPrev } = indFondo;
                    const estadoMeta = achievement >= 100 ? achievement : comparacionPrematura ? 80 : Math.min(99, fraccionAnio > 0 ? achievement / fraccionAnio : achievement);
                    const ahorroYearPrev = indFondo.baselineAnio;
                    const ahorroMeta = indFondo.ahorroPrevTotal;
                    const ahorroActual = indFondo.ahorroActualTotal;
                    const ahorroPct = ahorroMeta > 0 ? ((ahorroActual / ahorroMeta) * 100).toFixed(1) : null;
                    const ahorroDiff = ahorroActual - ahorroMeta;
                    const ahorroHealthy = indFondo.senalesDetalle?.[0]?.ok ?? (ahorroMeta > 0 ? ahorroActual / ahorroMeta >= 0.85 : true);

                    const prestamoActual = colocacionActualYtd;
                    const prestamoRitmo = ritmoPrev(baselinePrestamos);
                    const prestamoPct = !comparacionPrematura && prestamoRitmo > 0 ? ((prestamoActual / prestamoRitmo) * 100).toFixed(0) : null;

                    const today = new Date();
                    const dayOfYear = Math.ceil((today - new Date(today.getFullYear(), 0, 1)) / (1000 * 60 * 60 * 24));
                    const pctYearElapsed = (fraccionAnio !== null ? fraccionAnio * 100 : (dayOfYear / 365) * 100).toFixed(0);

                    const interesesPaceTarget = ritmoPrev(baselineIntereses);
                    const interesesComparable = !comparacionPrematura && interesesPaceTarget > 0;
                    const interesesAheadOfPace = interesesComparable && interesesActualYtd >= interesesPaceTarget;
                    const interesesPacePct = interesesComparable ? ((interesesActualYtd / interesesPaceTarget) * 100).toFixed(0) : null;
                    // Lo que la meta pediría a esta altura del año si la ganancia entrara pareja mes a mes.
                    const metaAlRitmo = fraccionAnio > 0 ? achievement / fraccionAnio : achievement;

                    return (
                        <div id="fi-diagnostico" className="scroll-mt-24 mt-6 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden" data-pdf-section="true">
                            {/* Header */}
                            <div className="px-6 py-4 bg-gradient-to-r from-brand-primary to-emerald-800 flex items-center gap-3">
                                <div className="bg-white/20 p-2 rounded-full backdrop-blur-sm flex-shrink-0">
                                    <ShieldCheck className="h-5 w-5 text-white" />
                                </div>
                                <div>
                                    <h4 className="text-base font-black text-white">Diagnóstico Financiero — ¿Qué nos dicen los números?</h4>
                                    <p className="text-xs text-emerald-200 font-semibold mt-0.5">Análisis al {today.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })} · Llevamos el {pctYearElapsed}% del año</p>
                                </div>
                            </div>

                            {/* 3 Insight Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-gray-100">

                                {/* Card 1: Ahorros */}
                                <div className={`p-5 flex flex-col gap-3 ${ahorroHealthy ? '' : 'bg-amber-50/40'}`}>
                                    <div className="flex items-start gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-black flex-shrink-0 mt-0.5 ${ahorroHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`}>
                                            {ahorroHealthy ? '✓' : '!'}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Módulo 1 · Ahorro</p>
                                            <h5 className="text-sm font-black text-gray-900 leading-snug">¿Están ahorrando los socios?</h5>
                                        </div>
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full flex-shrink-0 ${ahorroHealthy ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                            {ahorroHealthy ? 'BIEN' : 'REVISAR'}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-gray-600 leading-relaxed">
                                        En {ahorroYearPrev} los socios ahorraron <strong>{pesos(ahorroMeta)}</strong>. En {ahorroYearPrev + 1} llevan <strong className={ahorroHealthy ? 'text-emerald-700' : 'text-amber-700'}>{pesos(ahorroActual)}</strong>{ahorroPct !== null ? ` (${ahorroPct}% del año anterior completo)` : ''}.
                                        {comparacionPrematura
                                            ? ` ${ahorroYearPrev + 1} apenas empieza: todavía no se compara.`
                                            : ahorroDiff >= 0 ? ` Ya van ${pesos(ahorroDiff)} más que en todo ${ahorroYearPrev}.`
                                                : ` A esta altura de ${ahorroYearPrev} se llevaban unos ${pesos(ritmoPrev(ahorroMeta))}; está en verde desde el 85% de eso.`}
                                    </p>
                                    <div className={`rounded-lg p-3 mt-auto border ${ahorroHealthy ? 'bg-emerald-50 border-emerald-100' : 'bg-amber-50 border-amber-100'}`}>
                                        <p className="text-[11px] font-black uppercase tracking-wider mb-1 text-gray-500">Recomendación</p>
                                        <p className="text-[10px] font-semibold text-gray-700 leading-snug">
                                            {ahorroHealthy
                                                ? 'Mantener el ritmo. Reconocer públicamente a los socios cumplidos para sostener el hábito de ahorro.'
                                                : 'Identificar socios con aportes pendientes y hacer seguimiento personalizado antes del cierre de mes.'}
                                        </p>
                                    </div>
                                </div>

                                {/* Card 2: Crédito y Cartera */}
                                <div className={`p-5 flex flex-col gap-3 ${parseFloat(riskIndex) > 5 ? 'bg-red-50/30' : ''}`}>
                                    <div className="flex items-start gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-black flex-shrink-0 mt-0.5 ${parseFloat(riskIndex) <= 5 ? 'bg-blue-500' : 'bg-red-500'}`}>
                                            {parseFloat(riskIndex) <= 5 ? '✓' : '!'}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Módulo 2 · Crédito</p>
                                            <h5 className="text-sm font-black text-gray-900 leading-snug">¿Cómo está la cartera?</h5>
                                        </div>
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full flex-shrink-0 ${parseFloat(riskIndex) <= 3 ? 'bg-emerald-100 text-emerald-700' : parseFloat(riskIndex) <= 5 ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>
                                            {parseFloat(riskIndex) <= 3 ? 'BAJO RIESGO' : parseFloat(riskIndex) <= 5 ? 'NORMAL' : 'ATENCIÓN'}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-gray-600 leading-relaxed">
                                        Préstamos entregados en {baselineAnio + 1}: <strong className="text-gray-900">{pesos(prestamoActual)}</strong>{prestamoPct !== null ? ` (${prestamoPct}% del ritmo de ${baselineAnio})` : ''}.
                                        Mora actual: <strong className={parseFloat(riskIndex) > 5 ? 'text-red-700' : 'text-gray-900'}>{riskIndex}%</strong> de lo que se le debe al fondo (<strong>{pesos(mora)}</strong> en cuotas vencidas).
                                    </p>
                                    <div className={`rounded-lg p-3 mt-auto border ${parseFloat(riskIndex) <= 5 ? 'bg-blue-50 border-blue-100' : 'bg-red-50 border-red-100'}`}>
                                        <p className="text-[11px] font-black uppercase tracking-wider mb-1 text-gray-500">Recomendación</p>
                                        <p className="text-[10px] font-semibold text-gray-700 leading-snug">
                                            {parseFloat(riskIndex) <= 3
                                                ? 'Cartera saludable. Evaluar aprobación de nuevos préstamos — la liquidez lo permite.'
                                                : parseFloat(riskIndex) <= 5
                                                ? 'Mora aceptable. Activar recordatorios preventivos para cuotas próximas a vencer.'
                                                : 'Mora elevada. Priorizar gestión de cobro. Pausar nuevos préstamos hasta reducir el índice.'}
                                        </p>
                                    </div>
                                </div>

                                {/* Card 3: Rentabilidad */}
                                <div className={`p-5 flex flex-col gap-3 ${estadoMeta < 80 ? 'bg-red-50/30' : ''}`}>
                                    <div className="flex items-start gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-black flex-shrink-0 mt-0.5 ${estadoMeta >= 100 ? 'bg-emerald-500' : estadoMeta >= 80 ? 'bg-amber-500' : 'bg-red-500'}`}>
                                            {estadoMeta >= 80 ? '✓' : '!'}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Módulo 3 · Rentabilidad</p>
                                            <h5 className="text-sm font-black text-gray-900 leading-snug">¿Está ganando el fondo?</h5>
                                        </div>
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full flex-shrink-0 ${estadoMeta >= 100 ? 'bg-emerald-100 text-emerald-700' : estadoMeta >= 80 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                                            {estadoMeta >= 100 ? 'META' : estadoMeta >= 80 ? 'EN CURSO' : 'REVISAR'}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-gray-600 leading-relaxed">
                                        Ganancia acumulada: <strong className={estadoMeta >= 80 ? 'text-emerald-700' : 'text-amber-700'}>{pesos(rentabilidadActual)}</strong> ({achievement.toFixed(0)}% de la meta, con el {pctYearElapsed}% del año corrido).
                                        {!interesesComparable
                                            ? ` Aún es pronto para comparar los intereses con ${baselineAnio}.`
                                            : interesesAheadOfPace
                                                ? ` Los intereses van al ${interesesPacePct}% del ritmo de ${baselineAnio}.`
                                                : ` Los intereses van al ${interesesPacePct}% del ritmo de ${baselineAnio}: por debajo.`}
                                    </p>
                                    <div className={`rounded-lg p-3 mt-auto border ${estadoMeta >= 100 ? 'bg-emerald-50 border-emerald-100' : estadoMeta >= 80 ? 'bg-amber-50 border-amber-100' : 'bg-red-50 border-red-100'}`}>
                                        <p className="text-[11px] font-black uppercase tracking-wider mb-1 text-gray-500">Recomendación</p>
                                        <p className="text-[10px] font-semibold text-gray-700 leading-snug">
                                            {estadoMeta >= 100
                                                ? 'Meta superada. Evaluar distribución del excedente o incremento del fondo de reserva.'
                                                : estadoMeta >= 80
                                                ? comparacionPrematura ? 'El año apenas empieza: la meta se mide cuando corra un mes.' : (metaAlRitmo >= 100
                                                    ? `Va por delante del calendario (${metaAlRitmo.toFixed(0)}% de lo esperado a hoy). Mantener colocación y controlar mora.`
                                                    : `Va al ${metaAlRitmo.toFixed(0)}% de lo esperado a hoy. Sostener la colocación para no quedarse corto en diciembre.`)
                                                : 'Revisar cuotas atrasadas y nivel de colocación para recuperar el ritmo de ingresos.'}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Acciones Prioritarias */}
                            <div className="mx-5 mb-4 mt-4 rounded-xl border border-gray-100 overflow-hidden">
                                <div className="bg-gray-50 px-4 py-2.5 flex items-center gap-2 border-b border-gray-100">
                                    <Activity className="h-4 w-4 text-brand-primary" />
                                    <h5 className="text-[10px] font-black text-gray-700 uppercase tracking-wider">Acciones Prioritarias</h5>
                                </div>
                                <div className="divide-y divide-gray-50">
                                    {[
                                        {
                                            severity: parseFloat(riskIndex) > 5 ? 'high' : parseFloat(riskIndex) > 3 ? 'medium' : 'low',
                                            icon: '💳',
                                            title: 'Gestión de Cartera en Mora',
                                            action: parseFloat(riskIndex) > 5
                                                ? `Mora de ${riskIndex}% requiere atención urgente. Contactar socios deudores. Monto: ${pesos(mora)}.`
                                                : `Mora en ${riskIndex}% — nivel aceptable. Activar recordatorios a socios con cuotas próximas a vencer.`
                                        },
                                        {
                                            severity: nivelLiquidez === 'baja' ? 'high' : nivelLiquidez === 'alta' ? 'medium' : 'low',
                                            icon: '💰',
                                            title: 'Gestión de Liquidez',
                                            action: nivelLiquidez === 'alta'
                                                ? `Liquidez alta (${liquidity}%, por encima de la banda sana del 20% al 40%). ${pesos(disponible)} disponibles: es plata que rinde menos en caja que prestada, así que conviene promover nuevos préstamos.`
                                                : nivelLiquidez === 'sana'
                                                ? `Liquidez sana (${liquidity}%, dentro de la banda del 20% al 40%). Continuar aprobando préstamos con normalidad.`
                                                : `Liquidez ajustada (${liquidity}%, por debajo del 20%). Priorizar cobro antes de aprobar nuevos créditos.`
                                        },
                                        {
                                            severity: estadoMeta < 80 ? 'high' : estadoMeta < 100 && !comparacionPrematura ? 'medium' : 'low',
                                            icon: '📈',
                                            title: 'Cumplimiento de Meta de Rentabilidad',
                                            action: estadoMeta >= 100
                                                ? `Meta anual superada (${achievement.toFixed(0)}%). Evaluar distribución de excedentes.`
                                                : `Se lleva el ${achievement.toFixed(0)}% de la meta con el ${pctYearElapsed}% del año. Mantener ritmo para alcanzar ${pesos(rentabilidad2025)}.`
                                        },
                                    ].map((item, i) => (
                                        <div key={i} className="flex items-start gap-3 px-4 py-3">
                                            <div className={`w-1 self-stretch rounded-full flex-shrink-0 ${item.severity === 'high' ? 'bg-red-500' : item.severity === 'medium' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                                            <span className="text-base flex-shrink-0 mt-0.5">{item.icon}</span>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-[10px] font-black text-gray-800">{item.title}</p>
                                                <p className="text-[10px] text-gray-500 font-medium leading-snug mt-0.5">{item.action}</p>
                                            </div>
                                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full self-start flex-shrink-0 ${item.severity === 'high' ? 'bg-red-100 text-red-700' : item.severity === 'medium' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                                {item.severity === 'high' ? 'URGENTE' : item.severity === 'medium' ? 'ESTA SEMANA' : 'EN ORDEN'}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* En Resumen */}
                            <div className="mx-5 mb-5 p-4 bg-gradient-to-r from-brand-primary/5 to-slate-100 rounded-xl border border-brand-primary/20">
                                <div className="flex items-center gap-2 mb-2">
                                    <ActivitySquare className="h-4 w-4 text-brand-primary" />
                                    <h5 className="text-[10px] font-black text-brand-primary uppercase tracking-wider">En Resumen</h5>
                                </div>
                                <p className="text-[11px] text-gray-700 leading-relaxed font-medium">
                                    {ahorroHealthy && parseFloat(riskIndex) <= 5 && estadoMeta >= 80
                                        ? <>El fondo <strong className="text-brand-primary">Credifuturo</strong> está operando bien al {today.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}. Los socios ahorran, la mora es controlada y los ingresos van en la dirección correcta. La recomendación es mantener el ritmo de colocación y hacer seguimiento a socios con cuotas atrasadas para cerrar {baselineAnio + 1} mejor que {baselineAnio}.</>
                                        : <>El fondo <strong className="text-brand-primary">Credifuturo</strong> tiene señales que requieren atención al {today.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}. Revisar los indicadores marcados y ejecutar las acciones prioritarias listadas arriba para retomar el ritmo esperado y cerrar el año en positivo.</>
                                    }
                                </p>
                            </div>
                        </div>
                    );
                })()}

                {/* En la página unificada el pie va una sola vez, con «Resultados del año», que es lo que explica. */}
                {(!unificado || ver('resultados')) && (
                <div className="mt-6 p-4 bg-white/60 border border-white rounded-2xl backdrop-blur-sm flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <img src={logo} alt="Credifuturo" className="h-8 w-8 object-contain opacity-50 grayscale" />
                        <p className="text-[10px] text-gray-400 font-medium italic max-w-md">
                            * Los valores de {baselineAnio} son el cierre real del año anterior. Los de {baselineAnio + 1} se actualizan solos con lo que ya está registrado.
                        </p>
                    </div>
                    <div className="text-right">
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Actualizado automáticamente</p>
                        <p className="text-[10px] font-bold text-brand-primary">Panel de Gestión Credifuturo v2.0</p>
                    </div>
                </div>
                )}
            </div>)}
        </div>
    );
};


export default FinancialChart;
