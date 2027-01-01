// Логика без базы: сроки, разбор сообщений, расписание
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const h = require('../src/core/helpers');
const { classifyAll, isBorrowing, isLending } = require('../src/core/classify');
const { dueTasks } = require('../src/core/scheduler');
const { CODES, CURRENCIES, convert, currencyOf } = require('../src/core/currency');
const { linksIn, withoutLinks, readable } = require('../src/core/links');
const { inWords } = require('../src/core/numerals');
const { isCountry, placeOf, profileOf, countriesFor, currenciesFor } = require('../src/core/places');
const { sign } = require('../src/core/s3');
const { isSite, isOutside, readPage } = require('../src/core/web');
const { serve } = require('./web');

// Сравниваем только перечисленные поля
function has(actual, expected) {
  assert.equal(actual.length, expected.length);
  expected.forEach((fields, i) => {
    for (const [key, value] of Object.entries(fields)) assert.equal(actual[i][key], value, `${key}: ${JSON.stringify(actual[i])}`);
  });
}

test('срок платежа: 31-е число переживает короткий месяц', () => {
  const next = (day, period, dueDay) => h.nextDue(day, { period, dueDay });
  assert.equal(next('2027-01-31', 'month', 31), '2027-02-28');
  assert.equal(next('2027-02-28', 'month', 31), '2027-03-31');
  assert.equal(next('2026-11-30', 'quarter', 30), '2027-02-28');
  assert.equal(next('2028-02-29', 'year', 29), '2029-02-28');
  assert.equal(next('2026-12-28', 'week', 28), '2027-01-04');
  assert.equal(next('2026-12-28', 'once', 28), null);
});

test('платёж с концом: после последнего срока больше ничего не ждёт', () => {
  const payment = { period: 'month', dueDay: 31 };
  const until = h.lastDue('2027-01-31', payment, 3);
  assert.equal(until, '2027-03-31');
  const times = (nextDue) => h.timesLeft({ ...payment, nextDue, until });
  assert.deepEqual([times('2027-01-31'), times('2027-02-28'), times('2027-03-31')], [3, 2, 1]);
  assert.equal(h.nextDue('2027-02-28', { ...payment, until }), '2027-03-31');
  assert.equal(h.nextDue('2027-03-31', { ...payment, until }), null);
  // без конца
  assert.equal(h.timesLeft({ ...payment, nextDue: '2027-01-31', until: null }), null);
  assert.equal(h.lastDue('2027-01-04', { period: 'week', dueDay: 4 }, 1), '2027-01-04');
});

test('где человек: страна и её деньги по часовому поясу телефона', () => {
  const places = ['Europe/Istanbul', 'Asia/Samarkand', 'Europe/Kyiv', 'Europe/Kiev', 'Europe/Berlin', 'America/Chicago', 'Asia/Dubai', 'UTC'].map((timezone) => placeOf({ timezone }));
  assert.deepEqual(places.map(({ country, currency }) => [country, currency]), [
    ['TR', 'TRY'], ['UZ', 'UZS'], ['UA', 'UAH'], ['UA', 'UAH'], ['DE', 'EUR'], ['US', 'USD'], ['AE', 'AED'], [null, null],
  ]);
  // сам сказал, где он: верно, пока телефон не переедет в другой пояс
  const named = { country: 'UZ', countryZone: 'Europe/Istanbul' };
  assert.deepEqual(placeOf({ timezone: 'Europe/Istanbul', ...named }), { phone: 'TR', country: 'UZ', currency: 'UZS' });
  assert.deepEqual(placeOf({ timezone: 'Europe/Berlin', ...named }), { phone: 'DE', country: 'DE', currency: 'EUR' });
  assert.deepEqual(['TR', 'AE', 'ZZ', 'QX', 'tr', '', null].map(isCountry), [true, true, false, false, false, false, false]);
  const dubai = { timezone: 'Asia/Dubai', language: 'uz', currency: 'USD' };
  const emirates = { id: 'AE', name: 'Birlashgan Arab Amirliklari' };
  assert.deepEqual(profileOf(dubai), { phone: emirates, country: emirates, currency: { id: 'AED', name: 'Birlashgan Arab Amirliklari dirhami' } });
  assert.deepEqual(profileOf({ timezone: 'UTC', language: 'ru' }), { phone: null, country: null, currency: null });
  assert.deepEqual(countriesFor(dubai).filter(({ id }) => ['TR', 'AE'].includes(id)), [emirates, { id: 'TR', name: 'Turkiya' }]);
  // сначала валюты, которые у него в ходу: счетов, итогов и страны, где он сейчас
  const { own, other } = currenciesFor(dubai, [{ currency: 'KZT' }, { currency: 'UZS' }]);
  assert.deepEqual(own.map(({ id }) => id), ['UZS', 'USD', 'EUR', 'KZT', 'AED']);
  assert.equal(own.length + other.length, CODES.length);
});

