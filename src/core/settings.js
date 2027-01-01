// Настройки: язык, валюта итогов, вечерний разговор и сам помощник. Меняются в приложении и по просьбе в разговоре
const User = require('../models/User');
const { LANGUAGES } = require('../i18n');
const { isCurrency } = require('./currency');
const { isCountry } = require('./places');
const { applyLanguage } = require('./webapp');
const { InputError, readText } = require('./input');
const { VOICES } = require('./persona');
const h = require('./helpers');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Меняет только то, что прислали. Возвращает пользователя с новыми настройками
async function saveSettings(user, { language, currency, reminderTime, remindersOn, assistantName, assistantVoice, freezePercent, country }) {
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
  // пустая страна — снова по телефону
  if (country !== undefined) Object.assign(data, isCountry(country) ? { country, countryZone: user.timezone } : { country: null, countryZone: null });
  // пустое имя возвращает прежнее
  if (assistantName !== undefined) data.assistantName = readText(assistantName, 30) || null;
  if (Object.hasOwn(VOICES, String(assistantVoice))) data.assistantVoice = assistantVoice;
  if (freezePercent !== undefined) data.freezePercent = Math.min(100, Math.max(0, Math.round(Number(freezePercent)) || 0));

  const updated = await User.update(user.id, data);
  // команды и кнопка в чате тоже меняют язык
  if (data.language) applyLanguage(updated);
  return updated;
}

module.exports = { saveSettings };
