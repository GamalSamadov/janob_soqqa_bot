// Всё, что пользователь видит: счета, деньги по группам за месяц и за всё время, платежи, долги и цели
const Transaction = require('../models/Transaction');
const Transfer = require('../models/Transfer');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const Fact = require('../models/Fact');
const { textsFor } = require('../i18n');
const { accountsOf } = require('./accounts');
const { roundTo, worthOf } = require('./currency');
const { ratesOf } = require('./rates');
const { outlookOf } = require('./outlook');
const { nameOf: assistantNameOf } = require('./persona');
const { currenciesFor, profileOf } = require('./places');
const { isFrozen, isRefund, aboutOf, groupOf, kindOf, nameOf, signed, titleOf, sumByKind } = require('./kinds');
const h = require('./helpers');

const totalOf = (accounts) => accounts.reduce((total, { worth }) => total + worth, 0);

// Записи вместе с тем, сколько каждая стоит в валюте итогов
const priced = (rows, { currency }, rates) => rows.map((row) => ({ ...row, worth: worthOf(row, currency, rates) }));

// value — в валюте самой записи, amount — в валюте итогов. refundOf — за что вернули: там трат стало меньше
function toItem(tx, t) {
  const { id, worth, date, note, categoryId, paymentId, goalId, debtId, accountId, outside } = tx;
  return {
    id, kind: kindOf(tx), title: titleOf(tx, t), amount: worth, value: tx.value ?? tx.amount, currency: tx.currency,
    date, note, categoryId, paymentId, goalId, debtId, accountId, outside, frozen: isFrozen(tx),
    refundOf: isRefund(tx) ? { kind: groupOf(tx), title: aboutOf(tx, t) } : undefined,
  };
}

async function periodOf(user, from, to) {
  const [found, rates] = await Promise.all([Transaction.listByUser(user.id, { from, to }), ratesOf()]);
  const rows = priced(found, user, rates);
  return { sums: sumByKind(rows, user.currency), rows };
}

// Месяцы с month по until вместе, а если until не указан, то один. Месяц пишем как YYYY-MM
async function monthsOf(user, { month, until }, today, t) {
  const isMonth = (value) => h.isValidDay(`${value}-01`);
  const first = isMonth(month) ? month : today.slice(0, 7);
  const last = isMonth(until) && until > first ? until : first;
  const from = `${first}-01`;
  const to = h.monthEnd(`${last}-01`);
  const [{ sums, rows }, transfers] = await Promise.all([periodOf(user, from, to), Transfer.listByUser(user.id, { from, to })]);
  return {
    month: first,
    until: last,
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
  return { sums: sumByKind(rows, user.currency), items: rows.map((row) => ({ kind: groupOf(row), frozen: isFrozen(row), title: aboutOf(row, t) || titleOf(row, t), amount: signed(row) })) };
}

// Долги вместе со своей историей: по ней видно, когда и сколько отдано
async function debtsOf(user, t) {
  const [debts, found, rates] = await Promise.all([Debt.listByUser(user.id), Transaction.listForDebts(user.id), ratesOf()]);
  const rows = priced(found, user, rates);
  return debts.map(({ id, title, lent, earned, currency, due, amount, left, before, position, picture, closedAt }) => ({
    id, title, lent, earned, currency, due, amount, left, before, position, picture, done: Boolean(closedAt),
    items: rows.filter((tx) => tx.debtId === id).map((tx) => toItem(tx, t)),
  }));
}

// period — { month, until }: за какие месяцы показать записи
async function stateOf(user, period = {}) {
  const t = textsFor(user.language);
  const today = h.todayStr(user.timezone);
  const [accounts, rates, month, months, total, lost, categories, payments, goals, debts, outlook, facts] = await Promise.all([
    accountsOf(user),
    ratesOf(),
    monthsOf(user, period, today, t),
    Transaction.listMonths(user.id),
    allTimeOf(user, t),
    Transaction.listWithoutAccount(user.id),
    Category.listFor(user.id),
    Payment.listActive(user.id),
    Goal.listByUser(user.id),
    debtsOf(user, t),
    outlookOf(user),
    Fact.listByUser(user.id),
  ]);
  // через сколько дней хватит на цель: 0 — уже хватает, null — пока неизвестно
  const daysTo = new Map(outlook.goals.map(({ id, days }) => [id, days]));
  return {
    today,
    accounts,
    balance: roundTo(totalOf(accounts), user.currency),
    rates,
    currencies: currenciesFor(user, accounts),
    month,
    months, // в которых что-то записано: их видно в календаре
    total,
    // деньги записаны, но пользователь ещё не сказал, на какой счёт они пришли
    unassigned: priced(lost, user, rates).map((tx) => toItem(tx, t)),
    // категорию, которая называется так же, как вся группа, выбирать незачем
    categories: categories
      .map((category) => ({ id: category.id, name: nameOf(category, t), kind: category.kind }))
      .filter(({ name, kind }) => name !== t.kinds[kind]),
    // times — сколько раз осталось, null — без конца
    payments: payments.map(({ id, title, amount, currency, accountId, period, nextDue, auto, ...payment }) => ({ id, title, amount, currency, accountId, period, nextDue, auto, times: h.timesLeft({ period, nextDue, ...payment }) })),
    goals: goals.map(({ id, title, amount, currency, saved, doneAt }) => ({ id, title, amount, currency, saved, done: Boolean(doneAt), days: daysTo.get(id) ?? null })),
    debts,
    settings: {
      language: user.language, currency: user.currency, reminderTime: user.reminderTime, remindersOn: user.remindersOn,
      assistantName: assistantNameOf(user), assistantVoice: user.assistantVoice, freezePercent: user.freezePercent,
    },
    memory: facts.map(({ id, about, text }) => ({ id, about, text })),
    place: profileOf(user),
  };
}

module.exports = { totalOf, periodOf, stateOf };
