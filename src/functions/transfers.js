const serverless = require('serverless-http');
const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const database = require('../config/database');

const app = express();
app.use(express.json());

// Middleware de autenticación
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token de acceso requerido' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Token inválido' });
    }
    req.user = user;
    next();
  });
};

// Esquemas de validación
const transferSchema = Joi.object({
  fromAccountId: Joi.string().required(),
  toAccountId: Joi.string().required(),
  amount: Joi.number().positive().required(),
  description: Joi.string().required(),
  pin: Joi.string().length(4).pattern(/^\d+$/).required(),
  reference: Joi.string().optional()
});

const quickTransferSchema = Joi.object({
  fromAccountId: Joi.string().required(),
  recipientPhone: Joi.string().required(),
  amount: Joi.number().positive().required(),
  description: Joi.string().required(),
  pin: Joi.string().length(4).pattern(/^\d+$/).required()
});

// Función para procesar transferencia
const processTransfer = async (fromAccount, toAccount, amount, description, reference, userId) => {
  const session = await database.getConnection().startSession();
  
  try {
    await session.withTransaction(async () => {
      // Verificar saldo suficiente
      if (!fromAccount.hasSufficientBalance(amount)) {
        throw new Error('Saldo insuficiente');
      }

      // Calcular comisiones
      const fees = calculateTransferFees(amount);
      const totalAmount = amount + fees;

      // Actualizar saldos
      fromAccount.updateBalance(totalAmount, 'debit');
      toAccount.updateBalance(amount, 'credit');

      // Guardar cuentas
      await fromAccount.save({ session });
      await toAccount.save({ session });

      // Crear transacciones
      const transactionId = Transaction.generateTransactionId();
      
      // Transacción de débito
      const debitTransaction = new Transaction({
        transactionId: transactionId + '_DEBIT',
        accountId: fromAccount.accountId,
        userId: fromAccount.userId,
        type: 'transfer',
        amount: totalAmount,
        description: `Transferencia a ${toAccount.accountDetails.name}: ${description}`,
        reference,
        status: 'completed',
        balanceAfter: fromAccount.balance,
        balanceBefore: fromAccount.balance + totalAmount,
        transactionDetails: {
          recipientAccountId: toAccount.accountId,
          recipientName: toAccount.accountDetails.name
        },
        fees: fees > 0 ? [{
          type: 'transaction',
          amount: fees,
          description: 'Comisión por transferencia'
        }] : []
      });

      // Transacción de crédito
      const creditTransaction = new Transaction({
        transactionId: transactionId + '_CREDIT',
        accountId: toAccount.accountId,
        userId: toAccount.userId,
        type: 'transfer',
        amount: amount,
        description: `Transferencia de ${fromAccount.accountDetails.name}: ${description}`,
        reference,
        status: 'completed',
        balanceAfter: toAccount.balance,
        balanceBefore: toAccount.balance - amount,
        transactionDetails: {
          recipientAccountId: fromAccount.accountId,
          recipientName: fromAccount.accountDetails.name
        }
      });

      await debitTransaction.save({ session });
      await creditTransaction.save({ session });
    });

    return { success: true };
  } catch (error) {
    throw error;
  } finally {
    await session.endSession();
  }
};

// Función para calcular comisiones
const calculateTransferFees = (amount) => {
  if (amount <= 1000) return 0;
  if (amount <= 10000) return 5;
  if (amount <= 50000) return 10;
  return 15;
};

