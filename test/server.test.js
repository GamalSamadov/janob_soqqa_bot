// API, бот и расписание вместе с базой. Нужна пустая локальная база, таблицы тест создаст сам:
// TEST_DATABASE_URL=postgresql://localhost/soqqa_test npm test
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');

if (!process.env.TEST_DATABASE_URL) {
  test('API и бот', { skip: 'не указан TEST_DATABASE_URL' }, () => {});
  return;
}

const { initData } = require('./telegram');
const { TZ, today, telegram, urlOf, person, open, balances, message, block, say, press, buttons, button, edited, runAt } = require('./app');
const config = require('../src/config/default');
const { prisma } = require('../src/database/connection');
const { WEBHOOK_PATH, webhookSecret } = require('../src/app');
const { LANGUAGES } = require('../src/i18n');
const h = require('../src/core/helpers');

const pay = { title: 'Аренда дома', amount: 3000000, period: 'month', nextDue: today };
// курсы из миграции
const USD = 12303.85;
const UAH = 271.56;
const EUR = 13049.46;

// ── API ──
test('без подписи Telegram данные не отдаём', async () => {
  const me = person();
  assert.equal((await me.get('/state', { Authorization: '' })).status, 401);
  assert.equal((await me.get('/state', { Authorization: `tma ${initData(me.id, { botId: '1' })}` })).status, 401);
  assert.equal((await me.get('/state', { Authorization: `tma ${initData(me.id).replace('auth_date=1', 'auth_date=2')}` })).status, 401);
});

test('бот личный: чужие не попадают ни в приложение, ни в бот, ни в базу', async () => {
  const stranger = person({ stranger: true });
  const { status, body } = await stranger.get('/state');
  assert.deepEqual([status, body], [403, { error: LANGUAGES.ru.closed(stranger.id) }]);
  assert.equal((await stranger.post('/records', { kind: 'extra', amount: 1 })).status, 403);
  for (const text of ['/start', 'бензин 120к']) {
    const [refusal, ...rest] = await say(stranger.id, text, 'uz');
    assert.deepEqual([refusal.text, refusal.reply_markup, rest], [LANGUAGES.uz.closed(stranger.id), undefined, []]);
  }
  assert.deepEqual(await block(stranger.id), []);
  assert.equal(await stranger.row(), null);
});

test('список ID пуст: пускаем только владельца из базы. Убрали из списка: бот больше не пишет', async () => {
  const [me, other] = [person(), person()];
  for (const { state } of [me, other]) await state();
  await prisma.user.update({ where: { telegramId: BigInt(me.id) }, data: { isOwner: true } });
  const asks = (id) => runAt({ reminderTime: h.nowHM(TZ), lastReminderDate: null }, id);
  assert.deepEqual([(await asks(me.id)).length, (await asks(other.id)).length], [1, 1]);

  const { allowedIds } = config;
  config.allowedIds = [];
  try {
    assert.deepEqual([(await me.get('/state')).status, (await other.get('/state')).status], [200, 403]);
    assert.deepEqual([(await asks(me.id)).length, (await asks(other.id)).length], [1, 0]);
    config.allowedIds = [String(other.id)];
    assert.deepEqual([(await me.get('/state')).status, (await other.get('/state')).status], [403, 200]);
    assert.deepEqual([(await asks(me.id)).length, (await asks(other.id)).length], [0, 1]);
  } finally {
    config.allowedIds = allowedIds;
  }
});

test('новый пользователь: пусто, вопрос в 20:00, часовой пояс из телефона', async () => {
  const me = person();
  const { body } = await me.get('/state', { 'X-Timezone': 'Europe/Istanbul' });
  assert.deepEqual([body.accounts, body.balance, body.unassigned], [[], 0, []]);
  assert.deepEqual(body.month.sums, { income: 0, loan: 0, lent: 0, returned: 0, fixed: 0, debt: 0, vital: 0, extra: 0, goal: 0, invest: 0, frozen: 0 });
  assert.deepEqual(body.settings, { language: 'ru', currency: 'UZS', reminderTime: '20:00', remindersOn: true, assistantName: 'Janob Soqqa', assistantVoice: 'male', freezePercent: 50 });
  const turkey = { id: 'TR', name: 'Турция' };
  assert.deepEqual([body.memory, body.place], [[], { phone: turkey, country: turkey, currency: { id: 'TRY', name: 'турецкая лира' } }]);
  assert.equal((await me.row()).timezone, 'Europe/Istanbul');
  await me.get('/state', { 'X-Timezone': 'Nowhere/City' });
  assert.equal((await me.row()).timezone, 'Europe/Istanbul');
});

test('где он сейчас: можно поправить, но переехал — снова по телефону', async () => {
  const me = person();
  const place = async (fields) => {
    const { body } = await me.patch('/settings', fields);
    return [body.place.country.id, body.place.currency.id];
  };
  assert.deepEqual(await place({}), ['UZ', 'UZS']);
  assert.deepEqual(await place({ country: 'TR' }), ['TR', 'TRY']);
  assert.deepEqual(await place({ language: 'uz' }), ['TR', 'TRY']);
  assert.deepEqual(await place({ country: '' }), ['UZ', 'UZS']);
  await place({ country: 'TR' });
  assert.equal((await me.get('/state', { 'X-Timezone': 'Europe/Berlin' })).body.place.country.id, 'DE');
  assert.deepEqual(await place({ country: 'Турция' }), ['UZ', 'UZS']);
  const { body: countries } = await me.get('/countries');
  assert.deepEqual(countries.find(({ id }) => id === 'AE'), { id: 'AE', name: 'Birlashgan Arab Amirliklari' });
});

test('несколько месяцев вместе: записи и переводы с первого дня по последний', async () => {
  const me = person();
  const [last, middle, first, before] = [1, 2, 3, 4].map((ago) => h.addDays(h.monthStart(today), -30 * ago - 1).slice(0, 7));
  const ids = await open(me, { title: 'Uzcard', balance: 1000 }, { title: 'Наличные', kind: 'cash', balance: 0 });
  for (const [amount, date] of [[1, `${before}-28`], [10, `${first}-01`], [100, `${middle}-15`], [1000, h.monthEnd(`${last}-01`)], [10000, today]]) await me.post('/records', { kind: 'extra', amount, date });
  await me.post('/transfers', { fromId: ids.Uzcard, toId: ids['Наличные'], sent: 5, date: `${middle}-02` });
  const seen = ({ month: { month, until, sums, transfers } }) => [month, until, sums.extra, transfers.length];

  const state = await me.state(first, last);
  assert.deepEqual(seen(state), [first, last, 1110, 1]);
  assert.deepEqual(state.month.items.map(({ value }) => value), [1000, 100, 10]);
  assert.deepEqual(state.months, [before, first, middle, last, today.slice(0, 7)]);
  assert.deepEqual(seen(await me.state(middle, middle)), [middle, middle, 100, 1]);
  assert.deepEqual(seen(await me.state(before, today.slice(0, 7))), [before, today.slice(0, 7), 11111, 1]);
  // последний месяц раньше первого или вовсе не месяц: показываем один
  assert.deepEqual(seen(await me.state(middle, before)), [middle, middle, 100, 1]);
  assert.deepEqual(seen(await me.state(first, '2099-13')), [first, first, 10, 0]);
  assert.deepEqual(seen(await me.state('всё', last)), [today.slice(0, 7), today.slice(0, 7), 10000, 0]);
  // после записи остаётся тот же период
  assert.deepEqual(seen((await me.post(`/records?month=${first}&until=${last}`, { kind: 'extra', amount: 2, date: `${first}-02` })).body), [first, last, 1112, 1]);
});

// ── Счета ──
test('остаток счёта считается от названной суммы', async () => {
  const me = person();
  await me.post('/records', { kind: 'extra', amount: 70000 });
  await open(me, { title: 'Uzcard', digits: '8600 1234 5678 4455', balance: 5000000 });
  let state = await me.state();
  const { id, ...card } = state.accounts[0];
  assert.deepEqual(card, { title: 'Uzcard', kind: 'card', currency: 'UZS', digits: '4455', tone: 0, position: null, picture: null, isMain: true, balance: 5000000, frozen: 0, worth: 5000000 });

  await me.post('/records', { kind: 'income', amount: 1000000 });
  await me.post('/records', { kind: 'vital', amount: 200000 });
  await me.post('/records', { kind: 'invest', amount: 300000 });
  // задним числом: эти деньги ушли до пересчёта, остаток не меняется
  await me.post('/records', { kind: 'extra', amount: 999, date: h.addDays(today, -40) });
  state = await me.state();
  assert.deepEqual([state.balance, state.accounts[0].balance], [5500000, 5500000]);
  assert.equal(state.total.sums.invest, 300000);
  assert.equal(state.month.sums.income, 1000000);
  assert.equal(state.month.sums.extra, 70000);
  assert.equal((await me.state(h.addDays(today, -40).slice(0, 7))).month.sums.extra, 999);

  // пересчитал деньги: дальше считаем от новой суммы. Валюту счёта не меняем
  state = (await me.put(`/accounts/${id}`, { title: 'Humo', balance: 100, currency: 'USD' })).body;
  assert.deepEqual([state.accounts[0].title, state.accounts[0].balance, state.accounts[0].currency], ['Humo', 100, 'UZS']);
});

test('счета в разных валютах: у каждого свой остаток, итоги в сумах по курсу', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 1000000 }, { title: 'ФОП', currency: 'UAH', balance: 5000 }, { title: 'Доллары', kind: 'cash', currency: 'USD', balance: 300.5 });
  await me.post('/records', { kind: 'income', amount: 1000.55, currency: 'UAH', accountId: ids['ФОП'] });
  await me.post('/records', { kind: 'extra', amount: 20, currency: 'USD', accountId: ids['Доллары'] });
  let state = await me.state();
  assert.deepEqual(balances(state), { Uzcard: 1000000, 'ФОП': 6000.55, 'Доллары': 280.5 });
  assert.equal(state.balance, 1000000 + Math.round(6000.55 * UAH) + Math.round(280.5 * USD));
  assert.deepEqual([state.month.sums.income, state.month.sums.extra], [Math.round(1000.55 * UAH), Math.round(20 * USD)]);

  // заплатили долларами с сумовой карты: ушло по курсу, а сколько это было — в комментарии
  state = (await me.post('/records', { kind: 'extra', amount: 2, currency: 'USD', accountId: ids.Uzcard, note: 'iCloud' })).body;
  assert.equal(balances(state).Uzcard, 1000000 - Math.round(2 * USD));
  assert.equal(state.month.items[0].note, 'iCloud, 2 $');

  // курс изменился: правка суммы не пересчитывает старую запись по новому курсу
  const { id } = state.month.items.find((item) => item.kind === 'income');
  await prisma.transaction.update({ where: { id }, data: { amount: 1000.55 * 300 } });
  state = (await me.put(`/records/${id}`, { kind: 'income', amount: 2000, currency: 'UAH', accountId: ids['ФОП'] })).body;
  assert.equal(state.month.sums.income, 600000);
});

