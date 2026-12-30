require('dotenv').config({ quiet: true });

for (const key of ['DATABASE_URL', 'BOT_TOKEN', 'ADMIN_PASSWORD']) {
  if (!process.env[key]) {
    console.error(`❌ Не указан ${key} — добавь его в .env (на Render — в Environment)`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 4000,
  botToken: process.env.BOT_TOKEN,
  webAppUrl: (process.env.WEBAPP_URL || '').trim().replace(/\/+$/, ''),
  // Адрес сервера в интернете: Render подставляет его сам, и тогда бот работает через webhook
  serverUrl: (process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, ''),
  adminPassword: process.env.ADMIN_PASSWORD,
  timezone: process.env.TIMEZONE || 'Asia/Tashkent',
  currency: process.env.CURRENCY || 'сум',
  defaultReminderTime: process.env.DEFAULT_REMINDER_TIME || '20:00',
  appName: 'Janob Soqqa',
  miniAppPort: 5173,
  ngrokApiUrl: 'http://127.0.0.1:4040/api/tunnels',
  // Утром бот напоминает о платежах и присылает отчёты; поздно вечером первым не пишет
  morningTime: '10:00',
  quietTime: '22:00',
};
