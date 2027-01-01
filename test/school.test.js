// Онлайн-школа: то, что человек в ней заработал, само приходит на его карты. Вместо школы отвечает сам тест (school), все числа выдуманы
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

if (!process.env.TEST_DATABASE_URL) {
  test('Онлайн-школа', { skip: 'не указан TEST_DATABASE_URL' }, () => {});
  return;
}

const { today, telegram, urlOf, person, open, balances, deliver, say, press, buttons, button, edited } = require('./app');
const config = require('../src/config/default');
const { prisma } = require('../src/database/connection');
const ledger = require('../src/core/ledger');
const { sync } = require('../src/core/school');
const h = require('../src/core/helpers');
const { ru } = require('../src/i18n').LANGUAGES;

const KEY = `janob_${'k'.repeat(32)}`;
const yesterday = h.addDays(today, -1);
const realFetch = global.fetch;
const asked = []; // о чём спрашивали школу и с каким ключом
let school;
let server;

const RATES = { USD: 1, UZS: 12500, TRY: 40 }; // курс в школе свой
// Осталось забрать 400 долларов, и все деньги школы — на карте в долларах. broken — на что она сейчас отвечает не то
const WELL = { status: 200, profit: 5000, withdrawn: 4600, cards: { USD: 1000 }, operations: [], broken: {} };
const ANSWERS = {
  '/profit': ({ profit, withdrawn, at = new Date().toISOString(), owner = 'Тест' }) => ({ owner, currency: 'USD', at, net_profit: profit, withdrawn }),
  '/accounts': ({ cards }) => ({ accounts: Object.entries(cards).map(([currency, balance]) => ({ currency, balance })), usd_rate: { UZS: RATES.UZS, TRY: RATES.TRY } }),
  // по две на странице
  '/operations': ({ operations }, after) => {
    const rest = operations.filter(({ id }) => id > after);
    return { operations: rest.slice(0, 2), last_id: rest.slice(0, 2).at(-1)?.id ?? after, more: rest.length > 2 };
  },
};

test.before(async () => {
  server = http.createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://school');
    const name = pathname.replace('/api/v1', '');
    asked.push([name, req.headers.authorization]);
    const status = school.broken[name] === 500 ? 500 : school.status;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { ...ANSWERS[name](school, Number(searchParams.get('after'))), ...school.broken[name] } : { error: 'нет' }));
  }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  config.schoolUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  config.schoolKeyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'school-')), 'key');
});
test.beforeEach(async () => {
  school = { ...WELL, operations: [] };
  fs.rmSync(config.schoolKeyFile, { force: true });
  config.openaiKey = '';
  global.fetch = realFetch;
  await prisma.school.deleteMany();
});
test.after(() => {
  global.fetch = realFetch;
  server.close();
});

// Вместо OpenAI отвечает тест: brain(data) — что сделать. Возвращает всё, что ИИ показали
function think(brain = () => assert.fail('спрашивать ИИ не о чем')) {
  const shown = [];
  config.openaiKey = `sk-${'k'.repeat(40)}`;
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.openai.com/')) return realFetch(url, options);
    const { content } = JSON.parse(options.body).input[1];
    shown.push(content);
    const text = JSON.stringify({ say: 'Окей', actions: brain(JSON.parse(content.match(/^data:\n(.*)$/m)[1])) });
    return Response.json({ status: 'completed', output: [{ type: 'message', phase: 'final_answer', content: [{ type: 'output_text', text }] }] });
  };
  return shown;
}

// Школу спросили. Возвращает, что после этого написал бот
async function ask() {
  telegram.sent = [];
  await sync();
  return telegram.sent.filter(({ method }) => method === 'sendMessage').map(({ payload }) => payload);
}

// В школе что-то случилось: profit — на сколько изменилась его прибыль, остальное — операции: [валюта карты, сколько долларов прошло, что это было]
function happen(profit, ...operations) {
  school.profit += profit;
  for (const [currency, sum, type = 'payment'] of operations) {
    school.operations.push({ id: school.operations.length + 1, type, currency, amount: currency ? sum * RATES[currency] : 0, amount_usd: sum, at: new Date().toISOString() });
  }
  return ask();
}

const PAYMENT = { id: 1, type: 'payment', currency: 'USD', amount: 100, amount_usd: 100, at: new Date().toISOString() };
const SCHOOL = 'Онлайн-школа';
const VISA = { title: 'Visa', currency: 'USD', balance: 100 };
const CASH = { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 0 };
const HUMO = { title: 'Humo', balance: 0 };
const ZIRAAT = { title: 'Ziraat', currency: 'TRY', balance: 0 };
const GARANTI = { title: 'Garanti', currency: 'TRY', balance: 0 };

// Человек со счетами и подключённой школой. ids — счета по названию. Всё заработанное там он уже забрал, поэтому для начала записывать нечего
async function student(...accounts) {
  const me = person();
  const ids = await open(me, ...accounts);
  const { withdrawn } = school;
  school.withdrawn = school.profit;
  await prisma.school.deleteMany();
  assert.equal((await me.post('/school', { key: KEY })).status, 200);
  school.withdrawn = withdrawn;
  telegram.sent = [];
  return Object.assign(me, { ids });
}

