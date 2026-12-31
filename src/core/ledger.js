// Всё, что меняет деньги: записи, оплата регулярных платежей, цели. Счета и переводы — в accounts.js
const { prisma } = require('../database/connection');
const Account = require('../models/Account');
const Goal = require('../models/Goal');
const { textsFor } = require('../i18n');
const { BASE, isCurrency, roundTo, convert } = require('./currency');
const { ratesOf } = require('./rates');
const { KINDS, kindOf } = require('./kinds');
const { InputError, readAmount, readText, readDay } = require('./input');
const h = require('./helpers');

const RELATIONS = { category: true, payment: true, goal: true, account: true };

// db приходит, когда вместе с этим меняется что-то ещё: сохранится либо всё сразу, либо ничего
function atomic(db, work) {
  return db ? work(db) : prisma.$transaction(work);
}

// ── Сроки платежей ─────────────────────────────────────────────
// Срок закрываем, только если он ещё открыт: двойное нажатие или параллельный запуск не запишут оплату дважды
async function closeDue(db, payment, due) {
  const { count } = await db.payment.updateMany({
    where: { id: payment.id, isActive: true, nextDue: due },
    data: { nextDue: h.nextDue(due, payment.period, payment.dueDay) },
  });
  return count > 0;
}

async function reopenDue(db, { payment, paymentDue }) {
  // Автосписание заново не открываем: оно тут же записалось бы ещё раз
  if (!payment || payment.auto || !paymentDue) return;
  await db.payment.updateMany({
    where: { id: payment.id, nextDue: h.nextDue(paymentDue, payment.period, payment.dueDay) },
    data: { nextDue: paymentDue },
  });
}

// due — срок, который видел пользователь: если он уже закрыт, второй раз не платим
async function closePayment(db, payment, due) {
  if (!h.isValidDay(due) || !(await closeDue(db, payment, due))) throw new InputError('paid', 409);
  return due;
}

// ── На что ушли или откуда пришли деньги: платёж, цель или категория ──
async function findOrCreateCategory(db, user, kind, name) {
  const existing = await db.category.findFirst({
    where: { kind, isActive: true, OR: [{ userId: null }, { userId: user.id }], name: { equals: name, mode: 'insensitive' } },
  });
  return existing || db.category.create({ data: { userId: user.id, name, kind, type: KINDS[kind].type } });
}

// Своя категория живёт, пока в ней есть записи: опечатка в названии исчезает вместе с записью
async function dropUnused(db, category) {
  if (!category?.userId) return;
  await db.category.deleteMany({ where: { id: category.id, transactions: { none: {} } } });
}

// old — запись, которую правят: она может остаться в закрытой цели, удалённом платеже или скрытой категории
async function targetOf(db, user, input, old) {
  const { kind } = input;
  const target = { categoryId: null, goalId: null, paymentId: null, paymentDue: null };
  const title = readText(input.title, 40);

  if (kind === 'fixed' && input.paymentId) {
    const payment = await db.payment.findFirst({ where: { id: Number(input.paymentId) || 0, userId: user.id } });
    if (!payment || !(payment.isActive || payment.id === old.paymentId)) throw new InputError('payment', 404);
    return { target: { ...target, paymentId: payment.id }, payment };
  }
  if (kind === 'goal' && input.goalId) {
    const goal = await db.goal.findFirst({ where: { id: Number(input.goalId) || 0, userId: user.id } });
    if (!goal || (goal.doneAt && goal.id !== old.goalId)) throw new InputError('goal', 404);
    target.goalId = goal.id;
  } else if (input.categoryId) {
    const category = await db.category.findFirst({
      where: { id: Number(input.categoryId) || 0, kind, OR: [{ userId: null }, { userId: user.id }] },
    });
    if (!category || !(category.isActive || category.id === old.categoryId)) throw new InputError('category', 404);
    target.categoryId = category.id;
  } else if (title) {
    target.categoryId = (await findOrCreateCategory(db, user, kind, title)).id;
  }
  return { target };
}

