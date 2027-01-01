const bot = require('../core/bot');
const assistantController = require('../controllers/assistantController');
const botController = require('../controllers/botController');

// Список команд с описаниями — в src/i18n, поле commands
function registerBotRoutes() {
  bot.use(botController.loadUser);

  bot.command('start', botController.start);
  bot.command('checkin', botController.startCheckin);
  bot.command('accounts', botController.showAccounts);
  bot.command('debts', botController.showDebts);
  bot.command('today', botController.today);
  bot.command('week', botController.week);
  bot.command('language', botController.chooseLanguage);
  bot.command('help', botController.help);

  bot.on('callback_query:data', botController.onCallback);
  bot.on(['message:text', 'message:caption'], botController.onKey);
  bot.on('message:text', botController.onText);
  bot.on(['message:voice', 'message:audio', 'message:video_note'], assistantController.onVoice);
  bot.on('message:photo', assistantController.onPhoto);
}

module.exports = { registerBotRoutes };
