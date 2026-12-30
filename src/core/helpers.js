const config = require('../config/default');

// ── Деньги ─────────────────────────────────────────────────────
function formatNumber(value) {
  const rounded = Math.round(Number(value) || 0);
  const sign = rounded < 0 ? '−' : '';
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatMoney(value) {
  return `${formatNumber(value)} ${config.currency}`;
}

function plural(n, forms) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

function escapeHtml(text = '') {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Даты (все дни хранятся строкой YYYY-MM-DD в часовом поясе пользователя) ──
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function todayStr(timezone = config.timezone, date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function nowHM(timezone = config.timezone, date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

function parseDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toDay(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(day, n) {
  const date = parseDay(day);
  date.setUTCDate(date.getUTCDate() + n);
  return toDay(date);
}

function daysBetween(from, to) {
  return Math.round((parseDay(to) - parseDay(from)) / 86400000);
}

function monthStart(day) {
  return `${day.slice(0, 7)}-01`;
}

function monthEnd(day) {
  return `${day.slice(0, 7)}-${String(daysInMonth(day)).padStart(2, '0')}`;
}

function prevMonthStart(day) {
  const date = parseDay(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() - 1);
  return toDay(date);
}

function daysInMonth(day) {
  const date = parseDay(day);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

function weekday(day) {
  return parseDay(day).getUTCDay();
}

// ── Сроки регулярных платежей ──
const PERIOD_MONTHS = { month: 1, quarter: 3, year: 12 };
const PERIODS = ['week', ...Object.keys(PERIOD_MONTHS)];

// dueDay — число, на которое назначен платёж: после короткого месяца срок возвращается на него
function nextDue(day, period, dueDay) {
  if (period === 'week') return addDays(day, 7);
  const date = parseDay(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + PERIOD_MONTHS[period]);
  const start = toDay(date);
  return `${start.slice(0, 7)}-${String(Math.min(dueDay, daysInMonth(start))).padStart(2, '0')}`;
}

function dueLabel(day, today) {
  const left = daysBetween(today, day);
  if (left === 0) return 'сегодня';
  if (left === 1) return 'завтра';
  if (left < 0) return `просрочен на ${-left} ${plural(left, ['день', 'дня', 'дней'])}`;
  return formatDay(day);
}

function formatDay(day) {
  const date = parseDay(day);
  return `${date.getUTCDate()} ${MONTHS_GEN[date.getUTCMonth()]}`;
}

function monthName(day) {
  return MONTHS_NOM[parseDay(day).getUTCMonth()];
}

function isValidTimezone(timezone) {
  try {
    return Boolean(timezone && new Intl.DateTimeFormat('en', { timeZone: timezone }));
  } catch {
    return false;
  }
}

function isValidDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && toDay(parseDay(day)) === day;
}

// ── Разбор сумм: «250000», «250 000», «250к», «2,5 млн», «+3 млн зарплата» ──
const AMOUNT_RE = /([+-])?\s*(\d{1,3}(?:[  ]\d{3})+|\d+)(?:[.,](\d+))?\s*(млрд|миллиард[а-я]*|млн|миллион[а-я]*|mln|m|м|тыс[а-я]*|k|к)?(?![a-zа-яё0-9])/gi;

function multiplierFor(suffix = '') {
  const s = suffix.toLowerCase();
  if (!s) return 1;
  if (s.startsWith('млрд') || s.startsWith('миллиард')) return 1e9;
  if (s.startsWith('млн') || s.startsWith('миллион') || s === 'mln' || s === 'm' || s === 'м') return 1e6;
  return 1e3;
}

function normalizeText(text) {
  return String(text).replace(/(\d)[,.](?=\d{3}(?!\d))/g, '$1');
}

function extractAmount(chunk) {
  const text = normalizeText(chunk);
  let best = null;
  for (const match of text.matchAll(AMOUNT_RE)) {
    const intPart = match[2].replace(/[  ]/g, '');
    const value = Number(`${intPart}${match[3] ? `.${match[3]}` : ''}`) * multiplierFor(match[4]);
    if (!Number.isFinite(value) || value <= 0) continue;
    // «зарплата - 3 млн»: тире посреди строки — это не минус
    const sign = match[1] === '-' && match.index > 0 ? '' : match[1] || '';
    if (!best || value > best.value) best = { value: Math.round(value), sign, raw: match[0] };
  }
  if (!best) return null;
  const note = text.replace(best.raw, ' ').replace(/[\s,.;:—-]+/g, ' ').trim();
  return { amount: best.value, sign: best.sign, note };
}

function parseAmount(text) {
  const result = extractAmount(text);
  return result ? result.amount : null;
}

function splitEntries(text) {
  return normalizeText(text)
    .split(/\n|;|,(?!\d)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseEntries(text) {
  return splitEntries(text).map(extractAmount).filter(Boolean);
}

// ── Автоопределение категории по ключевым словам ──
const STOP_WORDS = new Set(['для', 'на', 'за', 'из', 'от', 'до', 'по', 'со', 'во', 'про', 'под', 'или']);

function wordsOf(text = '') {
  return String(text)
    .toLowerCase()
    .split(/[^a-zа-яё0-9ʻ']+/i)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

// Одно слово в разных падежах: аренда — аренду, дом — дома
function sameWord(a, b) {
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  return same >= 3 && same >= Math.max(a.length, b.length) - 2;
}

function keywordsOf(category) {
  return String(category.keywords || '')
    .toLowerCase()
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

function fallbackCategory(categories, type) {
  const ofType = categories.filter((c) => c.type === type);
  return ofType.find((c) => keywordsOf(c).includes('другое')) || ofType[ofType.length - 1] || null;
}

// Побеждает категория, где совпало больше слов, при равенстве — та, чьё слово стоит раньше:
// «обед дома» — это еда, а «школа дочери» — школа
function detectCategory(note, categories) {
  const words = wordsOf(note);
  let best = null;
  for (const category of categories) {
    const keys = keywordsOf(category).filter((k) => k.length > 1);
    const name = wordsOf(category.name);
    const hits = words.flatMap((w, i) => (keys.some((k) => w.startsWith(k)) || name.some((n) => sameWord(w, n)) ? [i] : []));
    if (!hits.length) continue;
    if (!best || hits.length > best.hits.length || (hits.length === best.hits.length && hits[0] < best.hits[0])) best = { category, hits };
  }
  return best?.category || null;
}

module.exports = {
  formatNumber,
  formatMoney,
  plural,
  escapeHtml,
  todayStr,
  nowHM,
  addDays,
  daysBetween,
  monthStart,
  monthEnd,
  prevMonthStart,
  daysInMonth,
  weekday,
  PERIODS,
  nextDue,
  dueLabel,
  formatDay,
  monthName,
  isValidTimezone,
  isValidDay,
  parseAmount,
  parseEntries,
  wordsOf,
  sameWord,
  keywordsOf,
  detectCategory,
  fallbackCategory,
};