test('деньги: у каждой валюты свои копейки', () => {
  assert.equal(h.formatNumber(1234567.6), '1 234 568');
  assert.equal(h.formatNumber(1234567.891, 'USD'), '1 234 567,89');
  assert.equal(h.formatNumber(-300, 'UAH'), '−300');
  const rates = { UZS: 1, USD: 12000, UAH: 300 };
  assert.equal(convert(1200000, 'UZS', 'USD', rates), 100);
  assert.equal(convert(10, 'USD', 'UAH', rates), 400);
  assert.equal(convert(0.333, 'USD', 'USD', rates), 0.333);
  assert.equal(h.formatNumber(1.2345, 'KWD'), '1,235');
  assert.equal(h.formatNumber(1500.4, 'KZT'), '1 500');
  assert.deepEqual(['aed', '₸', 'лир', 'zł', 'xyz'].map(currencyOf), ['AED', 'KZT', 'TRY', 'PLN', undefined]);
});

test('приложение подписывает и округляет валюты так же, как сервер', async () => {
  const app = await import('../mini-app/src/currency.js');
  for (const code of CODES) {
    const { digits, sign } = CURRENCIES[code];
    assert.deepEqual([app.digitsOf(code), code === app.BASE ? null : app.SIGNS[code] || code], [digits, sign], code);
  }
});

test('разбор сумм', () => {
  const parse = (text) => h.parseEntries(text).map(({ amount, sign, note }) => [amount, sign, note]);
  assert.deepEqual(parse('бензин 120к, маме 500к'), [[120000, '', 'бензин'], [500000, '', 'маме']]);
  assert.deepEqual(parse('+3 млн зарплата'), [[3000000, '+', 'зарплата']]);
  assert.deepEqual(parse('зарплата - 3 млн'), [[3000000, '', 'зарплата']]);
  assert.deepEqual(parse('-50к такси'), [[50000, '-', 'такси']]);
  assert.deepEqual(parse('2,5 млн фриланс'), [[2500000, '', 'фриланс']]);
  assert.deepEqual(parse('привет'), []);
});

test('валюта в сообщении', () => {
  const parse = (text) => h.parseEntries(text).map(({ amount, currency, note }) => [amount, currency, note]);
  assert.deepEqual(parse('клиент 300$ на фоп'), [[300, 'USD', 'клиент на фоп']]);
  assert.deepEqual(parse('$1 200,50 проект'), [[1200.5, 'USD', 'проект']]);
  assert.deepEqual(parse('ФОП 12 500 грн, аренда 500 долларов'), [[12500, 'UAH', 'ФОП'], [500, 'USD', 'аренда']]);
  assert.deepEqual(parse('oylik 3 million so‘m'), [[3000000, 'UZS', 'oylik']]);
  assert.deepEqual(parse('benzin 120 ming'), [[120000, undefined, 'benzin']]);
  // «сумка», «somsa» и «рубашка» — не валюты
  assert.deepEqual(parse('300к сумка, 15 ming somsa, 90к рубашка'), [[300000, undefined, 'сумка'], [15000, undefined, 'somsa'], [90000, undefined, 'рубашка']]);
});

