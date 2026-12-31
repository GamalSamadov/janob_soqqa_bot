// Валюты счетов. Доллары с сумами не сложить, поэтому у каждой записи есть и сумма в сумах (BASE):
// из неё складываются доход, расход и общий остаток
const BASE = 'UZS';

// digits — знаков после запятой, words — как валюту называют в сообщениях
const CURRENCIES = {
  UZS: { digits: 0, words: /^(сум(а|у|ы|ов|ам|ами)?|сўм|(so'?m|sum)(ga|dan|ni|lik)?|uzs)$/ },
  USD: { digits: 2, sign: '$', words: /^(\$|дол+[ао]р[а-я]*|бакс[а-я]*|dol+ar[a-z]*|usd)$/ },
  EUR: { digits: 2, sign: '€', words: /^(€|евро|y?evro[a-z]*|eur)$/ },
  UAH: { digits: 2, sign: '₴', words: /^(₴|грн|гривн[а-я]*|гривен|gri[vw]na[a-z]*|uah)$/ },
  RUB: { digits: 2, sign: '₽', words: /^(₽|руб|рубл[а-я]*|rubl[a-z]*|rub)$/ },
  TRY: { digits: 2, sign: '₺', words: /^(₺|лир[а-я]*|lira[a-z]*|tl|try)$/ },
};

const isCurrency = (code) => Object.hasOwn(CURRENCIES, String(code));

// «долларов» → USD
function currencyOf(word) {
  return Object.keys(CURRENCIES).find((code) => CURRENCIES[code].words.test(word));
}

function roundTo(value, currency) {
  const factor = 10 ** CURRENCIES[currency].digits;
  return Math.round(Number(value) * factor) / factor;
}

// rates — сколько сумов стоит единица каждой валюты, см. rates.js
function convert(value, from, to, rates) {
  return from === to ? value : roundTo((value * rates[from]) / rates[to], to);
}

module.exports = { BASE, CURRENCIES, isCurrency, currencyOf, roundTo, convert };
