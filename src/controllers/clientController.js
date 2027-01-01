const accounts = require('../core/accounts');
const { creditOf, topUp } = require('../core/credit');
const debts = require('../core/debts');
const { freezeIncome } = require('../core/freeze');
const ledger = require('../core/ledger');
const { correct, forget } = require('../core/memory');
const openai = require('../core/openai');
const { InputError } = require('../core/input');
const { countriesFor } = require('../core/places');
const plans = require('../core/plans');
const school = require('../core/school');
const { saveSettings } = require('../core/settings');
const { refreshSchedule } = require('../core/scheduler');
const { stateOf } = require('../core/overview');
const config = require('../config/default');

// Ответ по частям, если приложение об этом просит: пока помощник думает, видно, что он уже сделал.
// Каждая часть — строка JSON, последняя строка — сам ответ. Без сжатия: иначе части ждали бы друг друга
const PARTS = 'application/x-ndjson';

function tellTo(req, res) {
  if (req.get('Accept') !== PARTS) return () => {};
  return (part) => {
    if (!res.headersSent) res.set({ 'Content-Type': PARTS, 'Cache-Control': 'no-store, no-transform' });
    res.write(`${JSON.stringify(part)}\n`);
  };
}

// Любой ответ — это свежий экран целиком: после изменения приложению не нужен второй запрос.
// change меняет данные и может добавить к ответу свои поля. Второе, что он получает, показывает часть ответа раньше
function reply(change = async () => {}) {
  return async (req, res) => {
    req.body ||= {};
    const extra = await change(req, tellTo(req, res));
    await ledger.settleAuto(req.user);
    await school.follow(req.user);
    const [state, credit, onlineSchool] = await Promise.all([stateOf(req.user, req.query), config.openaiKey ? creditOf(req.user) : null, school.viewOf(req.user)]);
    const answer = { ...state, botOff: !config.botToken, voice: voiceOf(), credit: credit && { ...credit, url: openai.BILLING }, onlineSchool, ...extra };
    if (res.headersSent) res.end(JSON.stringify(answer));
    else res.json(answer);
  };
}

// fixed — ключ задан на сервере, в приложении его не поменять
function voiceOf() {
  return { on: Boolean(config.openaiKey), fixed: !config.openaiKeyFile };
}

// ── Онлайн-школа ───────────────────────────────────────────────
// Открыли приложение: доход оттуда должен быть уже здесь
async function refreshSchool() {
  await school.refresh();
}

async function connectSchool({ user, body }) {
  await school.connect(user, String(body.key || ''));
}

// Выбрали, на какой счёт приходят деньги в этой валюте
async function setSchoolCard({ user, body }) {
  await school.setCard(user, body);
}

async function disconnectSchool({ user }) {
  await school.disconnect(user);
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
  const [tx] = await ledger.moveTo(user, [params.id], (await accounts.findAccount(user, body.accountId)).id);
  if (tx.type === 'INCOME') await freezeIncome(user, [tx], { source: tx.source, batch: tx.batch });
}

// ── Счета и переводы ───────────────────────────────────────────
async function createAccount({ user, body }) {
  await accounts.createAccount(user, body);
}

async function updateAccount({ user, params, body }) {
  await accounts.updateAccount(user, params.id, body);
}

async function lookAccount({ user, params, body }) {
  await accounts.setAccountLook(user, params.id, body);
}

async function orderCards({ user, body }) {
  await accounts.orderCards(user, body.order);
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
async function createPayment({ user, body }) {
  await plans.createPayment(user, body);
  refreshSchedule();
}

async function updatePayment({ user, params, body }) {
  await plans.updatePayment(user, params.id, body);
  refreshSchedule();
}

async function removePayment({ user, params }) {
  await plans.removePayment(user, params.id);
  refreshSchedule();
}

// recordId нужен приложению, чтобы отменить оплату
async function pay({ user, params, body }) {
  const { id } = await ledger.pay(user, await plans.findPayment(user, params.id), body);
  return { recordId: id };
}

// ── Цели ───────────────────────────────────────────────────────
async function createGoal({ user, body }) {
  await plans.createGoal(user, body);
}

async function updateGoal({ user, params, body }) {
  await plans.updateGoal(user, params.id, body);
}

async function orderGoals({ user, body }) {
  await plans.orderGoals(user, body.order);
}

async function releaseGoal({ user, params }) {
  await ledger.release(user, params.id);
}

async function removeGoal({ user, params }) {
  await plans.removeGoal(user, params.id);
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
  await debts.createDebt(user, { ...body, moved: Boolean(body.accountId) });
  refreshSchedule();
}

async function updateDebt({ user, params, body }) {
  await debts.updateDebt(user, params.id, body);
  refreshSchedule();
}

async function lookDebt({ user, params, body }) {
  await debts.setDebtLook(user, params.id, body);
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
// Список длинный и нужен только в профиле, поэтому в общем ответе его нет
function listCountries({ user }, res) {
  res.json(countriesFor(user));
}

async function updateSettings(req) {
  req.user = await saveSettings(req.user, req.body);
  refreshSchedule();
}

// ── Помощник ───────────────────────────────────────────────────
async function correctFact({ user, params, body }) {
  await correct(user, params.id, body.text);
}

async function forgetFact({ user, params }) {
  await forget(user, params.id);
}

async function connectVoice({ body }) {
  await openai.connect(String(body.key || '').trim());
}

async function disconnectVoice() {
  openai.disconnect();
}

// ── Счёт OpenAI ────────────────────────────────────────────────
// Сколько там сейчас: это человек видит на странице OpenAI
async function setCredit({ body }) {
  const left = Number(body.left);
  if (!(left >= 0 && left <= 100000) || body.left === '') throw new InputError('amount');
  await topUp({ left });
}

// Был пуст, и человек вернулся: может быть, уже пополнил. Ответила OpenAI — счёт сам станет непустым
async function checkCredit() {
  await openai.ping().catch((error) => {
    if (!(error instanceof openai.AiError)) throw error;
  });
}

module.exports = {
  reply,
  refreshSchool,
  connectSchool,
  setSchoolCard,
  disconnectSchool,
  createRecord,
  updateRecord,
  removeRecord,
  moveRecord,
  createAccount,
  updateAccount,
  lookAccount,
  orderCards,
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
  orderGoals,
  releaseGoal,
  removeGoal,
  completeGoal,
  reopenGoal,
  createDebt,
  updateDebt,
  lookDebt,
  removeDebt,
  closeDebt,
  reopenDebt,
  listCountries,
  updateSettings,
  correctFact,
  forgetFact,
  connectVoice,
  disconnectVoice,
  setCredit,
  checkCredit,
};
