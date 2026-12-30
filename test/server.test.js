// API, бот и расписание вместе с базой. Нужна пустая локальная база, таблицы тест создаст сам:
// TEST_DATABASE_URL=postgresql://localhost/soqqa_test npm test
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execSync } = require('node:child_process');

if (!process.env.TEST_DATABASE_URL) {
  test('API и бот', { skip: 'не указан TEST_DATABASE_URL' }, () => {});
  return;
}

const { initData } = require('./telegram');
const { prisma } = require('../src/database/connection');
const { app, WEBHOOK_PATH, webhookSecret } = require('../src/app');
const bot = require('../src/core/bot');
const { registerBotRoutes } = require('../src/routes/bot.routes');
const { tick, refreshSchedule } = require('../src/core/scheduler');
const h = require('../src/core/helpers');

const TZ = 'Asia/Tashkent';
const today = h.todayStr(TZ);
const FIRST_ID = 9_000_000_000 + (Date.now() % 1_000_000) * 100;
let nextId = FIRST_ID;
let server;
let base;
let sent = [];
let failWith = null;

// ── Помощники ──
function person() {
  nextId += 1;
  const id = nextId;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}/api/client${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `tma ${initData(id)}`, 'X-Timezone': TZ, ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return {
    id,
    state: async (month = '') => (await call('GET', `/state?month=${month}`)).body,
    get: (path, headers) => call('GET', path, undefined, headers),
    post: (path, body = {}) => call('POST', path, body),
    put: (path, body = {}) => call('PUT', path, body),
    patch: (path, body = {}) => call('PATCH', path, body),
    del: (path) => call('DELETE', path),
    row: () => prisma.user.findUnique({ where: { telegramId: BigInt(id) } }),
  };
}

let updateId = 1;
const from = (id) => ({ id, is_bot: false, first_name: 'Тест' });
const chat = (id) => ({ id, type: 'private', first_name: 'Тест' });

async function say(id, text) {
  sent = [];
  const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: 1, from: from(id), chat: chat(id), text, entities } });
  return sent.filter((call) => call.method === 'sendMessage').map((call) => call.payload);
}

async function press(id, data) {
  sent = [];
  await bot.handleUpdate({ update_id: updateId++, callback_query: { id: '1', chat_instance: '1', from: from(id), data, message: { message_id: 1, date: 1, chat: chat(id), text: 'x' } } });
  return sent;
}

const buttons = (message) => message.reply_markup?.inline_keyboard?.flat() || [];
const pay = { title: 'Аренда дома', amount: 3000000, period: 'month', nextDue: today };

