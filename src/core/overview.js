// Всё, что пользователь видит: счета, деньги по группам за месяц и за всё время, платежи, долги и цели
const Transaction = require('../models/Transaction');
const Transfer = require('../models/Transfer');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const { textsFor } = require('../i18n');
const { accountsOf } = require('./accounts');
const { ratesOf } = require('./rates');
const { kindOf, nameOf, titleOf, sumByKind } = require('./kinds');
const h = require('./helpers');

const totalOf = (accounts) => accounts.reduce((total, { base }) => total + base, 0);

function toItem(tx, t) {
  const { id, amount, date, note, categoryId, paymentId, goalId, debtId, accountId } = tx;
  return {
    id, kind: kindOf(tx), title: titleOf(tx, t), amount, value: tx.value ?? amount, currency: tx.currency,
    date, note, categoryId, paymentId, goalId, debtId, accountId,
  };
}

async function periodOf(user, from, to) {
  const rows = await Transaction.listByUser(user.id, { from, to });
  return { sums: sumByKind(rows), rows };
}

async function monthOf(user, day, t) {
  const from = h.monthStart(day);
  const to = h.monthEnd(day);
  const [{ sums, rows }, transfers] = await Promise.all([periodOf(user, from, to), Transfer.listByUser(user.id, { from, to })]);
  return {
    month: day.slice(0, 7),
    sums,
    items: rows.map((tx) => toItem(tx, t)),
    transfers: transfers.map(({ id, fromId, toId, sent, received, date, from: source, to: target }) => ({
      id, fromId, toId, sent, received, date, from: source.title, to: target.title,
    })),
  };
}

async function allTimeOf(user, t) {
  const rows = await Transaction.totalsByTitle(user.id);
  return { sums: sumByKind(rows), items: rows.map((row) => ({ kind: kindOf(row), title: titleOf(row, t), amount: row.amount })) };
}

// Долги вместе со своей историей: по ней видно, когда и сколько отдано
async function debtsOf(user, t) {
  const [debts, rows] = await Promise.all([Debt.listByUser(user.id), Transaction.listForDebts(user.id)]);
  return debts.map(({ id, title, currency, due, amount, left, before, closedAt }) => ({
    id, title, currency, due, amount, left, before, done: Boolean(closedAt),
    items: rows.filter((tx) => tx.debtId === id).map((tx) => toItem(tx, t)),
  }));
}

async function stateOf(user, month) {
  const t = textsFor(user.language);
  const today = h.todayStr(user.timezone);
  const day = h.isValidDay(`${month}-01`) ? `${month}-01` : today;
  const [accounts, rates, monthData, total, lost, categories, payments, goals, debts] = await Promise.all([
    accountsOf(user),
    ratesOf(),
    monthOf(user, day, t),
    allTimeOf(user, t),
    Transaction.listWithoutAccount(user.id),
    Category.listFor(user.id),
    Payment.listActive(user.id),
    Goal.listByUser(user.id),
    debtsOf(user, t),
  ]);
  return {
    today,
    accounts,
    balance: totalOf(accounts),
    rates,
    month: monthData,
    total,
    // доход или долг записан, но пользователь ещё не сказал, на какой счёт пришли деньги
    unassigned: lost.map((tx) => toItem(tx, t)),
    // категорию, которая называется так же, как вся группа, выбирать незачем
    categories: categories
      .map((category) => ({ id: category.id, name: nameOf(category, t), kind: category.kind }))
      .filter(({ name, kind }) => name !== t.kinds[kind]),
    payments: payments.map(({ id, title, amount, currency, accountId, period, nextDue, auto }) => ({ id, title, amount, currency, accountId, period, nextDue, auto })),
    goals: goals.map(({ id, title, amount, currency, saved, doneAt }) => ({ id, title, amount, currency, saved, done: Boolean(doneAt) })),
    debts,
    settings: { language: user.language, reminderTime: user.reminderTime, remindersOn: user.remindersOn },
  };
}

module.exports = { totalOf, periodOf, stateOf };