const monthOf = (day) => day.slice(0, 7);
// Вчера и сегодня бывают в разных месяцах
const both = (me) => me.state(monthOf(yesterday), monthOf(today));
const nameOf = ({ accounts }, accountId) => accounts.find(({ id }) => id === accountId)?.title ?? null;
const recordsOf = (state) => state.month.items.filter(({ kind }) => kind === 'income').sort((a, b) => a.id - b.id);
const incomes = (state) => recordsOf(state).map(({ date, title, value, accountId }) => [date, title, value, nameOf(state, accountId)]);
const sums = (state) => recordsOf(state).map(({ value, accountId }) => [value, nameOf(state, accountId)]);
const frozen = ({ accounts }) => Object.fromEntries(accounts.filter((account) => account.frozen).map((account) => [account.title, account.frozen]));
const places = (state) => Object.fromEntries(state.onlineSchool.cards.map(({ currency, accountId }) => [currency, nameOf(state, accountId)]));
const failure = ({ status, body }) => [status, body.error];
// Сколько это в сумах по курсу приложения
const inSum = (value, { rates }) => Math.round(value * rates.USD);

// Как будто всё, что есть сейчас, было вчера
async function passDay(me) {
  const { id: userId } = await me.row();
  await prisma.account.updateMany({ where: { userId }, data: { balanceDay: h.addDays(today, -2) } });
  await prisma.transaction.updateMany({ where: { userId }, data: { date: yesterday } });
}

test('школу подключают ключом: всё, что он там заработал и не забрал, приходит на его карты в тех же валютах', async () => {
  const me = person();
  await open(me, VISA, CASH, HUMO);
  assert.deepEqual(failure(await me.post('/school', { key: 'не ключ' })), [400, ru.errors.schoolKey]);
  school.status = 401;
  assert.deepEqual(failure(await me.post('/school', { key: KEY })), [400, ru.errors.schoolKey]);
  school.status = 200;
  for (const broken of [
    { '/profit': 500 }, { '/profit': { currency: 'UZS' } }, { '/profit': { net_profit: null } }, { '/profit': { owner: '' } }, { '/profit': { at: 'вчера' } },
    { '/accounts': 500 }, { '/accounts': { accounts: null } }, { '/accounts': { accounts: [{ currency: 'USD' }] } },
    { '/operations': 500 }, { '/operations': { operations: {} } }, { '/operations': { last_id: null } },
    ...[{ id: null }, { type: '' }, { currency: undefined }, { amount: null }, { amount_usd: null }, { at: 'вчера' }].map((wrong) => ({ '/operations': { operations: [{ ...PAYMENT, ...wrong }] } })),
  ]) {
    school.broken = broken;
    assert.deepEqual(failure(await me.post('/school', { key: KEY })), [502, ru.errors.schoolDown], JSON.stringify(broken));
  }
  let state = await me.state();
  assert.deepEqual([state.onlineSchool, incomes(state), config.schoolKey], [null, [], '']);

  // на картах школы долларов втрое больше, чем сумов. Там и деньги команды, а его — только 400
  Object.assign(school, { broken: {}, cards: { USD: 1500, UZS: 500 * RATES.UZS, TRY: -20 } });
  telegram.sent = [];
  state = (await me.post('/school', { key: `вот ключ: ${KEY}\napp.janob.io` })).body;
  assert.deepEqual([state.onlineSchool.status, places(state)], ['ok', { UZS: 'Humo', USD: 'Visa' }]);
  assert.deepEqual(incomes(state), [[today, SCHOOL, 300, 'Visa'], [today, SCHOOL, 1250000, 'Humo']]);
  assert.deepEqual(balances(state), { Visa: 400, 'Наличные': 0, Humo: 1250000 });
  // а всего за месяц — столько долларов, сколько назвала школа
  assert.equal((await me.patch('/settings', { currency: 'USD' })).body.month.sums.income, 400);
  assert.deepEqual(asked.at(-1)[1], `Bearer ${KEY}`);
  assert.deepEqual([fs.readFileSync(config.schoolKeyFile, 'utf8'), fs.statSync(config.schoolKeyFile).mode & 0o777], [KEY, 0o600]);

  // об этом говорит бот, и отменить можно всё сразу
  const [{ payload: told }, ...rest] = telegram.sent.filter(({ method }) => method === 'sendMessage');
  assert.deepEqual([rest, buttons(told).map(({ text }) => text)], [[], ['Отменить']]);
  assert.match(told.text, /<b>Заработано в школе<\/b>\nОнлайн-школа: \+300 \$\nОнлайн-школа: \+1 250 000 сум\n\nVisa: <b>400 \$<\/b>\nHumo: <b>1 250 000 сум<\/b>\n\nДальше это будет приходить на карты само\. Если эти деньги на них уже были, нажми «Отменить»\.$/);
  const [message] = (await me.get('/chat')).body.messages;
  assert.deepEqual([message.text, message.canUndo, message.receipt[0].lines[0]], ['Заработано в школе. Дальше это будет приходить на карты само. Если эти деньги на них уже были, нажми «Отменить».', true, 'Онлайн-школа: +300 $, Visa']);
  await press(me.id, button(told, 'Отменить'));
  state = await me.state();
  assert.deepEqual([incomes(state), balances(state)], [[], { Visa: 100, 'Наличные': 0, Humo: 0 }]);
  // отменённое не возвращается, а новое приходит
  assert.deepEqual([await ask(), await happen(10, ['USD', 10])], [[], []]);
  assert.deepEqual(sums(await me.state()), [[10, 'Visa']]);
});

