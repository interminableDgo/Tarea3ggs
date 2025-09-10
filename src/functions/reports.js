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
const reportSchema = Joi.object({
  type: Joi.string().valid('monthly', 'quarterly', 'yearly', 'custom').required(),
  startDate: Joi.date().when('type', {
    is: 'custom',
    then: Joi.required(),
    otherwise: Joi.optional()
  }),
  endDate: Joi.date().when('type', {
    is: 'custom',
    then: Joi.required(),
    otherwise: Joi.optional()
  }),
  accountId: Joi.string().optional(),
  format: Joi.string().valid('json', 'pdf', 'csv').default('json')
});

// Función para obtener fechas del período
const getPeriodDates = (type, startDate, endDate) => {
  const now = new Date();
  let start, end;

  switch (type) {
    case 'monthly':
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      break;
    case 'quarterly':
      const quarter = Math.floor(now.getMonth() / 3);
      start = new Date(now.getFullYear(), quarter * 3, 1);
      end = new Date(now.getFullYear(), quarter * 3 + 3, 0);
      break;
    case 'yearly':
      start = new Date(now.getFullYear(), 0, 1);
      end = new Date(now.getFullYear(), 11, 31);
      break;
    case 'custom':
      start = new Date(startDate);
      end = new Date(endDate);
      break;
    default:
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  }

  return { start, end };
};