test('расход без счёта уходит с основного, а доход ждёт ответа', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard' }, { title: 'Humo', isMain: true }, { title: 'ФОП', currency: 'UAH' });
  let state = await me.state();
  assert.deepEqual(state.accounts.map((a) => [a.title, a.isMain]), [['Humo', true], ['Uzcard', false], ['ФОП', false]]);
  await me.post('/records', { kind: 'extra', amount: 1000, currency: 'UZS' });
  await me.post('/records', { kind: 'extra', amount: 100, currency: 'UAH' });
  await me.post('/records', { kind: 'income', amount: 50, currency: 'UAH' });
  state = (await me.post('/records', { kind: 'income', amount: 7000 })).body;
  assert.deepEqual(balances(state), { Humo: -1000, Uzcard: 0, 'ФОП': -50 });
  assert.deepEqual(state.unassigned.map((item) => item.value), [7000]);
  const [{ id }] = state.unassigned;
  // валюту не назвали, поэтому 7000 — это валюта выбранного счёта
  state = (await me.post(`/records/${id}/account`, { accountId: ids['ФОП'] })).body;
  assert.deepEqual([balances(state)['ФОП'], state.unassigned], [6950, []]);
});

test('любая валюта: счёт в дирхамах, тенге без копеек, динары в тысячных, неизвестную не берём', async () => {
  const me = person();
  const ids = await open(me, { title: 'ENBD', currency: 'AED', balance: 1000.5 }, { title: 'Kaspi', currency: 'KZT', balance: 50000.4 }, { title: 'Dinar', kind: 'cash', currency: 'KWD', balance: 1.2345 });
  let state = await me.state();
  assert.deepEqual(balances(state), { ENBD: 1000.5, Kaspi: 50000, Dinar: 1.235 });
  assert.deepEqual(state.currencies.own.map(({ id }) => id), ['UZS', 'USD', 'EUR', 'KZT', 'AED', 'KWD']);
  assert.equal(state.currencies.own.length + state.currencies.other.length, Object.keys(state.rates).length);
  // заплатили дирхамами с карты в тенге: сколько это было, видно в комментарии
  state = (await me.post('/records', { kind: 'extra', amount: 36.7, currency: 'AED', accountId: ids.Kaspi, note: 'обед' })).body;
  const [item] = state.month.items;
  assert.deepEqual([item.currency, item.note, item.value], ['KZT', 'обед, 36,70 AED', Math.round((36.7 * state.rates.AED) / state.rates.KZT)]);
  assert.equal((await me.post('/records', { kind: 'extra', amount: 5, currency: 'XYZ' })).status, 400);
  state = (await me.patch('/settings', { currency: 'AED' })).body;
  assert.equal(state.month.sums.extra, Math.round((item.value * state.rates.KZT * 100) / state.rates.AED) / 100);
});

test('мимо своих счетов: запись есть, а остатки прежние, и о счёте не спрашиваем', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 1000000 }, { title: 'Humo', balance: 5 });
  let state = (await me.post('/records', { kind: 'vital', amount: 300000, currency: 'UZS', accountId: 0, note: 'заплатил брат' })).body;
  const [item] = state.month.items;
  assert.deepEqual([balances(state).Uzcard, state.month.sums.vital, item.accountId, item.outside], [1000000, 300000, null, true]);
  // поправили сумму — по-прежнему мимо счетов, а назвали счёт — деньги ушли с него
  const edit = async (fields) => (await me.put(`/records/${item.id}`, { kind: 'vital', amount: 200000, currency: 'UZS', accountId: 0, ...fields })).body;
  state = await edit({});
  assert.deepEqual([balances(state).Uzcard, state.month.items[0].outside], [1000000, true]);
  state = await edit({ accountId: Uzcard });
  assert.deepEqual([balances(state).Uzcard, state.month.items[0].outside], [800000, false]);
  state = (await me.post('/records', { kind: 'income', amount: 7, currency: 'UZS', accountId: 0 })).body;
  assert.deepEqual([state.unassigned, state.month.sums.income], [[], 7]);
});

test('вернули за покупку: деньги пришли, но это не доход', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 1000 });
  let state = (await me.post('/records', { kind: 'returned', amount: 200, currency: 'UZS', accountId: Uzcard, note: 'кроссовки' })).body;
  const [{ id, title, note }] = state.month.items;
  assert.deepEqual([title, note, balances(state).Uzcard, state.month.sums.income, state.month.sums.returned], ['Возврат', 'кроссовки', 1200, 0, 200]);
  state = (await me.put(`/records/${id}`, { kind: 'returned', amount: 150, currency: 'UZS', accountId: Uzcard, note })).body;
  assert.equal(balances(state).Uzcard, 1150);
  // рассчитался по долгу, о котором не говорил
  state = (await me.post('/records', { kind: 'debt', amount: 50, currency: 'UZS', accountId: Uzcard })).body;
  assert.deepEqual([state.month.sums.debt, balances(state).Uzcard], [50, 1100]);
});

test('перевод и обмен: не доход и не расход', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 2000000 }, { title: 'Наличные', kind: 'cash' }, { title: 'Доллары', kind: 'cash', currency: 'USD' });
  await me.post('/transfers', { fromId: ids.Uzcard, toId: ids['Наличные'], sent: 500000 });
  let state = (await me.post('/transfers', { fromId: ids.Uzcard, toId: ids['Доллары'], sent: 1230385 })).body;
  assert.deepEqual(balances(state), { Uzcard: 269615, 'Наличные': 500000, 'Доллары': 100 });
  assert.deepEqual([state.month.sums.income, state.month.items.length], [0, 0]);
  const [{ id, ...exchange }] = state.month.transfers;
  assert.deepEqual([exchange.fromId, exchange.toId, exchange.sent, exchange.received, exchange.date], [ids.Uzcard, ids['Доллары'], 1230385, 100, today]);

  state = (await me.put(`/transfers/${id}`, { fromId: ids.Uzcard, toId: ids['Доллары'], sent: 1250000, received: 101.5 })).body;
  assert.deepEqual([balances(state).Uzcard, balances(state)['Доллары']], [250000, 101.5]);
  assert.equal(balances((await me.del(`/transfers/${id}`)).body)['Доллары'], 0);
  assert.equal((await me.post('/transfers', { fromId: ids.Uzcard, toId: ids.Uzcard, sent: 1 })).status, 400);
});

test('закрытый счёт: записи остаются, основным становится другой', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 1000 }, { title: 'Доллары', currency: 'USD', balance: 5 });
  await me.post('/records', { kind: 'extra', amount: 100, currency: 'UZS', accountId: ids.Uzcard, title: 'Кот' });
  await me.post('/payments', { ...pay, accountId: ids.Uzcard });
  let state = (await me.del(`/accounts/${ids.Uzcard}`)).body;
  assert.deepEqual(state.accounts.map((a) => [a.title, a.isMain]), [['Доллары', true]]);
  assert.deepEqual([state.month.sums.extra, state.month.items[0].accountId], [100, ids.Uzcard]);
  assert.deepEqual([state.payments[0].accountId, state.payments[0].currency], [null, 'UZS']);
  // поправить старую запись всё ещё можно, а новую на закрытый счёт — нет
  const [{ id }] = state.month.items;
  assert.equal((await me.put(`/records/${id}`, { kind: 'extra', amount: 200, currency: 'UZS', accountId: ids.Uzcard })).status, 200);
  assert.equal((await me.post('/records', { kind: 'extra', amount: 1, accountId: ids.Uzcard })).status, 404);
  // платёж в сумах уйдёт с долларового счёта по курсу
  state = (await me.post(`/payments/${state.payments[0].id}/pay`, { due: today })).body;
  assert.equal(balances(state)['Доллары'], Math.round((5 - 3000000 / USD) * 100) / 100);
  assert.equal(state.month.items[0].note, '3 000 000 сум');
});

test('платёж и цель в своей валюте', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 100000000 }, { title: 'Доллары', currency: 'USD', balance: 3000 });
  // с какого счёта платим, решаем при оплате, а не когда заводим платёж
  let state = (await me.post('/payments', { title: 'Аренда', amount: 500.5, currency: 'USD', period: 'month', nextDue: today, accountId: ids['Доллары'] })).body;
  const [{ id: rent, ...payment }] = state.payments;
  assert.deepEqual([payment.currency, payment.accountId], ['USD', null]);
  state = (await me.post(`/payments/${rent}/pay`, { due: today, accountId: ids['Доллары'] })).body;
  assert.deepEqual([balances(state)['Доллары'], state.month.sums.fixed], [2499.5, Math.round(500.5 * USD)]);
  state = (await me.post(`/payments/${rent}/pay`, { due: state.payments[0].nextDue, accountId: ids.Uzcard })).body;
  assert.deepEqual([balances(state).Uzcard, state.month.items[0].note], [100000000 - Math.round(500.5 * USD), '500,50 $']);

  const [{ id }] = (await me.post('/goals', { title: 'MacBook', amount: 2000, currency: 'USD' })).body.goals;
  await me.post('/records', { kind: 'goal', goalId: id, amount: 500, currency: 'USD', accountId: ids['Доллары'] });
  state = (await me.post('/records', { kind: 'goal', goalId: id, amount: 1230385, currency: 'UZS', accountId: ids.Uzcard })).body;
  assert.deepEqual([state.goals[0].saved, state.goals[0].currency], [600, 'USD']);
  state = (await me.post(`/goals/${id}/done`)).body;
  assert.deepEqual([state.goals[0].done, state.goals[0].saved, balances(state)['Доллары']], [true, 2000, 599.5]);
});

