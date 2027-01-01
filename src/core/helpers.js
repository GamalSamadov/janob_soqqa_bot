const config = require('../config/default');
const { BASE, CURRENCIES, SIGNS, currencyOf, roundTo } = require('./currency');

// ── Деньги ─────────────────────────────────────────────────────
function formatNumber(value, currency = BASE) {
  const { digits } = CURRENCIES[currency];
  const rounded = roundTo(value || 0, currency);
  const [whole, cents] = Math.abs(rounded).toFixed(digits).split('.');
  const text = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (Number(cents) ? `,${cents}` : '');
  return rounded < 0 ? `−${text}` : text;
}

function escapeHtml(text = '') {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Даты (все дни хранятся строкой YYYY-MM-DD в часовом поясе пользователя) ──
const dayIn = (timezone = config.timezone) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format;

function todayStr(timezone, date = new Date()) {
  return dayIn(timezone)(date);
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

// Почти год назад или вперёд: день и месяц без года можно спутать с ближайшими
function isFar(day, today) {
  return Math.abs(daysBetween(day, today)) > 300;
}

function partsOf(day) {
  const date = parseDay(day);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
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

// ── Сроки платежей ──
const PERIOD_MONTHS = { month: 1, quarter: 3, year: 12 };
const PERIODS = ['once', 'week', ...Object.keys(PERIOD_MONTHS)];

// Число dueDay через столько месяцев. В коротком месяце его может и не быть, но потом срок возвращается на него
function monthsLater(day, months, dueDay) {
  const date = parseDay(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + months);
  const start = toDay(date);
  return `${start.slice(0, 7)}-${String(Math.min(dueDay, daysInMonth(start))).padStart(2, '0')}`;
}

// Следующий срок платежа. until — последний: рассрочка и курс когда-нибудь кончаются. null — больше платить не нужно
function nextDue(day, { period, dueDay, until }) {
  if (period === 'once') return null;
  const next = period === 'week' ? addDays(day, 7) : monthsLater(day, PERIOD_MONTHS[period], dueDay);
  return until && next > until ? null : next;
}

// Последний срок, если заплатить осталось столько раз
const MAX_TIMES = 600;

function lastDue(day, { period, dueDay }, times) {
  let last = day;
  for (let left = Math.min(times, MAX_TIMES); left > 1; left -= 1) last = nextDue(last, { period, dueDay });
  return last;
}

// Сколько раз осталось заплатить. null — без конца
function timesLeft({ nextDue: due, ...payment }) {
  if (!payment.until) return null;
  let times = 0;
  for (let day = due; day; day = nextDue(day, payment)) times += 1;
  return times;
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

// ── Разбор сумм: «250000», «250 000», «250к», «2,5 млн», «300$», «+3 млн зарплата» ──
const SIGN = `[${Object.values(SIGNS).filter((sign) => sign.length === 1).join('')}]`;
const AMOUNT_RE = new RegExp(`([+-])?\\s*(${SIGN})?\\s*(\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+)(?:[.,](\\d+))?\\s*(млрд|миллиард[а-я]*|mlrd|milliard|млн|миллион[а-я]*|mln|million|m|м|тыс[а-я]*|ming|k|к)?(?![a-zа-яё0-9])(?:\\s*(${SIGN}|[a-zа-яёł']+))?`, 'gi');

function multiplierFor(suffix = '') {
  const s = suffix.toLowerCase();
  if (!s) return 1;
  if (/^(млрд|миллиард|mlrd|milliard)/.test(s)) return 1e9;
  if (/^(млн|миллион|mln|million|m$|м$)/.test(s)) return 1e6;
  return 1e3;
}

// Апострофы в узбекских словах пишут по-разному: o‘zim, oʻzim, o`zim
function sameQuotes(text) {
  return String(text).replace(/[‘’ʻʼ`´]/g, "'");
}

function normalizeText(text) {
  return sameQuotes(text).replace(/(\d)[,.](?=\d{3}(?!\d))/g, '$1');
}

function extractAmount(chunk) {
  const text = normalizeText(chunk);
  let best = null;
  for (const match of text.matchAll(AMOUNT_RE)) {
    const [all, plusMinus, before, whole, cents, suffix, after = ''] = match;
    const value = Number(`${whole.replace(/\D/g, '')}.${cents || 0}`) * multiplierFor(suffix);
    if (!(value > 0)) continue;
    const named = currencyOf(after.toLowerCase());
    // «зарплата - 3 млн»: тире посреди строки — это не минус
    const sign = plusMinus === '-' && match.index > 0 ? '' : plusMinus || '';
    if (!best || value > best.amount) {
      // слово после суммы убираем, только если это валюта
      best = { amount: value, currency: named || (before && currencyOf(before)), sign, raw: named ? all : all.slice(0, all.length - after.length) };
    }
  }
  if (!best) return null;
  const { raw, ...entry } = best;
  return { ...entry, note: text.replace(raw, ' ').replace(/[\s,.;:—-]+/g, ' ').trim() };
}

// Цифры в ссылке — не деньги
function splitEntries(text) {
  return normalizeText(text.replace(/https?:\/\/\S+/gi, ' '))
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
  return sameQuotes(text)
    .toLowerCase()
    .split(/[^a-zа-яё0-9']+/i)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

// Одно слово в разных падежах: аренда — аренду, дом — дома
function sameWord(a, b) {
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  return same >= 3 && same >= Math.max(a.length, b.length) - 2;
}

function keywordsOf(category) {
  return sameQuotes(category.keywords || '')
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
  escapeHtml,
  dayIn,
  todayStr,
  nowHM,
  addDays,
  daysBetween,
  isFar,
  partsOf,
  monthStart,
  monthEnd,
  prevMonthStart,
  daysInMonth,
  weekday,
  PERIODS,
  nextDue,
  lastDue,
  timesLeft,
  isValidTimezone,
  isValidDay,
  sameQuotes,
  parseEntries,
  wordsOf,
  sameWord,
  keywordsOf,
  detectCategory,
  fallbackCategory,
};
