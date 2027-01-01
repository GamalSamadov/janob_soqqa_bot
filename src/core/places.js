// Где человек сейчас: страну видно по часовому поясу, который присылает телефон. От неё зависит, в каких деньгах цены вокруг:
// «супермаркет, четыреста» в Стамбуле — это лиры, какой бы картой ни платили
const EURO = 'AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK'.split(' ');
const MONEY = { TR: 'TRY', UZ: 'UZS', UA: 'UAH', RU: 'RUB', US: 'USD', ...Object.fromEntries(EURO.map((country) => [country, 'EUR'])) };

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
// currency — null, если у этой страны свои деньги, а счетов в них у нас не бывает
function placeOf({ timezone, country: named, countryZone }) {
  const phone = countryOf(timezone);
  const country = named && countryZone === timezone ? named : phone;
  return { phone, country, currency: MONEY[country] || null };
}

// Место для профиля и страны, из которых его выбирают: те, чьи деньги бот знает, и та, где телефон. Названия — на языке человека
function profileOf(user) {
  const names = new Intl.DisplayNames([user.language], { type: 'region' });
  const place = placeOf(user);
  const codes = [...new Set([...Object.keys(MONEY), place.phone, place.country])].filter(Boolean);
  const countries = codes.map((id) => ({ id, name: names.of(id) })).sort((a, b) => a.name.localeCompare(b.name, user.language));
  return { ...place, countries };
}

module.exports = { isCountry, placeOf, profileOf };
