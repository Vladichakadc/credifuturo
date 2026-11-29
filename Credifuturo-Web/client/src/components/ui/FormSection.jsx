import { cn } from '../../utils/cn';

/**
 * Encabezado de una sección dentro de un formulario: icono sobre placa tintada,
 * título y, si hace falta, una línea que explica para qué sirve.
 *
 * Salió de SavingFormModal, donde se escribió para reemplazar la numeración cruda
 * heredada del mapeo de columnas del Excel ("1. Id_EP … 23.") por una agrupación
 * visual. El formulario de pagos seguía con esa numeración; con esto los dos
 * hablan el mismo idioma.
 */
export const FormSectionHeader = ({ icon: Icon, title, subtitle, className }) => (
    <div className={cn('flex items-center gap-2 mb-3', className)}>
        {Icon && (
            <div className="bg-brand-primary/10 rounded-lg p-1.5">
                <Icon className="h-4 w-4 text-brand-primary" />
            </div>
        )}
        <div>
            <h3 className="text-sm font-bold text-gray-800">{title}</h3>
            {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
        </div>
    </div>
);

/** Sección completa: encabezado + cuadrícula de campos. */
const FormSection = ({ icon, title, subtitle, children, className, columns = 'md:grid-cols-2 lg:grid-cols-4' }) => (
    <section className={cn('rounded-xl border border-gray-200 bg-white p-4', className)}>
        <FormSectionHeader icon={icon} title={title} subtitle={subtitle} />
        <div className={cn('grid grid-cols-1 gap-4', columns)}>{children}</div>
    </section>
);

export default FormSection;
