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
const paymentSchema = Joi.object({
  accountId: Joi.string().required(),
  merchantId: Joi.string().required(),
  amount: Joi.number().positive().required(),
  description: Joi.string().required(),
  pin: Joi.string().length(4).pattern(/^\d+$/).required(),
  paymentMethod: Joi.string().valid('card', 'qr', 'nfc', 'online').required(),
  reference: Joi.string().optional()
});

const qrPaymentSchema = Joi.object({
  accountId: Joi.string().required(),
  qrCode: Joi.string().required(),
  amount: Joi.number().positive().required(),
  pin: Joi.string().length(4).pattern(/^\d+$/).required()
});

// Función para procesar pago
const processPayment = async (account, amount, description, merchantId, paymentMethod, reference, userId) => {
  const session = await database.getConnection().startSession();
  
  try {
    await session.withTransaction(async () => {
      // Verificar saldo suficiente
      if (!account.hasSufficientBalance(amount)) {
        throw new Error('Saldo insuficiente');
      }

      // Calcular comisiones
      const fees = calculatePaymentFees(amount, paymentMethod);
      const totalAmount = amount + fees;

      // Actualizar saldo
      account.updateBalance(totalAmount, 'debit');

      // Guardar cuenta
      await account.save({ session });

      // Crear transacción
      const transactionId = Transaction.generateTransactionId();
      
      const paymentTransaction = new Transaction({
        transactionId,
        accountId: account.accountId,
        userId,
        type: 'payment',
        amount: totalAmount,
        description,
        reference,
        status: 'completed',
        balanceAfter: account.balance,
        balanceBefore: account.balance + totalAmount,
        transactionDetails: {
          merchantId,
          merchantName: getMerchantName(merchantId),
          paymentMethod,
          location: {
            // En un sistema real, esto vendría del dispositivo
            latitude: 19.4326,
            longitude: -99.1332,
            address: 'Ciudad de México, México'
          }
        },
        fees: fees > 0 ? [{
          type: 'transaction',
          amount: fees,
          description: `Comisión por pago con ${paymentMethod}`
        }] : []
      });

      await paymentTransaction.save({ session });
    });

    return { success: true };
  } catch (error) {
    throw error;
  } finally {
    await session.endSession();
  }
};

// Función para calcular comisiones de pago
const calculatePaymentFees = (amount, paymentMethod) => {
  switch (paymentMethod) {
    case 'card':
      return amount * 0.025; // 2.5%
    case 'qr':
      return amount * 0.015; // 1.5%
    case 'nfc':
      return amount * 0.02; // 2%
    case 'online':
      return amount * 0.03; // 3%
    default:
      return 0;
  }
};

// Función para obtener nombre del comercio
const getMerchantName = (merchantId) => {
  const merchants = {
    'MERCHANT_001': 'Supermercado La Comer',
    'MERCHANT_002': 'Gasolinera Pemex',
    'MERCHANT_003': 'Farmacia Guadalajara',
    'MERCHANT_004': 'Restaurante El Portón',
    'MERCHANT_005': 'Tienda de Conveniencia OXXO'
  };
  return merchants[merchantId] || 'Comercio Desconocido';
};

