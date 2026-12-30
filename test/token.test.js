// Сервер без токена: Mini App узнаёт людей по подписи Telegram, а токен можно вставить на странице /token
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const config = require('../src/config/default');
const tokenRoutes = require('../src/routes/token.routes');
const { adminAuth, checkAdminPassword, verifyInitData } = require('../src/middlewares/auth.middleware');

const OWN = `111111:${'a'.repeat(35)}`;
const REVOKED = `111111:${'b'.repeat(35)}`;
const OTHER = `222222:${'c'.repeat(35)}`;
const HTTPS = { 'X-Forwarded-Proto': 'https' };

const telegram = crypto.generateKeyPairSync('ed25519');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'soqqa-token-'));
const before = { ...config };
const realFetch = global.fetch;
let asked = [];
let offline = false;
let server;
let base;

const open = (headers = HTTPS) => fetch(`${base}/token`, { headers, redirect: 'manual' });
const send = async (token, headers = HTTPS) => {
  const res = await fetch(`${base}/token`, { method: 'POST', headers, body: new URLSearchParams({ token }), redirect: 'manual' });
  return { status: res.status, text: await res.text() };
};

// Данные, которые Mini App получает от Telegram: подпись зависит от номера бота
function signed(botId, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ auth_date: String(authDate), chat_type: 'private', user: JSON.stringify({ id: 5, first_name: 'Тест' }) });
  const lines = [...params].map(([k, v]) => `${k}=${v}`).join('\n');
  params.set('signature', crypto.sign(null, Buffer.from(`${botId}:WebAppData\n${lines}`), telegram.privateKey).toString('base64url'));
  params.set('hash', 'не проверяем без токена');
  return params.toString();
}

test.before(async () => {
  Object.assign(config, { botToken: '', botId: '111111', telegramKey: telegram.publicKey, tokenFile: path.join(folder, 'bot-token') });
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.telegram.org/')) return realFetch(url, options);
    asked.push(String(url).match(/\/bot(.+)\/getMe$/)[1]);
    if (offline) throw new Error('fetch failed');
    return asked.at(-1) === OWN ? Response.json({ ok: true }) : Response.json({ ok: false }, { status: 401 });
  };
  server = express().use('/token', tokenRoutes).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  Object.assign(config, before);
  global.fetch = realFetch;
  server.close();
  fs.rmSync(folder, { recursive: true });
});

test('без токена: верим только подписи Telegram для нашего бота', () => {
  assert.equal(verifyInitData(signed('111111')).id, 5);
  assert.equal(verifyInitData(signed('222222')), null);
  assert.equal(verifyInitData(signed('111111').replace('%3A5%2C', '%3A6%2C')), null);
  assert.equal(verifyInitData(signed('111111', 1)), null);
  assert.equal(verifyInitData('user=%7B%22id%22%3A5%7D&auth_date=1&hash=x'), null);
  assert.equal(verifyInitData('user=%7B%22id%22%3A5%7D&auth_date=1&signature='), null);
  assert.equal(verifyInitData(''), null);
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
  assert.equal(enter(crypto.createHmac('sha256', '').update('admin:').digest('hex')), 401);
  config.adminPassword = before.adminPassword;
});

test('страница токена: только по HTTPS', async () => {
  const plain = await open({});
  assert.equal(plain.status, 302);
  assert.equal(plain.headers.get('location'), 'https://app.example/token');
  assert.equal((await send(OWN, {})).status, 302);
  assert.deepEqual(asked, []);
  const page = await open();
  assert.equal(page.status, 200);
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
  assert.equal(fs.existsSync(config.tokenFile), false);
  assert.equal(exit.mock.callCount(), 0);
});

test('страница токена: свой токен сохраняем в закрытый файл и перезапускаемся', async (t) => {
  const exit = t.mock.method(process, 'exit', () => {});
  const { status, text } = await send(` ${OWN}\n`);
  assert.equal(status, 200);
  assert.equal(text.includes(OWN), false);
  assert.equal(fs.readFileSync(config.tokenFile, 'utf8'), OWN);
  assert.equal(fs.statSync(config.tokenFile).mode & 0o777, 0o600);
  assert.equal(exit.mock.callCount(), 1);
});
