import { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import api from '../../config/api';
import TarjetaInteligente from './TarjetaInteligente';
import { pesos } from '../../utils/pesos';

/**
 * Lo retenido del reparto de utilidades, una tarjeta por destino (pedido de Vladi, 13 dic 2026: «crear una tarjeta
 * llamada como el nombre de destino y valor retenido en Nuestro Fondo y en panel principal»).
 *
 * El título de cada tarjeta es el destino tal como lo escribió la Junta al guardar el reparto, y el valor es todo lo
 * que se ha retenido para él, sumando los años registrados. Lee GET /admin/my/retenciones-destino, que cualquier socio
 * puede leer porque solo trae cifras del fondo agrupadas (sin quién lo registró). Si nunca se ha retenido nada, no
 * pinta nada: una tarjeta en cero solo confundiría.
 */
const textoAnios = (porAnio) => porAnio.map((f) => `${f.anio}: ${pesos(f.montoRetenido)}`).join(' · ');

export default function TarjetasRetenido({ className = '' }) {
    const [datos, setDatos] = useState(null);

    useEffect(() => {
        let vivo = true;
        api.get('/admin/my/retenciones-destino')
            .then((r) => { if (vivo) setDatos(r.data); })
            // Sin lectura no hay tarjeta: el resto de la página sigue igual.
            .catch(() => { if (vivo) setDatos({ destinos: [] }); });
        return () => { vivo = false; };
    }, []);

    const destinos = datos?.destinos || [];
    if (!destinos.length) return null;

    return (
        <div className={`grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 ${className}`}>
            {destinos.map((d) => (
                <TarjetaInteligente
                    key={d.destino || 'sin-destino'}
                    title={d.destino || 'Reserva del fondo'}
                    value={pesos(d.total)}
                    description={d.porAnio.length > 1
                        ? `Reserva del fondo: ganancia guardada antes de repartir · ${textoAnios(d.porAnio)}`
                        : `Reserva del fondo: ganancia de ${d.porAnio[0]?.anio ?? d.ultimoAnio} guardada antes de repartir`}
                    icon={Archive}
                    color="text-slate-600"
                    customBg="linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)"
                />
            ))}
        </div>
    );
}
