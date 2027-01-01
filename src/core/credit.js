// Счёт OpenAI: сколько стоил каждый запрос и сколько денег осталось. Остатка OpenAI по ключу не отдаёт, его видно только на её сайте,
// поэтому считаем сами: сколько там было, когда остаток назвали, минус всё, что потрачено с тех пор. Выходит примерно
const Credit = require('../models/Credit');
const h = require('./helpers');

// Цены OpenAI на 1 января 2027 года, в долларах. Слова — за миллион токенов, звук — за минуту
const WORDS = {
  'gpt-6-luna': { fresh: 0.1, cached: 0.01, stored: 0.125, written: 0.5 },
  'gpt-6.1-terra': { fresh: 1, cached: 0.05, stored: 1.25, written: 5 },
};
const FAST = 2; // ответить быстрее стоит вдвое дороже
const MINUTE = { heard: 0.0045, spoken: 0.0184, live: 0.05 };
const SEARCH = 0.01; // поиск в интернете. Страницу по готовому адресу OpenAI открывает бесплатно
// За линию OpenAI сразу берёт столько секунд, даже если её тут же закрыли
const LINE_SECONDS = 15;

const DAY_MS = 24 * 60 * 60 * 1000;
const LEAST = 1; // меньше доллара — пора пополнять
const LOW_DAYS = 3; // и если при таких тратах хватит меньше чем на три дня

// Разговор важнее счёта: не записалось — он продолжается
const safely = (work) => work.catch((error) => console.error('⚠️  Счёт OpenAI:', error.message));

function spend(usd) {
  const hour = new Date();
  hour.setUTCMinutes(0, 0, 0);
  return usd > 0 ? safely(Credit.spend(usd, hour)) : undefined;
}

// usage — сколько токенов ушло, как это сообщает OpenAI
function spendWords(model, usage, isFast) {
  if (!usage) return undefined;
  const { input_tokens: read, input_tokens_details: { cached_tokens: cached = 0, cache_write_tokens: stored = 0 } = {}, output_tokens: written } = usage;
  const price = WORDS[model];
  const usd = (read - cached - stored) * price.fresh + cached * price.cached + stored * price.stored + written * price.written;
  return spend((usd / 1e6) * (isFast ? FAST : 1));
}

const spendSearch = (times = 0) => spend(times * SEARCH);

// what — heard, spoken или live
const spendSound = (what, seconds = 0) => spend((seconds / 60) * MINUTE[what]);

// OpenAI ответила, что денег нет
const runOut = () => safely(Credit.save({ ...Credit.UNKNOWN, isEmpty: true }));

// Подключили другой ключ: что на его счёте, неизвестно
const reset = () => safely(Credit.save(Credit.UNKNOWN));

// Осталось, $. По нашему счёту всё потрачено, а OpenAI отвечает: денег там было больше, чем мы думали, и сколько их, неизвестно
function leftOf({ had, spent, isEmpty }) {
  if (isEmpty) return 0;
  return had === null || (spent > 0 && spent >= had) ? null : had - spent;
}

// Пополнили: added — на сколько, left — сколько там теперь. Не сказано ни то ни другое — остаток неизвестен. Возвращает остаток
async function topUp({ added = null, left = null }) {
  // о прежнем остатке ничего не знаем — скорее всего, пополнили пустой
  const had = left ?? (added === null ? null : (leftOf(await Credit.get()) || 0) + added);
  await Credit.save({ ...Credit.UNKNOWN, had });
  return had;
}

const cents = (usd) => Math.round(usd * 100) / 100;

// О том, что денег мало, помощник напоминает раз в день, а сколько их, спрашивает один раз
const TELL = { low: (today) => today, unknown: () => 'unknown' };

// status: fine, low — пора пополнить, empty — пусто, unknown — остаток неизвестен. minutes — на столько хватит живого разговора,
// today и month — сколько потрачено. warn — о чём помощнику пора сказать. Раз он отвечает, деньги есть: был пуст — его пополнили, но неизвестно, на сколько
async function creditOf({ timezone }) {
  const today = h.todayStr(timezone);
  const [row, hours] = await Promise.all([Credit.get(), Credit.listSpending(new Date(Date.now() - 32 * DAY_MS))]);
  const dayOf = h.dayIn(timezone);
  const days = hours.map(({ hour, usd }) => [dayOf(hour), usd]);
  const spentIn = (isIn) => days.filter(([day]) => isIn(day)).reduce((sum, [, usd]) => sum + usd, 0);
  const left = leftOf(row);
  const perDay = spentIn((day) => day > h.addDays(today, -7)) / 7;
  const status = (row.isEmpty && 'empty') || (left === null && 'unknown') || (left < Math.max(LEAST, perDay * LOW_DAYS) ? 'low' : 'fine');
  const about = status === 'empty' ? 'unknown' : status;
  return {
    status,
    left: left === null ? null : cents(left),
    minutes: left === null ? null : Math.floor(left / MINUTE.live),
    today: cents(spentIn((day) => day === today)),
    month: cents(spentIn((day) => day.startsWith(today.slice(0, 7)))),
    warn: TELL[about] && row.told !== TELL[about](today) ? about : null,
  };
}

// Сказал — теперь не скоро
const told = ({ timezone }, about) => safely(Credit.save({ told: TELL[about](h.todayStr(timezone)) }));

module.exports = { LINE_SECONDS, spendWords, spendSearch, spendSound, runOut, reset, topUp, creditOf, told };