test('прибыль выросла — вырос доход на той карте, куда пришли деньги. За день это одна запись, и бот о ней не пишет', async () => {
  const me = await student(VISA, HUMO);
  assert.deepEqual(incomes(await me.state()), []);
  // оплатили 100 долларов, его из них 62,5. Зарплаты и поправки остатка его прибыль не меняют
  assert.deepEqual(await happen(62.5, ['USD', 100], ['UZS', -500, 'payout'], ['UZS', 900, 'balance']), []);
  let state = await me.state();
  const [{ id }] = recordsOf(state);
  assert.deepEqual([incomes(state), balances(state)], [[[today, SCHOOL, 62.5, 'Visa']], { Visa: 162.5, Humo: 0 }]);
  // вручную такой доход не выбирают: он посчитался бы дважды
  assert.equal(state.categories.some(({ name }) => name === SCHOOL), false);

  // пришло на обе, страниц с операциями несколько. Часть возврата перекрыта оплатой на той же карте
  await happen(37.5, ['USD', 80], ['USD', -50, 'refund'], ['UZS', 20], ['UZS', 25], ['USD', 0, 'payment_edit']);
  await ask();
  state = await me.state();
  assert.deepEqual([sums(state), recordsOf(state)[0].id], [[[77.5, 'Visa'], [22.5 * RATES.UZS, 'Humo']], id]);
  // ответ, который шёл дольше следующего, уже ничего не меняет
  Object.assign(school, { at: new Date(Date.now() - 60000).toISOString(), profit: 9000 });
  await ask();
  delete school.at;
  school.profit = 5100;
  await ask();
  assert.deepEqual(sums(await me.state()), sums(state));

  // операция, которой в прибыли ещё нет, ждёт следующего раза
  const later = new Date(Date.now() + 60000).toISOString();
  school.operations.push({ id: 9, type: 'payment', currency: 'UZS', amount: 40 * RATES.UZS, amount_usd: 40, at: later });
  await ask();
  Object.assign(school, { at: later, profit: 5120 });
  await ask();
  state = await me.state();
  assert.deepEqual(sums(state), [[77.5, 'Visa'], [42.5 * RATES.UZS, 'Humo']]);
});

test('назавтра это новая запись. Прибыль стала меньше — меньше и доход, хоть бы и ниже нуля', async () => {
  const me = await student(VISA);
  await happen(300, ['USD', 300]);
  await passDay(me);
  await happen(-120, ['USD', -120, 'refund']);
  let state = await both(me);
  assert.deepEqual([incomes(state), balances(state)], [[[yesterday, SCHOOL, 300, 'Visa'], [today, SCHOOL, -120, 'Visa']], { Visa: 280 }]);
  assert.match((await say(me.id, '/today'))[0].text, /Онлайн-школа: −120 \$/);
  await happen(50, ['USD', 50]);
  assert.deepEqual(sums(await both(me)), [[300, 'Visa'], [-70, 'Visa']]);
  // сошлось в ноль — записи нет
  await happen(70, ['USD', 70]);
  state = await both(me);
  assert.deepEqual([incomes(state), balances(state)], [[[yesterday, SCHOOL, 300, 'Visa']], { Visa: 400 }]);
});

test('карт в такой валюте две: бот спрашивает один раз, а дальше знает сам', async () => {
  const me = await student(VISA, ZIRAAT, GARANTI);
  const [told, ...rest] = await happen(50, ['TRY', 50]);
  let state = await me.state();
  assert.deepEqual([rest, incomes(state), places(state)], [[], [[today, SCHOOL, 2000, null]], { TRY: null }]);
  assert.match(told.text, /<b>Пришли деньги из школы<\/b>[^]*<b>Куда пришли деньги\?<\/b>$/);
  assert.deepEqual(buttons(told).map(({ text }) => text), ['Ziraat', 'Garanti', 'Visa', 'Отменить']);
  assert.equal((await me.get('/chat')).body.messages[0].text, 'Пришли деньги из школы. Куда пришли деньги?');
  // пока он не ответил, второй раз не спрашиваем: одного ответа хватит на всё
  assert.deepEqual([await happen(10, ['TRY', 10]), await happen(5, ['TRY', 5])], [[], []]);
  state = await me.state();
  assert.deepEqual([sums(state), state.unassigned.length], [[[2000, null], [600, null]], 2]);

  const answer = edited(await press(me.id, button(told, 'Garanti')));
  assert.match(answer.text, /Онлайн-школа: \+2 000 ₺\n\nGaranti: <b>2 600 ₺/);
  // в общих суммах это по-прежнему столько долларов, сколько назвала школа
  assert.equal((await me.patch('/settings', { currency: 'USD' })).body.month.sums.income, 65);
  assert.deepEqual(await happen(20, ['TRY', 20]), []);
  state = await me.state();
  assert.deepEqual([sums(state), places(state), state.unassigned], [[[2000, 'Garanti'], [1400, 'Garanti']], { TRY: 'Garanti' }, []]);

  // оплату записали по ошибке и убрали, пока он не ответил: спрашивать больше не о чем
  const other = await student(ZIRAAT, GARANTI);
  assert.equal((await happen(50, ['TRY', 50])).length, 1);
  assert.deepEqual(await happen(-50, ['TRY', -50, 'payment_void']), []);
  state = await other.state();
  assert.deepEqual([incomes(state), state.unassigned], [[], []]);
});

