const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

/**
 * Lo que el fondo retuvo del reparto de utilidades, año por año, y para qué.
 *
 * Existe porque `reparto.retencion` en AppSettings es UN SOLO ajuste global: se
 * sobrescribe cada vez que se guarda el reparto, no dice de qué año es y no deja
 * rastro de lo que valía antes. Eso sirve para calcular el reparto de hoy, pero
 * no para responder lo que pregunta un acta o una asamblea: ¿cuánto se retuvo en
 * 2026, con qué regla, para qué destino y cuándo se decidió?
 *
 * Cada vez que el gerente guarda el reparto del año en curso se escribe aquí una
 * FOTO de la retención: la regla tal como se decidió (tipo, valor, alcance), la
 * ganancia sobre la que se calculó y el monto que de verdad se retuvo, calculado
 * en el servidor con la misma aritmética del reparto. Se escribe en el momento de
 * guardar porque en el año en curso la ganancia crece día a día, y un porcentaje
 * de hoy no es el mismo monto que el de mañana.
 *
 * Una sola fila VIGENTE por año. Guardar de nuevo el mismo año no suma otra
 * retención: marca la anterior como reemplazada (`vigente = false`,
 * `reemplazadaEn`) y deja la nueva. Así el historial completo queda, y la suma de
 * lo retenido no cuenta dos veces la misma decisión.
 *
 * La tabla la crea `sequelize.sync()` al arrancar (server.js requiere el modelo):
 * es una tabla nueva, no una columna, así que no necesita migración.
 */
const RetencionReparto = sequelize.define('RetencionReparto', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    // El año del reparto al que pertenece la retención.
    anio: { type: DataTypes.INTEGER, allowNull: false },
    // El día (en Bogotá) en que se registró; createdAt guarda la hora exacta.
    fechaRegistro: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_registro' },
    // La regla, tal como la decidió la asamblea.
    tipo: { type: DataTypes.STRING, allowNull: false }, // 'porcentaje' | 'valor'
    valor: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
    alcance: { type: DataTypes.STRING, allowNull: false, defaultValue: 'general' }, // 'general' | 'porSocio'
    // Las cifras, en pesos enteros.
    ganancia: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
    montoRetenido: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'monto_retenido' },
    // ganancia − montoRetenido: lo que queda para repartir después de la retención.
    aRepartir: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'a_repartir' },
    destino: { type: DataTypes.STRING(200), allowNull: false, defaultValue: '' },
    registradoPor: { type: DataTypes.STRING, allowNull: true, field: 'registrado_por' },
    vigente: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    reemplazadaEn: { type: DataTypes.DATE, allowNull: true, field: 'reemplazada_en' },
}, {
    tableName: 'RetencionesReparto',
    timestamps: true,
    indexes: [{ fields: ['anio', 'vigente'] }],
});

module.exports = RetencionReparto;
