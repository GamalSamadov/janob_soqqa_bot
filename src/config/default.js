require('dotenv').config({ quiet: true });

for (const key of ['DATABASE_URL', 'BOT_TOKEN', 'ADMIN_PASSWORD']) {
  if (!process.env[key]) {
    console.error(`❌ Не указан ${key} — добавь его в .env (на сервере: Dokploy → Environment)`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 4000,
  botToken: process.env.BOT_TOKEN,
  // Адрес в интернете, например https://soqqa.janob.io. Задан только на сервере: по нему открывается
  // Mini App, и на него Telegram присылает сообщения (webhook)
  serverUrl: (process.env.SERVER_URL || '').trim().replace(/\/+$/, ''),
  adminPassword: process.env.ADMIN_PASSWORD,
  timezone: process.env.TIMEZONE || 'Asia/Tashkent',
  currency: process.env.CURRENCY || 'сум',
  defaultReminderTime: process.env.DEFAULT_REMINDER_TIME || '20:00',
  miniAppPort: 5173,
  ngrokApiUrl: 'http://127.0.0.1:4040/api/tunnels',
  // Утром бот напоминает о платежах и присылает отчёты; поздно вечером первым не пишет
  morningTime: '10:00',
  quietTime: '22:00',
};