test('вернули деньги, пока он не ответил, куда они пришли: о минусе не спрашиваем, и отмена его не уносит', async () => {
  const me = await student(VISA, ZIRAAT, GARANTI);
  const [told] = await happen(50, ['TRY', 50]);
  await happen(10, ['TRY', 10]);
  // столько ещё ждёт ответа
  assert.deepEqual(await happen(-4, ['TRY', -4, 'refund']), []);
  assert.deepEqual(sums(await me.state()), [[2000, null], [240, null]]);
  // а столько — нет: в сообщении с кнопкой отмены ничего не меняем
  assert.deepEqual(await happen(-30, ['TRY', -30, 'refund']), []);
  let state = await me.state();
  assert.deepEqual([sums(state), state.unassigned.length], [[[2000, null], [240, null], [-30, 'Visa']], 2]);
  await press(me.id, button(told, 'Отменить'));
  state = await me.state();
  assert.deepEqual([sums(state), state.unassigned.length, balances(state)], [[[240, null], [-30, 'Visa']], 1, { Visa: 70, Ziraat: 0, Garanti: 0 }]);
});

test('отменил то, о чём сказал бот, — пришедшее потом остаётся', async () => {
  const me = await student(ZIRAAT, GARANTI);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const [told] = await happen(50, ['TRY', 50]);
  await happen(10, ['TRY', 10]);
  await press(me.id, button(told, 'Отменить'));
  let state = await me.state();
  assert.deepEqual([incomes(state), state.unassigned.length], [[[today, SCHOOL, 400, null]], 1]);
  // на вопрос ответить уже негде — со следующими деньгами бот спросит снова
  const [again, ...rest] = await happen(5, ['TRY', 5]);
  assert.deepEqual(rest, []);
  await press(me.id, button(again, 'Garanti'));
  state = await me.state();
  assert.deepEqual([sums(state), balances(state), state.unassigned], [[[400, 'Garanti'], [200, 'Garanti']], { Ziraat: 0, Garanti: 300 }, []]);
  // другая половина ушла на цель, как с любого дохода
  assert.deepEqual(frozen(state), { Garanti: 300 });
  // и хоть бы он отменил всё, ответ не забывается
  await press(me.id, button(again, 'Отменить'));
  assert.deepEqual(await happen(1, ['TRY', 1]), []);
  state = await me.state();
  assert.deepEqual([sums(state), places(state), frozen(state)], [[[440, 'Garanti']], { TRY: 'Garanti' }, { Garanti: 220 }]);
});

test('ответил в приложении или словами — всё, что ждало, уходит туда же', async () => {
  for (const answer of [
    (me, { id }) => me.post(`/records/${id}/account`, { accountId: me.ids.Garanti }),
    (me, { id, title, value, currency }) => me.put(`/records/${id}`, { kind: 'income', title, amount: value, currency, accountId: me.ids.Garanti, seen: value }),
    async (me) => {
      think(({ accounts, records }) => [{ type: 'change_record', id: records.find((tx) => tx.waits_for_account).id, account: accounts.find(({ title }) => title === 'Garanti').id }]);
      await say(me.id, 'лиры приходят на Garanti');
      Object.assign(global, { fetch: realFetch });
      await ask();
      return me.get('/state');
    },
  ]) {
    const me = await student(ZIRAAT, GARANTI);
    await happen(50, ['TRY', 50]);
    await happen(10, ['TRY', 10]);
    const { unassigned: [waiting] } = await me.state();
    const { status, body: state } = await answer(me, waiting);
    assert.equal(status, 200);
    assert.deepEqual([sums(state), balances(state), state.unassigned], [[[2000, 'Garanti'], [400, 'Garanti']], { Ziraat: 0, Garanti: 2400 }, []]);
  }
});

test('на одну карту пришло, с другой вернули: на первой больше, на второй меньше', async () => {
  const me = await student(VISA, HUMO);
  await happen(100, ['UZS', 200]);
  await happen(75, ['USD', 200], ['UZS', -50, 'refund']);
  assert.deepEqual(sums(await me.state()), [[75 * RATES.UZS, 'Humo'], [100, 'Visa']]);
  // прибыль выросла больше, чем прошло денег: значит, не только от них, и с карты, где их стало меньше, ничего не уходит
  await happen(40, ['USD', 30], ['UZS', -20, 'refund']);
  assert.deepEqual(sums(await me.state()), [[75 * RATES.UZS, 'Humo'], [140, 'Visa']]);
});

test('перенёс запись на другой счёт, неважно где, — следующие деньги придут туда же', async () => {
  const me = await student(VISA, CASH, HUMO);
  await happen(30, ['USD', 30]);
  const [{ id }] = recordsOf(await me.state());
  // в приложении
  await me.put(`/records/${id}`, { kind: 'income', amount: 30, currency: 'USD', accountId: me.ids['Наличные'], title: 'Работа', seen: 30 });
  await happen(5, ['USD', 5]);
  let state = await me.state();
  assert.deepEqual([incomes(state), places(state)], [[[today, 'Работа', 35, 'Наличные']], { USD: 'Наличные' }]);
  // и на следующий день, и через несколько переносов
  await passDay(me);
  await happen(7, ['USD', 7]);
  const [, next] = recordsOf(await both(me));
  await me.put(`/records/${next.id}`, { kind: 'income', amount: 7, currency: 'USD', accountId: me.ids.Visa, categoryId: next.categoryId });
  await happen(1, ['USD', 1]);
  await happen(1, ['USD', 1]);
  assert.deepEqual(sums(await both(me)), [[35, 'Наличные'], [9, 'Visa']]);
  // исправил на что-то другое — это уже не доход школы
  await me.put(`/records/${next.id}`, { kind: 'extra', amount: 9, currency: 'USD', accountId: me.ids.Visa, title: 'Кола' });
  await happen(3, ['USD', 3]);
  assert.deepEqual(sums(await both(me)), [[35, 'Наличные'], [3, 'Visa']]);

  // под сообщением бота
  await me.del('/school');
  const other = person();
  const ids = await open(other, VISA, CASH, HUMO);
  telegram.sent = [];
  await other.post('/school', { key: KEY });
  const { payload: told } = telegram.sent.find(({ method }) => method === 'sendMessage');
  assert.deepEqual(buttons(told).map(({ text }) => text), ['Отменить', 'Другой счёт']);
  await press(other.id, `${button(told, 'Другой счёт')}:${ids.Humo}`);
  await happen(2, ['USD', 2]);
  state = await other.state();
  assert.deepEqual(sums(state), [[inSum(447, state), 'Humo'], [inSum(2, state), 'Humo']]);
});

