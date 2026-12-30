const { Bot } = require('grammy');
const config = require('../config/default');

// Без токена бот не запускается и ничего не отправляет, но остальному коду нужен сам объект
const bot = new Bot(config.botToken || 'нет токена');

bot.catch(({ error, ctx }) => {
  console.error(`❌ Ошибка бота (update ${ctx?.update?.update_id}):`, error?.message || error);
});

module.exports = bot;