test.before(async () => {
  assert.match(process.env.TEST_DATABASE_URL, /@?(localhost|127\.0\.0\.1)[:/]/, 'тестовая база должна быть локальной');
  for (const command of ['npx prisma migrate deploy', 'node prisma/seed.js']) {
    execSync(command, { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
  }
  bot.botInfo = { id: 1, is_bot: true, first_name: 'Bot', username: 'test_bot' };
  bot.api.config.use(async (prev, method, payload) => {
    if (failWith) return { ok: false, ...failWith };
    sent.push({ method, payload });
    return { ok: true, result: method === 'sendMessage' ? { message_id: 1, date: 1, chat: { id: payload.chat_id, type: 'private' }, text: payload.text } : true };
  });
  registerBotRoutes();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await prisma.user.deleteMany({ where: { telegramId: { gt: BigInt(FIRST_ID), lte: BigInt(nextId) } } });
  await prisma.$disconnect();
  server.close();
});

// ── API ──
test('без подписи Telegram данные не отдаём', async () => {
  const me = person();
  assert.equal((await me.get('/state', { Authorization: '' })).status, 401);
  assert.equal((await me.get('/state', { Authorization: `tma ${initData(me.id, { botId: '1' })}` })).status, 401);
  assert.equal((await me.get('/state', { Authorization: `tma ${initData(me.id).replace('auth_date=1', 'auth_date=2')}` })).status, 401);
});

test('новый пользователь: пусто, вопрос в 20:00, часовой пояс из телефона', async () => {
  const me = person();
  const { body } = await me.get('/state', { 'X-Timezone': 'Europe/Istanbul' });
  assert.equal(body.balanceKnown, false);
  assert.equal(body.balance, 0);
  assert.deepEqual(body.month.sums, { income: 0, fixed: 0, vital: 0, extra: 0, goal: 0, invest: 0 });
  assert.deepEqual(body.settings, { reminderTime: '20:00', remindersOn: true });
  assert.equal((await me.row()).timezone, 'Europe/Istanbul');
  await me.get('/state', { 'X-Timezone': 'Nowhere/City' });
  assert.equal((await me.row()).timezone, 'Europe/Istanbul');
});

test('остаток считается от указанной суммы', async () => {
  const me = person();
  await me.post('/records', { kind: 'extra', amount: 70000 });
  assert.equal((await me.state()).balance, -70000);
  let state = (await me.patch('/settings', { balance: 5000000 })).body;
  assert.equal(state.balanceKnown, true);
  assert.equal(state.balance, 5000000);

  await me.post('/records', { kind: 'income', amount: 1000000 });
  await me.post('/records', { kind: 'vital', amount: 200000 });
  await me.post('/records', { kind: 'invest', amount: 300000 });
  // задним числом: эти деньги ушли до пересчёта, остаток не меняется
  await me.post('/records', { kind: 'extra', amount: 999, date: h.addDays(today, -40) });
  state = await me.state();
  assert.equal(state.balance, 5500000);
  assert.equal(state.total.sums.invest, 300000);
  assert.equal(state.month.sums.income, 1000000);
  assert.equal(state.month.sums.extra, 70000);
  assert.equal((await me.state(h.addDays(today, -40).slice(0, 7))).month.sums.extra, 999);
});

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
  assert.deepEqual(total.sums, { income: 11000000, fixed: 3000000, vital: 0, extra: 7, goal: 0, invest: 100000 });
  assert.deepEqual(total.items.sort((a, b) => b.amount - a.amount), [
    { kind: 'income', title: 'Зарплата', amount: 11000000 },
    { kind: 'fixed', title: 'Аренда дома', amount: 3000000 },
    { kind: 'invest', title: 'Инвестиции', amount: 100000 },
    { kind: 'extra', title: 'Необязательное', amount: 7 },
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
  assert.equal((await me.patch('/settings', { balance: 'abc' })).status, 400);
});

test('платёж: оплата, повтор, отмена, правка', async () => {
  const me = person();
  const [payment] = (await me.post('/payments', pay)).body.payments;
  const next = h.nextDue(today, 'month', Number(today.slice(8)));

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
  await me.patch('/settings', { balance: 20000000 });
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
  await me.post('/records', { kind: 'vital', amount: 5, title: 'Моё' });
  const mine = await me.state();
  const record = mine.month.items[0].id;
  const payment = mine.payments[0].id;
  const goal = mine.goals[0].id;
  const category = mine.categories.find((c) => c.name === 'Моё').id;
  await other.state();

  const denied = async (promise) => assert.equal((await promise).status, 404);
  await denied(other.put(`/records/${record}`, { kind: 'extra', amount: 1 }));
  await denied(other.del(`/records/${record}`));
  await denied(other.put(`/payments/${payment}`, pay));
  await denied(other.del(`/payments/${payment}`));
  await denied(other.post(`/payments/${payment}/pay`, { due: today }));
  await denied(other.put(`/goals/${goal}`, { title: 'x', amount: 1 }));
  await denied(other.del(`/goals/${goal}`));
  await denied(other.post(`/goals/${goal}/done`));
  await denied(other.post(`/goals/${goal}/reopen`));
  await denied(other.post('/records', { kind: 'fixed', paymentId: payment, due: today, amount: 1 }));
  await denied(other.post('/records', { kind: 'goal', goalId: goal, amount: 1 }));
  await denied(other.post('/records', { kind: 'vital', categoryId: category, amount: 1 }));
  assert.deepEqual(await me.state(), mine);
});

// ── Бот ──
test('бот: сообщения принимаются только от Telegram', async () => {
  const send = (secret) => fetch(`${base}${WEBHOOK_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: updateId++ }),
  });
  assert.equal((await send('wrong')).status, 401);
  assert.equal((await send(webhookSecret)).status, 200);
});

test('бот: ответ не ушёл, а запись одна: Telegram не должен присылать сообщение снова', async () => {
  const me = person();
  const deliver = () => fetch(`${base}${WEBHOOK_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': webhookSecret },
    body: JSON.stringify({ update_id: updateId++, message: { message_id: 1, date: 1, from: from(me.id), chat: chat(me.id), text: 'бензин 120к' } }),
  });
  failWith = { error_code: 500, description: 'Internal Server Error' };
  const { status } = await deliver();
  failWith = null;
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
  assert.match(reply.text, /Бензин: −120 000\nЗарплата: \+3 000 000/);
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
  const step = (await press(me.id, buttons(question).find((b) => b.text === 'Платежи').callback_data)).find((c) => c.method === 'editMessageText');
  assert.deepEqual(buttons(step.payload).map((b) => b.text), ['Аренда дома', 'Другое']);
  const done = await press(me.id, buttons(step.payload)[0].callback_data);
  assert.match(done.at(-1).payload.text, /Аренда дома: −3 000 000\n\nАренда дома, следующий платёж/);
  await press(me.id, buttons(question).find((b) => b.text === 'Важное').callback_data);
  const { month } = await me.state();
  assert.deepEqual([month.sums.fixed, month.sums.vital], [3000000, 3000000]);
});

test('бот: запись дня в два шага', async () => {
  const me = person();
  await me.patch('/settings', { balance: 1000000 });
  assert.match((await say(me.id, '/checkin'))[0].text, /Сколько заработано сегодня/);
  assert.match((await say(me.id, 'не знаю'))[0].text, /Не вижу суммы/);
  assert.match((await say(me.id, '250к'))[0].text, /Сколько потрачено сегодня/);
  const [done] = await say(me.id, 'бензин 120к, маме 30к');
  assert.match(done.text, /день записан/);
  assert.match(done.text, /Семья, маме: −30 000/);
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
  assert.deepEqual((await me.state()).month.sums, { income: 0, fixed: 0, vital: 0, extra: 90000, goal: 0, invest: 0 });
});

// ── Расписание ──
async function runAt(fields, id) {
  sent = [];
  await prisma.user.update({ where: { telegramId: BigInt(id) }, data: fields });
  refreshSchedule();
  await tick();
  return sent.filter((c) => c.method === 'sendMessage' && c.payload.chat_id === id).map((c) => c.payload);
}

test('расписание: вопрос и напоминание приходят по одному разу', async () => {
  const me = person();
  await me.post('/payments', { ...pay, nextDue: h.addDays(today, -2) });
  await me.post('/payments', { ...pay, title: 'YouTube Premium', amount: 30000, auto: true });
  await prisma.payment.updateMany({ where: { user: { telegramId: BigInt(me.id) } }, data: { remindedOn: null } });
  const quiet = h.nowHM(TZ) < '10:00' || h.nowHM(TZ) >= '22:00';
  const past = { lastWeeklyReport: today, lastMonthlyReport: today };

  const first = await runAt({ ...past, reminderTime: h.nowHM(TZ) }, me.id);
  const question = first.find((m) => /Сколько сегодня заработано/.test(m.text));
  assert.match(question.text, /расходы 30 000/);
  assert.match(question.text, /Аренда дома, 3 000 000 сум: просрочен на 2 дня/);
  assert.deepEqual(buttons(question).map((b) => b.text), ['Записать', 'Ответить здесь']);
  assert.equal(first.length, quiet ? 1 : 2);
  assert.equal((await runAt({}, me.id)).length, 0);

  // «Оплачено» из напоминания
  const { id } = (await me.state()).payments.find((p) => !p.auto);
  const calls = await press(me.id, `pay:${id}:${h.addDays(today, -2)}`);
  assert.match(calls.find((c) => c.method === 'sendMessage').payload.text, /Аренда дома: −3 000 000/);
  assert.match(calls.find((c) => c.method === 'editMessageText').payload.text, /Все платежи отмечены/);
  const again = await press(me.id, `pay:${id}:${h.addDays(today, -2)}`);
  assert.match(again.find((c) => c.method === 'sendMessage').payload.text, /уже отмечен/);
});

test('расписание: заблокировали бота — перестаём писать, сбой связи — пробуем ещё раз', async () => {
  const me = person();
  await me.state();
  const now = { lastWeeklyReport: today, lastMonthlyReport: today, reminderTime: h.nowHM(TZ), lastReminderDate: null };
  failWith = { error_code: 502, description: 'Bad Gateway' };
  await runAt(now, me.id);
  assert.equal((await me.row()).lastReminderDate, null);
  failWith = null;
  assert.equal((await runAt({}, me.id)).length, 1);

  failWith = { error_code: 403, description: 'Forbidden: bot was blocked by the user' };
  await runAt(now, me.id);
  failWith = null;
  assert.equal((await me.row()).remindersOn, false);
  assert.equal((await runAt({ lastReminderDate: null }, me.id)).length, 0);
});

// ── Админка ──
test('админка: удаление оплаты открывает срок, смена группы переносит записи', async () => {
  const me = person();
  const { body } = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test' }) })
    .then(async (r) => ({ body: await r.json() }));
  const admin = async (method, path, data) => (await fetch(`${base}/api/admin${path}`, {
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
});
