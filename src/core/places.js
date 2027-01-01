// Где человек сейчас: страну видно по часовому поясу, который присылает телефон. От неё зависит, в каких деньгах цены вокруг:
// число без валюты в магазине — это деньги этой страны, какой бы картой ни платили
const { BASE, CODES } = require('./currency');

// Чем где платят. Здесь только те, для чьих денег есть курс, см. currency.js
const MONEY = Object.fromEntries(Object.entries({
  EUR: 'AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT',
  USD: 'US AS BQ EC FM GU IO MH MP PA PR PW SV TC TL UM VG VI',
  GBP: 'GB GG GI IM JE', AUD: 'AU CC CX KI NF NR TV', NZD: 'NZ CK NU PN TK', DKK: 'DK FO GL', NOK: 'NO SJ', CHF: 'CH LI', ILS: 'IL PS', MAD: 'MA EH',
  ZAR: 'ZA LS NA SZ', INR: 'IN BT', UZS: 'UZ', RUB: 'RU', TRY: 'TR', UAH: 'UA', KZT: 'KZ', KGS: 'KG', TJS: 'TJ', TMT: 'TM', AZN: 'AZ', GEL: 'GE',
  AMD: 'AM', BYN: 'BY', MDL: 'MD', PLN: 'PL', CZK: 'CZ', HUF: 'HU', RON: 'RO', RSD: 'RS', SEK: 'SE', ISK: 'IS', AED: 'AE', SAR: 'SA', QAR: 'QA',
  KWD: 'KW', BHD: 'BH', OMR: 'OM', JOD: 'JO', EGP: 'EG', TND: 'TN', DZD: 'DZ', LYD: 'LY', LBP: 'LB', IQD: 'IQ', IRR: 'IR', SYP: 'SY', YER: 'YE',
  SDG: 'SD', AFN: 'AF', PKR: 'PK', BDT: 'BD', CNY: 'CN', HKD: 'HK', JPY: 'JP', KRW: 'KR', MNT: 'MN', THB: 'TH', VND: 'VN', MYR: 'MY', SGD: 'SG',
  IDR: 'ID', PHP: 'PH', BND: 'BN', KHR: 'KH', LAK: 'LA', MMK: 'MM', CAD: 'CA', MXN: 'MX', BRL: 'BR', ARS: 'AR', UYU: 'UY', VES: 'VE', CUP: 'CU',
}).flatMap(([currency, countries]) => countries.split(' ').map((country) => [country, currency])));

// Часовой пояс → страна. Список стран знает сам Node, собирается он один раз
let countries;

function listCountries() {
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const regions = letters.flatMap((first) => letters.map((second) => new Intl.Locale(`und-${first}${second}`)));
  return new Map(regions.reverse().flatMap((region) => (region.getTimeZones?.() || region.timeZones || []).map((zone) => [zone, region.region])));
}

// «Europe/Istanbul» → TR. null — по поясу страны не понять
function countryOf(timezone) {
  countries ||= listCountries();
  // у пояса бывает и старое имя: Europe/Kiev и Europe/Kyiv
  return countries.get(new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone) || null;
}

const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const isCountry = (code) => /^[A-Z]{2}$/.test(code) && code !== 'ZZ' && Boolean(regions.of(code)); // ZZ — неизвестная

// phone — страна по телефону. country — где он на самом деле: мог назвать и сам, но переехал — снова верим телефону.
// currency — null, если курса для денег этой страны нет
function placeOf({ timezone, country: named, countryZone }) {
  const phone = countryOf(timezone);
  const country = named && countryZone === timezone ? named : phone;
  return { phone, country, currency: MONEY[country] || null };
}

// Названия — на языке человека: телефон узбекских может и не знать
const namesOf = ({ language }, type) => new Intl.DisplayNames([language], { type });

// Место для профиля
function profileOf(user) {
  const { phone, country, currency } = placeOf(user);
  const named = (id, type) => id && { id, name: namesOf(user, type).of(id) };
  return { phone: named(phone, 'region'), country: named(country, 'region'), currency: named(currency, 'currency') };
}

function listed(user, type, ids) {
  const names = namesOf(user, type);
  return ids.map((id) => ({ id, name: names.of(id) })).sort((a, b) => a.name.localeCompare(b.name, user.language));
}

// Страны, из которых выбирают, где он сейчас
const countriesFor = (user) => listed(user, 'region', Object.keys(MONEY));

// Валюты, которые у него в ходу: на счетах, в итогах, там, где он сейчас, и самые привычные
function currenciesOf(user, accounts) {
  const used = new Set([BASE, 'USD', 'EUR', user.currency, placeOf(user).currency, ...accounts.map(({ currency }) => currency)]);
  return CODES.filter((code) => used.has(code));
}

// Валюты, из которых выбирают: сначала свои, остальные — по алфавиту
function currenciesFor(user, accounts) {
  const own = currenciesOf(user, accounts);
  const names = namesOf(user, 'currency');
  return { own: own.map((id) => ({ id, name: names.of(id) })), other: listed(user, 'currency', CODES.filter((code) => !own.includes(code))) };
}

module.exports = { isCountry, placeOf, namesOf, profileOf, countriesFor, currenciesOf, currenciesFor };
