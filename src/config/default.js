require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const fs = require('fs');

// Сюда ложится то, что владелец вставил сам: токен на странице /token, ключ OpenAI и ключ своей онлайн-школы
const tokenFile = '/data/bot-token';
const openaiKeyFile = '/data/openai-key';
const schoolKeyFile = '/data/school-key';
const saved = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '');
const botToken = process.env.BOT_TOKEN || saved(tokenFile);
// Номер бота, первая часть токена. С ним сервер запускается и без токена: Mini App работает, а бот пока молчит
const botId = process.env.BOT_ID || botToken.split(':')[0];

// Ключи хранилища S3 нужны все сразу
const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, S3_REGION = 'auto' } = process.env;
const s3 = { endpoint: (S3_ENDPOINT || '').replace(/\/+$/, ''), bucket: S3_BUCKET, accessKey: S3_ACCESS_KEY, secretKey: S3_SECRET_KEY, region: S3_REGION };

for (const [key, value] of [['DATABASE_URL', process.env.DATABASE_URL], ['BOT_TOKEN', botId]]) {
  if (!value) {
    console.error(`❌ Не указан ${key} — добавь его в .env (на сервере: Dokploy → Environment)`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 4000,
  // Становится пустым, если Telegram перестал принимать токен (см. core/bot.js)
  botToken,
  botId,
  // Токен из BOT_TOKEN важнее сохранённого, на странице его не поменять
  tokenFile: process.env.BOT_TOKEN ? null : tokenFile,
  // Открытый ключ Telegram, один для всех: https://core.telegram.org/bots/webapps#validating-data-for-third-party-use
  telegramKey: crypto.createPublicKey({
    format: 'jwk',
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from('e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d', 'hex').toString('base64url') },
  }),
  // Адрес в интернете, например https://soqqa.janob.io. Задан только на сервере: по нему открывается
  // Mini App, и на него Telegram присылает сообщения (webhook)
  serverUrl: (process.env.SERVER_URL || '').trim().replace(/\/+$/, ''),
  // Бот личный: он открыт только этим ID в Telegram, их перечисляют через запятую.
  // Пока список пуст, пускаем владельца из базы (User.isOwner)
  allowedIds: (process.env.ALLOWED_TELEGRAM_IDS || '').match(/\d+/g) || [],
  // Без пароля админка закрыта
  adminPassword: process.env.ADMIN_PASSWORD || '',
  // Пока ключа нет, голосовые не разбираем, а сообщения понимаем по простым правилам
  openaiKey: process.env.OPENAI_API_KEY || saved(openaiKeyFile),
  openaiKeyFile: process.env.OPENAI_API_KEY ? null : openaiKeyFile,
  // Онлайн-школа владельца: оттуда приходит его доход (src/core/school.js). Что она отвечает: https://app.janob.io/api/v1/docs
  schoolUrl: 'https://app.janob.io/api/v1',
  schoolKeyFile,
  // Берём из файла каждый раз: пока новая версия сменяет прежнюю, серверов два, и ключ мог поменять другой
  get schoolKey() { return saved(this.schoolKeyFile); },
  // Здесь лежат картинки карт. Без ключей они остаются в базе
  s3: Object.values(s3).every(Boolean) ? s3 : null,
  timezone: process.env.TIMEZONE || 'Asia/Tashkent',
  defaultReminderTime: process.env.DEFAULT_REMINDER_TIME || '20:00',
  miniAppPort: 5173,
  ngrokApiUrl: 'http://127.0.0.1:4040/api/tunnels',
  // Утром бот напоминает о платежах и присылает отчёты; поздно вечером первым не пишет
  morningTime: '10:00',
  ideaTime: '13:00',
  quietTime: '22:00',
};