test('на странице школы видно, куда приходят деньги, и там же это меняют', async () => {
  const me = await student(VISA, CASH, ZIRAAT, GARANTI);
  await happen(30, ['USD', 30]);
  await happen(40, ['TRY', 40]);
  let state = await me.state();
  assert.deepEqual(places(state), { USD: 'Visa', TRY: null });
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  await me.put('/school', { currency: 'TRY', accountId: me.ids.Ziraat });
  state = (await me.put('/school', { currency: 'USD', accountId: me.ids['Наличные'] })).body;
  assert.deepEqual([places(state), sums(state), state.unassigned], [{ USD: 'Наличные', TRY: 'Ziraat' }, [[30, 'Наличные'], [1600, 'Ziraat']], []]);
  // из денег, о которых не знали, куда они пришли, часть отложена только теперь
  assert.deepEqual(Object.keys(frozen(state)), ['Ziraat']);
  await happen(5, ['USD', 5]);
  assert.deepEqual(sums(await me.state())[0], [35, 'Наличные']);

  // прошлые дни остаются, где были
  await passDay(me);
  await me.put('/school', { currency: 'USD', accountId: me.ids.Visa });
  await happen(6, ['USD', 6]);
  assert.deepEqual(sums(await both(me)), [[35, 'Наличные'], [1600, 'Ziraat'], [6, 'Visa']]);

  assert.deepEqual(failure(await me.put('/school', { currency: 'EUR', accountId: me.ids.Visa })), [404, ru.errors.currency]);
  assert.deepEqual(failure(await me.put('/school', { currency: 'USD', accountId: 1 })), [404, ru.errors.account]);
  assert.deepEqual(failure(await person().put('/school', { currency: 'USD', accountId: me.ids.Visa })), [404, ru.errors.currency]);
  // и на счёт в другой валюте: это те же деньги
  state = (await me.put('/school', { currency: 'USD', accountId: me.ids.Ziraat })).body;
  assert.deepEqual(sums(state).at(-1), [Math.round((6 * 100 * state.rates.USD) / state.rates.TRY) / 100, 'Ziraat']);
  assert.deepEqual(sums((await me.put('/school', { currency: 'USD', accountId: me.ids.Visa })).body).at(-1), [6, 'Visa']);
  // карту закрыли — деньги идут на единственную оставшуюся в этой валюте
  await me.put('/school', { currency: 'USD', accountId: me.ids['Наличные'] });
  await me.del(`/accounts/${me.ids['Наличные']}`);
  assert.deepEqual(places(await me.state()), { USD: 'Visa', TRY: 'Ziraat' });
});

test('школа не говорит, на какой это карте: деньги идут туда, где их больше, и ни о чём не спрашивают', async () => {
  const me = await student(VISA, HUMO, ZIRAAT, GARANTI);
  // ещё ничего не известно — это доллары. Поменяли проценты, а деньги не двигались
  await happen(10);
  assert.deepEqual(sums(await me.state()), [[10, 'Visa']]);
  await happen(500, ['UZS', 500]);
  await happen(20, [null, 20]);
  let state = await me.state();
  assert.deepEqual(sums(state), [[10, 'Visa'], [500 * RATES.UZS + inSum(20, state), 'Humo']]);
  // вернули лиры с карты, о которой ещё не спрашивали
  assert.deepEqual(await happen(-30, ['TRY', -30, 'refund']), []);
  state = await me.state();
  assert.deepEqual([sums(state)[1], places(state)], [[500 * RATES.UZS + inSum(20, state) - inSum(30, state), 'Humo'], { UZS: 'Humo', USD: 'Visa' }]);

  // карт школы ещё нет вовсе — с основного счёта
  const other = await student(ZIRAAT, GARANTI);
  assert.deepEqual(await happen(-30, ['TRY', -30, 'refund']), []);
  state = await other.state();
  assert.deepEqual([sums(state), places(state)], [[[-1200, 'Ziraat']], { USD: null }]);
});

test('счетов нет или он один: спрашивать не о чем', async () => {
  const me = person();
  telegram.sent = [];
  await me.post('/school', { key: KEY });
  assert.doesNotMatch(telegram.sent.find(({ method }) => method === 'sendMessage').payload.text, /Куда пришли деньги/);
  assert.deepEqual([await happen(10, ['USD', 10]), await happen(10, ['USD', 10])], [[], []]);
  let state = await me.state();
  assert.deepEqual([sums(state), state.unassigned], [[[400, null], [20, null]], []]);
  // появился первый счёт: прежнее в его остатке уже есть
  await open(me, HUMO);
  assert.deepEqual(await happen(3, ['USD', 3]), []);
  state = await me.state();
  assert.deepEqual([sums(state), balances(state), state.unassigned], [[[400, null], [20, null], [inSum(3, state), 'Humo']], { Humo: inSum(3, state) }, []]);
  // появилась карта в той же валюте — дальше туда
  await open(me, VISA);
  await happen(4, ['USD', 4]);
  state = await me.state();
  assert.deepEqual([sums(state).at(-1), places(state)], [[4, 'Visa'], { USD: 'Visa' }]);
});

