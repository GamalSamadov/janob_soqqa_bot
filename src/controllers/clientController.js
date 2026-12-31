const User = require('../models/User');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const accounts = require('../core/accounts');
const debts = require('../core/debts');
const ledger = require('../core/ledger');
const { BASE, isCurrency } = require('../core/currency');
const { refreshSchedule } = require('../core/scheduler');
const { stateOf } = require('../core/overview');
const { applyLanguage } = require('../core/webapp');
const { InputError, readAmount, readText } = require('../core/input');
const { LANGUAGES } = require('../i18n');
const config = require('../config/default');
const h = require('../core/helpers');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const readCurrency = ({ currency }) => (isCurrency(currency) ? currency : BASE);

// Любой ответ — это свежий экран целиком: после изменения приложению не нужен второй запрос.
// change меняет данные и может добавить к ответу свои поля
function reply(change = async () => {}) {
  return async (req, res) => {
    req.body ||= {};
    const extra = await change(req);
    await ledger.settleAuto(req.user);
    res.json({ ...(await stateOf(req.user, req.query.month)), botOff: !config.botToken, ...extra });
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

// Сказали, на какой счёт пришли деньги
async function moveRecord({ user, params, body }) {
  await ledger.moveTo(user, [params.id], (await accounts.findAccount(user, body.accountId)).id);
}

// ── Счета и переводы ───────────────────────────────────────────
async function createAccount({ user, body }) {
  await accounts.createAccount(user, body);
}

async function updateAccount({ user, params, body }) {
  await accounts.updateAccount(user, params.id, body);
}

async function removeAccount({ user, params }) {
  await accounts.closeAccount(user, params.id);
}

async function createTransfer({ user, body }) {
  await accounts.transfer(user, body);
}

async function updateTransfer({ user, params, body }) {
  await accounts.updateTransfer(user, params.id, body);
}

async function removeTransfer({ user, params }) {
  await accounts.removeTransfer(user, params.id);
}

// ── Регулярные платежи ─────────────────────────────────────────
async function findPayment(req) {
  const payment = await Payment.findActive(req.user.id, Number(req.params.id) || 0);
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
  // платим со своего счёта, поэтому и сумма в его валюте
  const account = body.accountId ? await accounts.findAccount(user, body.accountId) : null;
  const currency = account?.currency || readCurrency(body);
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

async function createPayment({ user, body }) {
  await Payment.create({ ...(await readPayment(user, body)), userId: user.id });
  refreshSchedule();
}

async function updatePayment(req) {
  const old = await findPayment(req);
  await Payment.update(old.id, await readPayment(req.user, req.body, old));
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
  if (!goal) throw new InputError('goal', 404);
  return goal;
}

function readGoal(body) {
  const title = readText(body.title, 40);
  if (!title) throw new InputError('goalTitle');
  const currency = readCurrency(body);
  return { title, amount: readAmount(body.amount, currency), currency };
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

// ── Долги ──────────────────────────────────────────────────────
// Бот напоминает о сроке, поэтому после любой правки перечитываем расписание
async function createDebt({ user, body }) {
  await debts.createDebt(user, { ...body, received: Boolean(body.accountId) });
  refreshSchedule();
}

async function updateDebt({ user, params, body }) {
  await debts.updateDebt(user, params.id, body);
  refreshSchedule();
}

async function removeDebt({ user, params }) {
  await debts.removeDebt(user, params.id);
  refreshSchedule();
}

async function closeDebt({ user, params }) {
  await debts.closeDebt(user, params.id);
  refreshSchedule();
}

async function reopenDebt({ user, params }) {
  await debts.reopenDebt(user, params.id);
  refreshSchedule();
}

// ── Настройки ──────────────────────────────────────────────────
async function updateSettings(req) {
  const { user, body } = req;
  const data = {};

  if (body.reminderTime !== undefined) {
    if (!TIME_RE.test(body.reminderTime)) throw new InputError('time');
    data.reminderTime = body.reminderTime;
    // новое время сегодня уже прошло — первый вопрос придёт завтра, а не сразу
    data.lastReminderDate = body.reminderTime <= h.nowHM(user.timezone) ? h.todayStr(user.timezone) : null;
  }
  if (body.remindersOn !== undefined) data.remindersOn = Boolean(body.remindersOn);
  if (Object.hasOwn(LANGUAGES, String(body.language))) data.language = body.language;

  req.user = await User.update(user.id, data);
  refreshSchedule();
  // команды и кнопка в чате тоже меняют язык
  if (data.language) applyLanguage(req.user);
}

module.exports = {
  reply,
  createRecord,
  updateRecord,
  removeRecord,
  moveRecord,
  createAccount,
  updateAccount,
  removeAccount,
  createTransfer,
  updateTransfer,
  removeTransfer,
  createPayment,
  updatePayment,
  removePayment,
  pay,
  createGoal,
  updateGoal,
  removeGoal,
  completeGoal,
  reopenGoal,
  createDebt,
  updateDebt,
  removeDebt,
  closeDebt,
  reopenDebt,
  updateSettings,
};