// ── Куда бот относит запись ──
const category = (id, name, kind, type, keywords = '') => ({ id, name, kind, type, keywords, isActive: true });
const book = {
  categories: [
    category(1, 'Семья', 'vital', 'EXPENSE', 'мам, жен, дочер'),
    category(2, 'Бензин', 'vital', 'EXPENSE', 'бензин'),
    category(3, 'Дом и счета', 'fixed', 'EXPENSE', 'аренд, свет'),
    category(4, 'Кафе и рестораны', 'extra', 'EXPENSE', 'обед, кофе'),
    category(5, 'Транспорт', 'vital', 'EXPENSE', 'такси, машин'),
    category(11, 'Образование', 'vital', 'EXPENSE', 'школ'),
    category(6, 'Другое', 'extra', 'EXPENSE', 'другое'),
    category(7, 'Зарплата', 'income', 'INCOME', 'зарплат'),
    category(8, 'Другие доходы', 'income', 'INCOME', 'другое'),
    category(9, 'Копилка', 'goal', 'SAVING', 'отложил'),
    category(10, 'Инвестиции', 'invest', 'SAVING', 'инвест, акци'),
  ],
  payments: [
    { id: 1, title: 'Аренда дома', amount: 3000000, currency: 'UZS', nextDue: '2027-01-05' },
    { id: 2, title: 'Аренда машины', amount: 2000000, currency: 'UZS', nextDue: '2027-01-10' },
    { id: 3, title: 'Школа', amount: 1500000, currency: 'UZS', nextDue: '2027-01-15' },
    { id: 4, title: 'Хостинг', amount: 10, currency: 'USD', nextDue: '2027-01-15' },
  ],
  debts: [{ id: 1, title: 'Акмаль сосед' }, { id: 2, title: 'Акмаль' }, { id: 3, title: 'Kapitalbank' }],
  lent: [{ id: 11, title: 'Жасур' }, { id: 12, title: 'Акмаль' }],
  goals: [{ id: 1, title: 'MacBook' }, { id: 2, title: 'Машина' }],
  accounts: [
    { id: 1, title: 'Uzcard', kind: 'card', currency: 'UZS' },
    { id: 2, title: 'ФОП', kind: 'card', currency: 'UAH' },
    { id: 3, title: 'Кошелёк', kind: 'cash', currency: 'UZS' },
    { id: 4, title: 'Сейф', kind: 'cash', currency: 'USD' },
  ],
};
const sort = (text, expected) => classifyAll(h.parseEntries(text), book, expected);

test('платёж узнаём по названию и сумме', () => {
  has(sort('аренда дома 3 млн'), [{ kind: 'fixed', paymentId: 1, due: '2027-01-05', note: '' }]);
  has(sort('школу 1,5 млн'), [{ kind: 'fixed', paymentId: 3 }]);
  // одного слова хватает, только если сходится и сумма
  has(sort('аренда 2 млн'), [{ paymentId: 2 }]);
  has(sort('обед дома 45к'), [{ kind: 'extra', categoryId: 4, note: 'обед дома' }]);
  has(sort('аренда дома 300к'), [{ kind: 'fixed', categoryId: 3 }]);
  has(sort('такси домой 30к'), [{ kind: 'vital', categoryId: 5 }]);
});

test('платёж в другой валюте', () => {
  has(sort('хостинг 10'), [{ paymentId: 4, currency: 'USD' }]);
  has(sort('хостинг 10$'), [{ paymentId: 4, currency: 'USD' }]);
  has(sort('школа 1500000$'), [{ kind: 'vital', paymentId: undefined, currency: 'USD' }]);
});

test('счёт узнаём по названию, а «карту» и «наличные» — если такой счёт один', () => {
  has(sort('зарплата 500$ на фоп'), [{ kind: 'income', accountId: 2, currency: 'USD', note: '' }]);
  has(sort('бензин 120к с узкард'), [{ accountId: undefined }]);
  has(sort('бензин 120 ming uzcarddan'), [{ kind: 'vital', categoryId: 2, accountId: 1, note: '' }]);
  has(sort('кофе 20к наличными'), [{ kind: 'extra', categoryId: 4, accountId: undefined }]);
  has(sort('кофе 5$ наличными'), [{ kind: 'extra', categoryId: 4, accountId: 4, note: 'кофе' }]);
  has(sort('такси 300 грн с карты'), [{ kind: 'vital', categoryId: 5, accountId: 2, note: 'такси' }]);
  has(sort('картошка 20к'), [{ accountId: undefined, note: 'картошка' }]);
});

