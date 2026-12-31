// Настройки: язык, валюта итогов и вечерний вопрос. Меняются в приложении и по просьбе в чате
const User = require('../models/User');
const { LANGUAGES } = require('../i18n');
const { isCurrency } = require('./currency');
const { applyLanguage } = require('./webapp');
const { InputError } = require('./input');
const h = require('./helpers');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Меняет только то, что прислали. Возвращает пользователя с новыми настройками
async function saveSettings(user, { language, currency, reminderTime, remindersOn }) {
  const data = {};
  if (reminderTime !== undefined) {
    if (!TIME_RE.test(reminderTime)) throw new InputError('time');
    data.reminderTime = reminderTime;
    // новое время сегодня уже прошло — первый вопрос придёт завтра, а не сразу
    data.lastReminderDate = reminderTime <= h.nowHM(user.timezone) ? h.todayStr(user.timezone) : null;
  }
  if (remindersOn !== undefined) data.remindersOn = Boolean(remindersOn);
  if (Object.hasOwn(LANGUAGES, String(language))) data.language = language;
  if (isCurrency(currency)) data.currency = currency;

  const updated = await User.update(user.id, data);
  // команды и кнопка в чате тоже меняют язык
  if (data.language) applyLanguage(updated);
  return updated;
}

module.exports = { saveSettings };
