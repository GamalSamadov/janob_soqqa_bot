export const CURRENCY = 'сум';

export function num(value) {
  const rounded = Math.round(Number(value) || 0);
  return String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function money(value) {
  const sign = Number(value) < 0 ? '−' : '';
  return `${sign}${num(value)} ${CURRENCY}`;
}

export function compact(value) {
  const abs = Math.abs(Number(value) || 0);
  if (abs >= 1e9) return `${(abs / 1e9).toFixed(1).replace('.0', '').replace('.', ',')} млрд`;
  if (abs >= 1e6) return `${(abs / 1e6).toFixed(1).replace('.0', '').replace('.', ',')} млн`;
  if (abs >= 1e3) return `${Math.round(abs / 1e3)} тыс`;
  return String(Math.round(abs));
}

export function signedMoney(value, type) {
  if (type === 'INCOME') return `+${num(value)}`;
  if (type === 'EXPENSE') return `−${num(value)}`;
  return `→ ${num(value)}`;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

function parse(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function dayLabel(day) {
  const date = parse(day);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function weekdayLabel(day) {
  return WEEKDAYS[parse(day).getUTCDay()];
}

export function weekdayShort(day) {
  return WEEKDAYS_SHORT[parse(day).getUTCDay()];
}

export function relativeDay(day, today) {
  if (day === today) return 'Сегодня';
  const diff = Math.round((parse(today) - parse(day)) / 86400000);
  if (diff === 1) return 'Вчера';
  return `${weekdayLabel(day)}, ${dayLabel(day)}`;
}

export function plural(n, forms) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

export function parseInputAmount(text) {
  const digits = String(text).replace(/[^\d]/g, '');
  return digits ? Math.min(Number(digits), 1e12) : 0;
}

export function piggyAmount(draftIncome, percent) {
  if (draftIncome > 0) return Math.max(1000, Math.round((draftIncome * percent) / 100 / 1000) * 1000);
  return 10000;
}

export const TYPE_LABEL = { INCOME: 'Доход', EXPENSE: 'Расход', SAVING: 'Копилка' };
export const KIND_LABEL = { need: 'нужды', want: 'желания' };
