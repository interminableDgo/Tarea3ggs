const serverless = require('serverless-http');
const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const User = require('../models/User');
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
const notificationSchema = Joi.object({
  type: Joi.string().valid('transaction', 'security', 'marketing', 'system').required(),
  title: Joi.string().required(),
  message: Joi.string().required(),
  priority: Joi.string().valid('low', 'medium', 'high', 'critical').default('medium'),
  channels: Joi.array().items(Joi.string().valid('push', 'sms', 'email')).required(),
  data: Joi.object().optional()
});

// Función para enviar notificación push
const sendPushNotification = async (userId, title, message, data = {}) => {
  try {
    // En un sistema real, aquí integrarías con FCM, APNS, etc.
    console.log(`Push notification sent to user ${userId}: ${title} - ${message}`);
    
    // Simular envío exitoso
    return { success: true, channel: 'push' };
  } catch (error) {
    console.error('Error sending push notification:', error);
    return { success: false, channel: 'push', error: error.message };
  }
};

// Función para enviar SMS
const sendSMS = async (phoneNumber, message) => {
  try {
    // En un sistema real, aquí integrarías con Twilio, AWS SNS, etc.
    console.log(`SMS sent to ${phoneNumber}: ${message}`);
    
    // Simular envío exitoso
    return { success: true, channel: 'sms' };
  } catch (error) {
    console.error('Error sending SMS:', error);
    return { success: false, channel: 'sms', error: error.message };
  }
};

// Función para enviar email
const sendEmail = async (email, subject, message, htmlContent = null) => {
  try {
    // En un sistema real, aquí integrarías con SendGrid, AWS SES, etc.
    console.log(`Email sent to ${email}: ${subject} - ${message}`);
    
    // Simular envío exitoso
    return { success: true, channel: 'email' };
  } catch (error) {
    console.error('Error sending email:', error);
    return { success: false, channel: 'email', error: error.message };
  }
};

