const crypto = require('crypto');
const config = require('./config/default');
const express = require('express');
const { webhookCallback } = require('grammy');
const bot = require('./core/bot');
const { connectDatabase, disconnectDatabase } = require('./database/connection');
const { registerBotRoutes, COMMANDS } = require('./routes/bot.routes');
const clientRoutes = require('./routes/client.routes');
const adminRoutes = require('./routes/admin.routes');
const { startScheduler } = require('./core/scheduler');
const { startWebAppWatcher } = require('./core/webapp');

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
  console.error('❌ API:', error.message);
  res.status(500).json({ error: 'Ошибка сервера, попробуйте ещё раз' });
});

// На сервере Telegram сам присылает сообщения (webhook), на компьютере бот забирает их сам (polling)
async function launchBot() {
  if (config.serverUrl) {
    await bot.api.setWebhook(`${config.serverUrl}${WEBHOOK_PATH}`, { secret_token: webhookSecret });
    await bot.init();
    console.log(`🤖 Бот @${bot.botInfo.username} запущен (webhook)`);
    return true;
  }
  const { url } = await bot.api.getWebhookInfo();
  if (url) {
    console.log(`⚠️  Бот уже работает на сервере ${new URL(url).host} — здесь запущены только API и админка`);
    return false;
  }
  bot.start({
    onStart: (info) => console.log(`🤖 Бот @${info.username} запущен`),
  });
  return true;
}

async function main() {
  await connectDatabase();

  registerBotRoutes();
  await bot.api.setMyCommands(COMMANDS);

  app.listen(config.port, () => console.log(`🚀 API запущен: ${config.serverUrl || `http://localhost:${config.port}`}`));

  if (await launchBot()) {
    startWebAppWatcher();
    startScheduler();
  }
}

async function shutdown() {
  await bot.stop().catch(() => {});
  await disconnectDatabase().catch(() => {});
  process.exit(0);
}

['SIGINT', 'SIGTERM', 'SIGUSR2'].forEach((signal) => process.once(signal, shutdown));

main().catch((error) => {
  console.error('❌ Не удалось запустить сервер:', error.message);
  process.exit(1);
});
