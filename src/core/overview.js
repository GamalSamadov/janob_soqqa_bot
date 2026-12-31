// Всё, что пользователь видит: счета, деньги по группам за месяц и за всё время, платежи, долги и цели
const Transaction = require('../models/Transaction');
const Transfer = require('../models/Transfer');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const { textsFor } = require('../i18n');
const { accountsOf } = require('./accounts');
const { roundTo, worthOf } = require('./currency');
const { ratesOf } = require('./rates');
const { kindOf, nameOf, titleOf, sumByKind } = require('./kinds');
const h = require('./helpers');

const totalOf = (accounts) => accounts.reduce((total, { worth }) => total + worth, 0);

// Записи вместе с тем, сколько каждая стоит в валюте итогов
const priced = (rows, { currency }, rates) => rows.map((row) => ({ ...row, worth: worthOf(row, currency, rates) }));

// value — в валюте самой записи, amount — в валюте итогов
function toItem(tx, t) {
  const { id, worth, date, note, categoryId, paymentId, goalId, debtId, accountId } = tx;
  return {
    id, kind: kindOf(tx), title: titleOf(tx, t), amount: worth, value: tx.value ?? tx.amount, currency: tx.currency,
    date, note, categoryId, paymentId, goalId, debtId, accountId,
  };
}

async function periodOf(user, from, to) {
  const [found, rates] = await Promise.all([Transaction.listByUser(user.id, { from, to }), ratesOf()]);
  const rows = priced(found, user, rates);
  return { sums: sumByKind(rows, user.currency), rows };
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
  const [found, rates] = await Promise.all([Transaction.totalsByTitle(user.id), ratesOf()]);
  const rows = priced(found, user, rates);
  return { sums: sumByKind(rows, user.currency), items: rows.map((row) => ({ kind: kindOf(row), title: titleOf(row, t), amount: row.worth })) };
}

// Долги вместе со своей историей: по ней видно, когда и сколько отдано
async function debtsOf(user, t) {
  const [debts, found, rates] = await Promise.all([Debt.listByUser(user.id), Transaction.listForDebts(user.id), ratesOf()]);
  const rows = priced(found, user, rates);
  return debts.map(({ id, title, lent, currency, due, amount, left, before, closedAt }) => ({
    id, title, lent, currency, due, amount, left, before, done: Boolean(closedAt),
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
    balance: roundTo(totalOf(accounts), user.currency),
    rates,
    month: monthData,
    total,
    // деньги записаны, но пользователь ещё не сказал, на какой счёт они пришли
    unassigned: priced(lost, user, rates).map((tx) => toItem(tx, t)),
    // категорию, которая называется так же, как вся группа, выбирать незачем
    categories: categories
      .map((category) => ({ id: category.id, name: nameOf(category, t), kind: category.kind }))
      .filter(({ name, kind }) => name !== t.kinds[kind]),
    payments: payments.map(({ id, title, amount, currency, accountId, period, nextDue, auto }) => ({ id, title, amount, currency, accountId, period, nextDue, auto })),
    goals: goals.map(({ id, title, amount, currency, saved, doneAt }) => ({ id, title, amount, currency, saved, done: Boolean(doneAt) })),
    debts,
    settings: { language: user.language, currency: user.currency, reminderTime: user.reminderTime, remindersOn: user.remindersOn },
  };
}

module.exports = { totalOf, periodOf, stateOf };
