const { prisma } = require('../database/connection');
const User = require('../models/User');
const Category = require('../models/Category');
const Transaction = require('../models/Transaction');
const { checkAdminPassword } = require('../middlewares/auth.middleware');
const ledger = require('../core/ledger');
const { BASE, roundTo } = require('../core/currency');
const { KINDS, FALLBACK, kindOf, titleOf } = require('../core/kinds');
const { LANGUAGES: { ru } } = require('../i18n');
const config = require('../config/default');
const h = require('../core/helpers');

const TYPES = ['INCOME', 'EXPENSE', 'SAVING'];

function toRow(tx) {
  return { ...tx, title: titleOf(tx, ru), group: ru.kinds[kindOf(tx)] };
}

function login(req, res) {
  if (!config.adminPassword) return res.status(503).json({ error: 'Админка выключена: на сервере не указан ADMIN_PASSWORD' });
  const token = checkAdminPassword(req.body?.password);
  if (!token) return res.status(401).json({ error: 'Неверный пароль' });
  res.json({ token });
}

// ── Дашборд ───────────────────────────────────────────────────
async function dashboard(req, res) {
  const today = h.todayStr(config.timezone);
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today.slice(0, 7);
  const from = `${month}-01`;
  const to = `${month}-${String(h.daysInMonth(from)).padStart(2, '0')}`;
  const prevFrom = h.prevMonthStart(from);
  const prevTo = h.addDays(from, -1);

  const [rows, prevRows, categories, users] = await Promise.all([
    prisma.transaction.findMany({ where: { date: { gte: from, lte: to } }, include: { category: true, payment: true, goal: true } }),
    prisma.transaction.findMany({ where: { date: { gte: prevFrom, lte: prevTo } }, select: { type: true, amount: true } }),
    prisma.category.findMany({ where: { isActive: true, monthlyLimit: { gt: 0 } } }),
    prisma.user.count(),
  ]);

  const total = (list, type) => list.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);
  const days = Array.from({ length: h.daysInMonth(from) }, (_, i) => {
    const date = h.addDays(from, i);
    const dayRows = rows.filter((r) => r.date === date);
    return { date, income: total(dayRows, 'INCOME'), expense: total(dayRows, 'EXPENSE') };
  });

  // Категории с лимитом видны всегда, остальные расходы — если по ним что-то потрачено
  const expenses = new Map(categories.map((c) => [c.name, { name: c.name, limit: c.monthlyLimit, amount: 0 }]));
  for (const row of rows.filter((r) => r.type === 'EXPENSE')) {
    const name = titleOf(row, ru);
    if (!expenses.has(name)) expenses.set(name, { name, limit: 0, amount: 0 });
    expenses.get(name).amount += row.amount;
  }
  const byCategory = [...expenses.values()].sort((a, b) => b.amount - a.amount);

  const income = total(rows, 'INCOME');
  const expense = total(rows, 'EXPENSE');
  res.json({
    month,
    today,
    totals: {
      income,
      expense,
      saving: total(rows, 'SAVING'),
      balance: income - expense,
      savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : null,
      count: rows.length,
    },
    prev: { income: total(prevRows, 'INCOME'), expense: total(prevRows, 'EXPENSE') },
    days,
    byCategory,
    users,
  });
}

// ── Операции ──────────────────────────────────────────────────
function txFilters(query) {
  return {
    from: h.isValidDay(query.from) ? query.from : undefined,
    to: h.isValidDay(query.to) ? query.to : undefined,
    type: TYPES.includes(query.type) ? query.type : undefined,
    categoryId: Number(query.categoryId) || undefined,
    userId: Number(query.userId) || undefined,
    search: query.search ? String(query.search).slice(0, 60) : undefined,
  };
}

async function listTransactions(req, res) {
  const [transactions, last] = await Promise.all([Transaction.listForAdmin(txFilters(req.query)), Transaction.lastId()]);
  res.json({ transactions: transactions.map(toRow), lastId: last?.id || 0 });
}

// У оплаты платежа, пополнения цели и долга категории нет: без неё меняем только сумму, дату и комментарий
async function transactionPayload(body, { partial = false } = {}) {
  const data = {};
  if (body.categoryId || !partial) {
    const category = await Category.findById(Number(body.categoryId) || 0);
    if (!category) throw new Error('Выберите категорию');
    data.categoryId = category.id;
    data.type = category.type;
    data.kind = KINDS[category.kind] ? category.kind : FALLBACK[category.type];
  }
  if (body.amount !== undefined || !partial) {
    const amount = Math.round(Number(body.amount));
    if (!(amount > 0 && amount <= 1e12)) throw new Error('Сумма должна быть больше нуля');
    data.amount = amount;
  }
  if (body.date !== undefined || !partial) {
    if (!h.isValidDay(body.date)) throw new Error('Неверная дата');
    data.date = body.date;
  }
  if (body.note !== undefined) data.note = String(body.note || '').trim().slice(0, 120) || null;
  return data;
}