test('общие суммы — в той валюте, которую выбрали', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 10 * USD }, { title: 'Ziraat', currency: 'TRY', balance: 0 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 100 });
  await me.post('/records', { kind: 'income', title: 'Клиент', amount: 50.25, currency: 'USD', accountId: ids['Наличные'] });
  await me.post('/records', { kind: 'vital', title: 'Бензин', amount: 2 * USD, accountId: ids.Uzcard });
  await me.post('/debts', { title: 'Акмаль', amount: 20 * USD, currency: 'UZS' });
  await me.post('/debts', { title: 'Банк', amount: 30, currency: 'USD' });
  // записано вчерашним курсом: доллары остаются долларами, остальное считаем из сумов того дня
  await prisma.transaction.updateMany({ where: { user: { telegramId: BigInt(me.id) }, currency: 'USD' }, data: { amount: 1 } });

  const { status, body: state } = await me.patch('/settings', { currency: 'USD' });
  assert.deepEqual([status, state.settings.currency, state.settings.language], [200, 'USD', 'ru']);
  assert.equal(state.balance, 158.25);
  assert.deepEqual(state.accounts.map(({ title, balance, worth }) => [title, balance, worth]), [['Uzcard', 98431, 8], ['Ziraat', 0, 0], ['Наличные', 150.25, 150.25]]);
  assert.deepEqual([state.month.sums.income, state.month.sums.vital, state.total.sums.income], [50.25, 2, 50.25]);
  assert.deepEqual(state.month.items.map(({ title, value, currency, amount }) => [title, value, currency, Math.round(amount * 100) / 100]), [
    ['Бензин', Math.round(2 * USD), 'UZS', 2], ['Клиент', 50.25, 'USD', 50.25],
  ]);

  // бот считает в той же валюте
  const [today_] = await say(me.id, '/today');
  assert.match(today_.text, /Бензин: −24 608 сум\nКлиент: \+50,25 \$\n\nДоход: <b>50,25 \$<\/b>\nРасходы: <b>2 \$<\/b>\nОсталось: <b>≈ 158,25 \$<\/b>/);
  assert.match((await say(me.id, '/week'))[0].text, /Важное: 2 \$, 100%/);
  assert.match((await say(me.id, '/debts'))[0].text, /Всего: <b>≈ 50 \$<\/b>/);
  assert.match((await say(me.id, '/accounts'))[0].text, /Uzcard: <b>98 431 сум<\/b>[^]*Всего: <b>≈ 158,25 \$<\/b>/);

  assert.equal((await me.patch('/settings', { currency: 'XXX' })).body.settings.currency, 'USD');
  assert.equal((await me.patch('/settings', { currency: 'UZS' })).body.month.sums.vital, Math.round(2 * USD));
});

// ── Записи, платежи, цели ──
test('итог за всё время: все годы вместе, по названиям', async () => {
  const me = person();
  const { categories, payments: [payment] } = (await me.post('/payments', pay)).body;
  const { id: categoryId } = categories.find((c) => c.name === 'Зарплата');
  await me.post('/records', { kind: 'income', categoryId, amount: 5000000, date: h.addDays(today, -800) });
  await me.post('/records', { kind: 'income', categoryId, amount: 6000000 });
  await me.post('/records', { kind: 'invest', amount: 100000, date: h.addDays(today, -400) });
  // удалённый платёж остаётся в истории под своим названием
  await me.post(`/payments/${payment.id}/pay`, { due: today });
  await me.del(`/payments/${payment.id}`);
  // запись прежней версии сервера, без группы
  await prisma.transaction.create({ data: { userId: (await me.row()).id, type: 'EXPENSE', amount: 7, date: today } });
  await person().post('/records', { kind: 'income', amount: 999 });

  const { total } = await me.state();
  assert.deepEqual(total.sums, { income: 11000000, loan: 0, lent: 0, returned: 0, fixed: 3000000, debt: 0, vital: 0, extra: 7, goal: 0, invest: 100000, frozen: 0 });
  assert.deepEqual(total.items.sort((a, b) => b.amount - a.amount), [
    { kind: 'income', frozen: false, title: 'Зарплата', amount: 11000000 },
    { kind: 'fixed', frozen: false, title: 'Аренда дома', amount: 3000000 },
    { kind: 'invest', frozen: false, title: 'Инвестиции', amount: 100000 },
    { kind: 'extra', frozen: false, title: 'Необязательное', amount: 7 },
  ]);
});

test('плохие данные не принимаем', async () => {
  const me = person();
  const bad = async (path, body) => assert.equal((await me.post(path, body)).status, 400, JSON.stringify(body));
  await bad('/records', { kind: 'constructor', amount: 1 });
  await bad('/records', { kind: 'extra', amount: 0 });
  await bad('/records', { kind: 'extra', amount: -5 });
  await bad('/records', { kind: 'extra', amount: 1e13 });
  await bad('/records', { kind: 'extra', amount: 5, date: h.addDays(today, 1) });
  await bad('/records', { kind: 'extra', amount: 5, date: '2026-02-31' });
  await bad('/payments', { ...pay, title: ' ' });
  await bad('/payments', { ...pay, period: 'day' });
  await bad('/payments', { ...pay, nextDue: 'завтра' });
  await bad('/payments', { ...pay, auto: true, nextDue: h.addDays(today, -1) });
  await bad('/goals', { title: 'MacBook', amount: 'много' });
  assert.equal((await me.patch('/settings', { reminderTime: '25:00' })).status, 400);
  await bad('/accounts', { title: ' ', currency: 'UZS' });
  await bad('/accounts', { title: 'Uzcard', currency: 'XXX' });
  await bad('/accounts', { title: 'Uzcard', currency: 'UZS', balance: 'abc' });
});

test('платёж: оплата, повтор, отмена, правка', async () => {
  const me = person();
  const [payment] = (await me.post('/payments', pay)).body.payments;
  const next = h.nextDue(today, { period: 'month', dueDay: Number(today.slice(8)) });

  assert.equal((await me.post(`/payments/${payment.id}/pay`, {})).status, 409);
  const answers = await Promise.all([1, 2, 3].map(() => me.post(`/payments/${payment.id}/pay`, { due: today })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409, 409]);

  let state = await me.state();
  assert.equal(state.payments[0].nextDue, next);
  assert.equal(state.month.sums.fixed, 3000000);
  assert.equal(state.month.items[0].title, 'Аренда дома');

  // поправили сумму — срок остаётся закрытым
  const { recordId: id } = answers.find((a) => a.status === 200).body;
  state = (await me.put(`/records/${id}`, { kind: 'fixed', paymentId: payment.id, amount: 3100000 })).body;
  assert.equal(state.payments[0].nextDue, next);
  assert.equal(state.month.sums.fixed, 3100000);

  // это был не платёж — срок снова открыт
  await me.put(`/records/${id}`, { kind: 'extra', amount: 3100000 });
  assert.equal((await me.state()).payments[0].nextDue, today);
  await me.put(`/records/${id}`, { kind: 'fixed', paymentId: payment.id, due: today, amount: 3100000 });
  assert.equal((await me.state()).payments[0].nextDue, next);

  await me.del(`/records/${id}`);
  state = await me.state();
  assert.equal(state.payments[0].nextDue, today);
  assert.equal(state.month.items.length, 0);
  assert.equal((await me.del(`/records/${id}`)).status, 404);

  // убрали платёж — прошлая оплата сохраняет название
  await me.post(`/payments/${payment.id}/pay`, { due: today });
  await me.del(`/payments/${payment.id}`);
  state = await me.state();
  assert.equal(state.payments.length, 0);
  assert.equal(state.month.items[0].title, 'Аренда дома');
  assert.equal((await me.put(`/records/${state.month.items[0].id}`, { kind: 'fixed', paymentId: payment.id, amount: 5 })).status, 200);
});

test('платёж на один раз: оплатили — больше не ждёт, удалили оплату — ждёт снова', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 9000000 });
  const [{ id, period }] = (await me.post('/payments', { title: 'Ремонт', amount: 900000, period: 'once', nextDue: today })).body.payments;
  assert.equal(period, 'once');
  const answers = await Promise.all([1, 2].map(() => me.post(`/payments/${id}/pay`, { due: today })));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
  let state = await me.state();
  assert.deepEqual([state.payments.length, state.month.sums.fixed, state.month.items[0].title], [0, 900000, 'Ремонт']);
  await me.del(`/records/${state.month.items[0].id}`);
  state = await me.state();
  assert.deepEqual([state.payments[0].nextDue, balances(state).Uzcard], [today, 9000000]);

  // о следующем разе бот не говорит: его не будет
  const [reply] = await say(me.id, 'Ремонт 900 000');
  assert.match(reply.text, /Ремонт: −900 000 сум/);
  assert.doesNotMatch(reply.text, /следующий платёж/);
  assert.equal((await me.state()).payments.length, 0);

  // само спишется тоже только один раз
  const [{ id: auto }] = (await me.post('/payments', { title: 'Домен', amount: 12000, period: 'once', nextDue: h.addDays(today, 1), auto: true })).body.payments;
  await prisma.payment.update({ where: { id: auto }, data: { nextDue: h.addDays(today, -14) } });
  await Promise.all([me.state(), me.state()]);
  assert.equal(await prisma.transaction.count({ where: { paymentId: auto } }), 1);
  assert.equal((await me.state()).payments.length, 0);
});

