import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from './Button';

/**
 * Diálogo de confirmación accesible que reemplaza a window.confirm/alert.
 * Cierra con Escape o clic en el backdrop. Renderiza en un portal para
 * quedar por encima de cualquier layout o ventana ya abierta: mientras está
 * abierto, Escape solo lo cierra a él y Tab no sale de sus botones.
 *
 * Props:
 *  - open: boolean
 *  - title, message: contenido (message conserva los saltos de línea)
 *  - confirmLabel / cancelLabel: textos de los botones
 *  - variant: 'danger' | 'primary' (color del botón de confirmar)
 *  - loading: deshabilita botones mientras corre la acción
 *  - onConfirm / onClose
 *  - children: contenido extra opcional (p. ej. mostrar una contraseña temporal)
 *  - hideCancel: oculta el botón cancelar (modo "aviso")
 *  - cierreExplicito: solo se cierra con sus botones, no con Escape ni con un clic
 *    fuera (para datos que no se vuelven a mostrar, como una contraseña temporal)
 */
export const ConfirmDialog = ({
    open,
    title,
    message,
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
    variant = 'primary',
    loading = false,
    onConfirm,
    onClose,
    children,
    hideCancel = false,
    cierreExplicito = false,
}) => {
    const idBase = useId();
    const panelRef = useRef(null);
    const cancelarRef = useRef(null);
    // `onClose` suele ser una función nueva en cada render: se lee desde una referencia
    // para no repetir el efecto (que mueve el foco) con cada render del padre.
    const cerrarRef = useRef(null);
    cerrarRef.current = loading || cierreExplicito ? null : onClose;

    useEffect(() => {
        if (!open) return undefined;
        const anterior = document.activeElement;
        // El foco entra en «Cancelar»: un Enter repetido nunca confirma por accidente.
        (cancelarRef.current || panelRef.current)?.focus();

        const alTeclear = (e) => {
            if (e.key === 'Escape') {
                // Se oye en `window` y en captura: llega antes que a la ventana de debajo,
                // que así no se cierra con la misma tecla.
                e.preventDefault();
                e.stopImmediatePropagation();
                cerrarRef.current?.();
            } else if (e.key === 'Tab' && panelRef.current) {
                const focos = [...panelRef.current.querySelectorAll('button:not(:disabled), input, a[href]')];
                if (!focos.length) { e.preventDefault(); return; }
                const ultimo = focos[focos.length - 1];
                const actual = document.activeElement;
                const dentro = focos.includes(actual);
                if (e.shiftKey && (!dentro || actual === focos[0])) { e.preventDefault(); ultimo.focus(); }
                else if (!e.shiftKey && (!dentro || actual === ultimo)) { e.preventDefault(); focos[0].focus(); }
            }
        };
        window.addEventListener('keydown', alTeclear, true);
        return () => {
            window.removeEventListener('keydown', alTeclear, true);
            if (anterior && typeof anterior.focus === 'function') anterior.focus();
        };
    }, [open]);

    if (!open) return null;

    const isDanger = variant === 'danger';

    return createPortal(
        <div
            className="fixed inset-0 z-[210] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idBase}-titulo`}
            aria-describedby={message ? `${idBase}-texto` : undefined}
        >
            <div
                className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                onClick={() => cerrarRef.current?.()}
            />
            <div ref={panelRef} tabIndex={-1} className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl border border-gray-100 outline-none">
                <button
                    type="button"
                    onClick={() => !loading && onClose?.()}
                    className="absolute right-4 top-4 text-gray-400 hover:text-gray-600 transition-colors"
                    aria-label="Cerrar"
                >
                    <X className="h-5 w-5" />
                </button>
                <div className="p-6">
                    <div className="flex items-start gap-4">
                        <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full ${isDanger ? 'bg-red-100' : 'bg-brand-primary/10'}`}>
                            <AlertTriangle className={`h-6 w-6 ${isDanger ? 'text-red-600' : 'text-brand-primary'}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <h3 id={`${idBase}-titulo`} className="pr-6 text-lg font-bold text-gray-900">{title}</h3>
                            {message && <p id={`${idBase}-texto`} className="mt-1 whitespace-pre-line break-words text-sm text-gray-600">{message}</p>}
                            {children && <div className="mt-3">{children}</div>}
                        </div>
                    </div>
                    <div className="mt-6 flex justify-end gap-3">
                        {!hideCancel && (
                            <Button ref={cancelarRef} variant="outline" onClick={onClose} disabled={loading}>
                                {cancelLabel}
                            </Button>
                        )}
                        <Button
                            variant={isDanger ? 'danger' : 'primary'}
                            onClick={onConfirm}
                            isLoading={loading}
                        >
                            {confirmLabel}
                        </Button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default ConfirmDialog;
