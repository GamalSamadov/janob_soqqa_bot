// Кто и сколько ему платил за полгода, по записям. По этому помощник советует, как заработать больше
const Transaction = require('../models/Transaction');
const { roundTo, worthOf } = require('./currency');
const { ratesOf } = require('./rates');
const { titleOf } = require('./kinds');
const { PAID } = require('./ledger');
const h = require('./helpers');

const MONTHS = 6;
const MOST = 20;

// Пришли в другой валюте — сумма осталась в конце заметки: «Азиз, 500 $». Для имени она лишняя
const nameOf = (tx, t) => [titleOf(tx, t), tx.note?.replace(PAID, '')].filter(Boolean).join(', ');

// Сначала те, кто принёс больше. total — в валюте итогов, months — в скольких месяцах платил
async function earningsOf(user, t) {
  const today = h.todayStr(user.timezone);
  const from = h.addDays(today, -MONTHS * 30);
  const [records, rates] = await Promise.all([Transaction.listIncomes(user.id, from), ratesOf()]);
  const sources = new Map();
  for (const tx of records) {
    const who = nameOf(tx, t);
    const source = sources.get(who) || { who, times: 0, total: 0, months: new Set(), last: tx.date };
    source.times += 1;
    source.total += worthOf(tx, user.currency, rates);
    source.months.add(tx.date.slice(0, 7));
    sources.set(who, source);
  }
  return [...sources.values()].sort((a, b) => b.total - a.total).slice(0, MOST)
    .map(({ total, months, ...source }) => ({ ...source, total: roundTo(total, user.currency), months: months.size }));
}

module.exports = { earningsOf };