test('платёж с концом: рассрочка на несколько раз, потом её больше не ждут', async () => {
  const me = person();
  const week = (count) => h.addDays(today, 7 * count);
  let [payment] = (await me.post('/payments', { title: 'Рассрочка', amount: 100, period: 'week', nextDue: today, times: 3 })).body.payments;
  assert.deepEqual([payment.nextDue, payment.times], [today, 3]);
  const payNow = async () => (await me.post(`/payments/${payment.id}/pay`, { due: (await me.state()).payments[0].nextDue })).body;
  const times = ({ payments }) => payments.map(({ nextDue, times: left }) => [nextDue, left]);
  assert.deepEqual(times(await payNow()), [[week(1), 2]]);
  // дату сдвинули, а сколько раз осталось — нет
  [payment] = (await me.put(`/payments/${payment.id}`, { ...payment, nextDue: week(2), times: 2 })).body.payments;
  assert.deepEqual(times(await payNow()), [[week(3), 1]]);
  const last = await payNow();
  assert.deepEqual(times(last), []);
  // последнюю оплату удалили — ждёт снова
  assert.deepEqual(times((await me.del(`/records/${last.recordId}`)).body), [[week(3), 1]]);
  // конец убрали
  assert.deepEqual(times((await me.put(`/payments/${payment.id}`, { ...payment, nextDue: week(3), times: null })).body), [[week(3), null]]);

  // само списывается столько раз, сколько осталось, и не больше
  const [{ id }] = (await me.post('/payments', { title: 'Курс', amount: 5, period: 'week', nextDue: today, auto: true, times: 2 })).body.payments.filter(({ title }) => title === 'Курс');
  await prisma.payment.update({ where: { id }, data: { nextDue: week(-3), until: week(-2) } });
  await me.state();
  assert.equal(await prisma.transaction.count({ where: { paymentId: id } }), 3); // сегодняшнее и два пропущенных
  assert.ok(!(await me.state()).payments.some(({ title }) => title === 'Курс'));
});

test('правка платежа не сдвигает 31-е число', async () => {
  const me = person();
  await me.post('/payments', { ...pay, nextDue: '2027-01-31' });
  const [{ id }] = (await me.state()).payments;
  await prisma.payment.update({ where: { id }, data: { nextDue: '2027-02-28' } });
  await me.put(`/payments/${id}`, { ...pay, title: 'Дом', nextDue: '2027-02-28' });
  assert.equal((await prisma.payment.findUnique({ where: { id } })).dueDay, 31);
  await me.put(`/payments/${id}`, { ...pay, nextDue: '2027-02-15' });
  assert.equal((await prisma.payment.findUnique({ where: { id } })).dueDay, 15);
});

test('автосписание: записывается само, один раз за срок', async () => {
  const me = person();
  const { body } = await me.post('/payments', { title: 'iCloud', amount: 12000, period: 'week', nextDue: h.addDays(today, 1), auto: true });
  const [{ id }] = body.payments;
  await prisma.payment.update({ where: { id }, data: { nextDue: h.addDays(today, -14) } });
  await Promise.all([me.state(), me.state(), me.state()]);
  const rows = await prisma.transaction.findMany({ where: { paymentId: id }, orderBy: { date: 'asc' } });
  assert.deepEqual(rows.map((r) => [r.date, r.source]), [[h.addDays(today, -14), 'auto'], [h.addDays(today, -7), 'auto'], [today, 'auto']]);
  assert.equal((await me.state()).payments[0].nextDue, h.addDays(today, 7));

  // удалили запись — она не появляется снова
  await me.del(`/records/${rows[2].id}`);
  await me.state();
  assert.equal(await prisma.transaction.count({ where: { paymentId: id } }), 2);
});

test('цель: пополнить, купить, вернуть, удалить', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 20000000 });
  await me.post('/goals', { title: 'MacBook', amount: 15000000 });
  const [{ id }] = (await me.state()).goals;
  await me.post('/records', { kind: 'goal', goalId: id, amount: 5000000 });
  let state = await me.state();
  assert.equal(state.goals[0].saved, 5000000);
  assert.equal(state.balance, 15000000);

  assert.equal((await me.post(`/goals/${id}/done`)).status, 200);
  assert.equal((await me.post(`/goals/${id}/done`)).status, 404);
  state = await me.state();
  assert.deepEqual([state.goals[0].done, state.goals[0].saved, state.balance], [true, 15000000, 5000000]);
  assert.equal((await me.post('/records', { kind: 'goal', goalId: id, amount: 1 })).status, 404);

  await me.post(`/goals/${id}/reopen`);
  state = await me.state();
  assert.deepEqual([state.goals[0].done, state.goals[0].saved, state.balance], [false, 5000000, 15000000]);

  await me.del(`/goals/${id}`);
  state = await me.state();
  assert.deepEqual([state.goals.length, state.month.items.length, state.balance], [0, 0, 20000000]);
});

test('цели: порядок, срок и замороженное, которое со счёта не ушло', async () => {
  const me = person();
  const { Visa } = await open(me, { title: 'Visa', currency: 'USD', balance: 1000 });
  for (const [title, amount] of [['MacBook', 1500], ['Ray-Ban', 200], ['Отпуск', 90000]]) await me.post('/goals', { title, amount, currency: 'USD' });
  const ids = Object.fromEntries((await me.state()).goals.map(({ title, id }) => [title, id]));
  const seen = ({ accounts: [{ balance, frozen }] }) => [balance, frozen];
  const orderOf = ({ goals }) => goals.map(({ title }) => title);

  await me.post('/records', { kind: 'goal', goalId: ids.MacBook, amount: 300, currency: 'USD', accountId: Visa, date: h.addDays(today, -5) });
  // отложено раньше, чем пересчитан остаток, но деньги всё ещё на карте: вычитаем
  assert.deepEqual(seen(await me.state()), [700, 300]);
  // в банке 1100 вместе с замороженным
  let state = (await me.put(`/accounts/${Visa}`, { title: 'Visa', balance: 1100 })).body;
  assert.deepEqual(seen(state), [800, 300]);
  // записей пока мало: о сроке судить рано, но на что хватает, видно сразу
  assert.deepEqual(state.goals.map(({ title, days }) => [title, days]), [['MacBook', null], ['Ray-Ban', null], ['Отпуск', null]]);

  state = (await me.put('/goals', { order: [ids['Ray-Ban'], ids['Отпуск'], 1e9, ids.MacBook] })).body;
  assert.deepEqual(orderOf(state), ['Ray-Ban', 'Отпуск', 'MacBook']);
  assert.deepEqual(state.goals.map(({ days }) => days), [0, null, null]);
  // новая встаёт последней
  assert.equal(orderOf((await me.post('/goals', { title: 'iPhone', amount: 900, currency: 'USD' })).body).at(-1), 'iPhone');

  // доход десять дней назад: по нему видно, сколько остаётся за день
  await me.post('/records', { kind: 'income', amount: 1000, currency: 'USD', accountId: Visa, date: h.addDays(today, -9) });
  state = await me.state();
  assert.deepEqual([state.goals[0].days, state.goals[1].days > 800], [0, true]);

  state = (await me.post(`/goals/${ids.MacBook}/release`)).body;
  assert.deepEqual([seen(state), state.goals.find(({ title }) => title === 'MacBook').saved], [[1100, 0], 0]);
  assert.equal((await me.post('/goals/1/release')).status, 404);
  assert.equal((await person().post(`/goals/${ids.MacBook}/release`)).status, 404);
});

test('на цель в сумах откладывают доллары: последние сумы меньше цента, и копим уже на следующую', async () => {
  const me = person();
  const { Visa } = await open(me, { title: 'Visa', currency: 'USD', balance: 0 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 0 });
  const { rates } = await me.state();
  await me.post('/goals', { title: 'Ремонт', amount: Math.round(100 * rates.USD) + 40, currency: 'UZS' });
  await me.post('/goals', { title: 'Отпуск', amount: 900, currency: 'USD' });
  // куда пришёл доход, сказали потом: тогда половина его и откладывается
  const earn = async () => {
    const { unassigned: [{ id }] } = (await me.post('/records', { kind: 'income', amount: 1000, currency: 'USD' })).body;
    return me.post(`/records/${id}/account`, { accountId: Visa });
  };
  const saved = ({ goals }) => goals.map((goal) => goal.amount - goal.saved);
  assert.deepEqual(saved((await earn()).body), [40, 900]);
  const { status, body } = await earn();
  assert.deepEqual([status, saved(body)], [200, [40, 400]]);
});

// ── Долги ──
const debtOf = (state, title) => state.debts.find((debt) => debt.title === title);

test('долг: давний не меняет остаток, а новый приходит на счёт', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 1000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 50 });
  let state = (await me.post('/debts', { title: 'Банк', amount: 5000000, currency: 'UZS' })).body;
  assert.equal(state.balance, 1000000 + Math.round(50 * USD));
  state = (await me.post('/debts', { title: 'Акмаль', amount: 2000000, currency: 'UZS', accountId: Uzcard, due: h.addDays(today, 5) })).body;
  assert.equal(balances(state).Uzcard, 3000000);
  assert.deepEqual([state.month.sums.income, state.month.sums.loan], [0, 2000000]); // не доход
  assert.deepEqual(state.debts.map(({ title, amount, left, before, due, done }) => [title, amount, left, before, due, done]), [
    ['Акмаль', 2000000, 2000000, 0, h.addDays(today, 5), false], ['Банк', 5000000, 5000000, 5000000, null, false],
  ]);
  assert.equal(debtOf(state, 'Акмаль').items[0].title, 'Взято в долг (Акмаль)');

  // отдаём частями: последняя закрывает долг, лишний раз отдать нельзя
  const { id } = debtOf(state, 'Акмаль');
  const give = (amount) => me.post('/records', { kind: 'debt', debtId: id, amount, accountId: Uzcard });
  state = (await give(500000)).body;
  assert.deepEqual([debtOf(state, 'Акмаль').left, balances(state).Uzcard, state.month.sums.debt], [1500000, 2500000, 500000]);
  const both = await Promise.all([give(1500000), give(1500000)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  state = await me.state();
  assert.deepEqual([debtOf(state, 'Акмаль').done, debtOf(state, 'Акмаль').left, balances(state).Uzcard], [true, 0, 1000000]);

  // удалили последнюю оплату — долг снова открыт
  const last = debtOf(state, 'Акмаль').items.find((item) => item.value === 1500000);
  state = (await me.del(`/records/${last.id}`)).body;
  assert.deepEqual([debtOf(state, 'Акмаль').done, debtOf(state, 'Акмаль').left], [false, 1500000]);
  // вместе с долгом уходят и записи о нём
  state = (await me.del(`/debts/${id}`)).body;
  assert.deepEqual([state.debts.length, state.month.items.length, balances(state).Uzcard], [1, 0, 1000000]);
  assert.equal((await me.del(`/debts/${id}`)).status, 404);
});