test('остаток назвали уже после записи: новое прибавляется к нему, а не теряется', async () => {
  const me = await student(VISA);
  await happen(30, ['USD', 30]);
  await me.put(`/accounts/${me.ids.Visa}`, { balance: 500 });
  await happen(5, ['USD', 5]);
  await happen(5, ['USD', 5]);
  let state = await me.state();
  assert.deepEqual([sums(state), balances(state)], [[[30, 'Visa'], [10, 'Visa']], { Visa: 510 }]);

  // и пока бот ждёт, куда пришли прежние
  const other = await student(ZIRAAT, GARANTI);
  await happen(5, ['TRY', 5]);
  await other.put(`/accounts/${other.ids.Garanti}`, { balance: 1000 });
  const [told] = await happen(5, ['TRY', 5]);
  await press(other.id, button(told, 'Garanti'));
  state = await other.state();
  // прежние ушли туда же, но в названном остатке они уже есть
  assert.deepEqual([sums(state), balances(state), state.unassigned], [[[200, 'Garanti'], [200, 'Garanti']], { Ziraat: 0, Garanti: 1200 }, []]);
});

test('из дохода сразу откладывается на цель: понемногу, но в одной записи', async () => {
  const me = await student(VISA, CASH);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const goals = ({ month }) => month.items.filter(({ kind }) => kind === 'goal').map(({ value }) => value);
  await happen(4, ['USD', 4]);
  await happen(60, ['USD', 60]);
  let state = await me.state();
  assert.deepEqual([goals(state), frozen(state), balances(state)], [[32], { Visa: 32 }, { Visa: 132, 'Наличные': 0 }]);
  // вернули половину — и отложенного вдвое меньше
  await happen(-32, ['USD', -32, 'refund']);
  state = await me.state();
  assert.deepEqual([goals(state), balances(state)], [[16], { Visa: 116, 'Наличные': 0 }]);
  // перенёс доход — отложенное лежит там же
  await me.put('/school', { currency: 'USD', accountId: me.ids['Наличные'] });
  state = await me.state();
  assert.deepEqual([frozen(state), balances(state)], [{ 'Наличные': 16 }, { Visa: 100, 'Наличные': 16 }]);
  // за день вышло меньше нуля: откладывать не из чего, пока не выйдет больше
  await happen(-42, ['USD', -42, 'refund']);
  assert.deepEqual([goals(await me.state()), sums(await me.state())], [[], [[-10, 'Наличные']]]);
  await happen(30, ['USD', 30]);
  state = await me.state();
  assert.deepEqual([goals(state), sums(state)], [[10], [[20, 'Наличные']]]);

  // то, о чём бот говорит, отменяется вместе с отложенным. Цель большая, но мелочью эти деньги не считаем
  await me.del('/school');
  const other = person();
  await open(other, VISA);
  await other.post('/goals', { title: 'Велосипед', amount: 90000, currency: 'USD' });
  telegram.sent = [];
  await other.post('/school', { key: KEY });
  const { payload: told } = telegram.sent.find(({ method }) => method === 'sendMessage');
  assert.match(told.text, /Онлайн-школа: \+420 \$\nВелосипед: −210 \$/);
  await press(other.id, button(told, 'Отменить'));
  state = await other.state();
  assert.deepEqual([sums(state), goals(state), balances(state)], [[], [], { Visa: 100 }]);
});

test('пришло и ушло сразу: на цель откладываем только из того, что осталось', async () => {
  const me = await student(VISA, ZIRAAT, GARANTI);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  await happen(10, ['USD', 50], ['TRY', -40, 'refund']);
  const state = await me.state();
  assert.deepEqual([sums(state), frozen(state)], [[[10, 'Visa']], { Visa: 5 }]);
});

test('об одних деньгах ответили дважды, в боте и в приложении: на цель из них откладываем один раз', async () => {
  const me = await student(ZIRAAT, GARANTI);
  await me.post('/goals', { title: 'Книга', amount: 10, currency: 'USD' });
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const [told] = await happen(100, ['TRY', 100]);
  await press(me.id, button(told, 'Garanti'));
  const goals = ({ month }) => month.items.filter(({ kind }) => kind === 'goal').map(({ title, value, currency }) => [title, value, currency]);
  const before = goals(await me.state());
  assert.deepEqual(before.map(([title]) => title), ['Книга']);
  // на первую цель уже хватает, но и на вторую из тех же денег не откладываем
  const [{ id }] = recordsOf(await me.state());
  const { body } = await me.post(`/records/${id}/account`, { accountId: me.ids.Ziraat });
  assert.deepEqual([goals(body).map(([title]) => title), Object.keys(frozen(body))], [['Книга'], ['Ziraat']]);
});

test('сумму исправили, пока из школы пришло ещё: ни то ни другое не потеряется', async () => {
  const me = await student(VISA);
  await happen(50, ['USD', 50]);
  const [{ id, categoryId }] = recordsOf(await me.state());
  await happen(8, ['USD', 8]);
  // открыл запись, когда там было 50. Поправил только комментарий
  const fields = { kind: 'income', categoryId, currency: 'USD', accountId: me.ids.Visa, seen: 50 };
  let state = (await me.put(`/records/${id}`, { ...fields, amount: 50, note: 'курс' })).body;
  assert.deepEqual(sums(state), [[58, 'Visa']]);
  // десять из них не его
  state = (await me.put(`/records/${id}`, { ...fields, amount: 40 })).body;
  assert.deepEqual(sums(state), [[48, 'Visa']]);
  await happen(2, ['USD', 2]);
  assert.deepEqual(sums(await me.state()), [[50, 'Visa']]);
});

