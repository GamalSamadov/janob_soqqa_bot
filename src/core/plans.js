// Платежи по расписанию и цели: завести, исправить, убрать. Сами оплаты и пополнения записывает ledger.js
const { prisma } = require('../database/connection');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const { findAccount } = require('./accounts');
const { BASE, isCurrency } = require('./currency');
const { InputError, readAmount, readText } = require('./input');
const h = require('./helpers');

const readCurrency = ({ currency }) => (isCurrency(currency) ? currency : BASE);

// ── Платежи ────────────────────────────────────────────────────
async function findPayment(user, id) {
  const payment = await Payment.findActive(user.id, Number(id) || 0);
  if (!payment) throw new InputError('payment', 404);
  return payment;
}

async function readPayment(user, body, old = null) {
  const today = h.todayStr(user.timezone);
  const title = readText(body.title, 40);
  if (!title) throw new InputError('paymentTitle');
  if (!h.PERIODS.includes(body.period)) throw new InputError('period');
  if (!h.isValidDay(body.nextDue)) throw new InputError('paymentDate');
  const auto = Boolean(body.auto);
  const moved = old?.nextDue !== body.nextDue;
  if ((moved || auto !== old.auto) && body.nextDue < h.addDays(today, auto ? 0 : -366)) {
    throw new InputError(auto ? 'autoPast' : 'tooOld');
  }
  // Заранее счёт нужен только тем, что списываются сами. За остальное каждый раз платят с разных, поэтому его спросим при оплате
  const account = auto && body.accountId ? await findAccount(user, body.accountId) : null;
  const currency = readCurrency(body);
  return {
    title,
    amount: readAmount(body.amount, currency),
    currency,
    accountId: account?.id ?? null,
    period: body.period,
    nextDue: body.nextDue,
    // дату не меняли — оставляем и число: 31-е не должно превратиться в 28-е из-за правки в феврале
    dueDay: moved ? Number(body.nextDue.slice(8)) : old.dueDay,
    auto,
    // пользователь только что видел этот платёж, сегодня напоминать уже не нужно
    remindedOn: moved ? today : old.remindedOn,
  };
}

async function createPayment(user, body, { batch = null } = {}) {
  return Payment.create({ ...(await readPayment(user, body)), userId: user.id, batch });
}

async function updatePayment(user, id, body) {
  const old = await findPayment(user, id);
  return Payment.update(old.id, await readPayment(user, body, old));
}

// Платёж убираем из списка, но не из базы: прошлые оплаты сохраняют название
async function removePayment(user, id) {
  await Payment.update((await findPayment(user, id)).id, { isActive: false });
}

// ── Цели ───────────────────────────────────────────────────────
async function findGoal(user, id) {
  const goal = await Goal.findActive(user.id, Number(id) || 0);
  if (!goal) throw new InputError('goal', 404);
  return goal;
}

function readGoal(body) {
  const title = readText(body.title, 40);
  if (!title) throw new InputError('goalTitle');
  const currency = readCurrency(body);
  return { title, amount: readAmount(body.amount, currency), currency };
}

async function createGoal(user, body, { batch = null } = {}) {
  return Goal.create({ ...readGoal(body), userId: user.id, batch });
}

async function updateGoal(user, id, body) {
  return Goal.update((await findGoal(user, id)).id, readGoal(body));
}

async function removeGoal(user, id) {
  await Goal.remove((await findGoal(user, id)).id);
}

// Цели по важности, самая важная первая. Те, которых в списке нет, остаются после них в прежнем порядке
async function orderGoals(user, ids) {
  const wanted = [].concat(ids ?? []).slice(0, 300).map(Number);
  const rest = (await Goal.listByUser(user.id)).map(({ id }) => id).filter((id) => !wanted.includes(id));
  await prisma.$transaction([...wanted, ...rest].map((id, position) => prisma.goal.updateMany({ where: { id: id || 0, userId: user.id }, data: { position } })));
}

module.exports = { findPayment, createPayment, updatePayment, removePayment, findGoal, createGoal, updateGoal, removeGoal, orderGoals };
