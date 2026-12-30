const bot = require('../core/bot');
const botController = require('../controllers/botController');

const COMMANDS = [
  { command: 'checkin', description: 'Записать день' },
  { command: 'today', description: 'Что записано сегодня' },
  { command: 'week', description: 'Последние 7 дней' },
  { command: 'help', description: 'Как пользоваться' },
];

function registerBotRoutes() {
  bot.use(botController.loadUser);

  bot.command('start', botController.start);
  bot.command('checkin', botController.startCheckin);
  bot.command('today', botController.today);
  bot.command('week', botController.week);
  bot.command('help', botController.help);

  bot.on('callback_query:data', botController.onCallback);
  bot.on('message:text', botController.onText);
}

module.exports = { registerBotRoutes, COMMANDS };
