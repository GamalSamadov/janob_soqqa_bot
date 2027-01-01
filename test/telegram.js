// Своя пара ключей вместо ключа Telegram: так тесты подписывают вход в Mini App
const crypto = require('node:crypto');
const config = require('../src/config/default');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
config.telegramKey = publicKey;

function initData(id, { botId = config.botId, authDate = Math.floor(Date.now() / 1000) } = {}) {
  const params = new URLSearchParams({ auth_date: String(authDate), chat_type: 'private', user: JSON.stringify({ id, first_name: 'Тест' }) });
  const lines = [...params].map(([key, value]) => `${key}=${value}`).join('\n');
  params.set('signature', crypto.sign(null, Buffer.from(`${botId}:WebAppData\n${lines}`), privateKey).toString('base64url'));
  params.set('hash', 'не проверяем');
  return params.toString();
}

module.exports = { initData };
