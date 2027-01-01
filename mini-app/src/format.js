import { BASE, digitsOf, SIGNS } from './currency';
import { t } from './i18n';

export { BASE, digitsOf };

const NBSP = '\u00a0';
const MAX_AMOUNT = 1e12;

// ── Деньги ──
// Валюта общих сумм: её выбирают нажатием на саму сумму. Меняется вместе с данными, как t в i18n
export let shown = BASE;

export function setShown(currency) {
  shown = currency;
}

export function signOf(currency) {
  return currency === BASE ? t.sum : SIGNS[currency] || currency;
}

function group(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function num(value, currency = BASE) {
  const digits = digitsOf(currency);
  const rounded = Number((Number(value) || 0).toFixed(digits));
  const [whole, cents] = Math.abs(rounded).toFixed(digits).split('.');
  return (rounded < 0 ? '−' : '') + group(whole) + (Number(cents) ? `,${cents}` : '');
}

export function money(value, currency) {
  return num(value, currency) + NBSP + signOf(currency);
}

// Сумма в готовом тексте с сервера: не разрывается на две строки
export const glued = (text) => text.replace(/(\d) (?=\d|\p{Sc})/gu, `$1${NBSP}`);

// В списках сумы не подписываем, пока и общие суммы в них
export function short(value, currency = BASE) {
  return currency === BASE && shown === BASE ? num(value) : money(value, currency);
}

// rates — сколько сумов стоит единица каждой валюты
export function convert(value, from = BASE, to = BASE, rates) {
  return from === to ? value : Number(((value * rates[from]) / rates[to]).toFixed(digitsOf(to)));
}

// То, что набирают в поле суммы: цифры с пробелами между разрядами и одна запятая, если в валюте есть копейки
export function typing(text, currency) {
  const digits = digitsOf(currency);
  const clean = digits ? text.replace(/\./g, ',') : text.replace(/(\d)[,.](?=\d{3}(?!\d))/g, '$1').replace('.', ',');
  const [whole, ...cents] = clean.replace(/[^\d,]/g, '').split(',');
  const grouped = group(whole.replace(/^0+(?=\d)/, ''));
  return digits && cents.length ? `${grouped || 0},${cents.join('').slice(0, digits)}` : grouped;
}

// Набранное число меньше этого стоит всего тысячу сумов. Столько не тратят: значит, его набирали уже в другой валюте
export const isTiny = (value, currency, rates) => value * rates[currency] < 1000;

export function parseAmount(text) {
  return Math.min(Number(text.replace(/[^\d,]/g, '').replace(',', '.')) || 0, MAX_AMOUNT);
}

export const capital = (text) => text[0].toUpperCase() + text.slice(1);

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
  const name = t.months[date.getUTCMonth()];
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${date.getUTCFullYear()}`;
}

// Несколько месяцев подряд: «Сен — дек», «Окт 2026 — янв 2027»
export function periodTitle({ month, until }, today) {
  if (month === until) return monthTitle(month, today);
  const name = (value) => {
    const full = t.months[parse(value).getUTCMonth()];
    return full.length > 4 ? full.slice(0, 3) : full;
  };
  const [from, to, now] = [month, until, today].map((value) => value.slice(0, 4));
  const year = (value, isShown) => (isShown ? ` ${value}` : '');
  return `${name(month)}${year(from, from !== to)} — ${name(until).toLowerCase()}${year(to, from !== to || to !== now)}`;
}

// Год пишем, только если без него день примут за ближайший
export function dayLabel(day, today) {
  const date = parse(day);
  const isFar = Math.abs(daysBetween(day, today)) > 300;
  return t.day(date.getUTCDate(), date.getUTCMonth(), isFar && date.getUTCFullYear());
}

export function dayTitle(day, today) {
  const ago = daysBetween(day, today);
  if (ago === 0) return t.today;
  return ago === 1 ? t.yesterday : dayLabel(day, today);
}

export function dueLabel(day, today) {
  const left = daysBetween(today, day);
  if (left === 0) return t.dueToday;
  if (left === 1) return t.dueTomorrow;
  return left < 0 ? t.late(-left) : dayLabel(day, today);
}