// Endpoint: Generar reporte de transacciones
app.post('/transactions', authenticateToken, async (req, res) => {
  try {
    const { error, value } = reportSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { type, startDate, endDate, accountId, format } = value;

    // Obtener fechas del período
    const { start, end } = getPeriodDates(type, startDate, endDate);

    // Construir filtros
    const filters = {
      userId: req.user.userId,
      createdAt: { $gte: start, $lte: end },
      status: 'completed'
    };

    if (accountId) {
      filters.accountId = accountId;
    }

    // Obtener transacciones
    const transactions = await Transaction.find(filters)
      .sort({ createdAt: -1 })
      .populate('accountId', 'accountNumber accountDetails.name');

    // Calcular estadísticas
    const stats = await Transaction.aggregate([
      { $match: filters },
      {
        $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' },
          minAmount: { $min: '$amount' },
          maxAmount: { $max: '$amount' }
        }
      }
    ]);

    // Estadísticas por tipo
    const statsByType = await Transaction.aggregate([
      { $match: filters },
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' }
        }
      }
    ]);

    // Estadísticas por categoría
    const statsByCategory = await Transaction.aggregate([
      { $match: filters },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' }
        }
      }
    ]);

    // Estadísticas por mes
    const statsByMonth = await Transaction.aggregate([
      { $match: filters },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const report = {
      period: {
        type,
        startDate: start,
        endDate: end
      },
      summary: stats[0] || {
        totalTransactions: 0,
        totalAmount: 0,
        avgAmount: 0,
        minAmount: 0,
        maxAmount: 0
      },
      statistics: {
        byType: statsByType,
        byCategory: statsByCategory,
        byMonth: statsByMonth
      },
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
      generatedAt: new Date(),
      generatedBy: req.user.userId
    };

    res.json({
      message: 'Reporte generado exitosamente',
      report,
      format
    });

  } catch (error) {
    console.error('Error generando reporte de transacciones:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Generar reporte de cuentas
app.post('/accounts', authenticateToken, async (req, res) => {
  try {
    const { type, startDate, endDate, format } = req.body;

    // Obtener fechas del período
    const { start, end } = getPeriodDates(type, startDate, endDate);

    // Obtener cuentas del usuario
    const accounts = await Account.find({ 
      userId: req.user.userId,
      status: 'active'
    });

    // Obtener estadísticas de cada cuenta
    const accountStats = await Promise.all(
      accounts.map(async (account) => {
        const transactions = await Transaction.find({
          accountId: account.accountId,
          createdAt: { $gte: start, $lte: end },
          status: 'completed'
        });

        const stats = await Transaction.aggregate([
          {
            $match: {
              accountId: account.accountId,
              createdAt: { $gte: start, $lte: end },
              status: 'completed'
            }
          },
          {
            $group: {
              _id: null,
              totalTransactions: { $sum: 1 },
              totalDebits: {
                $sum: {
                  $cond: [
                    { $in: ['$type', ['withdrawal', 'transfer', 'payment']] },
                    '$amount',
                    0
                  ]
                }
              },
              totalCredits: {
                $sum: {
                  $cond: [
                    { $in: ['$type', ['deposit', 'transfer']] },
                    '$amount',
                    0
                  ]
                }
              },
              avgTransactionAmount: { $avg: '$amount' }
            }
          }
        ]);

        return {
          accountId: account.accountId,
          accountNumber: account.accountNumber,
          accountType: account.accountType,
          balance: account.balance,
          availableBalance: account.availableBalance,
          currency: account.currency,
          accountDetails: account.accountDetails,
          limits: account.limits,
          statistics: stats[0] || {
            totalTransactions: 0,
            totalDebits: 0,
            totalCredits: 0,
            avgTransactionAmount: 0
          },
          transactionCount: transactions.length
        };
      })
    );

    const report = {
      period: {
        type,
        startDate: start,
        endDate: end
      },
      accounts: accountStats,
      summary: {
        totalAccounts: accounts.length,
        totalBalance: accounts.reduce((sum, acc) => sum + acc.balance, 0),
        totalAvailableBalance: accounts.reduce((sum, acc) => sum + acc.availableBalance, 0)
      },
      generatedAt: new Date(),
      generatedBy: req.user.userId
    };

    res.json({
      message: 'Reporte de cuentas generado exitosamente',
      report,
      format
    });

  } catch (error) {
    console.error('Error generando reporte de cuentas:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Generar reporte de gastos
app.post('/expenses', authenticateToken, async (req, res) => {
  try {
    const { type, startDate, endDate, format } = req.body;

    // Obtener fechas del período
    const { start, end } = getPeriodDates(type, startDate, endDate);

    // Obtener transacciones de gastos
    const expenseTransactions = await Transaction.find({
      userId: req.user.userId,
      type: { $in: ['withdrawal', 'payment'] },
      createdAt: { $gte: start, $lte: end },
      status: 'completed'
    });

    // Estadísticas por categoría
    const statsByCategory = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          type: { $in: ['withdrawal', 'payment'] },
          createdAt: { $gte: start, $lte: end },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' },
          maxAmount: { $max: '$amount' },
          minAmount: { $min: '$amount' }
        }
      },
      { $sort: { totalAmount: -1 } }
    ]);

    // Estadísticas por mes
    const statsByMonth = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          type: { $in: ['withdrawal', 'payment'] },
          createdAt: { $gte: start, $lte: end },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Top 10 gastos más altos
    const topExpenses = await Transaction.find({
      userId: req.user.userId,
      type: { $in: ['withdrawal', 'payment'] },
      createdAt: { $gte: start, $lte: end },
      status: 'completed'
    })
    .sort({ amount: -1 })
    .limit(10)
    .select('transactionId type category amount description createdAt');

    const report = {
      period: {
        type,
        startDate: start,
        endDate: end
      },
      summary: {
        totalExpenses: expenseTransactions.length,
        totalAmount: expenseTransactions.reduce((sum, t) => sum + t.amount, 0),
        avgAmount: expenseTransactions.reduce((sum, t) => sum + t.amount, 0) / expenseTransactions.length || 0
      },
      statistics: {
        byCategory: statsByCategory,
        byMonth: statsByMonth
      },
      topExpenses,
      generatedAt: new Date(),
      generatedBy: req.user.userId
    };

    res.json({
      message: 'Reporte de gastos generado exitosamente',
      report,
      format
    });

  } catch (error) {
    console.error('Error generando reporte de gastos:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Generar reporte de ingresos
app.post('/income', authenticateToken, async (req, res) => {
  try {
    const { type, startDate, endDate, format } = req.body;

    // Obtener fechas del período
    const { start, end } = getPeriodDates(type, startDate, endDate);

    // Obtener transacciones de ingresos
    const incomeTransactions = await Transaction.find({
      userId: req.user.userId,
      type: { $in: ['deposit', 'transfer'] },
      createdAt: { $gte: start, $lte: end },
      status: 'completed'
    });

    // Estadísticas por tipo de ingreso
    const statsByType = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          type: { $in: ['deposit', 'transfer'] },
          createdAt: { $gte: start, $lte: end },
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

    // Estadísticas por mes
    const statsByMonth = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          type: { $in: ['deposit', 'transfer'] },
          createdAt: { $gte: start, $lte: end },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const report = {
      period: {
        type,
        startDate: start,
        endDate: end
      },
      summary: {
        totalIncome: incomeTransactions.length,
        totalAmount: incomeTransactions.reduce((sum, t) => sum + t.amount, 0),
        avgAmount: incomeTransactions.reduce((sum, t) => sum + t.amount, 0) / incomeTransactions.length || 0
      },
      statistics: {
        byType: statsByType,
        byMonth: statsByMonth
      },
      generatedAt: new Date(),
      generatedBy: req.user.userId
    };

    res.json({
      message: 'Reporte de ingresos generado exitosamente',
      report,
      format
    });

  } catch (error) {
    console.error('Error generando reporte de ingresos:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener resumen ejecutivo
app.get('/executive-summary', authenticateToken, async (req, res) => {
  try {
    const { period = '30' } = req.query; // días

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(period));

    // Obtener cuentas del usuario
    const accounts = await Account.find({ 
      userId: req.user.userId,
      status: 'active'
    });

    // Estadísticas generales
    const generalStats = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          createdAt: { $gte: startDate },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          avgAmount: { $avg: '$amount' },
          totalDebits: {
            $sum: {
              $cond: [
                { $in: ['$type', ['withdrawal', 'transfer', 'payment']] },
                '$amount',
                0
              ]
            }
          },
          totalCredits: {
            $sum: {
              $cond: [
                { $in: ['$type', ['deposit', 'transfer']] },
                '$amount',
                0
              ]
            }
          }
        }
      }
    ]);

    // Transacciones recientes
    const recentTransactions = await Transaction.find({
      userId: req.user.userId,
      status: 'completed'
    })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('transactionId type amount description createdAt');

    // Estadísticas por tipo
    const statsByType = await Transaction.aggregate([
      {
        $match: {
          userId: req.user.userId,
          createdAt: { $gte: startDate },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      }
    ]);

    const summary = {
      period: `${period} días`,
      accounts: {
        total: accounts.length,
        totalBalance: accounts.reduce((sum, acc) => sum + acc.balance, 0),
        totalAvailableBalance: accounts.reduce((sum, acc) => sum + acc.availableBalance, 0)
      },
      transactions: generalStats[0] || {
        totalTransactions: 0,
        totalAmount: 0,
        avgAmount: 0,
        totalDebits: 0,
        totalCredits: 0
      },
      statistics: {
        byType: statsByType
      },
      recentTransactions,
      generatedAt: new Date()
    };

    res.json({
      message: 'Resumen ejecutivo generado exitosamente',
      summary
    });

  } catch (error) {
    console.error('Error generando resumen ejecutivo:', error);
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
