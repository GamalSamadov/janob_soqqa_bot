const config = require('./config/default');
const bot = require('./core/bot');
const { app, WEBHOOK_PATH, webhookSecret } = require('./app');
const { connectDatabase, disconnectDatabase } = require('./database/connection');
const { registerBotRoutes, COMMANDS } = require('./routes/bot.routes');
const { startScheduler } = require('./core/scheduler');
const { startWebAppWatcher } = require('./core/webapp');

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

  if (config.botToken) {
    registerBotRoutes();
    await bot.api.setMyCommands(COMMANDS);
  }

  app.listen(config.port, () => console.log(`🚀 API запущен: ${config.serverUrl || `http://localhost:${config.port}`}`));
  if (!config.adminPassword) console.log('🔒 Админка закрыта: не указан ADMIN_PASSWORD');

  if (!config.botToken) {
    console.log(`🔑 Бот пока молчит: вставь его токен на странице ${config.serverUrl}/token`);
  } else if (await launchBot()) {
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
