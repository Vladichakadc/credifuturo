// Las mismas reglas de clave que valida el servidor (server/services/passwordPolicy.js).
// Antes la pantalla pedía 6 caracteres y un número, y el servidor rechazaba la clave
// sin mayúscula o con menos de 8: el socio veía un error que la pantalla no le había advertido.
export const REGLAS_CLAVE = [
    { id: 'largo', texto: 'Mínimo 8 caracteres', cumple: (p) => p.length >= 8 },
    { id: 'mayuscula', texto: 'Una letra mayúscula', cumple: (p) => /[A-Z]/.test(p) },
    { id: 'minuscula', texto: 'Una letra minúscula', cumple: (p) => /[a-z]/.test(p) },
    { id: 'numero', texto: 'Al menos un número', cumple: (p) => /\d/.test(p) },
];

const MENSAJES = {
    largo: 'La contraseña debe tener al menos 8 caracteres.',
    mayuscula: 'La contraseña debe contener al menos una mayúscula.',
    minuscula: 'La contraseña debe contener al menos una minúscula.',
    numero: 'La contraseña debe contener al menos un número.',
};

/** null si la clave sirve; si no, el mismo mensaje que daría el servidor. */
export function validarClave(clave) {
    if (typeof clave !== 'string') return 'La contraseña es obligatoria.';
    const falla = REGLAS_CLAVE.find((r) => !r.cumple(clave));
    return falla ? MENSAJES[falla.id] : null;
}
