// Всё, что пользователь видит: остаток, деньги по группам за месяц и за всё время, платежи и цели
const Transaction = require('../models/Transaction');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const { kindOf, titleOf, sumByKind } = require('./kinds');
const h = require('./helpers');

// Остаток = сколько было на руках + всё, что пришло и ушло с того момента
async function balanceOf(user) {
  const day = h.todayStr(user.timezone, user.balanceAt);
  const later = { createdAt: { gt: user.balanceAt } };
  const sums = await Transaction.sumByType({
    userId: user.id,
    // запись задним числом остаток не меняет: эти деньги ушли раньше, чем пользователь их пересчитал
    ...(user.balance === null ? later : { OR: [{ date: { gt: day } }, { date: day, ...later }] }),
  });
  return (user.balance || 0) + (sums.INCOME || 0) - (sums.EXPENSE || 0) - (sums.SAVING || 0);
}

function toItem(tx) {
  const { id, amount, date, note, categoryId, paymentId, goalId } = tx;
  return { id, kind: kindOf(tx), title: titleOf(tx), amount, date, note, categoryId, paymentId, goalId };
}

async function periodOf(user, from, to) {
  const rows = await Transaction.listByUser(user.id, { from, to });
  return { sums: sumByKind(rows), rows };
}

async function monthOf(user, day) {
  const { sums, rows } = await periodOf(user, h.monthStart(day), h.monthEnd(day));
  return { month: day.slice(0, 7), sums, items: rows.map(toItem) };
}

async function totalOf(user) {
  const rows = await Transaction.totalsByTitle(user.id);
  const items = rows.map((row) => ({ kind: kindOf(row), title: row.title || titleOf(row), amount: row.amount }));
  return { sums: sumByKind(rows), items };
}

async function stateOf(user, month) {
  const today = h.todayStr(user.timezone);
  const day = h.isValidDay(`${month}-01`) ? `${month}-01` : today;
  const [balance, monthData, total, categories, payments, goals] = await Promise.all([
    balanceOf(user),
    monthOf(user, day),
    totalOf(user),
    Category.listFor(user.id),
    Payment.listActive(user.id),
    Goal.listByUser(user.id),
  ]);
  return {
    today,
    balance,
    balanceKnown: user.balance !== null,
    month: monthData,
    total,
    categories: categories.map(({ id, name, kind }) => ({ id, name, kind })),
    payments: payments.map(({ id, title, amount, period, nextDue, auto }) => ({ id, title, amount, period, nextDue, auto })),
    goals: goals.map(({ id, title, amount, saved, doneAt }) => ({ id, title, amount, saved, done: Boolean(doneAt) })),
    settings: { reminderTime: user.reminderTime, remindersOn: user.remindersOn },
  };
}

module.exports = { balanceOf, periodOf, stateOf };
