const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const NBSP = '\u00a0';
const MAX_AMOUNT = 1e12;

// ── Деньги ──
export function num(value) {
  const rounded = Math.round(Number(value) || 0);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return rounded < 0 ? `−${digits}` : digits;
}

export function parseAmount(text) {
  return Math.min(Number(String(text).replace(/\D/g, '')), MAX_AMOUNT);
}

export function percent(share) {
  const value = Math.round(share * 100);
  return value === 0 && share > 0 ? '<1%' : `${value}%`;
}

// ── Даты: дни и месяцы хранятся строками YYYY-MM-DD и YYYY-MM ──
function parse(day) {
  const [year, month, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date));
}

function daysBetween(from, to) {
  return Math.round((parse(to) - parse(from)) / 86400000);
}

export function addDays(day, count) {
  const date = parse(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function monthOf(day) {
  return day.slice(0, 7);
}

export function shiftMonth(month, count) {
  const date = parse(month);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

export function monthTitle(month, today) {
  const date = parse(month);
  const name = MONTHS[date.getUTCMonth()];
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${date.getUTCFullYear()}`;
}

export function dayLabel(day) {
  const date = parse(day);
  return `${date.getUTCDate()} ${MONTHS_OF[date.getUTCMonth()]}`;
}

export function dayTitle(day, today) {
  const ago = daysBetween(day, today);
  if (ago === 0) return 'Сегодня';
  return ago === 1 ? 'Вчера' : dayLabel(day);
}

function plural(count, [one, few, many]) {
  const tens = count % 100;
  const last = count % 10;
  if (tens > 10 && tens < 20) return many;
  if (last === 1) return one;
  return last > 1 && last < 5 ? few : many;
}

export function dueLabel(day, today) {
  const left = daysBetween(today, day);
  if (left === 0) return 'сегодня';
  if (left === 1) return 'завтра';
  return left < 0 ? `просрочен на ${-left} ${plural(-left, ['день', 'дня', 'дней'])}` : dayLabel(day);
}
