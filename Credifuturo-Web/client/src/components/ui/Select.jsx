import React from 'react';
import { cn } from '../../utils/cn';

/**
 * <select> con la misma apariencia que <Input>.
 *
 * El formulario de pagos repetía a mano, ocho veces, la misma cadena de clases
 * para sus listas desplegables, y cada copia había derivado un poco (unas con
 * anillo de foco, otras sin él). Una sola definición, igual que Input.
 */
export const Select = React.forwardRef(({ className, error, children, ...props }, ref) => (
    <select
        ref={ref}
        className={cn(
            'flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/20 focus-visible:border-brand-primary disabled:cursor-not-allowed disabled:opacity-50',
            error && 'border-state-error focus-visible:ring-state-error/20',
            className
        )}
        {...props}
    >
        {children}
    </select>
));
Select.displayName = 'Select';
