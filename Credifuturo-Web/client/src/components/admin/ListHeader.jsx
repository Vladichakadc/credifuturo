import React from 'react';

/**
 * Componente reutilizable para el encabezado de las páginas de listado.
 * Muestra el título y el conteo de registros. El nombre técnico de la tabla de origen se quitó: no le decía
 * nada a quien usa la pantalla.
 */
const ListHeader = ({
    title,
    totalCount,
    filteredCount,
    loading,
    className = ""
}) => {
    return (
        <div className={`mb-6 ${className}`}>
            {/* El título solo se pinta si se pide. La presentación de la pantalla
                ya la da el encabezado del layout (utils/paginasInfo.js), así que
                repetirlo aquí dejaba dos títulos casi idénticos uno encima del
                otro. Las listas conservan sus contadores, que sí aportan. */}
            {title && <h1 className="text-2xl font-bold text-brand-primary">{title}</h1>}
            <div className="flex items-center gap-2 mt-1">
                {loading ? (
                    <div className="h-4 w-24 bg-gray-100 animate-pulse rounded" />
                ) : (
                    <p className="text-sm text-gray-500">
                        <span className="font-semibold text-gray-800">{totalCount}</span> registros en total
                        {filteredCount !== undefined && filteredCount !== totalCount && (
                            <span className="ml-1.5 text-brand-primary font-medium animate-in fade-in slide-in-from-left-2 duration-300">
                                · {filteredCount} con los filtros puestos
                            </span>
                        )}
                    </p>
                )}
            </div>
        </div>
    );
};

export default ListHeader;
