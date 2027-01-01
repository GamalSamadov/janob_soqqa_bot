// Тексты бота и ошибок на языке пользователя. Набор текстов у языков одинаковый, это проверяет test/i18n.test.js.
// У приложения свои тексты: mini-app/src/i18n
const { BASE, CURRENCIES } = require('../core/currency');
const h = require('../core/helpers');

const LANGUAGES = { ru: require('./ru'), uz: require('./uz') };

for (const texts of Object.values(LANGUAGES)) {
  texts.money = (value, currency = BASE) => `${h.formatNumber(value, currency)} ${CURRENCIES[currency].sign || texts.sum}`;
}

function textsFor(language) {
  return LANGUAGES[language] || LANGUAGES.ru;
}

// Новому пользователю отвечаем на языке его Telegram, дальше он выбирает сам
function languageOf(code) {
  return String(code).startsWith('uz') ? 'uz' : 'ru';
}

module.exports = { LANGUAGES, textsFor, languageOf };
