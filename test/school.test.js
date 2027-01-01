// Онлайн-школа: доход и забранные деньги приходят оттуда сами. Вместо школы отвечает сам тест (school), все числа выдуманы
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
const asked = []; // ключи, с которыми спрашивали школу
let school;
let server;

test.before(async () => {
  server = http.createServer((req, res) => {
    asked.push(req.headers.authorization);
    const { status, profit, withdrawn, at = new Date().toISOString(), ...rest } = school;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { owner: 'Тест', currency: 'USD', at, net_profit: profit, withdrawn, ...rest } : { error: 'нет' }));
  }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  config.schoolUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  config.schoolKeyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'school-')), 'key');
});
test.beforeEach(async () => {
  school = { status: 200, profit: 5000, withdrawn: 4600 };
  config.schoolKey = '';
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

// В школе стало по-другому. Возвращает, что написал бот
async function become(fields) {
  Object.assign(school, fields);
  telegram.sent = [];
  await sync();
  return telegram.sent.filter(({ method }) => method === 'sendMessage').map(({ payload }) => payload);
}

// Человек со счетами и подключённой школой. ids — счета по названию
async function student(...accounts) {
  const me = person();
  await open(me, ...accounts);
  const { body } = await me.post('/school', { key: KEY });
  return Object.assign(me, { ids: Object.fromEntries(body.accounts.map(({ id, title }) => [title, id])) });
}

const SCHOOL = 'Онлайн-школа';
const VISA = { title: 'Visa', currency: 'USD', balance: 100 };
const CASH = { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 0 };
const monthOf = (day) => day.slice(0, 7);
// Вчера и сегодня бывают в разных месяцах
const both = (me) => me.state(monthOf(yesterday), monthOf(today));
const incomes = ({ month }) => month.items.filter(({ kind }) => kind === 'income').map(({ date, title, value }) => [date, title, value]);
const moves = ({ month }) => month.transfers.map(({ from, to, sent, received }) => [from, to, sent, received]);
const frozen = ({ accounts }) => Object.fromEntries(accounts.filter((account) => account.frozen).map((account) => [account.title, account.frozen]));
const failure = ({ status, body }) => [status, body.error];
// Как будто всё, что есть сейчас, было вчера
async function passDay({ ids }) {
  await prisma.account.updateMany({ where: { id: { in: Object.values(ids) } }, data: { balanceDay: h.addDays(today, -2) } });
  await prisma.transaction.updateMany({ where: { accountId: { in: Object.values(ids) } }, data: { date: yesterday } });
  await prisma.transfer.updateMany({ where: { fromId: ids[SCHOOL] }, data: { date: yesterday } });
}

test('школу подключают ключом: её счёт отдельный и никогда не основной', async () => {
  const me = person();
  assert.deepEqual(failure(await me.post('/school', { key: 'не ключ' })), [400, ru.errors.schoolKey]);
  school.status = 401;
  assert.deepEqual(failure(await me.post('/school', { key: KEY })), [400, ru.errors.schoolKey]);
  const well = { status: 200, profit: 5000, withdrawn: 4600 };
  for (const broken of [{ status: 500 }, { currency: 'UZS' }, { profit: null }, { owner: null }, { owner: '' }]) {
    school = { ...well, ...broken };
    assert.deepEqual(failure(await me.post('/school', { key: KEY })), [502, ru.errors.schoolDown]);
  }
  let state = await me.state();
  assert.deepEqual([state.school, state.accounts, config.schoolKey], [null, [], '']);

  school = well;
  state = (await me.post('/school', { key: `вот ключ: ${KEY}\napp.janob.io` })).body;
  assert.equal(state.school, 'ok');
  assert.deepEqual(state.accounts.map(({ title, kind, currency, balance, isMain }) => [title, kind, currency, balance, isMain]), [[SCHOOL, 'school', 'USD', 400, false]]);
  // заработанное раньше — не доход этого месяца
  assert.deepEqual([state.month.sums.income, asked.at(-1)], [0, `Bearer ${KEY}`]);
  assert.deepEqual([fs.readFileSync(config.schoolKeyFile, 'utf8'), fs.statSync(config.schoolKeyFile).mode & 0o777], [KEY, 0o600]);

  // на одном школьном счёте деньгам лежать негде: спрашивать, куда они пришли, не о чем
  await me.post('/records', { kind: 'income', amount: 10, currency: 'USD' });
  assert.deepEqual((await me.state()).unassigned, []);
  await open(me, VISA);
  assert.deepEqual((await me.state()).accounts.map(({ title, isMain }) => [title, isMain]), [['Visa', true], [SCHOOL, false]]);
});

test('двое подключают школу одновременно: ключ на сервере один, поэтому и школа одна', async () => {
  const both = [person(), person()];
  const answers = await Promise.all(both.map((me) => me.post('/school', { key: KEY })));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
  const states = await Promise.all(both.map((me) => me.state()));
  assert.deepEqual(states.map((state) => state.accounts.length), answers.map(({ status }) => (status === 200 ? 1 : 0)));
});

test('прибыль выросла — вырос доход, за день это одна запись', async () => {
  const me = await student(VISA);
  await become({ profit: 5250.5 });
  let state = await me.state();
  const [{ id, currency, accountId }] = state.month.items;
  assert.deepEqual(incomes(state), [[today, SCHOOL, 250.5]]);
  assert.deepEqual([currency, accountId, balances(state)], ['USD', me.ids[SCHOOL], { Visa: 100, [SCHOOL]: 650.5 }]);
  // вручную такой доход не выбирают: он посчитался бы дважды
  assert.equal(state.categories.some(({ name }) => name === SCHOOL), false);

  await become({ profit: 5300 });
  await become({});
  state = await me.state();
  assert.deepEqual([incomes(state), state.month.items[0].id, balances(state)[SCHOOL]], [[[today, SCHOOL, 300]], id, 700]);
  // ответ, который шёл дольше следующего, уже ничего не меняет
  await become({ profit: 9000, at: new Date(Date.now() - 60000).toISOString() });
  delete school.at;
  assert.deepEqual(incomes(await me.state()), [[today, SCHOOL, 300]]);

  // назавтра — новая запись. Прибыль пересчитали вниз — она меньше нуля
  await passDay(me);
  await become({ profit: 5180 });
  state = await both(me);
  assert.deepEqual([incomes(state), balances(state)[SCHOOL]], [[[today, SCHOOL, -120], [yesterday, SCHOOL, 300]], 580]);
  assert.match((await say(me.id, '/today'))[0].text, /Онлайн-школа: −120 \$/);
  await become({ profit: 5300 });
  assert.deepEqual(incomes(await both(me)), [[yesterday, SCHOOL, 300]]);
});

test('забрал деньги: они пришли на основной счёт, часть отложена на цель, счёт можно поменять', async () => {
  const me = await student(VISA, CASH);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const [told, ...rest] = await become({ withdrawn: 4800 });
  let state = await me.state();
  assert.deepEqual([moves(state), balances(state), frozen(state)], [[[SCHOOL, 'Visa', 200, 200]], { Visa: 200, 'Наличные': 0, [SCHOOL]: 200 }, { Visa: 100 }]);
  assert.match(told.text, /Деньги из школы[^]*Онлайн-школа → Visa: 200 \$[^]*Велосипед: −100 \$[^]*Visa: <b>200 \$/);
  assert.deepEqual([rest, told.disable_notification, buttons(told).map(({ text }) => text)], [[], true, ['Другой счёт']]);

  const { payload: asks } = (await press(me.id, button(told, 'Другой счёт'))).find(({ method }) => method === 'editMessageReplyMarkup');
  assert.deepEqual(buttons(asks).map(({ text }) => text), ['Visa', 'Наличные']);
  const now = edited(await press(me.id, button(asks, 'Наличные')));
  assert.match(now.text, /Деньги из школы[^]*Онлайн-школа → Наличные: 200 \$/);
  assert.deepEqual(buttons(now).map(({ text }) => text), ['Другой счёт']);
  state = await me.state();
  assert.deepEqual([balances(state), frozen(state)], [{ Visa: 100, 'Наличные': 100, [SCHOOL]: 200 }, { 'Наличные': 100 }]);
  const { messages } = (await me.get('/chat')).body;
  assert.deepEqual(messages.map(({ text, canUndo, receipt }) => [text, canUndo, receipt[0].lines[0]]), [['Деньги из школы', false, 'Онлайн-школа → Наличные: 200 $']]);

  // в следующий раз — туда же. Дошло меньше, чем забрал, или счёт другой: это можно исправить и в приложении
  await become({ withdrawn: 4850 });
  state = await me.state();
  assert.deepEqual(moves(state)[0], [SCHOOL, 'Наличные', 50, 50]);
  await open(me, { title: 'Uzcard' });
  const uzcard = (await me.state()).accounts.find(({ title }) => title === 'Uzcard').id;
  state = (await me.put(`/transfers/${state.month.transfers[0].id}`, { toId: uzcard })).body;
  assert.deepEqual(moves(state)[0], [SCHOOL, 'Uzcard', 50, Math.round(50 * state.rates.USD)]);
  state = (await me.put(`/transfers/${state.month.transfers[0].id}`, { received: 600000 })).body;
  assert.deepEqual(moves(state)[0], [SCHOOL, 'Uzcard', 50, 600000]);
  state = (await me.put(`/transfers/${state.month.transfers[0].id}`, { toId: me.ids.Visa, received: 48.5 })).body;
  assert.deepEqual(moves(state)[0], [SCHOOL, 'Visa', 50, 48.5]);
  assert.deepEqual(failure(await me.put(`/transfers/${state.month.transfers[0].id}`, { received: 0 })), [400, ru.errors.amount]);
});

test('сервер остановился посередине: забранное записано целиком или никак', async (t) => {
  const me = await student(VISA);
  await me.post('/goals', { title: 'Велосипед', amount: 1000, currency: 'USD' });
  const { mock } = t.mock.method(ledger, 'record', () => { throw new Error('остановился'); });
  await assert.rejects(become({ profit: 5100, withdrawn: 4800 }), /остановился/);
  const { id: userId } = await me.row();
  assert.deepEqual(await Promise.all([prisma.transfer.count({ where: { userId } }), prisma.transaction.count({ where: { userId } }), prisma.message.count({ where: { userId } })]), [0, 0, 0]);

  mock.restore();
  assert.equal((await become({})).length, 1);
  const state = await me.state();
  assert.deepEqual([moves(state), incomes(state), frozen(state)], [[[SCHOOL, 'Visa', 200, 200]], [[today, SCHOOL, 100]], { Visa: 100 }]);
});

test('в школе исправили, сколько забрали: в тот же день исправляется и перевод, позже — это возврат', async () => {
  const me = await student(VISA);
  await me.post('/goals', { title: 'Велосипед', amount: 9000, currency: 'USD' });
  await become({ profit: 9000 });
  await become({ withdrawn: 4620 });
  // записали 4000 вместо 400
  await become({ withdrawn: 8620 });
  let state = await me.state();
  assert.deepEqual([moves(state), frozen(state)], [[[SCHOOL, 'Visa', 4000, 4000], [SCHOOL, 'Visa', 20, 20]], { Visa: 2000 }]);
  const [fixed] = await become({ withdrawn: 5020 });
  state = await me.state();
  assert.deepEqual([moves(state), frozen(state)], [[[SCHOOL, 'Visa', 400, 400], [SCHOOL, 'Visa', 20, 20]], { Visa: 200 }]);
  assert.match(fixed.text, /Исправлено[^]*Онлайн-школа → Visa: 400 \$/);
  assert.deepEqual(buttons(fixed), []);
  // удалили оба
  const [gone] = await become({ withdrawn: 4600 });
  state = await me.state();
  assert.deepEqual([moves(state), frozen(state), balances(state)], [[], {}, { Visa: 100, [SCHOOL]: 4400 }]);
  assert.match(gone.text, /Удалено[^]*Visa: 400 \$[^]*Visa: 20 \$/);

  await become({ withdrawn: 4700 });
  await passDay(me);
  const [back] = await become({ withdrawn: 4670 });
  state = await both(me);
  assert.deepEqual([moves(state), balances(state)], [[['Visa', SCHOOL, 30, 30], [SCHOOL, 'Visa', 100, 100]], { Visa: 170, [SCHOOL]: 4330 }]);
  assert.match(back.text, /Деньги вернулись в школу[^]*Visa → Онлайн-школа: 30 \$/);
  assert.deepEqual(buttons(back), []);
});

test('других счетов нет: забранное просто уходит из школы', async () => {
  const me = await student();
  assert.deepEqual(await become({ profit: 5100, withdrawn: 4900 }), []);
  const state = await me.state();
  assert.deepEqual([balances(state), moves(state), incomes(state)], [{ [SCHOOL]: 200 }, [], [[today, SCHOOL, 100]]]);
});

test('деньги на счёте школы руками не меняют, и никуда его не предлагают', async () => {
  const me = await student(VISA, CASH);
  await become({ profit: 5100, withdrawn: 4650 });
  const { month: { items: [income], transfers: [taken] } } = await me.state();
  const [id, visa] = [me.ids[SCHOOL], me.ids.Visa];
  const locked = [
    me.post('/records', { kind: 'extra', amount: 5, accountId: id }),
    me.post('/records', { kind: 'income', amount: 5, accountId: id }),
    me.put(`/records/${income.id}`, { kind: 'income', amount: 5 }),
    me.del(`/records/${income.id}`),
    me.post('/transfers', { fromId: id, toId: visa, sent: 5 }),
    me.post('/transfers', { fromId: visa, toId: id, sent: 5 }),
    me.put(`/transfers/${taken.id}`, { fromId: id, toId: visa, sent: 5, received: 5, date: today }),
    me.put(`/transfers/${taken.id}`, { toId: id }),
    me.del(`/transfers/${taken.id}`),
    me.put(`/accounts/${id}`, { balance: 5 }),
    me.put(`/accounts/${id}`, { isMain: true }),
    me.del(`/accounts/${id}`),
    me.post('/payments', { title: 'Хостинг', amount: 5, currency: 'USD', period: 'month', nextDue: today, auto: true, accountId: id }),
    me.post('/debts', { title: 'Азиз', amount: 5, currency: 'USD', lent: true, accountId: id }),
  ];
  for (const answer of await Promise.all(locked)) assert.deepEqual(failure(answer), [400, ru.errors.school]);
  const lost = (await me.post('/records', { kind: 'income', amount: 7, currency: 'USD' })).body.unassigned[0];
  assert.deepEqual(failure(await me.post(`/records/${lost.id}/account`, { accountId: id })), [400, ru.errors.school]);

  const named = (await me.put(`/accounts/${id}`, { title: 'Академия' })).body.accounts.find((account) => account.id === id);
  assert.deepEqual([named.title, named.kind, named.balance], ['Академия', 'school', 450]);
  // доход остаётся под прежним названием
  await become({ profit: 5150 });
  assert.deepEqual(incomes(await me.state()).filter(([, , value]) => value !== 7), [[today, SCHOOL, 150]]);

  const [asks] = await say(me.id, '+30$ подарили');
  assert.deepEqual(buttons(asks).map(({ text }) => text), ['Visa', 'Наличные', 'Отменить']);
});

test('ключ удалили: бот говорит об этом один раз, а с новым всё продолжается', async () => {
  const me = await student(VISA);
  const health = async () => (await (await fetch(urlOf('/api/health'))).json()).school;
  assert.equal(await health(), 'ok');
  const [told, ...rest] = await become({ status: 401 });
  assert.deepEqual([told.text, rest, (await me.state()).school, await health()], [ru.school.refused, [], 'refused', 'schoolKey']);
  const times = asked.length;
  assert.deepEqual([await become({}), asked.length], [[], times]);

  Object.assign(school, { status: 200, profit: 5070 });
  assert.deepEqual(failure(await person().post('/school', { key: KEY })), [409, ru.errors.schoolOther]);
  school.owner = 'Другой';
  assert.deepEqual(failure(await me.post('/school', { key: KEY })), [409, ru.errors.schoolOther]);
  delete school.owner;
  const { body } = await me.post('/school', { key: KEY });
  assert.deepEqual([body.school, incomes(body), balances(body)], ['ok', [[today, SCHOOL, 70]], { Visa: 100, [SCHOOL]: 470 }]);

  // не отвечает — ничего страшного, но если давно, об этом видно
  await become({ status: 500 });
  assert.equal((await me.state()).school, 'ok');
  await prisma.school.updateMany({ data: { at: new Date(Date.now() - 11 * 60000) } });
  assert.equal((await me.state()).school, 'silent');
});

test('школу отключили: записанное остаётся, и дальше это обычный закрытый счёт', async () => {
  const me = await student(VISA);
  await become({ profit: 5100, withdrawn: 4650 });
  const { body } = await me.del('/school');
  assert.deepEqual([body.school, balances(body), incomes(body).length, moves(body).length], [null, { Visa: 150 }, 1, 1]);
  assert.deepEqual([config.schoolKey, fs.existsSync(config.schoolKeyFile)], ['', false]);
  const times = asked.length;
  await become({ profit: 9999 });
  assert.deepEqual([asked.length, incomes(await me.state())], [times, [[today, SCHOOL, 100]]]);
  assert.ok(body.categories.some(({ name }) => name === SCHOOL));
  assert.equal((await me.del(`/records/${body.month.items[0].id}`)).status, 200);
  // заново — с чистого листа
  const again = (await me.post('/school', { key: KEY })).body;
  assert.deepEqual([balances(again), incomes(again)], [{ Visa: 150, [SCHOOL]: 5349 }, []]);
});

test('помощник знает, что школу ведёт программа: он может только сказать, куда пришли деньги', async () => {
  const me = await student(VISA, CASH);
  const RULE = /Счёт с kind school/;
  await become({ profit: 5100, withdrawn: 4650 });
  const idOf = (data, title) => data.accounts.find((account) => account.title === title).id;
  let shown = think((data) => [{ type: 'change_transfer', id: data.transfers[0].id, from: idOf(data, SCHOOL), to: idOf(data, 'Наличные'), sent: 50 }]);
  const [moved] = await say(me.id, 'эти 50 долларов я взял наличными');
  assert.match(shown[0], RULE);
  assert.match(moved.text, /Онлайн-школа → Наличные: 50 \$/);
  assert.deepEqual(balances(await me.state()), { Visa: 100, 'Наличные': 50, [SCHOOL]: 450 });

  // лишнего не запишет, даже если решит
  shown = think((data) => [
    { type: 'record', kind: 'income', title: 'Школа', amount: 100, currency: 'USD', account: idOf(data, SCHOOL) },
    { type: 'change_transfer', id: data.transfers[0].id, sent: 70 },
    { type: 'remove', id: data.transfers[0].id },
  ]);
  await say(me.id, 'школа принесла 100 долларов');
  assert.ok(shown.at(-1).includes(ru.errors.school));
  assert.deepEqual(balances(await me.state()), { Visa: 100, 'Наличные': 50, [SCHOOL]: 450 });

  await me.del('/school');
  shown = think(() => []);
  await say(me.id, 'привет');
  assert.doesNotMatch(shown[0], RULE);
});

test('сказанное голосом: школу спрашивают, пока распознаётся речь, и ответ её не ждёт', async (t) => {
  const me = await student(VISA);
  think(() => []);
  const { fetch } = global;
  const before = asked.length;
  const times = () => asked.length - before;
  global.fetch = async (url, options) => {
    if (!String(url).endsWith('/audio/transcriptions')) return fetch(url, options);
    for (let i = 0; i < 100 && !times(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
    return Response.json({ text: 'привет' });
  };
  // в прошлый раз её спрашивали давно
  const now = Date.now;
  t.mock.method(Date, 'now', () => now() + 60000);
  school.profit = 5040;
  const { body: { text } } = await me.send('/chat/hear', Buffer.from('звук'), 'audio/wav');
  assert.equal(times(), 1);
  await me.post('/chat', { text, spoken: true });
  assert.deepEqual([times(), incomes(await me.state())], [1, [[today, SCHOOL, 40]]]);
});

test('ключ прислали в чат: он не остаётся в переписке и не уходит к ИИ', async () => {
  think();
  const me = person();
  const replies = await deliver(me.id, { message_id: 77, text: `${KEY}\n\napp.janob.io это моя школа` });
  assert.deepEqual(replies.map(({ text }) => text), [ru.school.connected('400 $')]);
  const deleted = () => telegram.sent.filter(({ method }) => method === 'deleteMessage').map(({ payload }) => payload);
  assert.deepEqual(deleted(), [{ chat_id: me.id, message_id: 77 }]);
  await me.del('/school');
  // и подписью к снимку
  const [signed] = await deliver(me.id, { message_id: 78, photo: [{ file_id: 'x.jpg', width: 90, height: 90 }], caption: KEY });
  assert.deepEqual([signed.text, deleted()], [ru.school.connected('400 $'), [{ chat_id: me.id, message_id: 78 }]]);
  await me.del('/school');

  const old = `janob_${'s'.repeat(32)}`;
  const { messages } = (await me.post('/chat', { text: `${KEY} вместо ${old}` })).body;
  assert.deepEqual(messages.map(({ mine, text }) => [mine, text]), [[true, 'janob_… вместо janob_…'], [false, ru.school.connected('400 $')]]);
  const { id } = await me.row();
  for (const key of [KEY, old]) assert.equal(await prisma.message.count({ where: { userId: id, text: { contains: key } } }), 0);

  school.status = 401;
  assert.deepEqual((await say(me.id, KEY)).map(({ text }) => text), [ru.errors.schoolKey]);
});