test('один платёж не закрывается дважды из одного сообщения', () => {
  const [first, second] = sort('школа 1,5 млн, школа 1,5 млн');
  assert.equal(first.paymentId, 3);
  assert.equal(second.paymentId, undefined);
});

test('цель узнаём по названию, но не путаем с расходом', () => {
  has(sort('отложил 500к на macbook'), [{ kind: 'goal', goalId: 1, note: '' }]);
  has(sort('на машину 1 млн'), [{ kind: 'goal', goalId: 2 }]);
  has(sort('мойка машины 50к'), [{ kind: 'vital', categoryId: 5 }]);
  // целей две, название не указано
  has(sort('отложил 500к'), [{ kind: 'goal', categoryId: 9 }]);
});

test('возврат долга узнаём по имени', () => {
  has(sort('отдал Акмалю 200$'), [{ kind: 'debt', debtId: 2, amount: 200, currency: 'USD' }]);
  has(sort('вернул долг акмалю соседу 1 млн'), [{ kind: 'debt', debtId: 1 }]);
  has(sort('Akmalga 500 ming, kapitalbankka qarz 1 mln'), [{ kind: 'extra' }, { kind: 'debt', debtId: 3 }]);
  has(sort('Акмалю на день рождения 500к'), [{ kind: 'extra', debtId: undefined }]);
  // кому отдали, не сказано, а долгов несколько
  has(sort('отдал долг 500к'), [{ kind: 'extra' }]);
  has(classifyAll(h.parseEntries('отдал долг 500к'), { ...book, debts: [{ id: 7, title: 'Банк' }] }), [{ kind: 'debt', debtId: 7 }]);
});

test('вернули нам: по имени того, кто должен', () => {
  has(sort('Жасур вернул 50$'), [{ kind: 'returned', debtId: 11, amount: 50, currency: 'USD' }]);
  has(sort('+200к Жасур'), [{ kind: 'returned', debtId: 11 }]);
  has(sort('Жасур 200к', true), [{ kind: 'returned', debtId: 11 }]);
  // имя есть в обоих списках, и кто кому вернул, видно по падежу
  has(sort('вернул Акмалю 200$'), [{ kind: 'debt', debtId: 2 }]);
  has(sort('Акмаль вернул 200$'), [{ kind: 'returned', debtId: 12 }]);
  has(sort('+200$ Акмаль'), [{ kind: 'returned', debtId: 12 }]);
  has(sort('Жасуру на такси 30к'), [{ debtId: undefined }]);
  has(sort('+3 млн зарплата'), [{ kind: 'income' }]);
  // имени нет: только если должен один человек, а своих долгов нет
  const alone = (text) => classifyAll(h.parseEntries(text), { ...book, debts: [], lent: [{ id: 13, title: 'Jasur' }] });
  has(alone('вернули долг 500к'), [{ kind: 'returned', debtId: 13 }]);
  has(alone('отдал долг 500к'), [{ kind: 'extra' }]);
  has(alone('Jasur 500 ming qaytardi'), [{ kind: 'returned', debtId: 13 }]);
  has(alone('Jasurga 500 ming qaytardim'), [{ kind: 'extra' }]);
});