// ── Счёт и сумма ───────────────────────────────────────────────
// null — счетов ещё нет или не сказали, куда пришёл доход: об этом спросит бот
async function accountOf(db, user, { kind, accountId, currency }, old) {
  if (accountId) {
    const account = await db.account.findFirst({ where: { id: Number(accountId) || 0, userId: user.id } });
    if (!account || !(account.isActive || account.id === old.accountId)) throw new InputError('account', 404);
    return account;
  }
  const accounts = await Account.listActive(user.id, db);
  if (accounts.length < 2) return accounts[0] || null;
  const same = accounts.filter((account) => account.currency === currency);
  if (KINDS[kind].type === 'INCOME') return same.length === 1 ? same[0] : null;
  return same[0] || accounts[0];
}

// Валюту не назвали: «зарплата 3 млн» — это сумы, а «зарплата 500» — валюта счёта, на который она пришла
const SURELY_BASE = 1e6;

// value — сумма в валюте счёта, amount — то же в сумах: из них складываются общие итоги
async function moneyOf(db, user, input, old = {}) {
  const named = isCurrency(input.currency) ? input.currency : null;
  const [account, rates] = await Promise.all([accountOf(db, user, { ...input, currency: named }, old), ratesOf(db)]);
  const own = account?.currency || named || BASE;
  const spoken = named || (input.amount >= SURELY_BASE ? BASE : own);
  const said = readAmount(input.amount, spoken);
  const value = readAmount(convert(said, spoken, own, rates), own);
  // правка записи не пересчитывает её по сегодняшнему курсу
  const rate = old.value && old.currency === own ? old.amount / old.value : rates[own];
  return {
    money: { accountId: account?.id ?? null, currency: account ? own : named, value, amount: roundTo(value * rate, BASE) },
    // заплатили долларами со счёта в сумах: сколько это было, останется в комментарии
    paid: spoken === own ? null : textsFor(user.language).money(said, spoken),
  };
}

// ── Записи ─────────────────────────────────────────────────────
async function findOwn(db, user, id) {
  const tx = await db.transaction.findFirst({ where: { id: Number(id) || 0, userId: user.id }, include: RELATIONS });
  if (!tx) throw new InputError('record', 404);
  return tx;
}

async function resolve(db, user, input, old = {}) {
  if (!Object.hasOwn(KINDS, String(input.kind))) throw new InputError('kind');
  const date = readDay(user, input.date);
  const { target, payment } = await targetOf(db, user, input, old);
  const { money, paid } = await moneyOf(db, user, { ...input, accountId: input.accountId || payment?.accountId }, old);
  const note = [readText(input.note, 120), paid].filter(Boolean).join(', ') || null;
  return { data: { kind: input.kind, type: KINDS[input.kind].type, date, note, ...target, ...money }, payment };
}

async function create(db, user, input, { source = 'app', batch = null }) {
  const { data, payment } = await resolve(db, user, input);
  if (payment) data.paymentDue = await closePayment(db, payment, input.due);
  return db.transaction.create({ data: { ...data, userId: user.id, source, batch }, include: RELATIONS });
}

// options: source — откуда запись, batch — номер сообщения боту: по нему отменяют всё, что записано вместе
function record(user, input, options = {}) {
  return atomic(options.db, (db) => create(db, user, input, options));
}

function recordAll(user, inputs, options = {}) {
  return atomic(options.db, async (db) => {
    const created = [];
    for (const input of inputs) created.push(await create(db, user, input, options));
    return created;
  });
}

function replace(user, id, input, options = {}) {
  return atomic(options.db, async (db) => {
    const old = await findOwn(db, user, id);
    const { data, payment } = await resolve(db, user, input, old);
    if (payment && payment.id === old.paymentId) {
      data.paymentDue = old.paymentDue;
    } else {
      await reopenDue(db, old);
      if (payment) data.paymentDue = await closePayment(db, payment, input.due);
    }
    const tx = await db.transaction.update({ where: { id: old.id }, data, include: RELATIONS });
    if (old.categoryId !== tx.categoryId) await dropUnused(db, old.category);
    return tx;
  });
}

function remove(user, id, options = {}) {
  return atomic(options.db, async (db) => {
    const tx = await findOwn(db, user, id);
    const { count } = await db.transaction.deleteMany({ where: { id: tx.id } });
    if (!count) throw new InputError('record', 404);
    await reopenDue(db, tx);
    await dropUnused(db, tx.category);
    return tx;
  });
}