test('дано в долг: на счёте денег меньше, но это не расход, а возврат не доход', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 5000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 50 });
  // давний долг: деньги ушли раньше, остатки счетов уже без них
  let state = (await me.post('/debts', { lent: true, title: 'Сестра', amount: 300, currency: 'USD' })).body;
  assert.deepEqual(balances(state), { Uzcard: 5000000, 'Наличные': 50 });
  state = (await me.post('/debts', { lent: true, title: 'Жасур', amount: 2000000, currency: 'UZS', accountId: Uzcard, due: h.addDays(today, 5) })).body;
  const { id, items: [given], ...debt } = debtOf(state, 'Жасур');
  assert.deepEqual([debt.lent, debt.left, debt.due, given.title, given.kind], [true, 2000000, h.addDays(today, 5), 'Дано в долг (Жасур)', 'lent']);
  assert.equal(balances(state).Uzcard, 3000000);
  const { lent, extra, debt: repaid } = state.month.sums;
  assert.deepEqual([lent, extra, repaid], [2000000, 0, 0]);

  // возвращают частями: деньги приходят на счёт, последняя часть закрывает долг
  const back = (fields) => me.post('/records', { kind: 'returned', debtId: id, accountId: Uzcard, ...fields });
  state = (await back({ amount: 500000 })).body;
  assert.deepEqual([debtOf(state, 'Жасур').left, balances(state).Uzcard, state.month.sums.returned, state.month.sums.income], [1500000, 3500000, 500000, 0]);
  // отдать то, что должны нам, нельзя, как и ещё раз взять у должника
  for (const kind of ['debt', 'loan']) assert.equal((await back({ kind, amount: 1 })).status, 404);
  const mine = (await me.post('/debts', { title: 'Банк', amount: 100, currency: 'UZS' })).body.debts.find(({ title }) => title === 'Банк');
  for (const kind of ['returned', 'lent']) assert.equal((await back({ kind, debtId: mine.id, amount: 1 })).status, 404);

  // срок переносят и после того, как он прошёл
  await prisma.debt.update({ where: { id }, data: { due: h.addDays(today, -3) } });
  state = (await me.put(`/debts/${id}`, { due: h.addDays(today, 7) })).body;
  assert.deepEqual([debtOf(state, 'Жасур').due, debtOf(state, 'Жасур').left], [h.addDays(today, 7), 1500000]);

  state = (await back({ kind: 'returned' })).body; // без суммы — всё, что осталось
  assert.deepEqual([debtOf(state, 'Жасур').done, balances(state).Uzcard], [true, 5000000]);
  // счетов в этой валюте нет или их несколько: куда пришли деньги, ещё спросим
  state = (await me.post('/records', { kind: 'returned', debtId: debtOf(state, 'Сестра').id, amount: 100, currency: 'EUR' })).body;
  assert.deepEqual(state.unassigned.map(({ title, kind }) => [title, kind]), [['Вернули долг (Сестра)', 'returned']]);
  assert.equal(debtOf(state, 'Сестра').left, Math.round((300 - (100 * EUR) / USD) * 100) / 100);

  // долг удалили вместе с записями: деньги снова на счёте, как будто их не давали
  state = (await me.del(`/debts/${id}`)).body;
  assert.equal(balances(state).Uzcard, 5000000);
});

test('должны за работу: когда заплатят, это доход, а не возврат', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 1000 });
  let state = (await me.post('/debts', { lent: true, earned: true, title: 'Клиент', amount: 500, currency: 'UZS' })).body;
  const { id, earned } = state.debts[0];
  assert.deepEqual([earned, balances(state).Uzcard, state.month.items], [true, 1000, []]);
  state = (await me.post('/records', { kind: 'returned', debtId: id, amount: 200, accountId: Uzcard })).body;
  assert.deepEqual([state.month.sums.income, state.month.sums.returned, state.debts[0].left, state.debts[0].items[0].kind], [200, 0, 300, 'income']);
  // часть уже пришла доходом: возвратом она не станет
  assert.equal((await me.put(`/debts/${id}`, { earned: false })).body.debts[0].earned, true);
  state = (await me.post('/records', { kind: 'income', debtId: id, accountId: Uzcard })).body;
  assert.deepEqual([state.debts[0].done, state.month.sums.income, balances(state).Uzcard], [true, 500, 1500]);

  // дал со счёта — это не за работу, даже если так отметили
  state = (await me.post('/debts', { lent: true, earned: true, title: 'Брат', amount: 100, currency: 'UZS', accountId: Uzcard })).body;
  assert.equal(debtOf(state, 'Брат').earned, false);
  // пока по долгу ничего не пришло, его можно поправить
  const { id: shop } = debtOf((await me.post('/debts', { lent: true, title: 'Магазин', amount: 100, currency: 'UZS' })).body, 'Магазин');
  assert.equal(debtOf((await me.put(`/debts/${shop}`, { earned: true })).body, 'Магазин').earned, true);

  // и бот говорит о нём как об оплате
  await prisma.debt.update({ where: { id: shop }, data: { due: h.addDays(today, 1) } });
  const [list] = await say(me.id, '/debts');
  assert.match(list.text, /Магазин: <b>100 сум<\/b>, заплатят завтра/);
});

test('долг в другой валюте: курс не открывает его заново', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 10000000 });
  let state = (await me.post('/debts', { title: 'Акмаль', amount: 300, currency: 'USD' })).body;
  const { id } = state.debts[0];
  // сумма в долларах, а списывается с карты в сумах
  state = (await me.post('/records', { kind: 'debt', debtId: id, amount: 100, currency: 'USD' })).body;
  assert.deepEqual([state.debts[0].left, balances(state).Uzcard, state.debts[0].items[0].note], [200, 10000000 - 100 * USD, '100 $']);
  // отдали сумами: считаем по курсу дня
  state = (await me.post('/records', { kind: 'debt', debtId: id, amount: 50 * USD, currency: 'UZS' })).body;
  assert.equal(state.debts[0].left, 150);
  const record = state.debts[0].items.find((item) => item.note === null);
  const edit = (fields) => me.put(`/records/${record.id}`, { kind: 'debt', debtId: id, amount: record.value, currency: 'UZS', date: record.date, ...fields });

  await prisma.rate.update({ where: { currency: 'USD' }, data: { value: 20000 } });
  try {
    assert.equal((await edit({ note: 'наличными' })).body.debts[0].left, 150);
    assert.equal((await edit({ amount: record.value * 2 })).body.debts[0].left, 100);
    state = (await me.post('/records', { kind: 'debt', debtId: id })).body; // без суммы — всё, что осталось
    assert.deepEqual([state.debts[0].left, state.debts[0].done, state.debts[0].items[0].value], [0, true, 2000000]);
  } finally {
    await prisma.rate.update({ where: { currency: 'USD' }, data: { value: USD } });
  }
  assert.equal((await me.state()).debts[0].done, true);

  // весь остаток, пересчитанный в другую валюту, закрывает долг целиком
  state = (await me.post('/debts', { title: 'Банк', amount: 5000000, currency: 'UZS' })).body;
  const bank = debtOf(state, 'Банк').id;
  state = (await me.post('/records', { kind: 'debt', debtId: bank, amount: Math.round((5000000 / USD) * 100) / 100, currency: 'USD' })).body;
  assert.deepEqual([debtOf(state, 'Банк').left, debtOf(state, 'Банк').done], [0, true]);
});

test('долг: правка, закрыть вручную и вернуть', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard' });
  assert.equal((await me.post('/debts', { title: ' ', amount: 1, currency: 'UZS' })).body.error, 'Напиши имя или название');
  assert.equal((await me.post('/debts', { title: 'А', amount: 0, currency: 'UZS' })).status, 400);
  assert.equal((await me.post('/debts', { title: 'А', amount: 1, currency: 'XXX' })).status, 400);
  assert.equal((await me.post('/debts', { title: 'А', amount: 1, currency: 'UZS', due: '2026-02-30' })).status, 400);

  let state = (await me.post('/debts', { title: 'Акмаль', amount: 500, currency: 'UZS' })).body;
  const { id } = state.debts[0];
  // пока записей нет, можно поменять и валюту
  state = (await me.put(`/debts/${id}`, { title: 'Акмаль ака', amount: 400, currency: 'USD', due: today })).body;
  assert.deepEqual([state.debts[0].title, state.debts[0].left, state.debts[0].currency, state.debts[0].due], ['Акмаль ака', 400, 'USD', today]);
  await me.post('/records', { kind: 'debt', debtId: id, amount: 100, currency: 'USD', accountId: Uzcard });
  state = (await me.put(`/debts/${id}`, { title: 'Акмаль', amount: 500, currency: 'UZS', due: '' })).body;
  assert.deepEqual([state.debts[0].amount, state.debts[0].left, state.debts[0].currency, state.debts[0].due], [500, 400, 'USD', null]);

  // отдан не со счёта: остаток не меняется
  const { balance } = state;
  state = (await me.post(`/debts/${id}/done`)).body;
  assert.deepEqual([state.debts[0].done, state.debts[0].left, state.balance], [true, 400, balance]);
  assert.equal((await me.post(`/debts/${id}/done`)).status, 404);
  // правка комментария не открывает закрытый долг
  const [item] = state.debts[0].items;
  state = (await me.put(`/records/${item.id}`, { kind: 'debt', debtId: id, amount: item.value, currency: item.currency, date: item.date, note: 'на карту' })).body;
  assert.equal(state.debts[0].done, true);
  assert.equal((await me.post(`/debts/${id}/reopen`)).body.debts[0].done, false);

  // взято по ошибке: удалили запись, и от долга ничего не осталось
  state = (await me.post('/debts', { title: 'Ошибка', amount: 700, currency: 'UZS', accountId: Uzcard })).body;
  state = (await me.del(`/records/${debtOf(state, 'Ошибка').items[0].id}`)).body;
  assert.deepEqual(state.debts.map((debt) => debt.title), ['Акмаль']);
});