test('новый долг не путаем с расходом', () => {
  for (const text of ['занял у Акмаля 2 млн', 'Вчера заняла у сестры 300$', 'взял в долг 500к', 'у брата в долг взял 1 млн', 'Akmaldan qarzga 500 ming oldim', 'qarz oldim 1 mln']) assert.ok(isBorrowing(text), text);
  for (const text of ['отдал долг 500к', 'занял место в кафе 50к', 'одолжил Акмалю 200к', 'qarzimni qaytardim 1 mln', 'взял такси 30к']) assert.ok(!isBorrowing(text), text);
  for (const text of ['дал в долг Жасуру 1 млн', 'одолжил Акмалю 200к', 'Занял Акмалю 200к', 'Взаймы дала сестре 300$', 'Jasurga qarzga 1 mln berdim', 'qarz berdim 500 ming']) assert.ok(isLending(text), text);
  for (const text of ['занял у Акмаля 2 млн', 'одолжил у брата 1 млн', 'занял место в кафе 50к', 'отдал долг 500к', 'взял в долг 500к', 'qarzni berdim 1 mln', 'qarzga oldim 500 ming', 'дал маме 200к']) assert.ok(!isLending(text), text);
});

test('доход и расход: по знаку, по словам, по вопросу бота', () => {
  has(sort('зарплата 3 млн'), [{ kind: 'income', categoryId: 7, note: '' }]);
  has(sort('+500к'), [{ kind: 'income', categoryId: 8 }]);
  has(sort('250к', true), [{ kind: 'income' }]);
  has(sort('250к', false), [{ kind: 'extra', categoryId: 6 }]);
  has(sort('бензин 120к, маме 500к', false), [{ kind: 'vital', categoryId: 2, note: '' }, { categoryId: 1, note: 'маме' }]);
  has(sort('акции 1 млн'), [{ kind: 'invest', categoryId: 10 }]);
  for (const text of ['заработал 100 долларов', 'получила 300$ на фоп', 'сегодня поступило 2 млн', 'мне заплатили 500к', 'ishlab topdim 2 mln', 'kartaga 300 ming tushdi']) has(sort(text), [{ kind: 'income' }]);
  for (const text of ['заплатил 500к', 'заплатила за обед 50к', 'kurs uchun 300 ming berdim']) assert.notEqual(sort(text)[0].kind, 'income', text);
  // бот спросил, сколько потрачено
  has(sort('получил штраф 500к', false), [{ kind: 'extra' }]);
});

// ── Когда бот пишет сам ──
const at = (time) => new Date(`${time}+05:00`);
const user = (fields) => ({
  timezone: 'Asia/Tashkent', reminderTime: '20:00', remindersOn: true, lastReminderDate: null,
  lastWeeklyReport: '2026-12-28', lastMonthlyReport: '2026-12-01', lastIdea: null, payments: [], debts: [], facts: [], ...fields,
});

test('вечерний вопрос: в своё время, раз в день, только если включён', () => {
  assert.equal(dueTasks(user(), at('2026-12-30T19:59')).question, false);
  assert.equal(dueTasks(user(), at('2026-12-30T20:00')).question, true);
  assert.equal(dueTasks(user(), at('2026-12-30T23:01')).question, false);
  assert.equal(dueTasks(user({ lastReminderDate: '2026-12-30' }), at('2026-12-30T20:05')).question, false);
  assert.equal(dueTasks(user({ remindersOn: false }), at('2026-12-30T20:00')).question, false);
  assert.equal(dueTasks(user({ reminderTime: '21:30' }), at('2026-12-30T21:30')).question, true);
});

test('платежи: накануне, в срок и после, раз в день, не ночью', () => {
  const remind = (payment, time = '2026-12-30T10:00') => dueTasks(user({ payments: [{ auto: false, remindedOn: null, ...payment }] }), at(time)).payments.length > 0;
  assert.equal(remind({ nextDue: '2027-01-01' }), false);
  assert.equal(remind({ nextDue: '2026-12-31' }), true);
  assert.equal(remind({ nextDue: '2026-12-30' }), true);
  assert.equal(remind({ nextDue: '2026-12-20', remindedOn: '2026-12-29' }), true);
  assert.equal(remind({ nextDue: '2026-12-20', remindedOn: '2026-12-30' }), false);
  assert.equal(remind({ nextDue: '2026-12-30' }, '2026-12-30T09:59'), false);
  assert.equal(remind({ nextDue: '2026-12-30' }, '2026-12-30T22:00'), false);
  assert.equal(remind({ nextDue: '2026-12-30', auto: true }), false);
});

