import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Carcasa de diálogo modal.
 *
 * Lo que el modal artesanal del formulario de pagos no hacía y un diálogo da por
 * supuesto: anunciarse como diálogo a un lector de pantalla (role + aria-modal +
 * título enlazado), cerrarse con Escape, no dejar que la página de debajo siga
 * desplazándose y devolver el foco a donde estaba al cerrarse.
 *
 * El cuerpo es lo único que se desplaza: cabecera y pie quedan fijos, de modo que
 * el botón de guardar nunca queda fuera de la pantalla en un formulario largo.
 */
const Modal = ({ open = true, onClose, title, subtitle, icon: Icon, footer, size = 'max-w-4xl', children }) => {
    const titleId = useId();
    const panelRef = useRef(null);
    // `onClose` suele ser una función nueva en cada render del padre. Si fuera una
    // dependencia del efecto, cada tecla escrita en el formulario lo reiniciaría y
    // le quitaría el foco al campo. Se lee desde una referencia.
    const cerrarRef = useRef(onClose);
    cerrarRef.current = onClose;

    useEffect(() => {
        if (!open) return undefined;
        const anterior = document.activeElement;
        const overflowPrevio = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const alTeclear = (e) => { if (e.key === 'Escape') cerrarRef.current?.(); };
        document.addEventListener('keydown', alTeclear);
        // El foco entra al diálogo salvo que un hijo ya lo haya tomado (autoFocus).
        if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
            panelRef.current.focus();
        }
        return () => {
            document.removeEventListener('keydown', alTeclear);
            document.body.style.overflow = overflowPrevio;
            if (anterior && typeof anterior.focus === 'function') anterior.focus();
        };
    }, [open]);

    if (!open) return null;

    return (
        // No se cierra al pulsar fuera: un formulario largo no debe perder lo escrito
        // por un clic accidental. Se cierra con la X, con Cancelar o con Escape.
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className={cn('flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl bg-white shadow-2xl outline-none', size)}
            >
                <header className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                    <div className="flex items-start gap-3 min-w-0">
                        {Icon && (
                            <div className="shrink-0 rounded-lg bg-brand-primary p-2 shadow-lg shadow-brand-primary/20">
                                <Icon className="h-5 w-5 text-white" />
                            </div>
                        )}
                        <div className="min-w-0">
                            <h2 id={titleId} className="text-lg font-black leading-tight text-gray-900">{title}</h2>
                            {subtitle && <p className="mt-0.5 text-xs font-medium text-gray-500">{subtitle}</p>}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar"
                        className="shrink-0 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>

                {footer && <footer className="border-t border-gray-100 bg-gray-50/60 px-5 py-3">{footer}</footer>}
            </div>
        </div>
    );
};

export default Modal;
