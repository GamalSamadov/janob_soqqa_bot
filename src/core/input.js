const MAX_AMOUNT = 1e12;

// Ошибка в данных пользователя: её текст показываем ему как есть
class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function readAmount(value, message = 'Укажи сумму') {
  const amount = Math.round(Number(value));
  if (!(amount > 0 && amount <= MAX_AMOUNT)) throw new InputError(message);
  return amount;
}

function readText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

module.exports = { MAX_AMOUNT, InputError, readAmount, readText };
