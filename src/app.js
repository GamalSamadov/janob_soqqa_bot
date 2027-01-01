// Express-приложение без запуска: его используют и сервер, и тесты
const crypto = require('crypto');
const path = require('path');
const compression = require('compression');
const express = require('express');
const { webhookCallback, GrammyError, HttpError } = require('grammy');
const config = require('./config/default');
const bot = require('./core/bot');
const { InputError } = require('./core/input');
const { getState } = require('./core/live');
const { findPicture } = require('./core/pictures');
const { textsFor } = require('./i18n');
const clientRoutes = require('./routes/client.routes');
const adminRoutes = require('./routes/admin.routes');
const tokenRoutes = require('./routes/token.routes');

BigInt.prototype.toJSON = function toJSON() {
  return this.toString();
};

const WEBHOOK_PATH = '/api/bot/webhook';
const webhookSecret = crypto.createHash('sha256').update(`webhook:${config.botToken}`).digest('hex');

// Собранные Mini App и админка. При разработке их показывает vite, и этих папок может не быть
function website(folder) {
  return express.static(path.join(__dirname, '..', folder, 'dist'), {
    // Имена файлов в assets меняются с каждой сборкой, их можно хранить долго, а страницу всегда сверяем с сервером
    setHeaders: (res, file) => {
      const hashed = path.basename(path.dirname(file)) === 'assets';
      res.set('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}

const app = express();
app.use(compression());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, voice: Boolean(config.openaiKey), live: getState() }));
if (config.serverUrl) {
  app.use('/token', tokenRoutes);
}
if (config.serverUrl && config.botToken) {
  const receive = webhookCallback(bot, 'express', { secretToken: webhookSecret, onTimeout: 'return' });
  app.post(WEBHOOK_PATH, (req, res, next) => receive(req, res).catch((error) => {
    // Не ушёл только ответ, а запись уже в базе. Если сообщить об ошибке, Telegram пришлёт то же сообщение
    // снова, и деньги запишутся дважды
    const cause = error.error;
    if (!(cause instanceof GrammyError || cause instanceof HttpError)) return next(error);
    console.error('⚠️  Ответ бота не отправлен:', cause.message);
    res.sendStatus(200);
  }));
}
app.use('/api/client', clientRoutes);
// Картинка карты. Подпись Telegram к ней не приложить, поэтому открывается только по случайному id
app.get('/api/pictures/:id', async (req, res, next) => {
  const picture = await findPicture(req.params.id);
  if (!picture) return next();
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).send(picture);
});
app.use('/api/admin', adminRoutes);
app.use('/admin', website('admin-panel'));
app.use(website('mini-app'));

app.use((req, res) => res.status(404).json({ error: 'Не найдено' }));
app.use((error, req, res, next) => {
  const { errors } = textsFor(req.user?.language);
  if (error instanceof InputError) return res.status(error.status).json({ error: errors[error.message], url: error.url });
  console.error('❌ API:', error.message);
  res.status(error.status || 500).json({ error: errors.failed });
});

module.exports = { app, WEBHOOK_PATH, webhookSecret };
