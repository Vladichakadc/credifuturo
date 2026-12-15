const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// Código de un solo uso con el que el socio recupera su clave por correo
// (services/codigoRecuperacion.js). Solo se guarda el HMAC del código.
const PasswordResetCode = sequelize.define('PasswordResetCode', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    clientId: { type: DataTypes.INTEGER, allowNull: false },
    codeHash: { type: DataTypes.STRING(64), allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    usedAt: { type: DataTypes.DATE, allowNull: true },
}, {
    tableName: 'PasswordResetCodes',
    timestamps: true,
    indexes: [{ fields: ['clientId'] }],
});

module.exports = PasswordResetCode;
