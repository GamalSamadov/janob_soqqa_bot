// Помощники для тестов с базой: человек с Mini App, переписка с ботом и Telegram, который только запоминает
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { initData } = require('./telegram');
const config = require('../src/config/default');
const { prisma } = require('../src/database/connection');
const { app } = require('../src/app');
const bot = require('../src/core/bot');
const { registerBotRoutes } = require('../src/routes/bot.routes');
const { tick, refreshSchedule } = require('../src/core/scheduler');
const h = require('../src/core/helpers');

const TZ = 'Asia/Tashkent';
const today = h.todayStr(TZ);
// sent — что бот отправил после последнего сообщения. failWith — ошибка, которой Telegram отвечает вместо ответа
const telegram = { sent: [], failWith: null };

// ── Mini App ──
const FIRST_ID = 9_000_000_000 + crypto.randomInt(1_000_000) * 1000;
let nextId = FIRST_ID;
let server;

const urlOf = (path) => `http://127.0.0.1:${server.address().port}${path}`;

// ID человека попадает в список тех, кому бот открыт. Посторонний (stranger) в нём не появляется
function person({ stranger = false } = {}) {
  nextId += 1;
  const id = nextId;
  if (!stranger) config.allowedIds.push(String(id));
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(urlOf(`/api/client${path}`), {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `tma ${initData(id)}`, 'X-Timezone': TZ, ...headers },
      body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
    });
    const isJson = res.headers.get('content-type')?.includes('json');
    return { status: res.status, body: await (isJson ? res.json() : res.text()) };
  };
  return {
    id,
    state: async (month = '', until = '') => (await call('GET', `/state?month=${month}&until=${until}`)).body,
    get: (path, headers) => call('GET', path, undefined, headers),
    post: (path, body = {}) => call('POST', path, body),
    put: (path, body = {}) => call('PUT', path, body),
    patch: (path, body = {}) => call('PATCH', path, body),
    del: (path) => call('DELETE', path),
    send: (path, bytes, type) => call('POST', path, bytes, { 'Content-Type': type }),
    row: () => prisma.user.findUnique({ where: { telegramId: BigInt(id) } }),
  };
}

// Заводит счета и возвращает их id по названию
async function open(me, ...accounts) {
  for (const account of accounts) await me.post('/accounts', { currency: 'UZS', ...account });
  return Object.fromEntries((await me.state()).accounts.map(({ id, title }) => [title, id]));
}
const balances = ({ accounts }) => Object.fromEntries(accounts.map(({ title, balance }) => [title, balance]));

// ── Бот ──
let updateId = crypto.randomInt(1_000_000_000);
const update = (fields) => ({ update_id: updateId++, ...fields });
const from = (id, language_code) => ({ id, is_bot: false, first_name: 'Тест', language_code });
const chat = (id) => ({ id, type: 'private', first_name: 'Тест' });
const message = (id, fields, language) => update({ message: { message_id: 1, date: 1, from: from(id, language), chat: chat(id), ...fields } });

// То, что бот сказал: текстом или голосовым с подписью
const spoken = () => telegram.sent.filter(({ method }) => ['sendMessage', 'sendVoice'].includes(method))
  .map(({ payload }) => (payload.voice ? { ...payload, text: payload.caption, aloud: true } : payload));

// Возвращает то, что бот ответил
async function handle(incoming) {
  telegram.sent = [];
  await bot.handleUpdate(incoming);
  return spoken();
}
const deliver = (id, fields, language) => handle(message(id, fields, language));

// Человек заблокировал бота
function block(id) {
  const member = (status) => ({ user: bot.botInfo, status });
  return handle(update({ my_chat_member: { chat: chat(id), from: from(id), date: 1, old_chat_member: member('member'), new_chat_member: member('kicked') } }));
}

function say(id, text, language) {
  const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
  return deliver(id, { text, entities }, language);
}

// under — сообщение, под которым нажали кнопку
async function press(id, data, under = { text: 'x' }) {
  telegram.sent = [];
  await bot.handleUpdate(update({ callback_query: { id: '1', chat_instance: '1', from: from(id), data, message: { message_id: 1, date: 1, chat: chat(id), ...under } } }));
  return telegram.sent;
}

const buttons = ({ reply_markup: markup }) => markup?.inline_keyboard?.flat() || [];
const button = (reply, text) => buttons(reply).find((b) => b.text === text).callback_data;
const edited = (calls) => {
  const { payload } = calls.find(({ method }) => ['editMessageText', 'editMessageCaption'].includes(method));
  return { ...payload, text: payload.text ?? payload.caption };
};

// Меняет пользователя в базе, запускает расписание и возвращает то, что бот написал сам
async function runAt(fields, id) {
  telegram.sent = [];
  await prisma.user.update({ where: { telegramId: BigInt(id) }, data: fields });
  refreshSchedule();
  await tick();
  return spoken().filter(({ chat_id: to }) => to === id);
}

// ── До и после всех тестов файла ──
const RESULTS = {
  sendMessage: ({ chat_id: id, text }) => ({ message_id: 1, date: 1, chat: { id, type: 'private' }, text }),
  getFile: ({ file_id: id }) => ({ file_id: id, file_path: id.includes('.') ? `photos/${id}` : `voice/${id}.oga` }),
};

test.before(async () => {
  assert.match(process.env.TEST_DATABASE_URL, /@?(localhost|127\.0\.0\.1)[:/]/, 'тестовая база должна быть локальной');
  for (const command of ['npx prisma migrate deploy', 'node prisma/seed.js']) {
    execSync(command, { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
  }
  bot.botInfo = { id: 1, is_bot: true, first_name: 'Bot', username: 'test_bot' };
  bot.api.config.use(async (prev, method, payload) => {
    if (telegram.failWith) return { ok: false, ...telegram.failWith };
    telegram.sent.push({ method, payload });
    return { ok: true, result: RESULTS[method]?.(payload) ?? true };
  });
  registerBotRoutes();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});

test.after(async () => {
  await prisma.user.deleteMany({ where: { telegramId: { gt: BigInt(FIRST_ID), lte: BigInt(nextId) } } });
  await prisma.$disconnect();
  server.close();
});

module.exports = { TZ, today, telegram, urlOf, person, open, balances, message, deliver, block, say, press, buttons, button, edited, runAt };
