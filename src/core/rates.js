// Курсы валют Центрального банка Узбекистана. Если его сайт не отвечает, считаем по последним известным
const { prisma } = require('../database/connection');
const { BASE, CURRENCIES } = require('./currency');

const SOURCE = 'https://cbu.uz/uz/arkhiv-kursov-valyut/json/';
const REFRESH_MS = 6 * 60 * 60 * 1000;

async function refreshRates() {
  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`ответ ${response.status}`);
    const found = new Map((await response.json()).map((row) => [row.Ccy, row.Rate / row.Nominal]));
    for (const currency of Object.keys(CURRENCIES)) {
      const value = found.get(currency);
      if (currency !== BASE && value > 0) await prisma.rate.upsert({ where: { currency }, update: { value }, create: { currency, value } });
    }
  } catch (error) {
    console.error('⚠️  Курсы валют не обновились:', error.message);
  }
}

// { UZS: 1, USD: 12303.85, … }
async function ratesOf(db = prisma) {
  return Object.fromEntries([[BASE, 1], ...(await db.rate.findMany()).map(({ currency, value }) => [currency, value])]);
}

function startRates() {
  refreshRates();
  setInterval(refreshRates, REFRESH_MS).unref();
}

module.exports = { ratesOf, refreshRates, startRates };