test('долги: напоминаем в те же дни, что и о платежах', () => {
  const remind = (debt, time = '2026-12-30T10:00') => dueTasks(user({ debts: [{ remindedOn: null, ...debt }] }), at(time)).debts.length > 0;
  assert.equal(remind({ due: '2027-01-01' }), false);
  assert.equal(remind({ due: '2026-12-31' }), true);
  assert.equal(remind({ due: '2026-12-20', remindedOn: '2026-12-30' }), false);
  assert.equal(remind({ due: '2026-12-30' }, '2026-12-30T22:00'), false);
});

test('как заработать больше: по четвергам днём, если известно, чем он зарабатывает', () => {
  const idea = (fields, time = '2026-12-31T13:00') => dueTasks(user({ facts: [{ id: 1 }], ...fields }), at(time)).idea;
  assert.equal(idea({}), true);
  assert.deepEqual(['2026-12-31T12:59', '2026-12-31T22:00', '2026-12-30T13:00'].map((time) => idea({}, time)), [false, false, false]);
  assert.deepEqual([{ facts: [] }, { lastIdea: '2026-12-31' }, { remindersOn: false }].map((fields) => idea(fields)), [false, false, false]);
});

test('автосписание записываем в день срока', () => {
  const payments = [{ auto: true, nextDue: '2026-12-30' }];
  assert.equal(dueTasks(user({ payments }), at('2026-12-29T23:59')).settle, false);
  assert.equal(dueTasks(user({ payments }), at('2026-12-30T00:00')).settle, true);
});