test('своя категория: заводится по названию и исчезает вместе с последней записью', async () => {
  const me = person();
  await me.post('/records', { kind: 'income', amount: 1, title: 'Такси по вечерам' });
  await me.post('/records', { kind: 'income', amount: 2, title: 'такси по вечерам' });
  let state = await me.state();
  const own = state.categories.filter((c) => c.name === 'Такси по вечерам');
  assert.equal(own.length, 1);
  assert.equal(state.categories[0].name, 'Такси по вечерам');
  assert.ok(!(await person().state()).categories.some((c) => c.name === 'Такси по вечерам'));
  for (const item of state.month.items) await me.del(`/records/${item.id}`);
  state = await me.state();
  assert.ok(!state.categories.some((c) => c.name === 'Такси по вечерам'));
});

test('чужое не видно и не меняется', async () => {
  const me = person();
  const other = person();
  await me.post('/payments', pay);
  await me.post('/goals', { title: 'MacBook', amount: 100 });
  await me.post('/debts', { title: 'Акмаль', amount: 100, currency: 'UZS' });
  await me.post('/records', { kind: 'vital', amount: 5, title: 'Моё' });
  const own = await open(me, { title: 'Uzcard' }, { title: 'Humo' });
  await me.post('/transfers', { fromId: own.Uzcard, toId: own.Humo, sent: 5 });
  const mine = await me.state();
  const record = mine.month.items[0].id;
  const payment = mine.payments[0].id;
  const goal = mine.goals[0].id;
  const debt = mine.debts[0].id;
  const category = mine.categories.find((c) => c.name === 'Моё').id;
  const [account, second] = mine.accounts.map((a) => a.id);
  const transfer = mine.month.transfers[0].id;
  const theirs = Object.values(await open(other, { title: 'A' }, { title: 'B' }));

  const denied = async (promise) => assert.equal((await promise).status, 404);
  await denied(other.put(`/records/${record}`, { kind: 'extra', amount: 1 }));
  await denied(other.del(`/records/${record}`));
  await denied(other.post(`/records/${record}/account`, { accountId: theirs[0] }));
  await denied(me.post(`/records/${record}/account`, { accountId: theirs[0] }));
  await denied(me.post(`/payments/${payment}/pay`, { due: today, accountId: theirs[0] }));
  await denied(other.put(`/payments/${payment}`, pay));
  await denied(other.del(`/payments/${payment}`));
  await denied(other.post(`/payments/${payment}/pay`, { due: today }));
  await denied(other.put(`/goals/${goal}`, { title: 'x', amount: 1 }));
  await denied(other.del(`/goals/${goal}`));
  await denied(other.post(`/goals/${goal}/done`));
  await denied(other.post(`/goals/${goal}/reopen`));
  await denied(other.post('/records', { kind: 'fixed', paymentId: payment, due: today, amount: 1 }));
  await denied(other.post('/records', { kind: 'goal', goalId: goal, amount: 1 }));
  await denied(other.put(`/debts/${debt}`, { title: 'x', amount: 1 }));
  await denied(other.del(`/debts/${debt}`));
  await denied(other.post(`/debts/${debt}/done`));
  await denied(other.post(`/debts/${debt}/reopen`));
  await denied(other.post('/records', { kind: 'debt', debtId: debt, amount: 1 }));
  await denied(other.post('/debts', { title: 'x', amount: 1, currency: 'UZS', accountId: account }));
  await denied(other.post('/records', { kind: 'vital', categoryId: category, amount: 1 }));
  await denied(other.post('/records', { kind: 'extra', accountId: account, amount: 1 }));
  await denied(other.post('/payments', { ...pay, auto: true, accountId: account }));
  await denied(other.put(`/accounts/${account}`, { title: 'x', balance: 1 }));
  await denied(other.del(`/accounts/${account}`));
  await denied(other.post('/transfers', { fromId: theirs[0], toId: account, sent: 1 }));
  await denied(other.post('/transfers', { fromId: account, toId: second, sent: 1 }));
  await denied(other.put(`/transfers/${transfer}`, { fromId: theirs[0], toId: theirs[1], sent: 1 }));
  await denied(other.del(`/transfers/${transfer}`));
  assert.deepEqual(await me.state(), mine);
});

// ── Бот ──
test('бот: сообщения принимаются только от Telegram', async () => {
  const send = (secret) => fetch(urlOf(WEBHOOK_PATH), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: 1 }),
  });
  assert.equal((await send('wrong')).status, 401);
  assert.equal((await send(webhookSecret)).status, 200);
});

test('бот: ответ не ушёл, а запись одна: Telegram не должен присылать сообщение снова', async () => {
  const me = person();
  const deliver = () => fetch(urlOf(WEBHOOK_PATH), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': webhookSecret },
    body: JSON.stringify(message(me.id, { text: 'бензин 120к' })),
  });
  telegram.failWith = { error_code: 500, description: 'Internal Server Error' };
  const { status } = await deliver();
  telegram.failWith = null;
  assert.equal(status, 200);
  assert.equal((await me.state()).month.sums.vital, 120000);
});

test('бот: приветствие убирает старые кнопки', async () => {
  const me = person();
  const [hello, open] = await say(me.id, '/start');
  assert.deepEqual(hello.reply_markup, { remove_keyboard: true });
  assert.match(hello.text, /20:00/);
  assert.equal(buttons(open)[0].web_app.url, 'https://app.example');
  const replies = await say(me.id, '📊 Сегодня');
  assert.deepEqual(replies[0].reply_markup, { remove_keyboard: true });
  assert.match(replies[1].text, /Ничего не записано/);
});

test('бот: быстрая запись и отмена', async () => {
  const me = person();
  const [reply] = await say(me.id, 'бензин 120к, +3 млн зарплата');
  assert.match(reply.text, /Бензин: −120 000 сум\nЗарплата: \+3 000 000 сум/);
  assert.doesNotMatch(reply.text, /Осталось/);
  const [{ callback_data: undo }] = buttons(reply);
  const calls = await press(me.id, undo);
  assert.match(calls.at(-1).payload.text, /Отменено/);
  assert.equal((await me.state()).month.items.length, 0);
  assert.match((await press(me.id, undo)).at(-1).payload.text, /уже удалены/);
});

test('бот: одно число — спрашивает, что это', async () => {
  const me = person();
  await me.post('/payments', pay);
  const [question] = await say(me.id, '3000000');
  assert.equal(buttons(question).length, 6);
  const step = (await press(me.id, button(question, 'Платежи'))).find((c) => c.method === 'editMessageReplyMarkup');
  assert.deepEqual(buttons(step.payload).map((b) => b.text), ['Аренда дома', 'Другое']);
  const done = await press(me.id, buttons(step.payload)[0].callback_data);
  assert.match(done.at(-1).payload.text, /Аренда дома: −3 000 000 сум\n\nАренда дома, следующий платёж/);
  await press(me.id, button(question, 'Важное'));
  const { month } = await me.state();
  assert.deepEqual([month.sums.fixed, month.sums.vital], [3000000, 3000000]);
});

test('бот: запись дня в два шага', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 1000000 });
  assert.match((await say(me.id, '/checkin'))[0].text, /Сколько заработано сегодня/);
  assert.match((await say(me.id, 'не знаю'))[0].text, /Не вижу суммы/);
  assert.match((await say(me.id, '250к'))[0].text, /Сколько потрачено сегодня/);
  const [done] = await say(me.id, 'бензин 120к, маме 30к');
  assert.match(done.text, /день записан/);
  assert.match(done.text, /Семья, маме: −30 000 сум/);
  assert.match(done.text, /Осталось: <b>1 100 000 сум/);
  assert.equal((await me.row()).botState, null);
  assert.deepEqual((await me.row()).checkins, [today]);

  // кнопка под старым вопросом записывает за тот же день
  const yesterday = h.addDays(today, -1);
  await press(me.id, `ci:income:${yesterday}`);
  assert.match((await say(me.id, '0'))[0].text, /Сколько потрачено вчера/);
  await say(me.id, 'кофе 25к');
  assert.equal((await prisma.transaction.findFirst({ where: { amount: 25000, user: { telegramId: BigInt(me.id) } } })).date, yesterday);
});

test('бот: старый вопрос не превращает расход в доход', async () => {
  const me = person();
  await me.state();
  await prisma.user.update({ where: { telegramId: BigInt(me.id) }, data: { botState: `income:${today}:${Date.now() - 7 * 3600 * 1000}` } });
  assert.match((await say(me.id, 'обед 45к'))[0].text, /Записано/);
  await prisma.user.update({ where: { telegramId: BigInt(me.id) }, data: { botState: 'CHECKIN_INCOME' } });
  await say(me.id, 'обед 45к');
  assert.deepEqual((await me.state()).month.sums, { income: 0, loan: 0, lent: 0, returned: 0, fixed: 0, debt: 0, vital: 0, extra: 90000, goal: 0, invest: 0, frozen: 0 });
});

test('бот: доход без счёта — спрашивает, куда пришли деньги', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', digits: '4455', balance: 100000 }, { title: 'ФОП', currency: 'UAH' }, { title: 'Доллары', kind: 'cash', currency: 'USD' });
  const [reply] = await say(me.id, 'бензин 50к, зарплата 3 млн, клиент 200');
  assert.match(reply.text, /Бензин: −50 000 сум\nЗарплата: \+3 000 000 сум/);
  assert.match(reply.text, /Uzcard •• 4455: <b>50 000 сум<\/b>\n\n<b>Зарплата\. Куда пришли деньги\?/);
  assert.deepEqual(buttons(reply).map((b) => b.text), ['Uzcard •• 4455', 'ФОП', 'Доллары', 'Отменить']);

  // первый ответ — следующий вопрос в том же сообщении. «200» без валюты становится валютой счёта
  const next = edited(await press(me.id, button(reply, 'Uzcard •• 4455')));
  assert.match(next.text, /Uzcard •• 4455: <b>3 050 000 сум<\/b>\n\n<b>.*Куда пришли деньги/);
  const done = edited(await press(me.id, button(next, 'ФОП')));
  assert.match(done.text, /\+200 ₴/);
  assert.doesNotMatch(done.text, /Куда/);
  assert.deepEqual(balances(await me.state()), { Uzcard: 3050000, 'ФОП': 200, 'Доллары': 0 });

  // всё сообщение отменяется одной кнопкой
  const gone = (await press(me.id, button(done, 'Отменить'))).at(-1).payload.text;
  assert.equal(gone.split('\n').length, 4);
  assert.deepEqual(balances(await me.state()), { Uzcard: 100000, 'ФОП': 0, 'Доллары': 0 });
});

