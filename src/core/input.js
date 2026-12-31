const { roundTo } = require('./currency');
const h = require('./helpers');

const MAX_AMOUNT = 1e12;

// Ошибка в данных пользователя. message — ключ из errors в src/i18n, человек увидит её на своём языке
class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function readAmount(value, currency) {
  const amount = roundTo(value, currency);
  if (!(amount > 0 && amount <= MAX_AMOUNT)) throw new InputError('amount');
  return amount;
}

function readText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// День записи или перевода: по умолчанию сегодня, будущее не записываем
function readDay(user, value) {
  const today = h.todayStr(user.timezone);
  const day = value || today;
  if (!h.isValidDay(day) || day < '2000-01-01') throw new InputError('date');
  if (day > today) throw new InputError('future');
  return day;
}

module.exports = { MAX_AMOUNT, InputError, readAmount, readText, readDay };
