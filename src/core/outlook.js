// Что будет с деньгами: сколько из них свободно, сколько остаётся за день и когда хватит на каждую цель
const Transaction = require('../models/Transaction');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const { accountsOf } = require('./accounts');
const { convert, roundTo, worthOf } = require('./currency');
const { ratesOf } = require('./rates');
const { sumByKind } = require('./kinds');
const h = require('./helpers');

const DAYS = 30; // по стольким прошлым дням судим о жизни и на столько же вперёд держим на неё деньги
const ENOUGH = 7; // раньше судить рано: в первый день зарплата выглядит как доход каждого дня

const sumOf = (list, value) => list.reduce((sum, item) => sum + value(item), 0);

// Сколько раз платёж подойдёт до этого дня. Просроченный тоже ждёт денег
function timesUntil({ nextDue, period, dueDay }, until) {
  let times = 0;
  for (let due = nextDue; due && due <= until; due = h.nextDue(due, period, dueDay)) times += 1;
  return times;
}

// Суммы — в валюте итогов. free — сверх платежей, долгов и обычной жизни на месяц вперёд.
// perDay — сколько в среднем остаётся за день, null — записей пока мало.
// У целей: left — сколько ещё нужно, days — через сколько дней хватит, если копить по порядку; 0 — хватает уже сейчас, null — неизвестно
async function outlookOf(user) {
  const today = h.todayStr(user.timezone);
  const until = h.addDays(today, DAYS);
  const [accounts, rates, payments, debts, goals, records, first] = await Promise.all([
    accountsOf(user), ratesOf(), Payment.listActive(user.id), Debt.listOpen(user.id), Goal.listByUser(user.id),
    Transaction.listByUser(user.id, { from: h.addDays(today, 1 - DAYS), to: today }), Transaction.firstDay(user.id),
  ]);
  const { currency } = user;
  const worth = (value, from) => convert(value, from, currency, rates);
  const round = (value) => roundTo(value, currency);

  const days = first ? Math.min(DAYS, h.daysBetween(first, today) + 1) : 0;
  const known = days >= ENOUGH;
  const sums = sumByKind(records.map((tx) => ({ ...tx, worth: worthOf(tx, currency, rates) })), currency);
  const have = sumOf(accounts, (account) => account.worth);
  const bills = sumOf(payments, (payment) => worth(payment.amount, payment.currency) * timesUntil(payment, until))
    + sumOf(debts.mine.filter(({ due }) => due && due <= until), ({ left, currency: own }) => worth(left, own));
  const living = ((sums.vital + sums.extra) / Math.max(days, ENOUGH)) * DAYS;
  const free = Math.max(0, have - bills - living);
  const perDay = known ? (sums.income - sums.fixed - sums.debt - sums.vital - sums.extra) / days : null;

  let needed = 0;
  const open = goals.filter((goal) => !goal.doneAt).map((goal) => {
    const left = Math.max(0, roundTo(goal.amount - goal.saved, goal.currency));
    needed += worth(left, goal.currency);
    const lacking = needed - free;
    const ready = perDay > 0 ? Math.ceil(lacking / perDay) : null;
    return { ...goal, left, days: lacking <= 0 ? 0 : ready };
  });
  return { currency, known, have: round(have), bills: round(bills), living: round(living), free: round(free), perDay: known ? round(perDay) : null, goals: open };
}

module.exports = { outlookOf };
