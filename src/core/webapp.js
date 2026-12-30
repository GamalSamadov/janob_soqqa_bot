const config = require('../config/default');
const bot = require('./bot');

let currentUrl = config.serverUrl;
let lastAppliedUrl = null;

function getWebAppUrl() {
  return currentUrl;
}

async function applyMenuButton(url) {
  if (url === lastAppliedUrl) return;
  try {
    await bot.api.setChatMenuButton({
      menu_button: { type: 'web_app', text: 'Открыть', web_app: { url } },
    });
    lastAppliedUrl = url;
    console.log(`📱 Mini App подключена к боту: ${url}`);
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
      await applyMenuButton(url);
    } else if (!currentUrl && !warned) {
      warned = true;
      console.log('⏳ Жду ngrok… Запусти в отдельном окне терминала: npm run tunnel');
    }
  };
  check();
  setInterval(check, 10000).unref();
}

module.exports = { getWebAppUrl, startWebAppWatcher };