// Endpoint: Transferencia entre cuentas
app.post('/transfer', authenticateToken, async (req, res) => {
  try {
    const { error, value } = transferSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { fromAccountId, toAccountId, amount, description, pin, reference } = value;

    // Verificar cuenta origen
    const fromAccount = await Account.findOne({ 
      accountId: fromAccountId, 
      userId: req.user.userId 
    });

    if (!fromAccount) {
      return res.status(404).json({ error: 'Cuenta origen no encontrada' });
    }

    // Verificar PIN
    if (fromAccount.security.pin !== pin) {
      return res.status(401).json({ error: 'PIN incorrecto' });
    }

    // Verificar cuenta destino
    const toAccount = await Account.findOne({ accountId: toAccountId });
    if (!toAccount) {
      return res.status(404).json({ error: 'Cuenta destino no encontrada' });
    }

    // Verificar límites
    if (amount > fromAccount.limits.maxTransactionAmount) {
      return res.status(400).json({ 
        error: `El monto excede el límite máximo de ${fromAccount.limits.maxTransactionAmount}` 
      });
    }

    // Procesar transferencia
    await processTransfer(fromAccount, toAccount, amount, description, reference, req.user.userId);

    res.json({
      message: 'Transferencia realizada exitosamente',
      transactionId: Transaction.generateTransactionId(),
      amount,
      fees: calculateTransferFees(amount),
      fromAccount: fromAccount.accountNumber,
      toAccount: toAccount.accountNumber,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error en transferencia:', error);
    if (error.message === 'Saldo insuficiente') {
      return res.status(400).json({ error: 'Saldo insuficiente' });
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Transferencia rápida por teléfono
app.post('/quick-transfer', authenticateToken, async (req, res) => {
  try {
    const { error, value } = quickTransferSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { fromAccountId, recipientPhone, amount, description, pin } = value;

    // Verificar cuenta origen
    const fromAccount = await Account.findOne({ 
      accountId: fromAccountId, 
      userId: req.user.userId 
    });

    if (!fromAccount) {
      return res.status(404).json({ error: 'Cuenta origen no encontrada' });
    }

    // Verificar PIN
    if (fromAccount.security.pin !== pin) {
      return res.status(401).json({ error: 'PIN incorrecto' });
    }

    // Buscar cuenta destino por teléfono
    const toAccount = await Account.findOne({
      'accountDetails.phone': recipientPhone,
      status: 'active'
    });

    if (!toAccount) {
      return res.status(404).json({ error: 'No se encontró cuenta asociada a ese teléfono' });
    }

    // Verificar límites
    if (amount > fromAccount.limits.maxTransactionAmount) {
      return res.status(400).json({ 
        error: `El monto excede el límite máximo de ${fromAccount.limits.maxTransactionAmount}` 
      });
    }

    // Procesar transferencia
    await processTransfer(fromAccount, toAccount, amount, description, null, req.user.userId);

    res.json({
      message: 'Transferencia rápida realizada exitosamente',
      transactionId: Transaction.generateTransactionId(),
      amount,
      fees: calculateTransferFees(amount),
      fromAccount: fromAccount.accountNumber,
      toAccount: toAccount.accountNumber,
      recipientPhone,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error en transferencia rápida:', error);
    if (error.message === 'Saldo insuficiente') {
      return res.status(400).json({ error: 'Saldo insuficiente' });
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener historial de transferencias
app.get('/history', authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, accountId, startDate, endDate } = req.query;

    // Construir filtros
    const filters = { 
      userId: req.user.userId, 
      type: 'transfer' 
    };

    if (accountId) filters.accountId = accountId;
    if (startDate || endDate) {
      filters.createdAt = {};
      if (startDate) filters.createdAt.$gte = new Date(startDate);
      if (endDate) filters.createdAt.$lte = new Date(endDate);
    }

    // Obtener transferencias con paginación
    const skip = (page - 1) * limit;
    const transfers = await Transaction.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('accountId', 'accountNumber accountDetails.name');

    const total = await Transaction.countDocuments(filters);

    res.json({
      transfers: transfers.map(transfer => ({
        transactionId: transfer.transactionId,
        amount: transfer.amount,
        description: transfer.description,
        reference: transfer.reference,
        status: transfer.status,
        balanceAfter: transfer.balanceAfter,
        transactionDetails: transfer.transactionDetails,
        fees: transfer.fees,
        createdAt: transfer.createdAt
      })),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error('Error obteniendo historial:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Programar transferencia
app.post('/schedule', authenticateToken, async (req, res) => {
  try {
    const { fromAccountId, toAccountId, amount, description, pin, scheduledDate } = req.body;

    if (!scheduledDate || new Date(scheduledDate) <= new Date()) {
      return res.status(400).json({ error: 'Fecha de programación debe ser futura' });
    }

    // Verificar cuenta origen
    const fromAccount = await Account.findOne({ 
      accountId: fromAccountId, 
      userId: req.user.userId 
    });

    if (!fromAccount) {
      return res.status(404).json({ error: 'Cuenta origen no encontrada' });
    }

    // Verificar PIN
    if (fromAccount.security.pin !== pin) {
      return res.status(401).json({ error: 'PIN incorrecto' });
    }

    // Crear transacción programada
    const scheduledTransaction = new Transaction({
      transactionId: Transaction.generateTransactionId(),
      accountId: fromAccountId,
      userId: req.user.userId,
      type: 'transfer',
      amount,
      description: `Transferencia programada: ${description}`,
      status: 'pending',
      transactionDetails: {
        recipientAccountId: toAccountId,
        scheduledDate: new Date(scheduledDate)
      }
    });

    await scheduledTransaction.save();

    res.json({
      message: 'Transferencia programada exitosamente',
      transactionId: scheduledTransaction.transactionId,
      scheduledDate: new Date(scheduledDate),
      amount,
      status: 'pending'
    });

  } catch (error) {
    console.error('Error programando transferencia:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Inicializar conexión a base de datos
const initDatabase = async () => {
  try {
    await database.connect();
  } catch (error) {
    console.error('Error conectando a la base de datos:', error);
  }
};

// Inicializar al cargar el módulo
initDatabase();

module.exports.handler = serverless(app);