test('запрос к хранилищу S3 подписан, как в примере из документации AWS', () => {
  const keys = { accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' };
  const { authorization } = sign(keys, 'GET', new URL('https://examplebucket.s3.amazonaws.com/?lifecycle'), '', new Date('2013-05-24T00:00:00Z'));
  assert.match(authorization, /Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543$/);
});

test('узбекские числа для голоса — словами', () => {
  const words = {
    'Xo‘p, 447 lira yozdim': 'Xo‘p, to‘rt yuz qirq yetti lira yozdim',
    'Kartada 4 188 000 so‘m qoldi': 'Kartada to‘rt million yuz sakson sakkiz ming so‘m qoldi',
    '1\u00a0000 so‘m, 101 001 so‘m, 12.400 so‘m': 'Ming so‘m, yuz bir ming bir so‘m, o‘n ikki ming to‘rt yuz so‘m',
    '1,5 million so‘mni yozdim, yana 1,25 mln bor': 'Bir yarim million so‘mni yozdim, yana bir million ikki yuz ellik ming bor',
    'Qoldiq −12 000 so‘m': 'Qoldiq minus o‘n ikki ming so‘m',
    '$850 ketdi, 447,50 ₺ qaytdi': 'Sakkiz yuz ellik dollar ketdi, to‘rt yuz qirq yetti yarim lira qaytdi',
    'OpenAIda 2,49 dollar qoldi': 'OpenAIda ikki butun yuzdan qirq to‘qqiz dollar qoldi',
    'Yarmini 7-yanvarga, qolganini 20-yanvarga qo‘ydim': 'Yarmini yettinchi yanvarga, qolganini yigirmanchi yanvarga qo‘ydim',
    '5ta non, 7-8 kun, 15-gacha to‘la, 50% muzlatdim': 'Beshta non, yetti-sakkiz kun, o‘n beshinchigacha to‘la, ellik foiz muzlatdim',
    'Soat 21:30 da yozaman': 'Soat yigirma bir o‘ttiz da yozaman',
    'Xo‘p, marketga to‘rt yuz elli lira': 'Xo‘p, marketga to‘rt yuz ellik lira',
  };
  for (const [text, spoken] of Object.entries(words)) assert.equal(inWords(text), spoken);
  // остальные языки голос читает верно. Русская фраза с узбекским названием — русская
  for (const text of ['Записал 12 000 сум с карты «Yo‘l xarajati»', 'Got it, £200 for Mike', '400 lira yazdım, kartta 12 000 lira kaldı', 'Xo‘p, yozdim']) assert.equal(inWords(text), text);
});

// ── Ссылки ─────────────────────────────────────────────────────
test('ссылки: находим в словах и отличаем от названий', () => {
  const found = (text) => linksIn(text).map(({ link, isSure }) => `${isSure ? 'открыть' : 'может быть'} ${link}`);
  assert.deepEqual(found('глянь (https://site.uz/a?b=1&c=2), и www.test.uz.'), ['открыть https://site.uz/a?b=1&c=2', 'открыть https://www.test.uz/']);
  assert.deepEqual(found('https://ru.wikipedia.org/wiki/Sum_(valyuta).'), ['открыть https://ru.wikipedia.org/wiki/Sum_(valyuta)']);
  assert.deepEqual(found('пост t.me/kanal/15'), ['открыть https://t.me/kanal/15']);
  assert.deepEqual(found('мой сайт школа.рф/цены'), ['открыть https://xn--80atdl2c.xn--p1ai/%D1%86%D0%B5%D0%BD%D1%8B']);
  // просто назвал: открывать ли, решит помощник
  assert.deepEqual(found('заплатил на Booking.com 120 долларов'), ['может быть https://booking.com/']);
  assert.deepEqual(found('saytim tikuv.uz’ni ko‘r'), ['может быть https://tikuv.uz/']);
  for (const text of ['почта temur@gmail.com', 'купил колу.потом чай', 'обед 12.500 сум', 'домой.Завтра']) assert.deepEqual(found(text), [], text);
  assert.deepEqual([withoutLinks('https://site.uz/a'), withoutLinks('смотри https://site.uz')], ['', 'смотри']);
  // без ИИ цифры в ссылке — не деньги
  has(h.parseEntries('наушники 1200 https://site.uz/p-98765?id=61'), [{ amount: 1200, note: 'наушники' }]);
  assert.deepEqual(h.parseEntries('https://site.uz/item/12345'), []);
});

test('ссылки: посты Telegram и файлы Google читаем там, где они открыты', () => {
  const table = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWx';
  assert.equal(readable('https://t.me/kanal/15?single'), 'https://t.me/kanal/15?embed=1&mode=tme');
  assert.equal(readable('https://t.me/kanal'), 'https://t.me/s/kanal');
  assert.equal(readable(`${table}/edit?gid=5#gid=5`), `${table}/export?format=csv&gid=5`);
  assert.equal(readable(`${table}/edit?usp=sharing`), `${table}/export?format=csv`);
  assert.equal(readable('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWx/edit'), 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWx/export?format=txt');
  for (const link of ['https://t.me/+AbCdEf', 'https://t.me/c/123/45', 'https://site.uz/']) assert.equal(readable(link), link);
});

test('страница: текст без разметки, а если её рисует браузер — слова из кода', async (t) => {
  serve(t, {
    'https://site.uz/kurs': `<!doctype html><title>Курсы шитья</title><meta name="description" content="Школа &amp; ателье"><meta name="viewport" content="width=device-width">
      <script>var hidden = "не видно";</script><style>.a{}</style><noscript>включите JavaScript</noscript><script type="application/ld+json">{"price": "900000"}</script>
      <div class="[&>li]:mt-2"><a href="/narx?x=1">Цены</a><a href="https://other.uz/">Чужое</a></div><p>Учим <b>шить</b> с нуля: группы по восемь человек, машины и ткань наши, а занятия три раза в неделю.
      <table><tr><th>Курс</th><th>Цена</th></tr><tr><td>Полный</td><td>2&nbsp;400 000 сум</td></tr></table><p>${'Отзывы учеников. '.repeat(8)}`,
    'https://app.uz/': '<title>Курсы</title><div id="root"></div><script type="module" src="/a.js"></script><script src="https://ads.example.com/b.js"></script>',
    'https://app.uz/a.js': { type: 'text/javascript', body: 'var a="flex items-center gap-2",b=\'x\';j("h1",{children:"Gul bezash san\'ati"}),j(P,{price:"350 000 so‘m",d:"M12 2L2 7l10 5"})' },
    'https://old.uz/': { type: 'text/html; charset=windows-1251', body: Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]) },
    'https://short.uz/x': { status: 302, location: 'https://site.uz/table.csv' },
    'https://site.uz/table.csv': { type: 'text/csv', body: 'Имя,Оплата\nНаргиза,900000' },
  });
  const { text } = await readPage('https://site.uz/kurs');
  assert.match(text, /^description: Школа & ателье\n\{"price": "900000"\}\n\nКурсы шитья\nЦены Чужое\nУчим шить с нуля: .*\nКурс \| Цена\nПолный \| 2 400 000 сум\nОтзывы/);
  assert.match(text, /Другие страницы этого сайта:\nЦены: \/narx$/);
  assert.doesNotMatch(text, /не видно|включите|viewport|mt-2/);
  assert.deepEqual(await readPage('https://app.uz/'), { url: 'https://app.uz/', text: "Курсы\n\nGul bezash san'ati\n350 000 so‘m", isCode: true });
  assert.equal((await readPage('https://old.uz/')).text, 'Привет');
  assert.deepEqual(await readPage('https://short.uz/x'), { url: 'https://site.uz/table.csv', text: 'Имя,Оплата\nНаргиза,900000' });
});

