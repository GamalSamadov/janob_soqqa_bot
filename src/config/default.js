require('dotenv').config({ quiet: true });

for (const key of ['DATABASE_URL', 'BOT_TOKEN']) {
  if (!process.env[key]) {
    console.error(`❌ В файле .env не указан ${key}`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 4000,
  botToken: process.env.BOT_TOKEN,
  webAppUrl: (process.env.WEBAPP_URL || '').trim().replace(/\/+$/, ''),
  adminPassword: process.env.ADMIN_PASSWORD || 'admin',
  timezone: process.env.TIMEZONE || 'Asia/Tashkent',
  currency: process.env.CURRENCY || 'сум',
  defaultReminderTime: process.env.DEFAULT_REMINDER_TIME || '21:00',
  appName: 'Janob Soqqa',
  miniAppPort: 5173,
  ngrokApiUrl: 'http://127.0.0.1:4040/api/tunnels',
  reportTime: '10:00',
};
