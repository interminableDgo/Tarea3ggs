const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  transactionId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  accountId: {
    type: String,
    required: true,
    index: true
  },
  userId: {
    type: String,
    required: true,
    index: true
  },
  type: {
    type: String,
    enum: ['deposit', 'withdrawal', 'transfer', 'payment', 'fee', 'interest', 'refund'],
    required: true
  },
  category: {
    type: String,
    enum: ['food', 'transport', 'entertainment', 'utilities', 'healthcare', 'education', 'shopping', 'other'],
    default: 'other'
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    required: true,
    default: 'MXN'
  },
  description: {
    type: String,
    required: true,
    trim: true
  },
  reference: {
    type: String,
    trim: true
  },
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed', 'cancelled', 'reversed'],
    default: 'pending'
  },
  balanceAfter: {
    type: Number,
    required: true
  },
  balanceBefore: {
    type: Number,
    required: true
  },
  transactionDetails: {
    // Para transferencias
    recipientAccountId: String,
    recipientName: String,
    recipientBank: String,
    
    // Para pagos
    merchantId: String,
    merchantName: String,
    paymentMethod: {
      type: String,
      enum: ['card', 'qr', 'nfc', 'online']
    },
    
    // Para depósitos
    depositMethod: {
      type: String,
      enum: ['cash', 'check', 'transfer', 'mobile']
    },
    
    // Información adicional
    location: {
      latitude: Number,
      longitude: Number,
      address: String,
      city: String,
      country: String
    },
    
    // Metadatos
    deviceInfo: {
      deviceId: String,
      platform: String,
      appVersion: String,
      ipAddress: String
    }
  },
  fees: [{
    type: {
      type: String,
      enum: ['transaction', 'monthly', 'overdraft', 'foreign_exchange']
    },
    amount: Number,
    description: String
  }],
  exchangeRate: {
    fromCurrency: String,
    toCurrency: String,
    rate: Number,
    convertedAmount: Number
  },
  compliance: {
    amlChecked: {
      type: Boolean,
      default: false
    },
    riskScore: {
      type: Number,
      min: 0,
      max: 100
    },
    flagged: {
      type: Boolean,
      default: false
    },
    reviewRequired: {
      type: Boolean,
      default: false
    }
  },
  processedAt: Date,
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Middleware para actualizar updatedAt
transactionSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Método para generar ID de transacción
transactionSchema.statics.generateTransactionId = function() {
  const timestamp = Date.now().toString();
  const random = Math.random().toString(36).substr(2, 6).toUpperCase();
  return `TXN_${timestamp}_${random}`;
};

// Método para calcular comisiones
transactionSchema.methods.calculateFees = function() {
  let totalFees = 0;
  
  // Lógica de comisiones basada en tipo de transacción
  switch (this.type) {
    case 'transfer':
      if (this.amount > 10000) {
        totalFees += 15; // Comisión por transferencia alta
      }
      break;
    case 'withdrawal':
      if (this.transactionDetails.location && this.transactionDetails.location.country !== 'MX') {
        totalFees += 25; // Comisión por retiro internacional
      }
      break;
    case 'payment':
      totalFees += 5; // Comisión por pago
      break;
  }
  
  return totalFees;
};

// Índices compuestos para consultas eficientes
transactionSchema.index({ accountId: 1, createdAt: -1 });
transactionSchema.index({ userId: 1, type: 1, createdAt: -1 });
transactionSchema.index({ status: 1, createdAt: -1 });
transactionSchema.index({ 'transactionDetails.recipientAccountId': 1 });
transactionSchema.index({ amount: 1, createdAt: -1 });

// Índice de texto para búsquedas
transactionSchema.index({
  description: 'text',
  reference: 'text',
  'transactionDetails.merchantName': 'text'
});

module.exports = mongoose.model('Transaction', transactionSchema);