async function createTransaction(req, res) {
  try {
    const userId = Number(req.body?.userId) || (await prisma.user.findFirst({ orderBy: { id: 'asc' } }))?.id;
    if (!userId) return res.status(400).json({ error: 'Сначала запусти бота в Telegram (/start)' });
    const data = await transactionPayload(req.body || {});
    const tx = await ledger.record(await User.findById(userId), { ...data, currency: BASE }, { source: 'admin' });
    res.status(201).json({ transaction: toRow(tx) });
  } catch (error) {
    res.status(400).json({ error: ru.errors[error.message] || error.message });
  }
}

async function updateTransaction(req, res) {
  try {
    const data = await transactionPayload(req.body || {}, { partial: true });
    const id = Number(req.params.id);
    const { userId, value, currency, amount, debt, debtValue } = await Transaction.findById(id);
    // сумму здесь правят в сумах, а на счёте и в долге она может быть в другой валюте
    const inOwn = (own, code) => (code && code !== BASE ? roundTo((own * data.amount) / amount, code) : data.amount);
    if (data.amount) Object.assign(data, { value: inOwn(value, currency) }, debt && { debtValue: inOwn(debtValue, debt.currency) });
    if (data.categoryId) Object.assign(data, { paymentId: null, paymentDue: null, goalId: null, debtId: null, debtValue: null });
    const updated = await Transaction.update(id, data);
    if (debt && updated.debtValue !== debtValue) await ledger.settleDebt(prisma, { id: userId }, debt.id);
    res.json({ transaction: toRow(updated) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

// Через ledger, чтобы удалённая оплата снова открыла срок платежа или долг
async function deleteTransaction(req, res) {
  const tx = await Transaction.findById(Number(req.params.id) || 0);
  if (tx) await ledger.remove({ id: tx.userId }, tx.id);
  res.json({ ok: true });
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function exportCsv(req, res) {
  const rows = await Transaction.listForAdmin({ ...txFilters(req.query), limit: 100000 });
  const lines = [['Дата', 'Группа', 'Название', 'Сумма в сумах', 'Счёт', 'Сумма на счёте', 'Валюта', 'Комментарий', 'Пользователь', 'Источник'].join(';')];
  for (const r of rows.map(toRow)) {
    lines.push([
      r.date,
      r.group,
      r.title,
      r.amount,
      r.account?.title || '',
      r.value ?? r.amount,
      r.currency || BASE,
      r.note || '',
      r.user?.firstName || r.user?.username || '',
      r.source,
    ].map(csvCell).join(';'));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="janob-soqqa-${h.todayStr(config.timezone)}.csv"`);
  res.send(`﻿${lines.join('\n')}`);
}

// ── Категории (CRUD) ──────────────────────────────────────────
function categoryPayload(body) {
  const name = String(body.name || '').trim().slice(0, 40);
  if (!name) throw new Error('Введите название');
  if (!TYPES.includes(body.type)) throw new Error('Выберите тип');
  const limit = Math.round(Number(body.monthlyLimit) || 0);
  if (limit < 0) throw new Error('Лимит не может быть отрицательным');
  return {
    name,
    emoji: String(body.emoji || '💸').trim().slice(0, 8) || '💸',
    imageUrl: String(body.imageUrl || '').trim().slice(0, 500) || null,
    description: String(body.description || '').trim().slice(0, 200) || null,
    type: body.type,
    kind: KINDS[body.kind]?.type === body.type ? body.kind : FALLBACK[body.type],
    monthlyLimit: body.type === 'EXPENSE' ? limit : 0,
    color: /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#F3F4F6',
    keywords: String(body.keywords || '').trim().slice(0, 500),
    sortOrder: Math.round(Number(body.sortOrder) || 0),
    isActive: body.isActive !== false,
  };
}

async function listCategories(req, res) {
  res.json({ categories: await Category.listAll() });
}

async function createCategory(req, res) {
  try {
    res.status(201).json({ category: await Category.create(categoryPayload(req.body || {})) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

// Вместе с категорией в новую группу переезжают и её записи, иначе она оказалась бы сразу в двух
async function updateCategory(req, res) {
  try {
    const id = Number(req.params.id);
    const data = categoryPayload(req.body || {});
    const [category] = await prisma.$transaction([
      prisma.category.update({ where: { id }, data }),
      prisma.transaction.updateMany({ where: { categoryId: id }, data: { kind: data.kind, type: data.type } }),
    ]);
    res.json({ category });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function deleteCategory(req, res) {
  await Category.remove(Number(req.params.id));
  res.json({ ok: true });
}

async function listUsers(req, res) {
  const users = await User.listAll();
  res.json({ users: users.map((u) => ({ ...User.serialize(u), transactions: u._count.transactions })) });
}

module.exports = {
  login,
  dashboard,
  listTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  exportCsv,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listUsers,
};
