import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import api from '../../config/api';
import { pesos } from '../../utils/pesos';

const moneda = pesos;

/**
 * El recargo por mora de la cuota ($1.500 por día después de la fecha máxima de
 * pago). Va aparte de la cuota: lo que lo cubre no se abona a capital.
 */
export const textoRecargoMora = (m) => {
    if (!m || !(m.valor > 0)) return '';
    const base = `Recargo por mora: ${m.diasCobrados} ${m.diasCobrados === 1 ? 'día' : 'días'} después de la fecha máxima, ${moneda(m.valor)}.`;
    if (m.pendiente <= 0) return `${base} Este pago lo cubre completo.`;
    if (m.cobrado > 0) return `${base} Este pago cubre ${moneda(m.cobrado)}; quedan ${moneda(m.pendiente)} pendientes.`;
    return `${base} Queda pendiente: este pago solo alcanza para la cuota.`;
};

const LineaRecargo = ({ recargo }) => {
    const texto = textoRecargoMora(recargo);
    if (!texto) return null;
    return (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{texto}</span>
        </p>
    );
};

const plural = (n, uno, varios) => (n === 1 ? uno : varios);

/**
 * Lo que hace un reparto, dicho como lo diría quien administra: qué cuotas quedan
 * cubiertas, qué le pasa al crédito y si algo es del socio. Lo cuenta TODO el
 * texto del servidor sin recalcular nada aquí: la cifra que se muestra es la que
 * se va a aplicar.
 */
const textoReparto = (r) => {
    if (!r) return '';
    const completadas = r.cuotas.filter((c) => c.completa);
    const siguientes = r.cuotas.filter((c) => !c.completa);
    const partes = [];
    if (completadas.length > 0) {
        partes.push(`Completa lo que faltaba en la ${plural(completadas.length, 'cuota', 'cuotas')} ${completadas.map((c) => c.numero).join(', ')}`);
    }
    if (siguientes.length > 0) {
        partes.push(`Cubre ${plural(siguientes.length, 'la cuota', 'las cuotas')} ${siguientes.map((c) => c.numero).join(', ')}`
            + ` (${moneda(siguientes.reduce((t, c) => t + c.valor, 0))}), ${plural(siguientes.length, 'por su valor', 'cada una por su valor')}`);
    }
    let texto = `${partes.join(' y ')}.`;
    if (r.cancelaElCredito) texto += ' El crédito queda cancelado.';
    if (r.sobranteADevolver > 0) texto += ` Sobran ${moneda(r.sobranteADevolver)}: son del socio y hay que devolvérselos.`;
    else if (!r.cancelaElCredito && r.sobrante > 1) texto += ` Los ${moneda(r.sobrante)} restantes se abonan a capital.`;
    return texto;
};

/** Lo que hace un abono a capital: cuánto, a qué cuota le baja y cuánto ahorra el socio. */
const textoAbono = (a) => {
    if (!a) return '';
    const partes = [`${moneda(a.excedente)} van a capital.`];
    if (a.cancelaElCredito) {
        partes.push('El crédito queda cancelado.');
        if (a.sobrante > 1) partes.push(`Sobran ${moneda(a.sobrante)}: son del socio y hay que devolvérselos.`);
    } else if (a.nuevaCuota) {
        partes.push(`La cuota ${a.nuevaCuota.numero} baja de ${moneda(a.nuevaCuota.antes)} a ${moneda(a.nuevaCuota.despues)}.`);
    }
    if (a.cuotasDespues < a.cuotasAntes && !a.cancelaElCredito) partes.push(`Le quedan ${a.cuotasDespues} cuotas en vez de ${a.cuotasAntes}.`);
    if (a.ahorroInteres > 0) partes.push(`El socio ahorra ${moneda(a.ahorroInteres)} en intereses.`);
    return partes.join(' ');
};

/**
 * Cómo quedan los intereses y el valor de cada cuota que el abono mueve, ANTES de guardar.
 * Todas las cifras vienen del servidor: es el cálculo que se va a aplicar, no uno paralelo.
 * Las cuotas ya pagadas figuran porque su interés también se recalcula —sobre el saldo
 * real, no sobre el que tenían—; las que sobran aparecen como canceladas.
 */
