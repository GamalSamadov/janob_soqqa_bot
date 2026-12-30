const crypto = require('crypto');
const config = require('../config/default');
const User = require('../models/User');

const INIT_DATA_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Данные пришли от Telegram и для нашего бота? С токеном сверяем hash, без токена проверяем подпись Telegram
function isGenuine(params) {
  const withoutKeys = (...keys) => [...params.entries()]
    .filter(([key]) => !keys.includes(key))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  if (config.botToken) {
    const secret = crypto.createHmac('sha256', 'WebAppData').update(config.botToken).digest();
    const expected = crypto.createHmac('sha256', secret).update(withoutKeys('hash')).digest('hex');
    return safeEqual(expected, params.get('hash') || '');
  }
  const signed = Buffer.from(`${config.botId}:WebAppData\n${withoutKeys('hash', 'signature')}`);
  return crypto.verify(null, signed, config.telegramKey, Buffer.from(params.get('signature') || '', 'base64url'));
}

function verifyInitData(initData) {
  const params = new URLSearchParams(initData);
  if (!isGenuine(params)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > INIT_DATA_MAX_AGE_SEC) return null;

  try {
    return JSON.parse(params.get('user'));
  } catch {
    return null;
  }
}

async function telegramAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const initData = header.startsWith('tma ') ? header.slice(4) : req.get('x-telegram-init-data');
  const tgUser = initData ? verifyInitData(initData) : null;
  if (!tgUser?.id) {
    return res.status(401).json({ error: 'Откройте приложение через Telegram-бота' });
  }
  req.user = await User.findOrCreate(tgUser, req.get('x-timezone'));
  next();
}

function adminToken() {
  return crypto.createHmac('sha256', config.adminPassword).update(`admin:${config.botToken}`).digest('hex');
}

function checkAdminPassword(password) {
  return config.adminPassword && safeEqual(password || '', config.adminPassword) ? adminToken() : null;
}

function adminAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!config.adminPassword || !token || !safeEqual(token, adminToken())) {
    return res.status(401).json({ error: 'Нужно войти в админ-панель' });
  }
  next();
}

module.exports = { telegramAuth, adminAuth, checkAdminPassword, isGenuine, verifyInitData };
