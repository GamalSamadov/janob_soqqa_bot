// Токен бота: вход в Mini App от него не зависит, а вставить или поменять его можно на странице /token
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { initData } = require('./telegram');
const config = require('../src/config/default');
const bot = require('../src/core/bot');
const tokenRoutes = require('../src/routes/token.routes');
const { adminAuth, checkAdminPassword, verifyInitData } = require('../src/middlewares/auth.middleware');

const OWN = `123456:${'a'.repeat(35)}`;
const REVOKED = `123456:${'b'.repeat(35)}`;
const OTHER = `222222:${'c'.repeat(35)}`;
const HTTPS = { 'X-Forwarded-Proto': 'https' };

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'soqqa-token-'));
const tokenFile = path.join(folder, 'bot-token');
const realFetch = global.fetch;
let asked = [];
let offline = false;
let server;
let base;

const open = async (headers = HTTPS) => {
  const res = await fetch(`${base}/token`, { headers, redirect: 'manual' });
  return { status: res.status, headers: res.headers, text: await res.text() };
};
const send = async (token, headers = HTTPS) => {
  const res = await fetch(`${base}/token`, { method: 'POST', headers, body: new URLSearchParams({ token }), redirect: 'manual' });
  return { status: res.status, text: await res.text() };
};
const accepts = (token) => (token === OWN ? { ok: true, result: { id: 123456 } } : { ok: false, error_code: 401, description: 'Unauthorized' });

test.before(async () => {
  test.mock.method(console, 'log', () => {}); // вывод сервера сбивает запуск тестов в Node 22
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.telegram.org/')) return realFetch(url, options);
    asked.push(String(url).match(/\/bot(.+)\/getMe$/)[1]);
    if (offline) throw new Error('fetch failed');
    const reply = accepts(asked.at(-1));
    return Response.json(reply, { status: reply.error_code || 200 });
  };
  // Вместо сети — ответ Telegram на токен, с которым сервер работает сейчас. Дальше его разбирает core/bot.js
  const [watch] = bot.api.config.installedTransformers();
  bot.api.config.use((call, ...request) => watch(async () => accepts(config.botToken), ...request));
  server = express().use('/token', tokenRoutes).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  asked = [];
  Object.assign(config, { botToken: '', tokenFile });
});

test.after(() => {
  global.fetch = realFetch;
  server.close();
  fs.rmSync(folder, { recursive: true });
});

test('вход: верим только подписи Telegram для нашего бота, токен не важен', () => {
  for (const token of ['', OWN, REVOKED]) {
    config.botToken = token;
    assert.equal(verifyInitData(initData(5)).id, 5);
  }
  assert.equal(verifyInitData(initData(5, { botId: '222222' })), null);
  assert.equal(verifyInitData(initData(5, { authDate: 1 })), null);
  assert.equal(verifyInitData(initData(5).replace('%3A5%2C', '%3A6%2C')), null);
  assert.equal(verifyInitData(''), null);
});

test('вход: с утёкшим токеном за другого не войти', () => {
  config.botToken = OWN;
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: '{"id":5}' });
  const secret = crypto.createHmac('sha256', 'WebAppData').update(OWN).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update([...params].map(([k, v]) => `${k}=${v}`).join('\n')).digest('hex'));
  assert.equal(verifyInitData(params.toString()), null);
});

test('без пароля админка закрыта', () => {
  const enter = (token) => {
    let status = 200;
    adminAuth({ get: () => `Bearer ${token}` }, { status: (code) => { status = code; return { json() {} }; } }, () => {});
    return status;
  };
  assert.equal(enter(checkAdminPassword('test')), 200);
  config.adminPassword = '';
  assert.equal(checkAdminPassword(''), null);
  assert.equal(checkAdminPassword(undefined), null);
  assert.equal(enter(crypto.createHmac('sha256', '').update('admin').digest('hex')), 401);
  config.adminPassword = 'test';
});

test('страница токена: только по HTTPS', async () => {
  const plain = await open({});
  assert.equal(plain.status, 302);
  assert.equal(plain.headers.get('location'), 'https://app.example/token');
  assert.equal((await send(OWN, {})).status, 302);
  assert.deepEqual(asked, []);
  const page = await open();
  assert.match(page.text, /<form/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
});

test('страница токена: чужой, отозванный и мусор не принимаем', async (t) => {
  const exit = t.mock.method(process, 'exit', () => {});
  for (const garbage of ['', '<script>', `x${OWN}`]) assert.equal((await send(garbage)).status, 400);
  assert.equal((await send(OTHER)).status, 403);
  assert.deepEqual(asked, []);
  assert.equal((await send(REVOKED)).status, 400);
  offline = true;
  assert.equal((await send(OWN)).status, 502);
  offline = false;
  assert.equal(fs.existsSync(tokenFile), false);
  assert.equal(exit.mock.callCount(), 0);
});

test('страница токена: свой токен сохраняем в закрытый файл и перезапускаемся', async (t) => {
  const exit = t.mock.method(process, 'exit', () => {});
  const { status, text } = await send(` ${OWN}\n`);
  assert.equal(status, 200);
  assert.equal(text.includes(OWN), false);
  assert.equal(fs.readFileSync(tokenFile, 'utf8'), OWN);
  assert.equal(fs.statSync(tokenFile).mode & 0o777, 0o600);
  assert.equal(exit.mock.callCount(), 1);
  fs.rmSync(tokenFile);
});

test('страница токена: пока токен работает, поле закрыто, а после отзыва в @BotFather открывается', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 });
  t.mock.method(process, 'exit', () => {});
  t.mock.method(console, 'error', () => {});
  config.botToken = OWN;
  assert.match((await open()).text, /Бот подключён/);
  await send(OWN);
  assert.equal(fs.existsSync(tokenFile), false);
  assert.deepEqual(asked, []);

  config.botToken = REVOKED;
  t.mock.timers.tick(6000);
  assert.match((await open()).text, /<form/);
  assert.equal(config.botToken, '');
  await send(OWN);
  assert.equal(fs.readFileSync(tokenFile, 'utf8'), OWN);
});

test('страница токена: токен из BOT_TOKEN меняют там же, где он задан', async () => {
  config.tokenFile = null;
  assert.match((await open()).text, /Поменяй BOT_TOKEN/);
  assert.match((await send(OWN)).text, /Поменяй BOT_TOKEN/);
  assert.deepEqual(asked, []);
});
