const serverless = require('serverless-http');
const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const User = require('../models/User');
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
const createAccountSchema = Joi.object({
  accountType: Joi.string().valid('checking', 'savings', 'credit').required(),
  name: Joi.string().required(),
  pin: Joi.string().length(4).pattern(/^\d+$/).required()
});

const updateAccountSchema = Joi.object({
  name: Joi.string(),
  description: Joi.string(),
  pin: Joi.string().length(4).pattern(/^\d+$/)
});

// Endpoint: Obtener cuentas del usuario
app.get('/accounts', authenticateToken, async (req, res) => {
  try {
    const accounts = await Account.find({ 
      userId: req.user.userId, 
      status: 'active' 
    }).select('-security.pin');

    res.json({
      accounts: accounts.map(account => ({
        accountId: account.accountId,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        accountDetails: account.accountDetails,
        limits: account.limits,
        status: account.status,
        createdAt: account.createdAt
      }))
    });

  } catch (error) {
    console.error('Error obteniendo cuentas:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener detalles de una cuenta específica
app.get('/accounts/:accountId', authenticateToken, async (req, res) => {
  try {
    const { accountId } = req.params;

    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    }).select('-security.pin');

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    res.json({
      account: {
        accountId: account.accountId,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        accountDetails: account.accountDetails,
        limits: account.limits,
        status: account.status,
        metadata: account.metadata,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt
      }
    });

  } catch (error) {
    console.error('Error obteniendo cuenta:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Crear nueva cuenta
app.post('/accounts', authenticateToken, async (req, res) => {
  try {
    const { error, value } = createAccountSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { accountType, name, pin } = value;

    // Verificar que el usuario esté verificado
    const user = await User.findOne({ userId: req.user.userId });
    if (!user || user.kycStatus !== 'verified') {
      return res.status(403).json({ error: 'Usuario debe estar verificado para crear cuentas' });
    }

    // Generar IDs únicos
    const accountId = Account.generateAccountId();
    const accountNumber = Account.generateAccountNumber();

    // Crear nueva cuenta
    const account = new Account({
      accountId,
      userId: req.user.userId,
      accountType,
      accountNumber,
      accountDetails: {
        name,
        description: `Cuenta ${accountType} de ${user.personalInfo.firstName} ${user.personalInfo.lastName}`
      },
      security: {
        pin
      }
    });

    await account.save();

    res.status(201).json({
      message: 'Cuenta creada exitosamente',
      account: {
        accountId: account.accountId,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        accountDetails: account.accountDetails,
        status: account.status,
        createdAt: account.createdAt
      }
    });

  } catch (error) {
    console.error('Error creando cuenta:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Actualizar cuenta
app.put('/accounts/:accountId', authenticateToken, async (req, res) => {
  try {
    const { accountId } = req.params;
    const { error, value } = updateAccountSchema.validate(req.body);
    
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    // Actualizar campos permitidos
    if (value.name) account.accountDetails.name = value.name;
    if (value.description) account.accountDetails.description = value.description;
    if (value.pin) account.security.pin = value.pin;

    await account.save();

    res.json({
      message: 'Cuenta actualizada exitosamente',
      account: {
        accountId: account.accountId,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        accountDetails: account.accountDetails,
        status: account.status,
        updatedAt: account.updatedAt
      }
    });

  } catch (error) {
    console.error('Error actualizando cuenta:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener historial de transacciones
app.get('/accounts/:accountId/transactions', authenticateToken, async (req, res) => {
  try {
    const { accountId } = req.params;
    const { page = 1, limit = 20, type, startDate, endDate } = req.query;

    // Verificar que la cuenta pertenece al usuario
    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    // Construir filtros
    const filters = { accountId };
    if (type) filters.type = type;
    if (startDate || endDate) {
      filters.createdAt = {};
      if (startDate) filters.createdAt.$gte = new Date(startDate);
      if (endDate) filters.createdAt.$lte = new Date(endDate);
    }

    // Obtener transacciones con paginación
    const skip = (page - 1) * limit;
    const transactions = await Transaction.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Transaction.countDocuments(filters);

    res.json({
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId,
        type: transaction.type,
        category: transaction.category,
        amount: transaction.amount,
        currency: transaction.currency,
        description: transaction.description,
        reference: transaction.reference,
        status: transaction.status,
        balanceAfter: transaction.balanceAfter,
        transactionDetails: transaction.transactionDetails,
        fees: transaction.fees,
        createdAt: transaction.createdAt
      })),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error('Error obteniendo transacciones:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener resumen de cuenta
app.get('/accounts/:accountId/summary', authenticateToken, async (req, res) => {
  try {
    const { accountId } = req.params;
    const { period = '30' } = req.query; // días

    // Verificar que la cuenta pertenece al usuario
    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(period));

    // Estadísticas de transacciones
    const stats = await Transaction.aggregate([
      {
        $match: {
          accountId,
          createdAt: { $gte: startDate },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' }
        }
      }
    ]);

    // Transacciones recientes
    const recentTransactions = await Transaction.find({
      accountId,
      status: 'completed'
    })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('transactionId type amount description createdAt');

    res.json({
      account: {
        accountId: account.accountId,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency
      },
      period: `${period} días`,
      statistics: stats,
      recentTransactions
    });

  } catch (error) {
    console.error('Error obteniendo resumen:', error);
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