// Endpoint: Enviar notificación
app.post('/send', authenticateToken, async (req, res) => {
  try {
    const { error, value } = notificationSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { type, title, message, priority, channels, data } = value;

    // Obtener usuario
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const results = [];

    // Enviar por cada canal solicitado
    for (const channel of channels) {
      let result;

      switch (channel) {
        case 'push':
          if (user.preferences.notifications.push) {
            result = await sendPushNotification(user.userId, title, message, data);
          } else {
            result = { success: false, channel: 'push', error: 'Push notifications disabled' };
          }
          break;

        case 'sms':
          if (user.preferences.notifications.sms) {
            result = await sendSMS(user.personalInfo.phone, message);
          } else {
            result = { success: false, channel: 'sms', error: 'SMS notifications disabled' };
          }
          break;

        case 'email':
          if (user.preferences.notifications.email) {
            result = await sendEmail(user.email, title, message);
          } else {
            result = { success: false, channel: 'email', error: 'Email notifications disabled' };
          }
          break;

        default:
          result = { success: false, channel, error: 'Unsupported channel' };
      }

      results.push(result);
    }

    res.json({
      message: 'Notificación procesada',
      type,
      priority,
      results,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error enviando notificación:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener preferencias de notificación
app.get('/preferences', authenticateToken, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    res.json({
      preferences: user.preferences.notifications,
      language: user.preferences.language,
      currency: user.preferences.currency
    });

  } catch (error) {
    console.error('Error obteniendo preferencias:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Actualizar preferencias de notificación
app.put('/preferences', authenticateToken, async (req, res) => {
  try {
    const { notifications, language, currency } = req.body;

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    // Actualizar preferencias
    if (notifications) {
      user.preferences.notifications = { ...user.preferences.notifications, ...notifications };
    }
    if (language) {
      user.preferences.language = language;
    }
    if (currency) {
      user.preferences.currency = currency;
    }

    await user.save();

    res.json({
      message: 'Preferencias actualizadas exitosamente',
      preferences: user.preferences
    });

  } catch (error) {
    console.error('Error actualizando preferencias:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Obtener historial de notificaciones
app.get('/history', authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, type, startDate, endDate } = req.query;

    // En un sistema real, aquí consultarías una tabla de notificaciones
    // Por ahora, simularemos el historial
    const mockNotifications = [
      {
        id: 'notif_001',
        type: 'transaction',
        title: 'Transferencia realizada',
        message: 'Se realizó una transferencia de $1,000.00',
        priority: 'medium',
        channels: ['push', 'email'],
        status: 'sent',
        createdAt: new Date(Date.now() - 3600000) // 1 hora atrás
      },
      {
        id: 'notif_002',
        type: 'security',
        title: 'Nuevo dispositivo detectado',
        message: 'Se detectó un nuevo dispositivo en tu cuenta',
        priority: 'high',
        channels: ['push', 'sms', 'email'],
        status: 'sent',
        createdAt: new Date(Date.now() - 7200000) // 2 horas atrás
      }
    ];

    res.json({
      notifications: mockNotifications,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: mockNotifications.length,
        pages: 1
      }
    });

  } catch (error) {
    console.error('Error obteniendo historial:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Marcar notificación como leída
app.put('/mark-read/:notificationId', authenticateToken, async (req, res) => {
  try {
    const { notificationId } = req.params;

    // En un sistema real, aquí actualizarías el estado de la notificación
    console.log(`Notification ${notificationId} marked as read by user ${req.user.userId}`);

    res.json({
      message: 'Notificación marcada como leída',
      notificationId,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error marcando notificación como leída:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Enviar notificación de transacción
app.post('/transaction', authenticateToken, async (req, res) => {
  try {
    const { transactionId, type, amount, description } = req.body;

    if (!transactionId || !type || !amount || !description) {
      return res.status(400).json({ error: 'transactionId, type, amount y description son requeridos' });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    // Determinar el tipo de notificación basado en la transacción
    let title, message, priority = 'medium';

    switch (type) {
      case 'transfer':
        title = 'Transferencia realizada';
        message = `Se realizó una transferencia de $${amount.toFixed(2)}. ${description}`;
        break;
      case 'payment':
        title = 'Pago procesado';
        message = `Se procesó un pago de $${amount.toFixed(2)}. ${description}`;
        break;
      case 'deposit':
        title = 'Depósito recibido';
        message = `Se recibió un depósito de $${amount.toFixed(2)}. ${description}`;
        break;
      case 'withdrawal':
        title = 'Retiro realizado';
        message = `Se realizó un retiro de $${amount.toFixed(2)}. ${description}`;
        priority = 'high';
        break;
      default:
        title = 'Transacción realizada';
        message = `Se realizó una transacción de $${amount.toFixed(2)}. ${description}`;
    }

    // Enviar notificaciones según preferencias del usuario
    const results = [];

    if (user.preferences.notifications.push) {
      const pushResult = await sendPushNotification(user.userId, title, message, {
        transactionId,
        type,
        amount
      });
      results.push(pushResult);
    }

    if (user.preferences.notifications.email) {
      const emailResult = await sendEmail(user.email, title, message);
      results.push(emailResult);
    }

    res.json({
      message: 'Notificación de transacción enviada',
      transactionId,
      type,
      amount,
      results,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error enviando notificación de transacción:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Endpoint: Enviar notificación de seguridad
app.post('/security', authenticateToken, async (req, res) => {
  try {
    const { event, details, priority = 'high' } = req.body;

    if (!event || !details) {
      return res.status(400).json({ error: 'event y details son requeridos' });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    let title, message;

    switch (event) {
      case 'login_attempt':
        title = 'Intento de inicio de sesión';
        message = `Se detectó un intento de inicio de sesión desde ${details.location || 'ubicación desconocida'}`;
        break;
      case 'password_change':
        title = 'Contraseña cambiada';
        message = 'Se cambió la contraseña de tu cuenta';
        break;
      case 'device_added':
        title = 'Nuevo dispositivo agregado';
        message = `Se agregó un nuevo dispositivo: ${details.deviceName || 'Dispositivo desconocido'}`;
        break;
      case 'suspicious_activity':
        title = 'Actividad sospechosa detectada';
        message = `Se detectó actividad sospechosa en tu cuenta: ${details.description}`;
        break;
      default:
        title = 'Evento de seguridad';
        message = details.description || 'Se detectó un evento de seguridad en tu cuenta';
    }

    // Enviar notificaciones de seguridad por todos los canales disponibles
    const results = [];

    if (user.preferences.notifications.push) {
      const pushResult = await sendPushNotification(user.userId, title, message, {
        event,
        priority
      });
      results.push(pushResult);
    }

    if (user.preferences.notifications.sms) {
      const smsResult = await sendSMS(user.personalInfo.phone, message);
      results.push(smsResult);
    }

    if (user.preferences.notifications.email) {
      const emailResult = await sendEmail(user.email, title, message);
      results.push(emailResult);
    }

    res.json({
      message: 'Notificación de seguridad enviada',
      event,
      priority,
      results,
      timestamp: new Date()
    });

  } catch (error) {
    console.error('Error enviando notificación de seguridad:', error);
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