test('бот: счёт понятен из сообщения, а исправить его можно кнопкой', async () => {
  const me = person();
  await open(me, { title: 'Uzcard' }, { title: 'ФОП', currency: 'UAH' }, { title: 'Доллары', kind: 'cash', currency: 'USD', balance: 100 });
  // долларовый счёт один, поэтому вопроса нет
  assert.match((await say(me.id, 'клиент 300$'))[0].text, /\+300 \$\n\nДоллары: <b>400 \$/);
  assert.match((await say(me.id, 'зарплата 5000 на фоп'))[0].text, /Зарплата: \+5 000 ₴/);

  // миллионы без валюты — это сумы, даже если выбрали долларовый счёт
  const [question] = await say(me.id, 'зарплата 12303850');
  const saved = edited(await press(me.id, button(question, 'Доллары')));
  assert.match(saved.text, /Зарплата, 12 303 850 сум: \+1 000 \$/);

  const [coffee] = await say(me.id, 'кофе 27156');
  assert.match(coffee.text, /Uzcard: <b>−27 156 сум/);
  const list = (await press(me.id, button(coffee, 'Другой счёт'))).find((c) => c.method === 'editMessageReplyMarkup').payload;
  const moved = edited(await press(me.id, button(list, 'ФОП')));
  assert.match(moved.text, /27 156 сум: −100 ₴\n\nФОП: <b>4 900 ₴/);
  assert.deepEqual(balances(await me.state()), { Uzcard: 0, 'ФОП': 4900, 'Доллары': 1400 });

  // на вопрос «куда» можно ответить и словом
  await say(me.id, 'продал телефон 900к');
  await say(me.id, 'зарплата 900к');
  assert.match((await say(me.id, 'на uzcard'))[0].text, /\+900 000 сум\n\nUzcard: <b>/);
  const [list2] = await say(me.id, '/accounts');
  assert.match(list2.text, /Uzcard: <b>.* сум<\/b>\nФОП: <b>4 900 ₴<\/b>\nДоллары: <b>1 400 \$<\/b>\n\nВсего: <b>≈ /);
});

test('бот: долги', async () => {
  const me = person();
  const { Uzcard } = await open(me, { title: 'Uzcard', balance: 5000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 1000 });
  assert.match((await say(me.id, '/debts'))[0].text, /Долгов нет/);
  await me.post('/debts', { title: 'Акмаль', amount: 500, currency: 'USD', due: h.addDays(today, 1) });
  await me.post('/debts', { title: 'Банк', amount: 2000000, currency: 'UZS' });

  // долг в долларах, поэтому 200 без валюты — это доллары, и уходят они с долларового счёта
  const [reply] = await say(me.id, 'отдал Акмалю 200');
  assert.match(reply.text, /Долг \(Акмаль\): −200 \$\n\nАкмаль: осталось отдать 300 \$\n\nНаличные: <b>800 \$/);
  assert.match((await say(me.id, '/debts'))[0].text, /Акмаль: <b>300 \$<\/b> \(всего было 500 \$\), отдать завтра\nБанк: <b>2 000 000 сум<\/b>\n\nВсего: <b>≈ 5 691 155 сум/);
  await press(me.id, button(reply, 'Отменить'));
  assert.equal(debtOf(await me.state(), 'Акмаль').left, 500);

  // новый долг текстом не записываем: отвечаем, где его завести
  const [hint] = await say(me.id, 'занял у Саида 300к');
  assert.match(hint.text, /ничего не записано/);
  assert.equal((await me.state()).month.items.length, 0);

  // одно число: «Долги» спрашивают, кому
  const [question] = await say(me.id, '1 000 000');
  const list = (await press(me.id, button(question, 'Долги'))).at(-1).payload;
  assert.deepEqual(buttons(list).map((b) => b.text), ['Акмаль', 'Банк']);
  assert.match((await press(me.id, button(list, 'Банк'))).at(-1).payload.text, /Банк: осталось отдать 1 000 000 сум/);

  // взято в долг, а куда пришли деньги, ещё не сказали: бот и приложение спросят
  const { debts } = await me.state();
  await prisma.transaction.deleteMany({ where: { debtId: debtOf({ debts }, 'Банк').id } });
  const row = await me.row();
  const { createDebt } = require('../src/core/debts');
  await createDebt(row, { title: 'Саид', amount: 100000, currency: 'UZS', moved: true, accountId: Uzcard });
  await createDebt(row, { title: 'Оля', amount: 40, currency: 'EUR', moved: true });
  const state = await me.state();
  assert.deepEqual(state.unassigned.map((item) => item.title), ['Взято в долг (Оля)']);
  assert.equal(balances(state).Uzcard, 5100000);
});

test('бот: кто должен нам', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 5000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 1000 });
  await me.post('/debts', { title: 'Банк', amount: 100, currency: 'USD' });
  await me.post('/debts', { lent: true, title: 'Жасур', amount: 500, currency: 'USD', due: h.addDays(today, 1) });
  await me.post('/debts', { lent: true, title: 'Сестра', amount: 1230385, currency: 'UZS' });

  const list = (await say(me.id, '/debts'))[0].text;
  assert.match(list, /^<b>Долги<\/b>\n\nБанк: <b>100 \$<\/b>\n\n<b>Тебе должны<\/b>\n\nЖасур: <b>500 \$<\/b>, вернут завтра\nСестра: <b>1 230 385 сум<\/b>\n\nВсего: <b>≈ 7 382 310 сум<\/b>$/);

  const [reply] = await say(me.id, 'Жасур вернул 200');
  assert.match(reply.text, /Вернули долг \(Жасур\): \+200 \$\n\nЖасур: осталось получить 300 \$\n\nНаличные: <b>1 200 \$/);

  // новый долг текстом не записываем: отвечаем, где его завести
  const [hint] = await say(me.id, 'дал в долг Акмалю 300к');
  assert.match(hint.text, /добавляются в приложении.*ничего не записано/);
  assert.equal(buttons(hint)[0].web_app.url, 'https://app.example/?page=lent');

  const [question] = await say(me.id, '230385');
  const who = (await press(me.id, button(question, 'Вернули долг'))).at(-1).payload;
  assert.deepEqual(buttons(who).map(({ text }) => text), ['Жасур', 'Сестра']);
  assert.match((await press(me.id, button(who, 'Сестра'))).at(-1).payload.text, /Сестра: осталось получить 1 000 000 сум/);
  assert.equal((await me.state()).month.sums.income, 0);
});

test('бот говорит на выбранном языке, и приложение тоже', async () => {
  const me = person();
  const [hello, app] = await say(me.id, '/start', 'uz');
  assert.match(hello.text, /Assalomu alaykum, Тест\./);
  assert.deepEqual(buttons(app).map((b) => b.text), ['Ochish', 'Русский', 'O‘zbekcha']);
  assert.match((await say(me.id, 'benzin 120 ming, +3 mln oylik'))[0].text, /Yozildi.*\nBenzin: −120 000 so‘m\nOylik: \+3 000 000 so‘m/);
  let state = await me.state();
  assert.deepEqual(state.month.items.map((i) => i.title).sort(), ['Benzin', 'Oylik']);
  assert.ok(state.categories.some((c) => c.name === 'Oziq-ovqat'));
  const { body: { error } } = await me.post('/records', { kind: 'extra', amount: 0 });
  assert.equal(error, LANGUAGES.uz.errors.amount);

  // выбрали русский: ответ, команды и кнопка в чате сразу на нём
  const calls = await press(me.id, button(app, 'Русский'));
  assert.match(calls.find((c) => c.method === 'sendMessage').payload.text, /дальше говорим по-русски/);
  const menu = calls.find((c) => c.method === 'setChatMenuButton').payload;
  assert.deepEqual([menu.chat_id, menu.menu_button.text], [me.id, 'Открыть']);
  assert.equal(calls.find((c) => c.method === 'setMyCommands').payload.scope.chat_id, me.id);
  state = (await me.patch('/settings', { language: 'uz' })).body;
  assert.equal(state.settings.language, 'uz');
  assert.match((await say(me.id, '/today'))[0].text, /Bugun, \d+-/);
  assert.equal((await me.patch('/settings', { language: 'xx' })).body.settings.language, 'uz');
});

// ── Расписание ──
test('расписание: вопрос и напоминание приходят по одному разу', async () => {
  const me = person();
  await me.post('/payments', { ...pay, nextDue: h.addDays(today, -2) });
  await me.post('/payments', { ...pay, title: 'YouTube Premium', amount: 30000, auto: true });
  await me.post('/debts', { title: 'Акмаль', amount: 300, currency: 'USD', due: h.addDays(today, -1) });
  await prisma.payment.updateMany({ where: { user: { telegramId: BigInt(me.id) } }, data: { remindedOn: null } });
  await prisma.debt.updateMany({ where: { user: { telegramId: BigInt(me.id) } }, data: { remindedOn: null } });
  const quiet = h.nowHM(TZ) < '10:00' || h.nowHM(TZ) >= '22:00';
  const past = { lastWeeklyReport: today, lastMonthlyReport: today };

  const first = await runAt({ ...past, reminderTime: h.nowHM(TZ) }, me.id);
  const question = first.find((m) => /Сколько сегодня заработано/.test(m.text));
  assert.match(question.text, /расходы 30 000 сум/);
  assert.match(question.text, /Ещё не отмечено:\nАренда дома, 3 000 000 сум: просрочен на 2 дня\nДолг \(Акмаль\), 300 \$: просрочен на 1 день/);
  assert.deepEqual(buttons(question).map((b) => b.text), ['Записать', 'Ответить здесь']);
  assert.equal(first.length, quiet ? 1 : 2);
  if (!quiet) assert.deepEqual(buttons(first.find((m) => /Напоминание/.test(m.text))).map((b) => b.text), ['Оплачено: Аренда дома', 'Отдано: Акмаль', 'Перенести']);
  assert.equal((await runAt({}, me.id)).length, 0);

  // «Отдано» и «Оплачено» из напоминания
  const [debt] = (await me.state()).debts;
  const repaid = await press(me.id, `repay:${debt.id}`);
  assert.match(repaid.find((c) => c.method === 'sendMessage').payload.text, /Долг \(Акмаль\), 300 \$|Акмаль: долг отдан/);
  assert.deepEqual(buttons(repaid.find((c) => c.method === 'editMessageText').payload).map((b) => b.text), ['Оплачено: Аренда дома']);
  assert.match((await press(me.id, `repay:${debt.id}`)).find((c) => c.method === 'sendMessage').payload.text, /уже закрыт/);
  const { id } = (await me.state()).payments.find((p) => !p.auto);
  const calls = await press(me.id, `pay:${id}:${h.addDays(today, -2)}`);
  assert.match(calls.find((c) => c.method === 'sendMessage').payload.text, /Аренда дома: −3 000 000 сум/);
  assert.match(calls.find((c) => c.method === 'editMessageText').payload.text, /Всё отмечено/);
  const again = await press(me.id, `pay:${id}:${h.addDays(today, -2)}`);
  assert.match(again.find((c) => c.method === 'sendMessage').payload.text, /уже отмечен/);
});

