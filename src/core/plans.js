// Платежи по расписанию и цели: завести, исправить, убрать. Сами оплаты и пополнения записывает ledger.js
const { prisma } = require('../database/connection');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const { findAccount } = require('./accounts');
const { BASE, isCurrency } = require('./currency');
const { InputError, readAmount, readText } = require('./input');
const h = require('./helpers');

function readCurrency({ currency = BASE }) {
  if (!isCurrency(currency)) throw new InputError('currency');
  return currency;
}

// ── Платежи ────────────────────────────────────────────────────
async function findPayment(user, id) {
  const payment = await Payment.findActive(user.id, Number(id) || 0);
  if (!payment) throw new InputError('payment', 404);
  return payment;
}

// times — сколько раз осталось заплатить, 0 или null — без конца. Не прислали — конец прежний
function untilOf({ period, nextDue, times }, dueDay, old) {
  if (period === 'once') return null;
  if (times === undefined) return old?.until ?? null;
  return times > 0 ? h.lastDue(nextDue, { period, dueDay }, Math.round(times)) : null;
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
  // дату не меняли — оставляем и число: 31-е не должно превратиться в 28-е из-за правки в феврале
  const dueDay = moved ? Number(body.nextDue.slice(8)) : old.dueDay;
  return {
    title,
    amount: readAmount(body.amount, currency),
    currency,
    accountId: account?.id ?? null,
    period: body.period,
    nextDue: body.nextDue,
    dueDay,
    until: untilOf(body, dueDay, old),
    auto,
    // пользователь только что видел этот платёж, сегодня напоминать уже не нужно
    remindedOn: moved ? today : old.remindedOn,
  };
}

async function createPayment(user, body, { batch = null } = {}) {
  return Payment.create({ ...(await readPayment(user, body)), userId: user.id, batch });
}

// Какими были сумма и срок до правки. Нужны, пока длится разговор: «сделай 950», а следом «это только в январе»
const edited = new Map(); // id → { before, nextDue, at }
const TALK_MS = 30 * 60 * 1000;
const termsOf = ({ amount, currency, nextDue, dueDay }) => ({ amount, currency, nextDue, dueDay });
// срок с тех пор сдвинулся — за тот раз уже заплачено
const editOf = ({ id, nextDue }) => {
  const edit = edited.get(id);
  return edit?.nextDue === nextDue && Date.now() - edit.at < TALK_MS ? edit : null;
};

async function updatePayment(user, id, body) {
  const old = await findPayment(user, id);
  const data = await readPayment(user, body, old);
  edited.set(old.id, { before: editOf(old)?.before ?? termsOf(old), nextDue: data.nextDue, at: Date.now() });
  return Payment.update(old.id, data);
}

// Другой только ближайший срок, дальше всё как было: его выносим отдельным разовым платежом, а этот ждёт следующего.
// Просят то, что и так уже стоит, — значит, правка перед этим была лишь на раз: остальным срокам возвращаем прежнее, и оно вторым в ответе
async function changeOnce(user, id, body) {
  const old = await findPayment(user, id);
  const isSame = ['amount', 'currency', 'nextDue'].every((key) => body[key] === old[key]);
  const before = (isSame && editOf(old)?.before) || null;
  const usual = { ...old, ...before };
  const next = h.nextDue(usual.nextDue, usual);
  if (!next) return [await updatePayment(user, id, { ...old, ...body })];
  const data = await readPayment(user, { ...old, ...body, period: 'once' });
  edited.delete(old.id);
  return prisma.$transaction(async (db) => {
    const later = await db.payment.update({ where: { id: old.id }, data: { ...before, nextDue: next } });
    const now = await db.payment.create({ data: { ...data, userId: user.id } });
    return before ? [now, later] : [now];
  });
}

// Платёж убираем из списка, но не из базы: прошлые оплаты сохраняют название
async function removePayment(user, id) {
  return Payment.update((await findPayment(user, id)).id, { isActive: false });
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
  return Goal.remove((await findGoal(user, id)).id);
}

// Цели по важности, самая важная первая. Те, которых в списке нет, остаются после них в прежнем порядке. Возвращает цели в новом
async function orderGoals(user, ids) {
  const goals = await Goal.listByUser(user.id);
  const wanted = [].concat(ids ?? []).map((id) => goals.find((goal) => goal.id === Number(id))).filter(Boolean);
  const order = [...new Set([...wanted, ...goals])];
  await prisma.$transaction(order.map(({ id }, position) => prisma.goal.updateMany({ where: { id, userId: user.id }, data: { position } })));
  return order;
}

module.exports = { findPayment, createPayment, updatePayment, changeOnce, removePayment, findGoal, createGoal, updateGoal, removeGoal, orderGoals };