test('сервер остановился посередине: записано либо всё, либо ничего', async (t) => {
  const me = await student(VISA, ZIRAAT, GARANTI);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const { mock } = t.mock.method(ledger, 'record', () => { throw new Error('остановился'); });
  await assert.rejects(happen(200, ['USD', 100], ['TRY', 100]), /остановился/);
  const { id: userId } = await me.row();
  assert.deepEqual(await Promise.all([prisma.transaction.count({ where: { userId } }), prisma.message.count({ where: { userId } })]), [0, 0]);
  const health = async () => (await (await fetch(urlOf('/api/health'))).json()).school;
  assert.equal(await health(), 'failed');

  mock.restore();
  assert.equal((await ask()).length, 1);
  const state = await me.state();
  assert.deepEqual([sums(state), frozen(state), await health()], [[[100, 'Visa'], [4000, null]], { Visa: 50 }, 'ok']);

  // школа ответила не на всё: спросим в следующий раз, и ничего не пропадёт
  school.broken = { '/operations': 500 };
  await happen(15, ['USD', 15]);
  assert.deepEqual([sums(await me.state()), await health()], [[[100, 'Visa'], [4000, null]], 'schoolDown /operations']);
  school.broken = {};
  await ask();
  assert.deepEqual(sums(await me.state())[0], [115, 'Visa']);
});

test('двое подключают школу одновременно: ключ на сервере один, поэтому и школа одна', async () => {
  const two = [person(), person()];
  const answers = await Promise.all(two.map((me) => me.post('/school', { key: KEY })));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
  const states = await Promise.all(two.map((me) => me.state()));
  assert.deepEqual(states.map(({ onlineSchool }) => onlineSchool?.status), answers.map(({ status }) => (status === 200 ? 'ok' : undefined)));
  assert.deepEqual(states.map((state) => sums(state).length), answers.map(({ status }) => (status === 200 ? 1 : 0)));
});

test('пока новая версия сменяет прежнюю, серверов два: ключ мог поменять другой, а ответ чужой школы ничего не значит', async () => {
  const me = await student(VISA);
  const other = `janob_${'n'.repeat(32)}`;
  fs.writeFileSync(config.schoolKeyFile, other);
  await happen(10, ['USD', 10]);
  assert.deepEqual([asked.at(-1)[1], sums(await me.state())], [`Bearer ${other}`, [[10, 'Visa']]]);
  school.owner = 'Другой';
  assert.deepEqual([await happen(500, ['USD', 500]), sums(await me.state())], [[], [[10, 'Visa']]]);
});