// Endpoint: Procesar pago
app.post('/process', authenticateToken, async (req, res) => {
  try {
    const { error, value } = paymentSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { accountId, merchantId, amount, description, pin, paymentMethod, reference } = value;

    // Verificar cuenta
    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    // Verificar PIN
    if (account.security.pin !== pin) {
      return res.status(401).json({ error: 'PIN incorrecto' });
    }

    // Verificar límites
    if (amount > account.limits.maxTransactionAmount) {
      return res.status(400).json({ 
        error: `El monto excede el límite máximo de ${account.limits.maxTransactionAmount}` 
      });
    }

    // Procesar pago
    await processPayment(account, amount, description, merchantId, paymentMethod, reference, req.user.userId);

    const fees = calculatePaymentFees(amount, paymentMethod);

    res.json({
      message: 'Pago procesado exitosamente',
      transactionId: Transaction.generateTransactionId(),
      amount,
      fees,
      totalAmount: amount + fees,
      merchantId,
      merchantName: getMerchantName(merchantId),
      paymentMethod,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error procesando pago:', error);
    if (error.message === 'Saldo insuficiente') {
      return res.status(400).json({ error: 'Saldo insuficiente' });
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Pago con código QR
app.post('/qr-payment', authenticateToken, async (req, res) => {
  try {
    const { error, value } = qrPaymentSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { accountId, qrCode, amount, pin } = value;

    // Verificar cuenta
    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    // Verificar PIN
    if (account.security.pin !== pin) {
      return res.status(401).json({ error: 'PIN incorrecto' });
    }

    // Decodificar QR (simulado)
    const qrData = decodeQRCode(qrCode);
    if (!qrData) {
      return res.status(400).json({ error: 'Código QR inválido' });
    }

    const { merchantId, description } = qrData;

    // Verificar límites
    if (amount > account.limits.maxTransactionAmount) {
      return res.status(400).json({ 
        error: `El monto excede el límite máximo de ${account.limits.maxTransactionAmount}` 
      });
    }

    // Procesar pago
    await processPayment(account, amount, description, merchantId, 'qr', null, req.user.userId);

    const fees = calculatePaymentFees(amount, 'qr');

    res.json({
      message: 'Pago con QR procesado exitosamente',
      transactionId: Transaction.generateTransactionId(),
      amount,
      fees,
      totalAmount: amount + fees,
      merchantId,
      merchantName: getMerchantName(merchantId),
      paymentMethod: 'qr',
      qrCode,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error procesando pago QR:', error);
    if (error.message === 'Saldo insuficiente') {
      return res.status(400).json({ error: 'Saldo insuficiente' });
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Función para decodificar QR (simulada)
const decodeQRCode = (qrCode) => {
  // En un sistema real, aquí decodificarías el QR
  const qrData = {
    'QR_MERCHANT_001': { merchantId: 'MERCHANT_001', description: 'Pago en Supermercado La Comer' },
    'QR_MERCHANT_002': { merchantId: 'MERCHANT_002', description: 'Pago en Gasolinera Pemex' },
    'QR_MERCHANT_003': { merchantId: 'MERCHANT_003', description: 'Pago en Farmacia Guadalajara' }
  };
  
  return qrData[qrCode] || null;
};

// Endpoint: Obtener historial de pagos
app.get('/history', authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, accountId, startDate, endDate, merchantId } = req.query;

    // Construir filtros
    const filters = { 
      userId: req.user.userId, 
      type: 'payment' 
    };

    if (accountId) filters.accountId = accountId;
    if (merchantId) filters['transactionDetails.merchantId'] = merchantId;
    if (startDate || endDate) {
      filters.createdAt = {};
      if (startDate) filters.createdAt.$gte = new Date(startDate);
      if (endDate) filters.createdAt.$lte = new Date(endDate);
    }

    // Obtener pagos con paginación
    const skip = (page - 1) * limit;
    const payments = await Transaction.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Transaction.countDocuments(filters);

    res.json({
      payments: payments.map(payment => ({
        transactionId: payment.transactionId,
        amount: payment.amount,
        description: payment.description,
        reference: payment.reference,
        status: payment.status,
        balanceAfter: payment.balanceAfter,
        transactionDetails: payment.transactionDetails,
        fees: payment.fees,
        createdAt: payment.createdAt
      })),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error('Error obteniendo historial de pagos:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener comercios cercanos
app.get('/merchants/nearby', authenticateToken, async (req, res) => {
  try {
    const { latitude, longitude, radius = 1000 } = req.query;

    if (!latitude || !longitude) {
      return res.status(400).json({ error: 'Latitud y longitud son requeridas' });
    }

    // Simular comercios cercanos
    const nearbyMerchants = [
      {
        merchantId: 'MERCHANT_001',
        name: 'Supermercado La Comer',
        category: 'supermarket',
        distance: 250,
        acceptsQR: true,
        acceptsNFC: true,
        rating: 4.5
      },
      {
        merchantId: 'MERCHANT_002',
        name: 'Gasolinera Pemex',
        category: 'gas_station',
        distance: 500,
        acceptsQR: true,
        acceptsNFC: false,
        rating: 4.2
      },
      {
        merchantId: 'MERCHANT_003',
        name: 'Farmacia Guadalajara',
        category: 'pharmacy',
        distance: 750,
        acceptsQR: true,
        acceptsNFC: true,
        rating: 4.7
      }
    ];

    res.json({
      merchants: nearbyMerchants.filter(merchant => merchant.distance <= radius),
      location: {
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radius: parseInt(radius)
      }
    });

  } catch (error) {
    console.error('Error obteniendo comercios cercanos:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Generar código QR para pago
app.post('/generate-qr', authenticateToken, async (req, res) => {
  try {
    const { accountId, amount, description } = req.body;

    if (!accountId || !amount || !description) {
      return res.status(400).json({ error: 'accountId, amount y description son requeridos' });
    }

    // Verificar cuenta
    const account = await Account.findOne({ 
      accountId, 
      userId: req.user.userId 
    });

    if (!account) {
      return res.status(404).json({ error: 'Cuenta no encontrada' });
    }

    // Generar código QR (simulado)
    const qrCode = `QR_PAY_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    res.json({
      qrCode,
      amount,
      description,
      accountId,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 minutos
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error generando QR:', error);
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
