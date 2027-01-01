// Страница /token: владелец вставляет токен бота с телефона, доступ к серверу не нужен.
// Поле открыто, только пока рабочего токена нет. Подходит лишь токен бота BOT_ID, у посторонних его нет
const fs = require('fs');
const express = require('express');
const config = require('../config/default');
const bot = require('../core/bot');

const STYLE = `
  :root { color-scheme: dark; font: 500 16px/1.45 system-ui, sans-serif; color: #f4f4f1; background: #202124; -webkit-text-size-adjust: 100% }
  * { box-sizing: border-box }
  body { margin: 0 }
  main { max-width: 480px; margin: 0 auto; padding: 48px 16px; display: flex; flex-direction: column; gap: 20px }
  h1, p { margin: 0 }
  h1 { font-size: 26px; line-height: 1.2 }
  p { color: #a3a4a9 }
  .error { color: #f28b82 }
  form { display: contents }
  input { width: 100%; height: 56px; padding: 0 20px; border: 0; border-radius: 16px; background: #2c2d31; color: inherit; font: inherit; outline-color: #d3ee8e }
  button { height: 56px; border: 0; border-radius: 28px; background: #d3ee8e; color: #1e1f22; font: inherit; font-weight: 700 }`;

const page = (content) => `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#202124">
<meta name="robots" content="noindex">
<title>Janob Soqqa</title>
<style>${STYLE}</style>
</head>
<body><main>${content}</main></body>
</html>`;

const form = (error) => page(`
<h1>Подключить бота</h1>
<p>В Telegram открой @BotFather, отправь /mybots, выбери своего бота и нажми API Token. Скопируй токен и вставь сюда.</p>
<form method="post" action="/token">
<input name="token" aria-label="Токен бота" placeholder="Токен бота" required autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
${error ? `<p class="error" role="alert">${error}</p>` : ''}
<button>Подключить</button>
</form>
<p>Другой бот не подойдёт. После подключения поле закроется.</p>`);

const done = page(`
<h1>Готово</h1>
<p>Бот включится в течение минуты: начнёт отвечать, задавать вечерний вопрос и напоминать о платежах. Эту страницу можно закрыть.</p>`);

const connected = page(`
<h1>Бот подключён</h1>
<p>Чтобы поменять токен, выпусти новый в @BotFather и снова открой эту страницу.</p>`);

const fixed = page(`
<h1>Telegram не принимает токен</h1>
<p>Он задан в настройках сервера. Поменяй BOT_TOKEN в Dokploy, вкладка Environment, и нажми Deploy.</p>`);

// Принимает ли Telegram этот токен
async function isAccepted(token) {
  const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(10000) });
  if (response.status === 401 || response.status === 404) return false;
  if (!response.ok) throw new Error(`getMe: ${response.status}`);
  return true;
}

// Токен могли отозвать в @BotFather только что. Спрашиваем Telegram не чаще раза в 5 секунд, ответ учтёт core/bot.js
let checkedAt = 0;
async function isConnected() {
  if (config.botToken && Date.now() - checkedAt > 5000) {
    checkedAt = Date.now();
    await bot.api.getMe().catch(() => {});
  }
  return Boolean(config.botToken);
}

const router = express.Router();

router.use(async (req, res, next) => {
  // Traefik перед контейнером сообщает, как открыли страницу: токен принимаем только по HTTPS
  if (req.get('x-forwarded-proto') !== 'https') return res.redirect(`${config.serverUrl}/token`);
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors https://web.telegram.org",
  });
  if (await isConnected()) return res.send(connected);
  if (!config.tokenFile) return res.send(fixed);
  next();
});

router.get('/', (req, res) => res.send(form()));

router.post('/', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  const refuse = (status, error) => res.status(status).send(form(error));
  const token = String(req.body?.token || '').trim();
  if (!/^\d+:[\w-]{30,}$/.test(token)) return refuse(400, 'Это не похоже на токен. Он начинается с цифр, потом двоеточие и длинный набор букв.');
  if (token.split(':')[0] !== config.botId) return refuse(403, 'Это токен другого бота.');

  let accepted;
  try {
    accepted = await isAccepted(token);
  } catch {
    return refuse(502, 'Telegram не ответил, попробуй ещё раз.');
  }
  if (!accepted) return refuse(400, 'Telegram не принял этот токен. Скопируй его ещё раз целиком.');

  fs.writeFileSync(config.tokenFile, token, { mode: 0o600 });
  console.log('🔑 Токен бота сохранён, перезапускаюсь');
  // Контейнер запустится снова, уже с ботом и без этой страницы
  res.on('finish', () => process.exit(0));
  res.send(done);
});

module.exports = router;
