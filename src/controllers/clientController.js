const User = require('../models/User');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const ledger = require('../core/ledger');
const { refreshSchedule } = require('../core/scheduler');
const { stateOf } = require('../core/overview');
const { MAX_AMOUNT, InputError, readAmount, readText } = require('../core/input');
const config = require('../config/default');
const h = require('../core/helpers');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Любой ответ — это свежий экран целиком: после изменения приложению не нужен второй запрос.
// change меняет данные и может добавить к ответу свои поля
function reply(change = async () => {}) {
  return async (req, res) => {
    req.body ||= {};
    const extra = await change(req);
    await ledger.settleAuto(req.user);
    res.json({ ...(await stateOf(req.user, req.query.month)), currency: config.currency, botOff: !config.botToken, ...extra });
  };
}

// ── Записи ─────────────────────────────────────────────────────
async function createRecord({ user, body }) {
  await ledger.record(user, body);
}

async function updateRecord({ user, params, body }) {
  await ledger.replace(user, params.id, body);
}

async function removeRecord({ user, params }) {
  await ledger.remove(user, params.id);
}

// ── Регулярные платежи ─────────────────────────────────────────
async function findPayment(req) {
  const payment = await Payment.findActive(req.user.id, Number(req.params.id) || 0);
  if (!payment) throw new InputError('Платёж не найден', 404);
  return payment;
}

function readPayment(user, body, old = null) {
  const today = h.todayStr(user.timezone);
  const title = readText(body.title, 40);
  if (!title) throw new InputError('Напиши, за что платишь');
  if (!h.PERIODS.includes(body.period)) throw new InputError('Выбери, как часто платишь');
  if (!h.isValidDay(body.nextDue)) throw new InputError('Выбери дату платежа');
  const auto = Boolean(body.auto);
  const moved = old?.nextDue !== body.nextDue;
  if ((moved || auto !== old.auto) && body.nextDue < h.addDays(today, auto ? 0 : -366)) {
    throw new InputError(auto ? 'Эта дата уже прошла, выбери следующее списание' : 'Слишком давняя дата');
  }
  return {
    title,
    amount: readAmount(body.amount),
    period: body.period,
    nextDue: body.nextDue,
    // дату не меняли — оставляем и число: 31-е не должно превратиться в 28-е из-за правки в феврале
    dueDay: moved ? Number(body.nextDue.slice(8)) : old.dueDay,
    auto,
    // пользователь только что видел этот платёж, сегодня напоминать уже не нужно
    remindedOn: moved ? today : old.remindedOn,
  };
}

async function createPayment({ user, body }) {
  await Payment.create({ ...readPayment(user, body), userId: user.id });
  refreshSchedule();
}

async function updatePayment(req) {
  const old = await findPayment(req);
  await Payment.update(old.id, readPayment(req.user, req.body, old));
  refreshSchedule();
}

// Платёж убираем из списка, но не из базы: прошлые оплаты сохраняют название
async function removePayment(req) {
  const { id } = await findPayment(req);
  await Payment.update(id, { isActive: false });
  refreshSchedule();
}

// recordId нужен приложению, чтобы отменить оплату
async function pay(req) {
  const { id } = await ledger.pay(req.user, await findPayment(req), req.body.due);
  return { recordId: id };
}

// ── Цели ───────────────────────────────────────────────────────
async function findGoal(req) {
  const goal = await Goal.findActive(req.user.id, Number(req.params.id) || 0);
  if (!goal) throw new InputError('Цель не найдена', 404);
  return goal;
}

function readGoal(body) {
  const title = readText(body.title, 40);
  if (!title) throw new InputError('Напиши, на что копишь');
  return { title, amount: readAmount(body.amount) };
}

async function createGoal({ user, body }) {
  await Goal.create({ ...readGoal(body), userId: user.id });
}

async function updateGoal(req) {
  const { id } = await findGoal(req);
  await Goal.update(id, readGoal(req.body));
}

async function removeGoal(req) {
  const { id } = await findGoal(req);
  await Goal.remove(id);
}

async function completeGoal({ user, params }) {
  await ledger.completeGoal(user, params.id);
}

async function reopenGoal({ user, params }) {
  await ledger.reopenGoal(user, params.id);
}

// ── Настройки ──────────────────────────────────────────────────
async function updateSettings(req) {
  const { user, body } = req;
  const data = {};

  if (body.reminderTime !== undefined) {
    if (!TIME_RE.test(body.reminderTime)) throw new InputError('Время в формате ЧЧ:ММ');
    data.reminderTime = body.reminderTime;
    // новое время сегодня уже прошло — первый вопрос придёт завтра, а не сразу
    data.lastReminderDate = body.reminderTime <= h.nowHM(user.timezone) ? h.todayStr(user.timezone) : null;
  }
  if (body.remindersOn !== undefined) data.remindersOn = Boolean(body.remindersOn);
  if (body.balance !== undefined) {
    const balance = Math.round(Number(body.balance));
    if (!(Math.abs(balance) <= MAX_AMOUNT)) throw new InputError('Укажи сумму');
    data.balance = balance;
    data.balanceAt = new Date();
  }

  req.user = await User.update(user.id, data);
  refreshSchedule();
}

module.exports = {
  reply,
  createRecord,
  updateRecord,
  removeRecord,
  createPayment,
  updatePayment,
  removePayment,
  pay,
  createGoal,
  updateGoal,
  removeGoal,
  completeGoal,
  reopenGoal,
  updateSettings,
};
