const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

/**
 * El recargo por mora de una cuota de préstamo pagada tarde ($1.500 por día, ver
 * services/moraPrestamo.js).
 *
 * Vive aparte de LoanPayment a propósito: si fuera parte de `valorCuotaPago`, el
 * motor de abonos lo tomaría como un pago de más y lo abonaría a capital. Una fila
 * por cuota (loanPaymentId único). Se escribe cuando la cuota pasa a 'Pago' después
 * de su fecha máxima, y se borra si la cuota deja de estar pagada o se elimina.
 *
 * `valorCobrado` es lo que ya entró al fondo (cuenta como ingreso por recargos,
 * igual que la mora del ahorro); `valor - valorCobrado` es lo que el socio todavía
 * debe del recargo.
 *
 * La tabla la crea `sequelize.sync()` al arrancar (server.js requiere el modelo):
 * es una tabla nueva, no una columna, así que no necesita migración.
 */
const RecargoMoraCuota = sequelize.define('RecargoMoraCuota', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    loanPaymentId: { type: DataTypes.INTEGER, allowNull: false, unique: true, field: 'loan_payment_id' },
    clientId: { type: DataTypes.INTEGER, allowNull: false, field: 'client_id' },
    idVm: { type: DataTypes.STRING, allowNull: true, field: 'id_vm' },
    // El vencimiento real de la cuota, leído ANTES de guardar el pago (el
    // formulario de edición manda la fecha de hoy en fechaPagoMax).
    fechaPagoMax: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_pago_max' },
    // El día (en Bogotá) en que se registró el pago.
    fechaPago: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_pago' },
    diasAtraso: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'dias_atraso' },
    diasCobrados: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'dias_cobrados' },
    valor: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    valorCobrado: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'valor_cobrado' },
    registradoPor: { type: DataTypes.STRING, allowNull: true, field: 'registrado_por' },
}, {
    tableName: 'RecargosMoraCuota',
    timestamps: true,
    indexes: [{ fields: ['client_id'] }, { fields: ['fecha_pago'] }],
});

module.exports = RecargoMoraCuota;