test('счёт закрывают, пока школа записывает доход: сначала она допишет', async () => {
  const me = await student(VISA, CASH);
  let isClosed = false;
  let closing;
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT "userId" FROM "School" FOR UPDATE`;
    closing = me.del(`/accounts/${me.ids.Visa}`).then((answer) => { isClosed = true; return answer; });
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    assert.equal(isClosed, false);
  });
  assert.deepEqual(balances((await closing).body), { 'Наличные': 0 });
});

test('ключ удалили: бот говорит об этом один раз, а с новым всё продолжается', async () => {
  const me = await student(VISA);
  const health = async () => (await (await fetch(urlOf('/api/health'))).json()).school;
  const statusOf = async () => (await me.state()).onlineSchool.status;
  assert.equal(await health(), 'ok');
  school.status = 401;
  const [told, ...rest] = await ask();
  assert.deepEqual([told.text, rest, await statusOf(), await health()], [ru.school.refused, [], 'refused', 'schoolKey']);
  const times = asked.length;
  assert.deepEqual([await ask(), asked.length], [[], times]);

  school.status = 200;
  await happen(70, ['USD', 70]);
  assert.deepEqual(failure(await person().post('/school', { key: KEY })), [409, ru.errors.schoolOther]);
  school.owner = 'Другой';
  assert.deepEqual(failure(await me.post('/school', { key: KEY })), [409, ru.errors.schoolOther]);
  delete school.owner;
  const { body } = await me.post('/school', { key: KEY });
  assert.deepEqual([body.onlineSchool.status, sums(body)], ['ok', [[70, 'Visa']]]);

  // не отвечает — ничего страшного, но если давно, об этом видно
  school.status = 500;
  await ask();
  assert.equal(await statusOf(), 'ok');
  await prisma.school.updateMany({ data: { at: new Date(Date.now() - 11 * 60000) } });
  assert.equal(await statusOf(), 'silent');
});

test('школу отключили: записанное остаётся. Подключат снова — ничего не посчитается дважды', async () => {
  const me = await student(VISA);
  await happen(100, ['USD', 100]);
  const { body } = await me.del('/school');
  assert.deepEqual([body.onlineSchool, sums(body), balances(body)], [null, [[100, 'Visa']], { Visa: 200 }]);
  assert.deepEqual([config.schoolKey, fs.existsSync(config.schoolKeyFile)], ['', false]);
  // дальше это обычный доход, и такую категорию можно выбрать самому
  assert.ok(body.categories.some(({ name }) => name === SCHOOL));
  const times = asked.length;
  await happen(40, ['USD', 40]);
  assert.deepEqual([asked.length, sums(await me.state())], [times, [[100, 'Visa']]]);

  // пришло, пока школа была отключена: об этом стоит сказать, он мог записать это сам
  const again = (await me.post('/school', { key: KEY })).body;
  assert.deepEqual([sums(again), balances(again)], [[[100, 'Visa'], [40, 'Visa']], { Visa: 240 }]);
  assert.match(telegram.sent.find(({ method }) => method === 'sendMessage').payload.text, /Онлайн-школа: \+40 \$/);

  // теперь подключает другую: там он заработал своё
  await me.del('/school');
  Object.assign(school, { ...WELL, owner: 'Другой', profit: 1000, withdrawn: 990, operations: [] });
  assert.deepEqual(sums((await me.post('/school', { key: KEY })).body).at(-1), [10, 'Visa']);
});

test('помощник знает, что доход школы записывает программа: он может только сказать, куда пришли деньги', async () => {
  const me = await student(VISA, ZIRAAT, GARANTI);
  const RULE = /school в data — его онлайн-школа/;
  await happen(50, ['TRY', 50]);
  const idOf = (data, title) => data.accounts.find((account) => account.title === title).id;
  let data;
  let shown = think((known) => {
    data = known;
    const { id } = known.records.find((tx) => tx.waits_for_account);
    return [{ type: 'change_record', id, kind: null, target: null, title: null, amount: null, currency: null, account: idOf(known, 'Garanti'), account_amount: null, note: null, date: null }];
  });
  await say(me.id, 'лиры школы приходят на гаранти');
  assert.match(shown[0], RULE);
  assert.deepEqual(data.school, { TRY: null });
  assert.equal(data.dialog[0].you, 'Пришли деньги из школы. Куда пришли деньги?');
  config.openaiKey = '';
  await happen(20, ['TRY', 20]);
  const state = await me.state();
  assert.deepEqual([sums(state), places(state)], [[[2000, 'Garanti'], [800, 'Garanti']], { TRY: 'Garanti' }]);

  await me.del('/school');
  shown = think((known) => { data = known; return []; });
  await say(me.id, 'привет');
  assert.doesNotMatch(shown[0], RULE);
  assert.equal(Object.hasOwn(data, 'school'), false);
});

test('сказанное голосом: школу спрашивают, пока распознаётся речь, и ответ её не ждёт', async (t) => {
  const me = await student(VISA);
  think(() => []);
  const { fetch } = global;
  const times = () => asked.filter(([name]) => name === '/profit').length;
  const before = times();
  global.fetch = async (url, options) => {
    if (!String(url).endsWith('/audio/transcriptions')) return fetch(url, options);
    for (let i = 0; i < 100 && times() === before; i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
    return Response.json({ text: 'привет' });
  };
  // в прошлый раз её спрашивали давно
  const now = Date.now;
  t.mock.method(Date, 'now', () => now() + 60000);
  school.profit += 40;
  const { body: { text } } = await me.send('/chat/hear', Buffer.from('звук'), 'audio/wav');
  assert.equal(times(), before + 1);
  await me.post('/chat', { text, spoken: true });
  assert.deepEqual([times(), sums(await me.state())], [before + 1, [[40, 'Visa']]]);
});

test('ключ прислали в чат: он не остаётся в переписке и не уходит к ИИ', async () => {
  think();
  const me = person();
  school.withdrawn = 5000;
  const replies = await deliver(me.id, { message_id: 77, text: `${KEY}\n\napp.janob.io это моя школа` });
  assert.deepEqual(replies.map(({ text }) => text), [ru.school.connected]);
  const deleted = () => telegram.sent.filter(({ method }) => method === 'deleteMessage').map(({ payload }) => payload);
  assert.deepEqual(deleted(), [{ chat_id: me.id, message_id: 77 }]);
  // и подписью к снимку. Там уже что-то заработано — бот говорит об этом, а не дважды одно и то же
  school.profit = 5060;
  const signed = await deliver(me.id, { message_id: 78, photo: [{ file_id: 'x.jpg', width: 90, height: 90 }], caption: KEY });
  assert.deepEqual([signed.length, deleted()], [1, [{ chat_id: me.id, message_id: 78 }]]);
  assert.match(signed[0].text, /Онлайн-школа: \+60 \$/);

  const old = `janob_${'s'.repeat(32)}`;
  let { messages } = (await me.post('/chat', { text: `${KEY} вместо ${old}` })).body;
  assert.deepEqual(messages.map(({ mine, text }) => [mine, text]), [[true, 'janob_… вместо janob_…'], [false, ru.school.connected]]);
  school.profit = 5070;
  messages = (await me.post('/chat', { text: KEY })).body.messages;
  assert.deepEqual(messages.map(({ canUndo, receipt }) => [canUndo, receipt[0]?.lines]), [[false, undefined], [true, ['Онлайн-школа: +10 $']]]);
  const { id } = await me.row();
  for (const key of [KEY, old]) assert.equal(await prisma.message.count({ where: { userId: id, text: { contains: key } } }), 0);

  // не подошёл — в чате от него ничего не остаётся
  const count = await prisma.message.count({ where: { userId: id } });
  school.status = 401;
  assert.deepEqual(failure(await me.post('/chat', { text: KEY })), [400, ru.errors.schoolKey]);
  assert.equal(await prisma.message.count({ where: { userId: id } }), count);
  assert.deepEqual((await say(me.id, KEY)).map(({ text }) => text), [ru.errors.schoolKey]);
});
