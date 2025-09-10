const mongoose = require('mongoose');

const accountSchema = new mongoose.Schema({
  accountId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  userId: {
    type: String,
    required: true,
    index: true
  },
  accountType: {
    type: String,
    enum: ['checking', 'savings', 'credit', 'investment'],
    required: true
  },
  accountNumber: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  balance: {
    type: Number,
    required: true,
    default: 0,
    min: 0
  },
  availableBalance: {
    type: Number,
    required: true,
    default: 0,
    min: 0
  },
  currency: {
    type: String,
    required: true,
    default: 'MXN'
  },
  accountDetails: {
    name: {
      type: String,
      required: true
    },
    description: String,
    interestRate: {
      type: Number,
      default: 0
    },
    minimumBalance: {
      type: Number,
      default: 0
    },
    monthlyFee: {
      type: Number,
      default: 0
    }
  },
  limits: {
    dailyWithdrawal: {
      type: Number,
      default: 50000
    },
    dailyTransfer: {
      type: Number,
      default: 100000
    },
    monthlyTransfer: {
      type: Number,
      default: 500000
    },
    maxTransactionAmount: {
      type: Number,
      default: 25000
    }
  },
  security: {
    pin: {
      type: String,
      required: true
    },
    biometricEnabled: {
      type: Boolean,
      default: false
    },
    lastAccess: Date,
    accessCount: {
      type: Number,
      default: 0
    }
  },
  status: {
    type: String,
    enum: ['active', 'frozen', 'closed', 'suspended'],
    default: 'active'
  },
  metadata: {
    branchCode: String,
    routingNumber: String,
    iban: String,
    swiftCode: String
  },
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
accountSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Método para generar número de cuenta
accountSchema.statics.generateAccountNumber = function() {
  const prefix = 'MX';
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.random().toString().slice(2, 6);
  return `${prefix}${timestamp}${random}`;
};

// Método para generar ID de cuenta
accountSchema.statics.generateAccountId = function() {
  return 'ACC_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
};

// Método para verificar si hay saldo suficiente
accountSchema.methods.hasSufficientBalance = function(amount) {
  return this.availableBalance >= amount;
};

// Método para actualizar saldo
accountSchema.methods.updateBalance = function(amount, type = 'debit') {
  if (type === 'debit') {
    this.balance -= amount;
    this.availableBalance -= amount;
  } else {
    this.balance += amount;
    this.availableBalance += amount;
  }
};

// Índices compuestos
accountSchema.index({ userId: 1, status: 1 });
accountSchema.index({ accountType: 1, status: 1 });
accountSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Account', accountSchema);
