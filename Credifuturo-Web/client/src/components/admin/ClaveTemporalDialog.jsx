import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import ConfirmDialog from '../ui/ConfirmDialog';
import { Button } from '../ui/Button';

/**
 * Muestra UNA SOLA VEZ la contraseña temporal que generó el servidor.
 * No se cierra sola, ni con Escape, ni con un clic fuera: perderla obliga a
 * restablecerla otra vez. Se puede seleccionar a mano o copiar con el botón.
 *
 * `datos` = { title, message?, clave, nota } o null (cerrada).
 */
export default function ClaveTemporalDialog({ datos, onClose }) {
    const campo = useRef(null);
    const [estado, setEstado] = useState(null); // 'copiada' | 'a-mano'

    const copiar = async () => {
        campo.current?.select();
        try {
            await navigator.clipboard.writeText(datos.clave);
            setEstado('copiada');
        } catch {
            // Sin permiso para el portapapeles: queda seleccionada para copiarla a mano.
            setEstado('a-mano');
        }
    };

    const cerrar = () => { setEstado(null); onClose(); };

    return (
        <ConfirmDialog
            open={!!datos}
            title={datos?.title}
            message={datos?.message}
            confirmLabel="Ya la anoté"
            hideCancel
            cierreExplicito
            onConfirm={cerrar}
            onClose={cerrar}
        >
            <label htmlFor="clave-temporal" className="block text-xs font-bold text-gray-600">Contraseña temporal</label>
            <div className="mt-1 flex flex-wrap gap-2">
                <input
                    id="clave-temporal"
                    ref={campo}
                    readOnly
                    autoComplete="off"
                    value={datos?.clave ?? ''}
                    onFocus={(e) => e.target.select()}
                    className="h-11 min-w-0 flex-1 basis-40 select-all rounded-lg border border-gray-300 bg-gray-50 px-3 font-mono text-base font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                />
                <Button variant="secondary" onClick={copiar}>
                    {estado === 'copiada' ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                    {estado === 'copiada' ? 'Copiada' : 'Copiar'}
                </Button>
            </div>
            <p role="status" className="text-xs text-amber-700">
                {estado === 'a-mano' ? 'No se pudo copiar sola. Está seleccionada: cópiala a mano.' : ''}
            </p>
            {datos?.nota && <p className="mt-3 whitespace-pre-line text-sm text-gray-600">{datos.nota}</p>}
        </ConfirmDialog>
    );
}
