const { Bot } = require('grammy');
const config = require('../config/default');

const bot = new Bot(config.botToken);

bot.catch(({ error, ctx }) => {
  console.error(`❌ Ошибка бота (update ${ctx?.update?.update_id}):`, error?.message || error);
});

module.exports = bot;
