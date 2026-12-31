const config = require('../config/default');
const { LANGUAGES, textsFor } = require('../i18n');
const bot = require('./bot');

let currentUrl = config.serverUrl;
let lastAppliedUrl = null;

function getWebAppUrl() {
  return currentUrl;
}

function menuButton(t) {
  return { type: 'web_app', text: t.buttons.open, web_app: { url: currentUrl } };
}

function commandsOf(t) {
  return Object.entries(t.commands).map(([command, description]) => ({ command, description }));
}

// Команды для тех, кто ещё не выбрал язык: Telegram покажет их на языке телефона
async function applyCommands() {
  await bot.api.setMyCommands(commandsOf(LANGUAGES.ru));
  await bot.api.setMyCommands(commandsOf(LANGUAGES.uz), { language_code: 'uz' });
}

// Кнопка и команды в чате на языке, который выбрал пользователь
async function applyLanguage({ telegramId, language }) {
  if (!config.botToken) return;
  const t = textsFor(language);
  const chat_id = Number(telegramId);
  try {
    await bot.api.setMyCommands(commandsOf(t), { scope: { type: 'chat', chat_id } });
    if (currentUrl) await bot.api.setChatMenuButton({ chat_id, menu_button: menuButton(t) });
  } catch (error) {
    console.error('⚠️  Не удалось поменять язык кнопок:', error.message);
  }
}

async function applyMenuButton() {
  if (currentUrl === lastAppliedUrl) return;
  try {
    await bot.api.setChatMenuButton({ menu_button: menuButton(LANGUAGES.ru) });
    lastAppliedUrl = currentUrl;
    console.log(`📱 Mini App подключена к боту: ${currentUrl}`);
  } catch (error) {
    console.error('⚠️  Не удалось поставить кнопку Mini App:', error.message);
  }
}

async function detectNgrokUrl() {
  try {
    const response = await fetch(config.ngrokApiUrl, { signal: AbortSignal.timeout(2000) });
    const data = await response.json();
    const tunnel = (data.tunnels || []).find(
      (t) => t.public_url?.startsWith('https://') && String(t.config?.addr || '').endsWith(String(config.miniAppPort)),
    );
    return tunnel ? tunnel.public_url.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

// Адрес Mini App на сервере известен заранее, при разработке его выдаёт ngrok
function startWebAppWatcher() {
  let warned = false;
  const check = async () => {
    const url = config.serverUrl || (await detectNgrokUrl());
    if (url) {
      currentUrl = url;
      await applyMenuButton();
    } else if (!currentUrl && !warned) {
      warned = true;
      console.log('⏳ Жду ngrok… Запусти в отдельном окне терминала: npm run tunnel');
    }
  };
  check();
  setInterval(check, 10000).unref();
}

module.exports = { getWebAppUrl, applyCommands, applyLanguage, startWebAppWatcher };