// ── Всё, что записано одним сообщением боту ────────────────────
function listBatch(user, batch) {
  return prisma.transaction.findMany({ where: { userId: user.id, batch }, include: RELATIONS, orderBy: { id: 'asc' } });
}

function removeBatch(user, batch) {
  return prisma.$transaction(async (db) => {
    const rows = await db.transaction.findMany({ where: { userId: user.id, batch }, select: { id: true }, orderBy: { id: 'asc' } });
    const records = [];
    for (const { id } of rows) records.push(await remove(user, id, { db }));
    const transfers = await db.transfer.findMany({ where: { userId: user.id, batch }, include: { from: true, to: true } });
    await db.transfer.deleteMany({ where: { userId: user.id, batch } });
    return { records, transfers };
  });
}

// Деньги пришли на другой счёт или ушли с другого
function moveTo(user, ids, accountId, options = {}) {
  return atomic(options.db, async (db) => {
    const moved = [];
    for (const id of ids) {
      const { value, amount, currency, note, ...tx } = await findOwn(db, user, id);
      const { money, paid } = await moneyOf(db, user, { kind: kindOf(tx), amount: value ?? amount, currency, accountId });
      const data = { ...money, note: [note, paid].filter(Boolean).join(', ') || null };
      moved.push(await db.transaction.update({ where: { id: tx.id }, data, include: RELATIONS }));
    }
    return moved;
  });
}

// ── Регулярные платежи ─────────────────────────────────────────
function pay(user, payment, due, options) {
  const { id, amount, currency } = payment;
  return record(user, { kind: 'fixed', paymentId: id, due, amount, currency }, options);
}

// Запись, которую сервер делает сам: списание по расписанию или доплата за цель
async function recordOwn(db, user, input, fields) {
  const { money, paid } = await moneyOf(db, user, input);
  const { kind } = input;
  await db.transaction.create({ data: { userId: user.id, kind, type: KINDS[kind].type, note: paid, ...money, ...fields } });
}

// Записать всё, что списалось само. Вызывается и по расписанию, и при открытии приложения,
// поэтому расходы на месте, даже если сервер в день списания не работал
async function settleAuto(user) {
  const today = h.todayStr(user.timezone);
  const payments = await prisma.payment.findMany({
    where: { userId: user.id, isActive: true, auto: true, nextDue: { lte: today } },
  });
  for (const payment of payments) {
    const { id, amount, currency, accountId } = payment;
    for (let due = payment.nextDue; due <= today; due = h.nextDue(due, payment.period, payment.dueDay)) {
      await prisma.$transaction(async (db) => {
        if (!(await closeDue(db, payment, due))) return;
        await recordOwn(db, user, { kind: 'fixed', amount, currency, accountId }, { paymentId: id, paymentDue: due, date: due, source: 'auto' });
      });
    }
  }
}

// ── Цели ───────────────────────────────────────────────────────
const PURCHASE = 'purchase';

// Куплено: чего не хватало в накопленном, доплатили сегодня из остатка
function completeGoal(user, id) {
  return prisma.$transaction(async (db) => {
    const goalId = Number(id) || 0;
    const { count } = await db.goal.updateMany({ where: { id: goalId, userId: user.id, doneAt: null }, data: { doneAt: new Date() } });
    if (!count) throw new InputError('goal', 404);
    const { currency, amount, saved } = (await Goal.listByUser(user.id, db)).find((goal) => goal.id === goalId);
    const missing = roundTo(amount - saved, currency);
    if (missing > 0) {
      await recordOwn(db, user, { kind: 'goal', amount: missing, currency }, { goalId, date: h.todayStr(user.timezone), source: PURCHASE });
    }
  });
}

function reopenGoal(user, id) {
  return prisma.$transaction(async (db) => {
    const goalId = Number(id) || 0;
    const { count } = await db.goal.updateMany({ where: { id: goalId, userId: user.id, doneAt: { not: null } }, data: { doneAt: null } });
    if (!count) throw new InputError('goal', 404);
    await db.transaction.deleteMany({ where: { goalId, source: PURCHASE } });
  });
}

module.exports = { record, recordAll, replace, remove, listBatch, removeBatch, moveTo, pay, settleAuto, completeGoal, reopenGoal };
