const config = require('./config/default');
const bot = require('./core/bot');
const { app, WEBHOOK_PATH, webhookSecret } = require('./app');
const { connectDatabase, disconnectDatabase } = require('./database/connection');
const { registerBotRoutes } = require('./routes/bot.routes');
const { tidy } = require('./core/pictures');
const { startRates } = require('./core/rates');
const { startScheduler } = require('./core/scheduler');
const { startSchool } = require('./core/school');
const { settled } = require('./core/talk');
const { applyCommands, startWebAppWatcher } = require('./core/webapp');

// На сервере Telegram сам присылает сообщения (webhook), на компьютере бот забирает их сам (polling)
async function launchBot() {
  await applyCommands();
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
  startRates();
  tidy();
  registerBotRoutes();
  startSchool();
  app.listen(config.port, () => console.log(`🚀 API запущен: ${config.serverUrl || `http://localhost:${config.port}`}`));
  console.log(`🔐 Бот открыт ${config.allowedIds.length ? `только ID из ALLOWED_TELEGRAM_IDS: ${config.allowedIds.length}` : 'только владельцу из базы: не указан ALLOWED_TELEGRAM_IDS'}`);
  console.log(`🖼  Картинки карт: ${config.s3 ? 'в хранилище S3' : 'в базе, для хранилища S3 нужны S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY и S3_SECRET_KEY'}`);
  if (!config.adminPassword) console.log('🔒 Админка закрыта: не указан ADMIN_PASSWORD');

  try {
    if (config.botToken && (await launchBot())) {
      startWebAppWatcher();
      startScheduler();
    }
  } catch (error) {
    // Токен не подошёл: это не повод останавливать приложение
    if (config.botToken) throw error;
  }
  if (!config.botToken) {
    console.log(`🔑 Бот пока молчит: ${config.tokenFile ? `вставь его токен на странице ${config.serverUrl}/token` : 'проверь BOT_TOKEN'}`);
  }
}

async function shutdown() {
  await bot.stop().catch(() => {});
  // голосовое, которое уже разбираем, дослушиваем: через 10 секунд Docker остановит нас сам
  await Promise.race([settled(), new Promise((resolve) => setTimeout(resolve, 8000))]);
  await disconnectDatabase().catch(() => {});
  process.exit(0);
}

['SIGINT', 'SIGTERM', 'SIGUSR2'].forEach((signal) => process.once(signal, shutdown));

main().catch((error) => {
  console.error('❌ Не удалось запустить сервер:', error.message);
  process.exit(1);
});
