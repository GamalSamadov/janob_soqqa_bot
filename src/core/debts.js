// Долги: кому должны мы и кто должен нам (lent), сколько и до какого дня. Сами деньги, взятые, данные и возвращённые, записывает ledger.js
const { prisma } = require('../database/connection');
const Debt = require('../models/Debt');
const ledger = require('./ledger');
const { isCurrency, convert, roundTo } = require('./currency');
const { debtKinds, kindOf } = require('./kinds');
const { ratesOf } = require('./rates');
const { InputError, readAmount, readText } = require('./input');
const { setPicture } = require('./pictures');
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

// Деньги взяли или дали сейчас (moved) — это ещё и запись, она меняет остаток счёта. Давний долг остатки не меняет
function createDebt(user, body, { db, ...options } = {}) {
  if (!isCurrency(body.currency)) throw new InputError('currency');
  const { currency, moved, accountId, charged, date, note } = body;
  const lent = Boolean(body.lent);
  const earned = lent && !moved && Boolean(body.earned);
  const amount = readAmount(body.amount, currency);
  const data = { ...readDebt(user, body), lent, earned, currency, amount: moved ? 0 : amount, userId: user.id, batch: options.batch ?? null };
  const work = async (tx) => {
    const debt = await tx.debt.create({ data });
    const record = moved && (await ledger.record(user, { kind: debtKinds(debt).more, debtId: debt.id, amount, currency, accountId, charged, date, note }, { ...options, db: tx }));
    return { debt, record: record || null };
  };
  return db ? work(db) : prisma.$transaction(work);
}

// Чужая доля в трате, которая уже записана: со счёта ушло столько же, но своя трата меньше, а остальное вернут.
// debtId — если этот человек уже есть среди долгов, иначе title и due. isReduced — трату уже уменьшили, осталось записать долг
function splitRecord(user, id, { amount, currency, debtId, title, due, isReduced }, options) {
  return prisma.$transaction(async (db) => {
    const old = await ledger.findOwn(db, user, id);
    const said = ledger.saidOf(old);
    const share = roundTo(convert(readAmount(amount, currency), currency, said.currency, await ratesOf(db)), said.currency);
    const rest = roundTo(said.amount - share, said.currency);
    if (!isReduced && rest < 0) throw new InputError('amount');
    // платил с карты в другой валюте: доли складываются ровно в то, что с неё ушло
    const charged = isReduced || !old.value ? undefined : roundTo((old.value * share) / said.amount, old.currency);
    const same = { accountId: old.accountId ?? ledger.NOWHERE, currency: said.currency, date: old.date };
    const lent = { ...same, amount: share, charged };
    // доля ушла со счёта тогда же, когда и вся трата: остаток, который назвали после неё, уже всё учёл
    const from = { ...options, db, createdAt: old.createdAt };
    const debt = debtId ? { id: debtId } : (await createDebt(user, { ...lent, title, due, lent: true, moved: true }, from)).debt;
    if (debtId) await ledger.record(user, { ...lent, kind: 'lent', debtId }, from);
    if (isReduced) return { debt };
    if (!rest) return { debt, removed: await ledger.remove(user, old.id, { db }) };
    const { categoryId, paymentId, goalId } = old;
    const own = { ...same, kind: kindOf(old), categoryId, paymentId, goalId, amount: rest, charged: charged && old.value - charged, note: said.note };
    return { debt, old, tx: await ledger.replace(user, old.id, own, { db }) };
  });
}

// amount — сколько теперь всего. Взятое и данное со счёта правят в самих записях, поэтому меняется только прежняя часть
async function updateDebt(user, id, body, db = prisma) {
  const debt = await findDebt(user, id, db);
  const currency = !debt.records && isCurrency(body.currency) ? body.currency : debt.currency;
  const amount = body.amount === undefined ? debt.before : debt.before + readAmount(body.amount, currency) - debt.amount;
  // уже пришедшее так и осталось бы доходом или возвратом, поэтому меняем, только пока записей нет
  const earned = debt.records || body.earned === undefined ? debt.earned : debt.lent && Boolean(body.earned);
  await db.debt.update({ where: { id: debt.id }, data: { ...readDebt(user, { ...debt, ...body }, debt), currency, amount, earned } });
  await ledger.settleDebt(db, user, debt.id);
}

async function setDebtLook(user, id, { picture }) {
  const debt = await findDebt(user, id);
  if (picture !== undefined) await setPicture({ debtId: debt.id }, picture);
}

// Долг закрыт, но деньги прошли мимо счетов или остаток простили: остатки счетов не меняются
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

module.exports = { findDebt, createDebt, splitRecord, updateDebt, setDebtLook, closeDebt, reopenDebt, removeDebt };
