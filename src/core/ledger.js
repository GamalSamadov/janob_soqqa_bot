// Всё, что меняет деньги: записи, оплата регулярных платежей, цели
const { prisma } = require('../database/connection');
const { KINDS } = require('./kinds');
const { InputError, readAmount, readText } = require('./input');
const h = require('./helpers');

const RELATIONS = { category: true, payment: true, goal: true };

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

// ── Проверка записи ────────────────────────────────────────────
async function findOwn(db, user, id) {
  const tx = await db.transaction.findFirst({ where: { id: Number(id) || 0, userId: user.id }, include: RELATIONS });
  if (!tx) throw new InputError('Запись не найдена', 404);
  return tx;
}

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
async function resolve(db, user, input, old = {}) {
  if (!Object.hasOwn(KINDS, String(input.kind))) throw new InputError('Выбери, что это за деньги');
  const { kind } = input;
  const today = h.todayStr(user.timezone);
  const date = input.date || today;
  if (!h.isValidDay(date) || date < '2000-01-01') throw new InputError('Проверь дату');
  if (date > today) throw new InputError('Эта дата ещё не наступила');

  const data = {
    kind,
    type: KINDS[kind].type,
    amount: readAmount(input.amount),
    date,
    note: readText(input.note, 120) || null,
    categoryId: null,
    goalId: null,
    paymentId: null,
    paymentDue: null,
  };
  const title = readText(input.title, 40);

  if (kind === 'fixed' && input.paymentId) {
    const payment = await db.payment.findFirst({ where: { id: Number(input.paymentId) || 0, userId: user.id } });
    if (!payment || !(payment.isActive || payment.id === old.paymentId)) throw new InputError('Платёж не найден', 404);
    data.paymentId = payment.id;
    return { data, payment };
  }
  if (kind === 'goal' && input.goalId) {
    const goal = await db.goal.findFirst({ where: { id: Number(input.goalId) || 0, userId: user.id } });
    if (!goal || (goal.doneAt && goal.id !== old.goalId)) throw new InputError('Цель не найдена', 404);
    data.goalId = goal.id;
  } else if (input.categoryId) {
    const category = await db.category.findFirst({
      where: { id: Number(input.categoryId) || 0, kind, OR: [{ userId: null }, { userId: user.id }] },
    });
    if (!category || !(category.isActive || category.id === old.categoryId)) throw new InputError('Категория не найдена', 404);
    data.categoryId = category.id;
  } else if (title) {
    data.categoryId = (await findOrCreateCategory(db, user, kind, title)).id;
  }
  return { data };
}

// due — срок, который видел пользователь: если он уже закрыт, второй раз не платим
async function closePayment(db, payment, due) {
  if (!h.isValidDay(due) || !(await closeDue(db, payment, due))) throw new InputError('Этот платёж уже отмечен', 409);
  return due;
}

// ── Записи ─────────────────────────────────────────────────────
function row(user, kind, fields) {
  return { userId: user.id, kind, type: KINDS[kind].type, ...fields };
}

async function recordIn(db, user, input, source) {
  const { data, payment } = await resolve(db, user, input);
  if (payment) data.paymentDue = await closePayment(db, payment, input.due);
  return db.transaction.create({ data: { ...data, userId: user.id, source }, include: RELATIONS });
}

function record(user, input, source = 'app') {
  return prisma.$transaction((db) => recordIn(db, user, input, source));
}

function recordAll(user, inputs, source) {
  return prisma.$transaction(async (db) => {
    const created = [];
    for (const input of inputs) created.push(await recordIn(db, user, input, source));
    return created;
  });
}

function replace(user, id, input) {
  return prisma.$transaction(async (db) => {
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

function remove(user, id) {
  return prisma.$transaction(async (db) => {
    const tx = await findOwn(db, user, id);
    const { count } = await db.transaction.deleteMany({ where: { id: tx.id } });
    if (!count) throw new InputError('Запись не найдена', 404);
    await reopenDue(db, tx);
    await dropUnused(db, tx.category);
    return tx;
  });
}

// ── Регулярные платежи ─────────────────────────────────────────
function pay(user, payment, due, source = 'app') {
  return record(user, { kind: 'fixed', paymentId: payment.id, due, amount: payment.amount }, source);
}

// Записать всё, что списалось само. Вызывается и по расписанию, и при открытии приложения,
// поэтому расходы на месте, даже если сервер в день списания не работал
async function settleAuto(user) {
  const today = h.todayStr(user.timezone);
  const payments = await prisma.payment.findMany({
    where: { userId: user.id, isActive: true, auto: true, nextDue: { lte: today } },
  });
  for (const payment of payments) {
    for (let due = payment.nextDue; due <= today; due = h.nextDue(due, payment.period, payment.dueDay)) {
      await prisma.$transaction(async (db) => {
        if (!(await closeDue(db, payment, due))) return;
        await db.transaction.create({
          data: row(user, 'fixed', { amount: payment.amount, paymentId: payment.id, paymentDue: due, date: due, source: 'auto' }),
        });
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
    if (!count) throw new InputError('Цель не найдена', 404);
    const [goal, { _sum }] = await Promise.all([
      db.goal.findUnique({ where: { id: goalId } }),
      db.transaction.aggregate({ where: { goalId }, _sum: { amount: true } }),
    ]);
    const amount = goal.amount - (_sum.amount || 0);
    if (amount > 0) {
      await db.transaction.create({ data: row(user, 'goal', { amount, goalId, date: h.todayStr(user.timezone), source: PURCHASE }) });
    }
  });
}

function reopenGoal(user, id) {
  return prisma.$transaction(async (db) => {
    const goalId = Number(id) || 0;
    const { count } = await db.goal.updateMany({ where: { id: goalId, userId: user.id, doneAt: { not: null } }, data: { doneAt: null } });
    if (!count) throw new InputError('Цель не найдена', 404);
    await db.transaction.deleteMany({ where: { goalId, source: PURCHASE } });
  });
}

module.exports = { record, recordAll, replace, remove, pay, settleAuto, completeGoal, reopenGoal };
