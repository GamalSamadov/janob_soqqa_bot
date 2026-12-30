// Express-приложение без запуска: его используют и сервер, и тесты
const crypto = require('crypto');
const express = require('express');
const { webhookCallback } = require('grammy');
const config = require('./config/default');
const bot = require('./core/bot');
const { InputError } = require('./core/input');
const clientRoutes = require('./routes/client.routes');
const adminRoutes = require('./routes/admin.routes');

BigInt.prototype.toJSON = function toJSON() {
  return this.toString();
};

const WEBHOOK_PATH = '/api/bot/webhook';
const webhookSecret = crypto.createHash('sha256').update(`webhook:${config.botToken}`).digest('hex');

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));
if (config.serverUrl) {
  app.post(WEBHOOK_PATH, webhookCallback(bot, 'express', { secretToken: webhookSecret, onTimeout: 'return' }));
}
app.use('/api/client', clientRoutes);
app.use('/api/admin', adminRoutes);

app.use((req, res) => res.status(404).json({ error: 'Не найдено' }));
app.use((error, req, res, next) => {
  if (error instanceof InputError) return res.status(error.status).json({ error: error.message });
  console.error('❌ API:', error.message);
  res.status(error.status || 500).json({ error: 'Не получилось, попробуй ещё раз' });
});

module.exports = { app, WEBHOOK_PATH, webhookSecret };