const TablaDeCuotas = ({ cuotas }) => (
    <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white">
        <p className="px-3 pt-2 text-[11px] font-bold uppercase tracking-wide text-amber-900">Así se recalculan los intereses y las cuotas</p>
        <table className="w-full min-w-[420px] text-xs">
            <thead>
                <tr className="text-left text-gray-500">
                    <th className="px-3 py-1.5 font-semibold">Cuota</th>
                    <th className="px-3 py-1.5 text-right font-semibold">Interés</th>
                    <th className="px-3 py-1.5 text-right font-semibold">Valor de la cuota</th>
                </tr>
            </thead>
            <tbody>
                {cuotas.map((c) => (
                    <tr key={c.numero} className="border-t border-gray-100">
                        <td className="px-3 py-1.5 font-semibold text-gray-800">
                            {c.numero}
                            {c.pagada && <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">pagada</span>}
                            {c.cancelada && <span className="ml-1.5 rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold text-gray-600">cancelada</span>}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">
                            {moneda(c.interesAntes)} <span className="text-gray-400">→</span> <strong className="text-gray-900">{moneda(c.interesDespues)}</strong>
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">
                            {c.cancelada ? 'ya no se cobra' : (<>{moneda(c.valorAntes)} <span className="text-gray-400">→</span> <strong className="text-gray-900">{moneda(c.valorDespues)}</strong></>)}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

/**
 * «Qué pasará al guardar»: la vista previa de un pago con dinero de más.
 *
 * Pide al servidor que simule el guardado —con el mismo código que lo aplicará— y
 * enseña el resultado ANTES de que el administrador pulse. Existe porque un pago
 * por encima de la cuota puede ser dos cosas que cambian las cifras del socio:
 * pagar cuotas completas (las dos últimas, tres seguidas) o abonar a capital. Antes
 * la pantalla decía siempre «irán a capital» y el servidor decidía en silencio.
 *
 * No bloquea el guardado: si la consulta falla, el servidor decide igual, y aquí se
 * dice sin dramatismo.
 */
const VistaPreviaPago = ({ idVm, cuotaId, valorCuotaPago, fechaPagoMax, politica, intencion, onIntencion, onResultado }) => {
    const [estado, setEstado] = useState({ cargando: false, error: false, datos: null });

    useEffect(() => {
        const valor = parseFloat(valorCuotaPago);
        if (!idVm || !cuotaId || !Number.isFinite(valor) || valor <= 0) {
            setEstado({ cargando: false, error: false, datos: null });
            return undefined;
        }
        let vigente = true;
        setEstado((e) => ({ ...e, cargando: true }));
        // Se espera a que deje de teclear: cada llamada lee el préstamo y simula tres veces.
        const espera = setTimeout(async () => {
            try {
                const res = await api.post('/admin/payments/previsualizar', {
                    idVm, cuotaId, valorCuotaPago: valor, fechaPagoMax, politicaAbono: politica,
                });
                if (vigente) setEstado({ cargando: false, error: false, datos: res.data });
            } catch {
                if (vigente) setEstado({ cargando: false, error: true, datos: null });
            }
        }, 450);
        return () => { vigente = false; clearTimeout(espera); };
    }, [idVm, cuotaId, valorCuotaPago, fechaPagoMax, politica]);

    const { cargando, error, datos } = estado;

    // El formulario necesita saber si el servidor se va a negar o si hay dos salidas.
    useEffect(() => {
        if (onResultado) onResultado(datos);
    }, [datos, onResultado]);
    // Al desmontarse (se cambió el estado, se cerró el formulario) no deja un resultado viejo en el padre.
    useEffect(() => () => { if (onResultado) onResultado(null); }, [onResultado]);

    if (error) {
        return (
            <p className="mt-2 text-[11px] text-amber-700">
                No se pudo calcular de antemano qué hará este pago. Al guardar, el sistema lo decide igual y lo cuenta.
            </p>
        );
    }
    if (!datos) {
        return cargando ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-700" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Calculando qué hará este pago…
            </p>
        ) : null;
    }
    if (datos.decision === 'nada') {
        return datos.recargoMora ? (
            <div className="mt-3 rounded-lg border border-amber-300 bg-white/80 p-3" aria-live="polite">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-900">Qué pasará al guardar</p>
                <LineaRecargo recargo={datos.recargoMora} />
            </div>
        ) : null;
    }

    const dosSalidas = datos.opciones && datos.opciones.puedeCubrir;
    // Si el importe cambió y ya no se pueden cubrir cuotas, una intención 'cubrir-cuotas'
    // vieja no vale: el servidor tratará el pago como abono, y la vista debe decir lo mismo.
    const intencionVigente = intencion === 'cubrir-cuotas' && !dosSalidas && !datos.cubrir ? null : intencion;
    const elegida = intencionVigente || datos.decision;
    const resumen = elegida === 'cubrir-cuotas' ? datos.cubrir : datos.abonar;
    const bloqueo = resumen && resumen.bloqueo;

    const opcion = (valor, titulo, nota) => (
        <button
            key={valor}
            type="button"
            role="radio"
            aria-checked={elegida === valor}
            onClick={() => onIntencion(valor)}
            className={`flex-1 min-w-[210px] rounded-lg border px-3 py-2 text-left transition-colors ${elegida === valor
                ? 'border-amber-600 bg-white ring-1 ring-amber-600'
                : 'border-amber-200 bg-white/60 hover:bg-white'}`}
        >
            <span className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-amber-900">{titulo}</span>
                {datos.decision === valor && (
                    <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                        lo que haría el sistema
                    </span>
                )}
            </span>
            <span className="block text-xs text-amber-700">{nota}</span>
        </button>
    );

    return (
        <div className="mt-3 rounded-lg border border-amber-300 bg-white/80 p-3" aria-live="polite">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-900">Qué pasará al guardar</p>
            <LineaRecargo recargo={datos.recargoMora} />

            {dosSalidas && (
                <div role="radiogroup" aria-label="Qué fue este pago" className="mt-2 flex flex-wrap gap-2">
                    {opcion('cubrir-cuotas', 'Pagar cuotas completas', 'cada cuota por su valor, sin recalcular intereses')}
                    {opcion('abonar-capital', 'Abonar a capital', 'baja la deuda y los intereses que aún no se causan')}
                </div>
            )}

            {resumen && resumen.reparto && (
                <p className="mt-2 flex items-start gap-1.5 text-sm text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{textoReparto(resumen.reparto)}{resumen.abono ? ` ${textoAbono(resumen.abono)}` : ''}</span>
                </p>
            )}
            {resumen && !resumen.reparto && resumen.abono && (
                <p className="mt-2 flex items-start gap-1.5 text-sm text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{textoAbono(resumen.abono)}</span>
                </p>
            )}
            {resumen && resumen.abono && resumen.abono.cuotas && resumen.abono.cuotas.length > 0 && (
                <TablaDeCuotas cuotas={resumen.abono.cuotas} />
            )}
            {bloqueo && (
                <p className="mt-2 flex items-start gap-1.5 text-sm font-semibold text-red-700">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                        El pago se guarda, pero el sistema no va a recalcular: {bloqueo.motivo}
                    </span>
                </p>
            )}
        </div>
    );
};

export default VistaPreviaPago;
