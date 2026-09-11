const config = require('./config/default');
const express = require('express');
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

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/client', clientRoutes);
app.use('/api/admin', adminRoutes);

app.use((req, res) => res.status(404).json({ error: 'Не найдено' }));
app.use((error, req, res, next) => {
  console.error('❌ API:', error.message);
  res.status(500).json({ error: 'Ошибка сервера, попробуйте ещё раз' });
});

async function main() {
  await connectDatabase();

  registerBotRoutes();
  await bot.api.setMyCommands(COMMANDS);

  app.listen(config.port, () => console.log(`🚀 API запущен: http://localhost:${config.port}`));

  startWebAppWatcher();
  startScheduler();

  bot.start({
    onStart: (info) => console.log(`🤖 Бот @${info.username} запущен`),
  });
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
