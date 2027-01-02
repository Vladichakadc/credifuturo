import React, { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Encabezado de presentación de una pantalla — el mismo en todo el sistema.
 *
 * Formato corporativo: el degradado verde de marca, el icono de la sección en
 * una placa translúcida, el nombre, una frase que dice qué es esta pantalla y
 * una lista corta de lo que se encuentra dentro.
 *
 * Deliberadamente SIN botones y SIN cifras. Los botones viven en la barra de
 * acciones de cada página, junto al contenido sobre el que actúan; las cifras,
 * en las tarjetas del cuerpo. Un encabezado que además hace cosas y muestra
 * datos deja de leerse como presentación y se convierte en otro panel más.
 *
 * El contenido no está aquí: viene de utils/paginasInfo.js, indexado por ruta,
 * y lo monta el layout. Este componente solo sabe pintarlo.
 */
/**
 * Bajo a propósito (pedido de Vladi, 2 ene 2027): nombre y frase en una franja, y «Qué hay aquí» plegado en TODAS las
 * pantallas. La primera vez orienta; desde la segunda es un peaje antes de las cifras. Lo que cada uno elige se recuerda.
 */
const CLAVE_HERO = 'credifuturo.hero.desplegado';

const PageHero = ({ icono: Icono, titulo, descripcion, encontraras = [] }) => {
    const [abierto, setAbierto] = useState(() => {
        try { return localStorage.getItem(CLAVE_HERO) === '1'; } catch { return false; }
    });
    const alternar = () => setAbierto((a) => {
        const sig = !a;
        try { localStorage.setItem(CLAVE_HERO, sig ? '1' : '0'); } catch { /* modo privado */ }
        return sig;
    });

    if (!titulo) return null;

    return (
        <section
            className="relative mb-4 overflow-hidden rounded-2xl bg-gradient-to-r from-brand-dark to-brand-primary px-4 py-3 text-white shadow-sm"
            aria-labelledby="page-hero-titulo"
        >
            <div className="flex items-center gap-3">
                {Icono && (
                    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
                        <Icono className="h-5 w-5 text-white" aria-hidden="true" />
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <h1 id="page-hero-titulo" className="text-lg font-black leading-tight tracking-tight text-white">{titulo}</h1>
                    {descripcion && (
                        // En el teléfono una sola línea; completa al abrir «Qué hay aquí».
                        <p className={`text-[13px] leading-snug text-white/80 ${abierto ? '' : 'truncate sm:whitespace-normal'}`}>{descripcion}</p>
                    )}
                </div>
                {encontraras.length > 0 && (
                    <button
                        type="button"
                        onClick={alternar}
                        aria-expanded={abierto}
                        aria-controls="page-hero-lista"
                        aria-label="Qué hay aquí"
                        className="inline-flex h-10 min-w-10 flex-shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold text-white/85 transition-colors hover:bg-white/10 print:hidden"
                    >
                        <span className="hidden sm:inline">Qué hay aquí</span>
                        <ChevronDown className={`h-4 w-4 transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                )}
            </div>
            {encontraras.length > 0 && abierto && (
                <ul id="page-hero-lista" className="mt-3 grid gap-1.5 sm:grid-cols-2 sm:gap-x-6">
                    {encontraras.map((punto, i) => (
                        <li key={i} className="flex items-start gap-2 text-[13px] leading-snug text-white/85">
                            <Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-brand-gold" aria-hidden="true" />
                            <span>{punto}</span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};

export default PageHero;
