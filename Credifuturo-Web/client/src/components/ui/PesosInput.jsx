import React, { useLayoutEffect, useRef } from 'react';
import { Input } from './Input';
import { leerPesos, pesos } from '../../utils/pesos';

/**
 * Campo de dinero con el formato de la app: muestra «$1.234.568» y acepta lo
 * mismo (o la cifra sola), con el punto de miles puesto mientras se escribe.
 *
 * Reemplaza a <Input type="number"> sin tocar al formulario que lo usa:
 * `onChange` recibe `{ target: { value, name } }` con la cifra en texto
 * («1234568», o '' si se borró todo), igual que leía `e.target.value`.
 *
 * El valor guardado NO se redondea por mostrarlo: si llega 24267,53 se ve
 * «$24.268», pero el formulario conserva 24267,53 mientras nadie escriba en el
 * campo. Solo cuando la persona escribe una cifra nueva, esa cifra (entera)
 * pasa a ser el valor.
 *
 * Para envolverlo en el estilo de otro input, `as="input"` usa un <input>
 * pelado con el className que se le pase.
 */
export const PesosInput = React.forwardRef(({
    value, onChange, name, as = 'Input', permitirNegativo = false, ...props
}, refExterno) => {
    const ref = useRef(null);
    const caret = useRef(null);

    const vacio = value === '' || value === null || value === undefined;
    const mostrado = vacio ? '' : pesos(value);

    // Tras reformatear, el cursor vuelve a quedar después de la misma cantidad
    // de cifras que tenía a su izquierda; si no, saltaría al final al poner un
    // punto de miles.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || caret.current === null || document.activeElement !== el) return;
        const cifras = caret.current;
        caret.current = null;
        let pos = 0;
        let vistas = 0;
        while (pos < el.value.length && vistas < cifras) {
            if (/\d/.test(el.value[pos])) vistas += 1;
            pos += 1;
        }
        if (cifras === 0) pos = el.value.indexOf('$') + 1;
        el.setSelectionRange(pos, pos);
    });

    const cambiar = (e) => {
        const texto = e.target.value;
        const pos = e.target.selectionStart ?? texto.length;
        caret.current = texto.slice(0, pos).replace(/\D/g, '').length;
        let n = leerPesos(texto);
        if (n !== '' && !permitirNegativo) n = Math.abs(n);
        onChange?.({ target: { value: n === '' ? '' : String(n), name } });
    };

    const asignarRef = (el) => {
        ref.current = el;
        if (typeof refExterno === 'function') refExterno(el);
        else if (refExterno) refExterno.current = el;
    };

    const Comp = as === 'input' ? 'input' : Input;
    return (
        <Comp
            {...props}
            ref={asignarRef}
            name={name}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={mostrado}
            onChange={cambiar}
        />
    );
});
PesosInput.displayName = 'PesosInput';

export default PesosInput;
