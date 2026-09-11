const bot = require('../core/bot');
const botController = require('../controllers/botController');

const COMMANDS = [
  { command: 'start', description: '🏠 Главное меню' },
  { command: 'checkin', description: '📝 Подвести итог дня' },
  { command: 'today', description: '📊 Что записано сегодня' },
  { command: 'advice', description: '💡 Советы по моим цифрам' },
  { command: 'week', description: '📅 Итоги 7 дней' },
  { command: 'help', description: '❓ Как пользоваться' },
];

function registerBotRoutes() {
  const { MENU } = botController;

  bot.use(botController.loadUser);

  bot.command('start', botController.start);
  bot.command('help', botController.help);
  bot.command('checkin', botController.startCheckin);
  bot.command('today', botController.today);
  bot.command('advice', botController.advice);
  bot.command('week', botController.week);

  bot.hears(MENU.checkin, botController.startCheckin);
  bot.hears(MENU.today, botController.today);
  bot.hears(MENU.advice, botController.advice);
  bot.hears(MENU.week, botController.week);
  bot.hears(MENU.help, botController.help);

  bot.on('callback_query:data', botController.onCallback);
  bot.on('message:text', botController.onText);
}

module.exports = { registerBotRoutes, COMMANDS };
