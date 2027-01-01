// Валюты. Доллары с сумами не сложить, поэтому у каждой записи есть и сумма в сумах (BASE).
// Итоги складываются в той валюте, которую выбрал пользователь (User.currency)
const BASE = 'UZS';

// Все, для которых Центральный банк Узбекистана публикует курс: по нему и считаем, см. rates.js.
// Те же знаки и копейки в mini-app/src/format.js
const CODES = ('UZS USD EUR RUB TRY UAH KZT KGS TJS TMT AZN GEL AMD BYN MDL PLN CZK HUF RON RSD GBP CHF SEK NOK DKK ISK '
  + 'AED SAR QAR KWD BHD OMR JOD ILS EGP MAD TND DZD LYD LBP IQD IRR SYP YER SDG AFN PKR INR BDT CNY HKD JPY KRW MNT THB VND '
  + 'MYR SGD IDR PHP BND KHR LAK MMK AUD NZD CAD MXN BRL ARS UYU VES CUP ZAR').split(' ');
// Знак, который есть в любом телефоне. Остальные подписываем кодом: «350 AED»
const SIGNS = {
  USD: '$', EUR: '€', RUB: '₽', TRY: '₺', UAH: '₴', KZT: '₸', AZN: '₼', GEL: '₾', AMD: '֏', PLN: 'zł', CZK: 'Kč', HUF: 'Ft',
  GBP: '£', ILS: '₪', INR: '₹', JPY: '¥', KRW: '₩', THB: '฿', VND: '₫', PHP: '₱',
};
// Копейки этих валют ничего не стоят, ими не пользуются
const WHOLE = 'UZS KZT AMD HUF RSD ISK DZD LBP IQD IRR SYP YER SDG PKR BDT JPY KRW MNT VND IDR KHR LAK MMK ARS VES'.split(' ');
const IN_THOUSANDTHS = 'KWD BHD OMR JOD TND LYD'.split(' ');
// Как валюту называют в сообщениях. Это для простых правил, без ИИ: он понимает любые слова
const WORDS = {
  UZS: /^(сум(а|у|ы|ов|ам|ами)?|сўм|(so'?m|sum)(ga|dan|ni|lik)?)$/,
  USD: /^(дол+[ао]р[а-я]*|бакс[а-я]*|dol+ar[a-z]*)$/,
  EUR: /^(евро|y?evro[a-z]*)$/,
  UAH: /^(грн|гривн[а-я]*|гривен|gri[vw]na[a-z]*)$/,
  RUB: /^(руб|рубл[а-я]*|rubl[a-z]*)$/,
  TRY: /^(лир[а-я]*|lira[a-z]*|tl)$/,
};

function digitsOf(code) {
  if (WHOLE.includes(code)) return 0;
  return IN_THOUSANDTHS.includes(code) ? 3 : 2;
}

// digits — знаков после запятой, sign — чем подписать сумму: null — это сумы, у них слово, а не знак
const CURRENCIES = Object.fromEntries(CODES.map((code) => [code, { digits: digitsOf(code), sign: code === BASE ? null : SIGNS[code] || code }]));

const isCurrency = (code) => Object.hasOwn(CURRENCIES, String(code));

// «долларов», «$», «usd» → USD
function currencyOf(word) {
  const code = word.toUpperCase();
  return isCurrency(code) ? code : CODES.find((known) => WORDS[known]?.test(word) || SIGNS[known] === word);
}

function roundTo(value, currency) {
  const factor = 10 ** CURRENCIES[currency].digits;
  return Math.round(Number(value) * factor) / factor;
}

// rates — сколько сумов стоит единица каждой валюты, см. rates.js
function convert(value, from, to, rates) {
  return from === to ? value : roundTo((value * rates[from]) / rates[to], to);
}

// «300 $» в конце комментария: сколько заплатили в другой валюте
const PAID = new RegExp(`(^|, )([\\d\\s,]+) (${[...Object.values(SIGNS).map((sign) => sign.replace('$', '\\$')), ...CODES, 'сум', 'so‘m'].join('|')})$`);

// Какую сумму назвал человек и что он о ней сказал: со счёта она могла уйти и в другой валюте
function saidOf({ value, amount, currency, note }) {
  const [paid, , number, sign] = PAID.exec(note || '') || [];
  if (!paid) return { amount: value ?? amount, currency: currency || BASE, note };
  return { amount: Number(number.replace(/\s/g, '').replace(',', '.')), currency: currencyOf(sign), note: note.replace(PAID, '') || null };
}

// Сколько стоит запись в валюте итогов. Доллары в долларах остаются такими, какими пришли,
// остальное считаем из суммы в сумах: она записана по курсу того дня
const CLOSE = 0.01; // настолько сумма после пересчёта может отличаться от названной

function worthOf(tx, to, rates) {
  if (tx.value && tx.currency === to) return tx.value;
  const worth = tx.amount / rates[to];
  // заплатил 400 лир с карты в долларах: в лирах это ровно 400, а не 400,18
  const said = saidOf(tx);
  return said.currency === to && Math.abs(said.amount - worth) < worth * CLOSE ? said.amount : worth;
}

module.exports = { BASE, CODES, SIGNS, CURRENCIES, PAID, isCurrency, currencyOf, roundTo, convert, saidOf, worthOf };