test('оплата из напоминания: сначала спрашиваем, с какого счёта', async () => {
  const me = person();
  const ids = await open(me, { title: 'Uzcard', balance: 10000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 1000 });
  await me.post('/payments', { title: 'Аренда', amount: 300, currency: 'USD', period: 'month', nextDue: today });
  await me.post('/debts', { title: 'Акмаль', amount: 500000, currency: 'UZS', due: today });
  const { payments: [{ id }], debts: [debt] } = await me.state();

  const asked = edited(await press(me.id, `pay:${id}:${today}`));
  assert.equal(asked.text, '<b>Аренда, 300 $</b>\nС какого счёта?');
  // сначала счета в той же валюте
  assert.deepEqual(buttons(asked).map(({ text }) => text), ['Наличные', 'Uzcard', 'Назад']);
  assert.match(edited(await press(me.id, button(asked, 'Назад'))).text, /Напоминание.*\nАренда, 300 \$: сегодня\nДолг \(Акмаль\), 500 000 сум: сегодня/);
  assert.equal((await me.state()).month.items.length, 0);

  const paid = await press(me.id, button(asked, 'Uzcard'));
  assert.match(paid.find(({ method }) => method === 'sendMessage').payload.text, /Аренда, 300 \$: −3 691 155 сум/);
  assert.deepEqual(buttons(edited(paid)).map(({ text }) => text), ['Отдано: Акмаль', 'Перенести']);
  // второе нажатие на тот же счёт ничего не записывает
  assert.match((await press(me.id, button(asked, 'Uzcard'))).find(({ method }) => method === 'sendMessage').payload.text, /уже отмечен/);

  const debtAsked = edited(await press(me.id, `repay:${debt.id}`));
  assert.equal(debtAsked.text, '<b>Долг (Акмаль), 500 000 сум</b>\nС какого счёта?');
  assert.match(edited(await press(me.id, button(debtAsked, 'Наличные'))).text, /Всё отмечено/);
  assert.deepEqual(balances(await me.state()), { Uzcard: 10000000 - 300 * USD, 'Наличные': 1000 - 40.64 });

  // передумали: перенесли на счёт в той же валюте, и «300 $» в комментарии больше не нужно
  const { items } = (await me.state()).month;
  const moved = (await me.post(`/records/${items.find(({ kind }) => kind === 'fixed').id}/account`, { accountId: ids['Наличные'] })).body;
  assert.deepEqual(moved.month.items.filter(({ kind }) => kind === 'fixed').map(({ value, note }) => [value, note]), [[300, null]]);
});

test('деньги пора забрать: напоминание, перенос срока и вопрос, куда они пришли', async () => {
  const me = person();
  await open(me, { title: 'Uzcard', balance: 1000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 0 });
  await me.post('/debts', { lent: true, title: 'Жасур', amount: 500, currency: 'USD', due: h.addDays(today, -4) });
  const { debts: [{ id }] } = await me.state();
  const past = { lastWeeklyReport: today, lastMonthlyReport: today };
  const question = (await runAt({ ...past, reminderTime: h.nowHM(TZ) }, me.id)).find(({ text }) => /Сколько сегодня заработано/.test(text));
  assert.match(question.text, /Ещё не отмечено:\nЗабрать долг \(Жасур\), 500 \$: просрочен на 4 дня/);

  // срок прошёл, а человек просит подождать: переносим от сегодняшнего дня
  const asked = edited(await press(me.id, `later:${id}`));
  assert.equal(asked.text, '<b>Забрать долг (Жасур), 500 $</b>\nНа сколько перенести?');
  assert.deepEqual(buttons(asked).map(({ text }) => text), ['На 3 дня', 'На неделю', 'На 30 дней', 'Назад']);
  const reminder = edited(await press(me.id, button(asked, 'Назад')));
  assert.deepEqual(buttons(reminder).map(({ text }) => text), ['Вернули: Жасур', 'Перенести']);
  const later = await press(me.id, button(asked, 'На неделю'));
  assert.match(later.find(({ method }) => method === 'sendMessage').payload.text, /<b>Исправлено<\/b>\nТебе должны \(Жасур\): <b>500 \$<\/b>, вернут /);
  assert.match(edited(later).text, /Всё отмечено/);
  assert.equal((await me.state()).debts[0].due, h.addDays(today, 7));
  // до срока переносим от самого срока
  await press(me.id, `later:${id}:3`);
  assert.equal((await me.state()).debts[0].due, h.addDays(today, 10));
  assert.deepEqual((await me.state()).month.items, []);

  const where = edited(await press(me.id, button(reminder, 'Вернули: Жасур')));
  assert.equal(where.text, '<b>Забрать долг (Жасур), 500 $</b>\nКуда пришли деньги?');
  const done = await press(me.id, button(where, 'Uzcard'));
  assert.match(done.find(({ method }) => method === 'sendMessage').payload.text, /Вернули долг \(Жасур\), 500 \$: \+6 151 925 сум\n\nЖасур: долг возвращён/);
  assert.equal(balances(await me.state()).Uzcard, 1000000 + 500 * USD);
  assert.match((await press(me.id, `later:${id}:3`)).find(({ method }) => method === 'sendMessage').payload.text, /уже закрыт/);
});

test('расписание: заблокировали бота — перестаём писать, сбой связи — пробуем ещё раз', async () => {
  const me = person();
  await me.state();
  const now = { lastWeeklyReport: today, lastMonthlyReport: today, reminderTime: h.nowHM(TZ), lastReminderDate: null };
  telegram.failWith = { error_code: 502, description: 'Bad Gateway' };
  await runAt(now, me.id);
  assert.equal((await me.row()).lastReminderDate, null);
  telegram.failWith = null;
  assert.equal((await runAt({}, me.id)).length, 1);

  telegram.failWith = { error_code: 403, description: 'Forbidden: bot was blocked by the user' };
  await runAt(now, me.id);
  telegram.failWith = null;
  assert.equal((await me.row()).remindersOn, false);
  assert.equal((await runAt({ lastReminderDate: null }, me.id)).length, 0);
});

// ── Админка ──
test('админка: удаление оплаты открывает срок, смена группы переносит записи', async () => {
  const me = person();
  const { body } = await fetch(urlOf('/api/admin/login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test' }) })
    .then(async (r) => ({ body: await r.json() }));
  const admin = async (method, path, data) => (await fetch(urlOf(`/api/admin${path}`), {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${body.token}` }, body: data && JSON.stringify(data),
  })).json();

  await me.post('/payments', pay);
  const [payment] = (await me.state()).payments;
  await me.post(`/payments/${payment.id}/pay`, { due: today });
  await me.post('/records', { kind: 'vital', amount: 7, title: 'Кот' });
  const { id: userId } = await me.row();

  const { transactions } = await admin('GET', `/transactions?userId=${userId}`);
  assert.deepEqual(transactions.map((t) => [t.title, t.group]), [['Кот', 'Важное'], ['Аренда дома', 'Платежи']]);
  await admin('PUT', `/transactions/${transactions[1].id}`, { categoryId: '', amount: 10, date: today, note: '' });
  assert.equal((await me.state()).month.sums.fixed, 10);
  await admin('DELETE', `/transactions/${transactions[1].id}`);
  assert.equal((await me.state()).payments[0].nextDue, today);

  const category = (await admin('GET', '/categories')).categories.find((c) => c.name === 'Кот');
  await admin('PUT', `/categories/${category.id}`, { ...category, kind: 'extra' });
  const state = await me.state();
  assert.deepEqual([state.month.sums.vital, state.month.sums.extra], [0, 7]);
  assert.equal(state.categories.find((c) => c.name === 'Кот').kind, 'extra');

  const dashboard = await admin('GET', '/dashboard');
  assert.ok(dashboard.byCategory.some((c) => c.name === 'Кот' && c.amount >= 7));

  // сумму записи о долге здесь правят в сумах, а долг в долларах
  await me.post('/debts', { title: 'Акмаль', amount: 300, currency: 'USD' });
  const debt = async () => {
    const { id, left, done } = (await me.state()).debts[0];
    return { id, left, done };
  };
  const { id } = await debt();
  await me.post('/records', { kind: 'debt', debtId: id, amount: 100, currency: 'USD' });
  const { transactions: [repaid] } = await admin('GET', `/transactions?userId=${userId}`);
  assert.deepEqual([repaid.title, repaid.group], ['Долг (Акмаль)', 'Долги']);
  const edit = (fields) => admin('PUT', `/transactions/${repaid.id}`, { categoryId: '', amount: repaid.amount, date: today, note: '', ...fields });
  await edit({ amount: repaid.amount * 3 });
  assert.deepEqual(await debt(), { id, left: 0, done: true });
  await edit({ categoryId: category.id });
  assert.deepEqual(await debt(), { id, left: 300, done: false });
});
