import { useState } from 'react';
import { CheckCircle2, AlertTriangle, Gauge } from 'lucide-react';
import Modal from '../ui/Modal';
import { pesos } from '../../utils/pesos';
import { textoPct } from '../../utils/nuestroFondo';

// Veredicto del fondo: un solo semáforo para toda la app (pedido de Vladi, 13 dic 2026).
//
// Antes había dos: uno dentro de FinancialChart (Panel Principal e Inteligencia
// financiera) y otro en el Panel ejecutivo, cada uno con su propia cuenta de las cinco
// señales. Con datos de borde podían dar colores distintos para el mismo fondo. Ahora
// los dos salen de computeFondoIndicadores (utils/fondoIndicadores.js) y este componente
// solo los pinta.
//
// Cada señal es un botón: abre una ventana con la cifra de hoy, la referencia y la
// regla, para que el socio vea por qué el fondo está en verde o en ámbar. El estado de
// cada señal va con ícono y palabra, nunca solo con color.

const ESTILO = {
    sano: { fondo: 'from-emerald-600 to-emerald-800', icono: '✓' },
    revisar: { fondo: 'from-amber-500 to-amber-700', icono: '▲' },
    alerta: { fondo: 'from-red-600 to-red-800', icono: '⚠' },
};

const formatear = (valor, tipo) => {
    if (valor == null || !Number.isFinite(Number(valor))) return '—';
    return tipo === 'pesos' ? pesos(valor) : textoPct(Number(valor));
};

const TEXTO_REFERENCIA = {
    ahorro: 'Ahorro del año anterior',
    mora: 'Límite sano',
    liquidez: 'Banda sana',
    patrimonio: 'Cierre del año anterior',
    meta: 'Mínimo sano',
};

const TEXTO_ACTUAL = {
    ahorro: 'Ahorro de este año',
    mora: 'Mora de hoy',
    liquidez: 'Liquidez de hoy',
    patrimonio: 'Capital de hoy',
    meta: 'Avance sobre la meta',
};

// `incrustado`: dentro de otra tarjeta (Panel Principal), sin esquinas redondeadas ni sombra propia.
const VeredictoFondo = ({ ind, incrustado = false, className = '' }) => {
    const [abierta, setAbierta] = useState(null);
    if (!ind?.veredicto) return null;
    const v = ind.veredicto;
    const estilo = ESTILO[v.nivel] || ESTILO.revisar;
    const senales = ind.senalesDetalle || [];
    const senal = senales.find((s) => s.clave === abierta) || null;

    return (
        <div className={`bg-gradient-to-r ${estilo.fondo} px-5 py-4 ${incrustado ? '' : 'rounded-2xl shadow-card'} ${className}`}>
            <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                    <div className="bg-white/15 rounded-full w-11 h-11 flex items-center justify-center flex-shrink-0">
                        <span className="text-xl font-black text-white" aria-hidden="true">{estilo.icono}</span>
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-lg font-black text-white leading-tight">{v.titulo}</h2>
                        <p className="text-sm text-white/80 font-medium mt-0.5">{v.detalle}</p>
                    </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="hidden sm:inline text-[10px] font-black px-3 py-1 rounded-full bg-white/20 text-white">{v.etiqueta}</span>
                    <div className="text-right">
                        <p className="text-[10px] text-white/60 font-bold uppercase tracking-wide">Señales en verde</p>
                        <p className="text-sm font-black text-white">{ind.puntaje} de 5</p>
                    </div>
                </div>
            </div>

            {senales.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {senales.map((s) => (
                        <button
                            key={s.clave}
                            type="button"
                            onClick={() => setAbierta(s.clave)}
                            title="Ver el detalle de esta señal"
                            className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-gray-800 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                            {s.ok
                                ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                : <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />}
                            <span>{s.titulo}</span>
                            <span className={s.ok ? 'text-emerald-700' : 'text-amber-700'}>{s.ok ? 'En verde' : 'Revisar'}</span>
                        </button>
                    ))}
                </div>
            )}

            {senal && (
                <Modal
                    onClose={() => setAbierta(null)}
                    title={senal.titulo}
                    subtitle={senal.ok ? 'En verde' : 'Para revisar'}
                    icon={Gauge}
                    size="max-w-md"
                >
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-xl border border-gray-100 p-3">
                                <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">{TEXTO_ACTUAL[senal.clave] || 'Hoy'}</p>
                                <p className="text-lg font-black text-gray-900 font-mono">{formatear(senal.actual, senal.tipo)}</p>
                            </div>
                            <div className="rounded-xl border border-gray-100 p-3">
                                <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">{TEXTO_REFERENCIA[senal.clave] || 'Referencia'}</p>
                                <p className="text-lg font-black text-gray-900 font-mono">
                                    {senal.referenciaMax != null
                                        ? `${formatear(senal.referencia, senal.tipo)} a ${formatear(senal.referenciaMax, senal.tipo)}`
                                        : formatear(senal.referencia, senal.tipo)}
                                </p>
                            </div>
                        </div>
                        <p className="text-sm text-gray-700">{senal.regla}</p>
                        <p className="text-xs text-gray-500">
                            El veredicto cuenta cuántas de las cinco señales están en verde: con 4 o 5 el fondo está saludable, con 3 conviene revisarlo y con menos el comité debería mirarlo. Esta cifra no cambia con los filtros: es el fondo hoy.
                        </p>
                    </div>
                </Modal>
            )}
        </div>
    );
};

export default VeredictoFondo;
