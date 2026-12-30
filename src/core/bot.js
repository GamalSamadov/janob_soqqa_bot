const { Bot } = require('grammy');
const config = require('../config/default');

// Без токена бот не запускается и ничего не отправляет, но остальному коду нужен сам объект
const bot = new Bot(config.botToken || 'нет токена');

// Владелец выпустил новый токен, старый больше не действует: бот молчит, пока на странице /token не вставят новый.
// Mini App от токена не зависит и работает дальше
bot.api.config.use(async (call, method, payload, signal) => {
  const reply = await call(method, payload, signal);
  if (config.botToken && [401, 404].includes(reply.error_code)) {
    config.botToken = '';
    console.error('🔑 Telegram больше не принимает токен бота');
  }
  return reply;
});

bot.catch(({ error, ctx }) => {
  console.error(`❌ Ошибка бота (update ${ctx?.update?.update_id}):`, error?.message || error);
});

module.exports = bot;
