const User = require('../models/User');
const Category = require('../models/Category');
const Transaction = require('../models/Transaction');
const { buildStats, pickAdvice } = require('../core/advisor');
const botController = require('./botController');
const config = require('../config/default');
const h = require('../core/helpers');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_AMOUNT = 1e12;

function piggyAmount(draftIncome, percent) {
  if (draftIncome > 0) return Math.max(1000, Math.round((draftIncome * percent) / 100 / 1000) * 1000);
  return 10000;
}

function cleanAmount(value) {
  const amount = Math.round(Number(value));
  return Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

function cleanNote(value) {
  const note = String(value || '').trim().slice(0, 120);
  return note || null;
}

async function me(req, res) {
  const stats = await buildStats(req.user);
  res.json({
    user: User.serialize(req.user),
    stats,
    advice: pickAdvice(stats, 3),
    currency: config.currency,
    appName: config.appName,
  });
}

async function completeOnboarding(req, res) {
  await User.update(req.user.id, { onboarded: true });
  res.json({ ok: true });
}

async function categories(req, res) {
  const stats = await buildStats(req.user);
  res.json({ categories: stats.byCategory, daysLeft: stats.daysLeft });
}

async function transactions(req, res) {
  const days = Math.min(Math.max(Number(req.query.days) || 60, 1), 365);
  const today = h.todayStr(req.user.timezone);
  const list = await Transaction.listByUser(req.user.id, { from: h.addDays(today, -(days - 1)), to: today });
  res.json({ transactions: list, today });
}

async function removeTransaction(req, res) {
  const tx = await Transaction.findById(Number(req.params.id));
  if (!tx || tx.userId !== req.user.id) return res.status(404).json({ error: 'Запись не найдена' });
  await Transaction.remove(tx.id);
  res.json({ ok: true });
}

async function confirmDay(req, res) {
  const { items = [], saveToPiggy = false } = req.body || {};
  if (!Array.isArray(items) || items.length > 50) {
    return res.status(400).json({ error: 'Неверный список записей' });
  }

  const all = await Category.listActive();
  const byId = new Map(all.map((c) => [c.id, c]));
  const date = h.todayStr(req.user.timezone);
  const data = [];

  for (const item of items) {
    const category = byId.get(Number(item.categoryId));
    const amount = cleanAmount(item.amount);
    if (!category || !amount) return res.status(400).json({ error: 'В итоге дня есть неверная запись' });
    data.push({ userId: req.user.id, categoryId: category.id, type: category.type, amount, note: cleanNote(item.note), source: 'app', date });
  }

  if (saveToPiggy) {
    const draftIncome = data.filter((d) => d.type === 'INCOME').reduce((s, d) => s + d.amount, 0);
    const piggy = h.fallbackCategory(all, 'SAVING');
    data.push({
      userId: req.user.id,
      categoryId: piggy?.id || null,
      type: 'SAVING',
      amount: piggyAmount(draftIncome, req.user.savingsPercent),
      note: 'Из итога дня',
      source: 'app',
      date,
    });
  }

  const created = data.length ? await Transaction.createMany(data) : [];
  const user = await User.addCheckin(req.user, date, { botState: null });
  res.json({ ok: true, created: created.length });

  botController
    .sendDaySummary(user, created, '✅ <b>Итог дня успешно принят!</b>')
    .catch((error) => console.error('⚠️  Не удалось отправить итог дня в бота:', error.message));
}

async function updateSettings(req, res) {
  const body = req.body || {};
  const data = {};

  if (body.reminderTime !== undefined) {
    if (!TIME_RE.test(body.reminderTime)) return res.status(400).json({ error: 'Время в формате ЧЧ:ММ' });
    data.reminderTime = body.reminderTime;
    data.lastReminderDate = null;
  }
  if (body.remindersOn !== undefined) data.remindersOn = Boolean(body.remindersOn);
  if (body.monthlyBudget !== undefined) {
    const value = Math.round(Number(body.monthlyBudget) || 0);
    if (value < 0 || value > MAX_AMOUNT) return res.status(400).json({ error: 'Неверный бюджет' });
    data.monthlyBudget = value;
  }
  if (body.savingsPercent !== undefined) {
    const value = Math.round(Number(body.savingsPercent));
    if (!(value >= 0 && value <= 90)) return res.status(400).json({ error: 'Процент от 0 до 90' });
    data.savingsPercent = value;
  }
  if (body.goalTitle !== undefined) data.goalTitle = String(body.goalTitle || '').trim().slice(0, 60) || null;
  if (body.goalAmount !== undefined) {
    const value = Math.round(Number(body.goalAmount) || 0);
    if (value < 0 || value > MAX_AMOUNT) return res.status(400).json({ error: 'Неверная сумма цели' });
    data.goalAmount = value;
  }

  const user = await User.update(req.user.id, data);
  res.json({ user: User.serialize(user) });
}

module.exports = {
  me,
  completeOnboarding,
  categories,
  transactions,
  removeTransaction,
  confirmDay,
  updateSettings,
};