test('страница: огромная и нарочно запутанная сервер не вешает', async (t) => {
  serve(t, {
    'https://long.uz/': `${' '.repeat(64 * 1024 - 3)}граница частей`,
    'https://deep.uz/': `Начало${'<b>'.repeat(1024 * 1024)}`,
    'https://meta.uz/': `${Array.from({ length: 40000 }, (_, i) => `<meta name="title${i}" content="${i} ${'а'.repeat(900)}">`).join('')}Слова`,
  });
  const startedAt = performance.now();
  assert.equal((await readPage('https://long.uz/')).text, 'граница частей');
  assert.match((await readPage('https://deep.uz/')).text, /^Начало<?$/); // остановились посреди тега
  assert.ok((await readPage('https://meta.uz/')).text.length < 10000);
  assert.ok(performance.now() - startedAt < 5000);
});

test('страница: внутрь сервера по ссылке не попасть', async (t) => {
  const inside = ['127.0.0.1', '10.0.1.5', '172.17.0.2', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::ffff:10.0.0.1', 'fe80::1', 'fd00::2', '64:ff9b::a00:1', '2002:a00:1::', '2001:db8::1'];
  const outside = ['104.21.5.5', '8.8.8.8', '172.32.0.1', '2606:4700::6810:84e5'];
  const check = (address) => isOutside({ address, family: address.includes(':') ? 6 : 4 });
  assert.deepEqual([...inside, ...outside].filter(check), outside);
  const sites = (...links) => links.map((link) => isSite(new URL(link)));
  assert.deepEqual(sites('https://site.uz/', 'http://site.uz:80/'), [true, true]);
  assert.ok(!sites('http://localhost/', 'http://db/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.0.0.1./', 'http://[::1]/', 'http://site.uz:5432/', 'https://a:b@site.uz/', 'ftp://site.uz/', 'file:///etc/passwd').some(Boolean));

  // честный адрес переадресует внутрь: дальше не идём
  const asked = serve(t, { 'https://trap.uz/': { status: 302, location: 'http://169.254.169.254/latest' }, 'https://loop.uz/': { status: 302, location: 'https://loop.uz/' } });
  await assert.rejects(readPage('https://trap.uz/'), /не сайт/);
  await assert.rejects(readPage('https://loop.uz/'), /переходов/);
  assert.deepEqual([asked[0], asked.length], ['https://trap.uz/', 7]);
});

test('страница: имя сайта указывает внутрь сервера — не соединяемся', async (t) => {
  t.mock.method(dns, 'lookup', (host, options, done) => done(null, [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.7', family: 4 }]));
  await assert.rejects(readPage('https://inside.example.com/'), /не из интернета/);
});
