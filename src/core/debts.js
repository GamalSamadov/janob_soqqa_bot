// Долги: кто одолжил, сколько и когда отдать. Сами деньги — взятые и отданные — записывает ledger.js
const { prisma } = require('../database/connection');
const Debt = require('../models/Debt');
const ledger = require('./ledger');
const { isCurrency } = require('./currency');
const { InputError, readAmount, readText } = require('./input');
const h = require('./helpers');

async function findDebt(user, id, db = prisma) {
  const debt = await Debt.find(user.id, Number(id) || 0, db);
  if (!debt) throw new InputError('debt', 404);
  return debt;
}

function readDebt(user, body, old) {
  const title = readText(body.title, 40);
  if (!title) throw new InputError('debtTitle');
  const due = body.due || null;
  if (due && !h.isValidDay(due)) throw new InputError('date');
  // срок только что выбрали, сегодня напоминать уже не нужно
  return { title, due, ...(due === old?.due ? {} : { remindedOn: h.todayStr(user.timezone) }) };
}

// Деньги пришли сейчас (received) — это ещё и запись, она меняет остаток счёта. Давний долг остатки не меняет
function createDebt(user, body, { db, ...options } = {}) {
  if (!isCurrency(body.currency)) throw new InputError('currency');
  const { currency, received, accountId, date, note } = body;
  const amount = readAmount(body.amount, currency);
  const data = { ...readDebt(user, body), currency, amount: received ? 0 : amount, userId: user.id, batch: options.batch ?? null };
  const work = async (tx) => {
    const debt = await tx.debt.create({ data });
    const record = received && (await ledger.record(user, { kind: 'loan', debtId: debt.id, amount, currency, accountId, date, note }, { ...options, db: tx }));
    return { debt, record: record || null };
  };
  return db ? work(db) : prisma.$transaction(work);
}

// amount — сколько теперь всего. Взятое через приложение правят в самих записях, поэтому меняется только прежняя часть
async function updateDebt(user, id, body, db = prisma) {
  const debt = await findDebt(user, id, db);
  const currency = !debt.records && isCurrency(body.currency) ? body.currency : debt.currency;
  const amount = body.amount === undefined ? debt.before : debt.before + readAmount(body.amount, currency) - debt.amount;
  await db.debt.update({ where: { id: debt.id }, data: { ...readDebt(user, { ...debt, ...body }, debt), currency, amount } });
  await ledger.settleDebt(db, user, debt.id);
}

// Долг отдан, но деньги ушли не со счетов или остаток простили: остатки счетов не меняются
async function closeDebt(user, id) {
  const { count } = await prisma.debt.updateMany({ where: { id: Number(id) || 0, userId: user.id, closedAt: null }, data: { closedAt: new Date() } });
  if (!count) throw new InputError('debt', 404);
}

async function reopenDebt(user, id) {
  const debt = await findDebt(user, id);
  await prisma.debt.update({ where: { id: debt.id }, data: { closedAt: null } });
}

// Вместе с записями о нём: деньги возвращаются на счета, как будто долга не было
async function removeDebt(user, id) {
  const { count } = await prisma.debt.deleteMany({ where: { id: Number(id) || 0, userId: user.id } });
  if (!count) throw new InputError('debt', 404);
}

module.exports = { createDebt, updateDebt, closeDebt, reopenDebt, removeDebt };
