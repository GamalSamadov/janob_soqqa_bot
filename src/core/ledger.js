// Всё, что меняет деньги: записи, оплата платежей, цели, долги.
// Счета и переводы — в accounts.js, сами долги — в debts.js
const { prisma, atomic } = require('../database/connection');
const Account = require('../models/Account');
const Debt = require('../models/Debt');
const Goal = require('../models/Goal');
const Transaction = require('../models/Transaction');
const { textsFor } = require('../i18n');
const { BASE, PAID, isCurrency, roundTo, convert } = require('./currency');
const { ratesOf } = require('./rates');
const { KINDS, SPENDING, isIncoming, isAboutDebt, debtKinds, kindOf } = require('./kinds');
const { InputError, readAmount, readText, readDay } = require('./input');
const h = require('./helpers');

// ── Сроки платежей ─────────────────────────────────────────────
// Срок закрываем, только если он ещё открыт: двойное нажатие или параллельный запуск не запишут оплату дважды.
// Если срок был последний, платёж больше не ждёт
async function closeDue(db, payment, due) {
  const next = h.nextDue(due, payment);
  const { count } = await db.payment.updateMany({
    where: { id: payment.id, isActive: true, nextDue: due },
    data: next ? { nextDue: next } : { isActive: false },
  });
  return count > 0;
}

async function reopenDue(db, { payment, paymentDue }) {
  // Автосписание заново не открываем: оно тут же записалось бы ещё раз
  if (!payment || payment.auto || !paymentDue) return;
  const next = h.nextDue(paymentDue, payment);
  await db.payment.updateMany({
    where: { id: payment.id, nextDue: next || paymentDue },
    data: next ? { nextDue: paymentDue } : { isActive: true },
  });
}

// due — срок, который видел пользователь: если он уже закрыт, второй раз не платим
async function closePayment(db, payment, due) {
  if (!h.isValidDay(due) || !(await closeDue(db, payment, due))) throw new InputError('paid', 409);
  return due;
}

// ── Долги ──────────────────────────────────────────────────────
// Отдали всё — долг закрывается сам, удалили запись — открывается снова
async function settleDebt(db, user, id) {
  const debt = id && (await Debt.find(user.id, id, db));
  if (!debt) return;
  // удалили запись о том, что взяли или дали, и от долга ничего не осталось
  if (!debt.before && !debt.records) await db.debt.delete({ where: { id } });
  else if (Boolean(debt.closedAt) !== !debt.left) await db.debt.update({ where: { id }, data: { closedAt: debt.left ? null : new Date() } });
}

// На сколько запись меняет долг, в его валюте
function debtValueOf(debt, { money, said, spoken, rates }, old) {
  if (spoken === debt.currency) return said;
  // весь остаток, посчитанный в другой валюте, закрывает долг целиком, без копеек от округления
  if (said === convert(debt.left, debt.currency, spoken, rates)) return debt.left;
  // правка записи не пересчитывает её по сегодняшнему курсу
  if (old.debtId === debt.id && old.currency === money.currency) return roundTo((old.debtValue * money.value) / old.value, debt.currency);
  return convert(said, spoken, debt.currency, rates);
}

// ── На что ушли или откуда пришли деньги: платёж, цель, долг или категория ──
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
async function targetOf(db, user, input, old) {
  const { kind } = input;
  const target = { categoryId: null, goalId: null, debtId: null, paymentId: null, paymentDue: null };
  const title = readText(input.title, 40);

  if (kind === 'fixed' && input.paymentId) {
    const payment = await db.payment.findFirst({ where: { id: Number(input.paymentId) || 0, userId: user.id } });
    if (!payment || !(payment.isActive || payment.id === old.paymentId)) throw new InputError('payment', 404);
    return { target: { ...target, paymentId: payment.id }, payment };
  }
  // отдано чужое, а долга об этом нет: рассчитались по старому, о котором не говорили
  if (kind === 'debt' && !input.debtId) return { target };
  // вернули за покупку: помним, за какую, чтобы трат там стало меньше. Срок платежа от этого не меняется
  if (kind === 'returned' && !input.debtId) {
    const own = { userId: user.id };
    const payment = input.paymentId && (await db.payment.findFirst({ where: { id: Number(input.paymentId) || 0, ...own } }));
    const category = input.categoryId && (await db.category.findFirst({ where: { id: Number(input.categoryId) || 0, kind: { in: SPENDING }, OR: [{ userId: null }, own] } }));
    return { target: { ...target, paymentId: payment?.id ?? null, categoryId: category?.id ?? null } };
  }
  if (isAboutDebt(kind) || (kind === 'income' && input.debtId)) {
    const debt = await Debt.lock(user.id, Number(input.debtId) || 0, db);
    const { more, less } = debtKinds(debt || {});
    // пришло от того, кто должен нам: возврат это или заработок, знает сам долг
    const own = debt?.lent && ['returned', 'income'].includes(kind) ? less : kind;
    if (!debt || ![more, less].includes(own)) throw new InputError('debt', 404);
    if (debt.closedAt && debt.id !== old.debtId) throw new InputError('repaid', 409);
    return { kind: own, target: { ...target, debtId: debt.id }, debt };
  }
  if (kind === 'goal' && input.goalId) {
    const goal = await db.goal.findFirst({ where: { id: Number(input.goalId) || 0, userId: user.id } });
    if (!goal || (goal.doneAt && goal.id !== old.goalId)) throw new InputError('goal', 404);
    target.goalId = goal.id;
  } else if (input.categoryId) {
    const category = await db.category.findFirst({
      where: { id: Number(input.categoryId) || 0, kind, OR: [{ userId: null }, { userId: user.id }] },
    });
    if (!category || !(category.isActive || category.id === old.categoryId)) throw new InputError('category', 404);
    target.categoryId = category.id;
  } else if (title) {
    target.categoryId = (await findOrCreateCategory(db, user, kind, title)).id;
  }
  return { target };
}

// ── Счёт и сумма ───────────────────────────────────────────────
// NOWHERE вместо номера — деньги прошли мимо его счетов: остатки не меняются, но сама запись есть
const NOWHERE = 0;

// null — счетов ещё нет или не сказали, куда пришли деньги: об этом спросит бот.
// asking — о счёте уже спрашивает помощник, поэтому единственный в этой валюте сами не выбираем
async function accountOf(db, user, { kind, accountId, currency, asking }, old) {
  if (accountId === NOWHERE) return null;
  if (accountId) {
    const account = await db.account.findFirst({ where: { id: Number(accountId) || 0, userId: user.id } });
    if (!account || !(account.isActive || account.id === old.accountId)) throw new InputError('account', 404);
    return account;
  }
  const accounts = await Account.listActive(user.id, db);
  if (accounts.length < 2) return accounts[0] || null;
  const same = accounts.filter((account) => account.currency === currency);
  if (isIncoming(KINDS[kind])) return same.length === 1 && !asking ? same[0] : null;
  return same[0] || accounts[0];
}

// Валюту не назвали: «зарплата 3 млн» — это сумы, а «зарплата 500» — валюта счёта, на который она пришла
const SURELY_BASE = 1e6;

// value — сумма в валюте счёта, amount — то же в сумах: из них складываются общие итоги.
// charged — сколько на самом деле прошло по счёту: у банка свой курс и своя комиссия
async function moneyOf(db, user, input, old = {}) {
  if (input.currency && !isCurrency(input.currency)) throw new InputError('currency');
  const named = input.currency || null;
  const [account, rates] = await Promise.all([accountOf(db, user, { ...input, currency: named }, old), ratesOf(db)]);
  const own = account?.currency || named || BASE;
  const spoken = named || (input.amount >= SURELY_BASE ? BASE : own);
  const said = readAmount(input.amount, spoken);
  const value = readAmount(input.charged || convert(said, spoken, own, rates), own);
  // правка записи не пересчитывает её по сегодняшнему курсу
  const rate = old.value && old.currency === own ? old.amount / old.value : rates[own];
  return {
    money: { accountId: account?.id ?? null, currency: account ? own : named, value, amount: roundTo(value * rate, BASE) },
    // заплатили долларами со счёта в сумах: сколько это было, останется в комментарии
    paid: spoken === own ? null : textsFor(user.language).money(said, spoken),
    said, spoken, rates,
  };
}

// ── Записи ─────────────────────────────────────────────────────
async function findOwn(db, user, id) {
  const tx = await Transaction.lock(user.id, Number(id) || 0, db);
  if (!tx) throw new InputError('record', 404);
  return tx;
}

// Сумму долга можно не называть: тогда вернули всё, что оставалось. Без валюты это валюта долга
function debtInput({ left, currency, ...debt }, { kind, amount, ...input }) {
  if (kind === debtKinds(debt).less && !amount) return { ...input, kind, amount: left, currency };
  return { ...input, kind, amount, currency: input.currency || (amount >= SURELY_BASE ? BASE : currency) };
}

async function resolve(db, user, input, old = {}) {
  if (!Object.hasOwn(KINDS, String(input.kind))) throw new InputError('kind');
  const date = readDay(user, input.date);
  const { kind = input.kind, target, payment, debt } = await targetOf(db, user, input, old);
  const named = debt ? debtInput(debt, { ...input, kind }) : input;
  const { paid, ...sums } = await moneyOf(db, user, { ...named, accountId: input.accountId ?? payment?.accountId }, old);
  const debtValue = debt ? debtValueOf(debt, sums, old) : null;
  // сумму исправили — прежнее «300 $» в комментарии уже неправда
  const comment = paid || (old.value && old.value !== sums.money.value) ? input.note?.replace(PAID, '') : input.note;
  const note = [readText(comment, 120), paid].filter(Boolean).join(', ') || null;
  return { data: { kind, type: KINDS[kind].type, date, note, debtValue, outside: input.accountId === NOWHERE, ...target, ...sums.money }, payment };
}

async function create(db, user, input, { source = 'app', batch = null, incomeId = null, createdAt }) {
  const { data, payment } = await resolve(db, user, input);
  // без срока — взнос, который был до того, как платёж завели: его ближайший срок ещё впереди
  if (payment && input.due !== null) data.paymentDue = await closePayment(db, payment, input.due);
  const tx = await db.transaction.create({ data: { ...data, userId: user.id, source, batch, incomeId, createdAt }, include: Transaction.RELATIONS });
  await settleDebt(db, user, tx.debtId);
  return tx;
}

// options: source — откуда запись, batch — номер сообщения боту: по нему отменяют всё, что записано вместе (batch.js),
// incomeId — из какого дохода программа сама это заморозила
function record(user, input, options = {}) {
  return atomic(options.db, (db) => create(db, user, input, options));
}

function recordAll(user, inputs, options = {}) {
  return atomic(options.db, async (db) => {
    const created = [];
    for (const input of inputs) created.push(await create(db, user, input, options));
    return created;
  });
}

// Из дохода программа заморозила часть под цель. Доход исправили — от него остаётся та же доля, а не стало его или ушёл в минус — возвращаем всё.
// Купленное уже потрачено, его не трогаем
async function settleFrozen(db, old, tx) {
  const share = tx?.type === 'INCOME' && tx.accountId ? Math.max(0, tx.amount / old.amount) : 0;
  if (share === 1 && tx.accountId === old.accountId) return;
  const where = { incomeId: old.id, goal: { doneAt: null } };
  if (!share) await db.transaction.deleteMany({ where });
  for (const row of share ? await db.transaction.findMany({ where }) : []) {
    const part = row.amount / old.amount;
    const data = { accountId: tx.accountId, currency: tx.currency, value: roundTo(tx.value * part, tx.currency), amount: roundTo(tx.amount * part, BASE) };
    await db.transaction.update({ where: { id: row.id }, data });
  }
}

// Доход из школы растёт и сам (school.js). Пришло ещё, пока запись правили, — тогда правка это разница с суммой, которую он видел (seen)
async function grownInput(db, input, old) {
  const grown = old.source === 'school' && input.seen ? roundTo(old.value - input.seen, old.currency) : 0;
  return grown ? { ...input, amount: input.amount + convert(grown, old.currency, input.currency || old.currency, await ratesOf(db)) } : input;
}

function replace(user, id, input, options = {}) {
  return atomic(options.db, async (db) => {
    const old = await findOwn(db, user, id);
    const { data, payment } = await resolve(db, user, await grownInput(db, input, old), old);
    if (payment && payment.id === old.paymentId) {
      data.paymentDue = old.paymentDue;
    } else {
      await reopenDue(db, old);
      if (payment) data.paymentDue = await closePayment(db, payment, input.due);
    }
    const tx = await db.transaction.update({ where: { id: old.id }, data, include: Transaction.RELATIONS });
    if (old.categoryId !== tx.categoryId) await dropUnused(db, old.category);
    await settleFrozen(db, old, tx);
    // правка комментария не открывает долг, который закрыли вручную
    if (old.debtId !== tx.debtId || old.debtValue !== tx.debtValue) {
      await settleDebt(db, user, tx.debtId);
      if (old.debtId !== tx.debtId) await settleDebt(db, user, old.debtId);
    }
    return tx;
  });
}

function remove(user, id, options = {}) {
  return atomic(options.db, async (db) => {
    const tx = await findOwn(db, user, id);
    await settleFrozen(db, tx);
    const { count } = await db.transaction.deleteMany({ where: { id: tx.id } });
    if (!count) throw new InputError('record', 404);
    await reopenDue(db, tx);
    await dropUnused(db, tx.category);
    await settleDebt(db, user, tx.debtId);
    return tx;
  });
}

// ── Перенести на другой счёт ───────────────────────────────────
// Деньги пришли на другой счёт или ушли с другого
function moveTo(user, ids, accountId, options = {}) {
  return atomic(options.db, async (db) => {
    const moved = [];
    for (const id of ids) {
      const old = await findOwn(db, user, id);
      const { value, amount, currency, note, ...tx } = old;
      const { money, paid } = await moneyOf(db, user, { kind: kindOf(tx), amount: value ?? amount, currency, accountId }, old);
      // в комментарии остаётся то, что назвали сначала, если это не та же самая сумма
      const said = note?.match(PAID)?.[0].replace(/^, /, '') || paid;
      const comment = note?.replace(PAID, '');
      const data = { ...money, outside: false, note: [comment, said !== textsFor(user.language).money(money.value, money.currency) && said].filter(Boolean).join(', ') || null };
      moved.push(await db.transaction.update({ where: { id: tx.id }, data, include: Transaction.RELATIONS }));
      // отложенное из этих денег лежит там же, где они
      if (old.accountId) await settleFrozen(db, old, moved.at(-1));
    }
    return moved;
  });
}

// ── Платежи ────────────────────────────────────────────────────
function pay(user, payment, { due, accountId }, options) {
  const { id, amount, currency } = payment;
  return record(user, { kind: 'fixed', paymentId: id, due, accountId, amount, currency }, options);
}

// Запись, которую сервер делает сам: списание по расписанию или доплата за цель
async function recordOwn(db, user, input, fields) {
  const { money, paid } = await moneyOf(db, user, input);
  const { kind } = input;
  return db.transaction.create({ data: { userId: user.id, kind, type: KINDS[kind].type, note: paid, ...money, ...fields }, include: Transaction.RELATIONS });
}

// Записать всё, что списалось само. Вызывается и по расписанию, и при открытии приложения,
// поэтому расходы на месте, даже если сервер в день списания не работал
async function settleAuto(user) {
  const today = h.todayStr(user.timezone);
  const payments = await prisma.payment.findMany({
    where: { userId: user.id, isActive: true, auto: true, nextDue: { lte: today } },
  });
  for (const payment of payments) {
    const { id, amount, currency, accountId } = payment;
    for (let due = payment.nextDue; due && due <= today; due = h.nextDue(due, payment)) {
      await prisma.$transaction(async (db) => {
        if (!(await closeDue(db, payment, due))) return;
        await recordOwn(db, user, { kind: 'fixed', amount, currency, accountId }, { paymentId: id, paymentDue: due, date: due, source: 'auto' });
      });
    }
  }
}

// ── Цели ───────────────────────────────────────────────────────
const PURCHASE = 'purchase';

// Вернуть отложенное на цель на счета: последнее пополнение первым. Без amount — всё.
// Возвращает back — сколько вернулось, в валюте цели, и records — записи, из которых это взято
function release(user, id, amount, options = {}) {
  return atomic(options.db, async (db) => {
    const goal = await db.goal.findFirst({ where: { id: Number(id) || 0, userId: user.id, doneAt: null } });
    if (!goal) throw new InputError('goal', 404);
    const [records, rates] = await Promise.all([db.transaction.findMany({ where: { goalId: goal.id }, orderBy: { id: 'desc' } }), ratesOf(db)]);
    const asked = amount ? readAmount(amount, goal.currency) : Infinity;
    let back = 0;
    const used = [];
    for (const tx of records) {
      const worth = tx.currency === goal.currency ? tx.value : roundTo(tx.amount / rates[goal.currency], goal.currency);
      const rest = roundTo(Math.min(asked - back, worth), goal.currency);
      if (!(rest > 0)) break;
      if (rest >= worth) await db.transaction.delete({ where: { id: tx.id } });
      else {
        const kept = 1 - rest / worth;
        await db.transaction.update({ where: { id: tx.id }, data: { value: tx.value && roundTo(tx.value * kept, tx.currency || BASE), amount: roundTo(tx.amount * kept, BASE) } });
      }
      back = roundTo(back + rest, goal.currency);
      used.push(tx);
    }
    return { back, records: used };
  });
}

// Куплено. Чего не хватало в отложенном, доплатили сегодня из остатка, а лишнее вернулось на счета.
// price — сколько отдали на самом деле, accountId — откуда доплатили. Возвращает запись о доплате, если она была
function completeGoal(user, id, { price, accountId } = {}) {
  return prisma.$transaction(async (db) => {
    const find = async () => (await Goal.listByUser(user.id, db)).find((goal) => goal.id === (Number(id) || 0) && !goal.doneAt);
    let goal = await find();
    if (!goal) throw new InputError('goal', 404);
    if (price) {
      const amount = readAmount(price, goal.currency);
      await db.goal.update({ where: { id: goal.id }, data: { amount } });
      if (goal.saved > amount) await release(user, goal.id, goal.saved - amount, { db });
      goal = await find();
    }
    const [now, date] = [new Date(), h.todayStr(user.timezone)];
    const { count } = await db.goal.updateMany({ where: { id: goal.id, doneAt: null }, data: { doneAt: now } });
    if (!count) throw new InputError('goal', 404);
    // отложенное до этой минуты лежало на счетах, а теперь потрачено
    await db.transaction.updateMany({ where: { goalId: goal.id }, data: { date, createdAt: now } });
    const missing = roundTo(goal.amount - goal.saved, goal.currency);
    return missing > 0 ? recordOwn(db, user, { kind: 'goal', amount: missing, currency: goal.currency, accountId }, { goalId: goal.id, date, source: PURCHASE }) : null;
  });
}

function reopenGoal(user, id) {
  return prisma.$transaction(async (db) => {
    const goalId = Number(id) || 0;
    const { count } = await db.goal.updateMany({ where: { id: goalId, userId: user.id, doneAt: { not: null } }, data: { doneAt: null } });
    if (!count) throw new InputError('goal', 404);
    await db.transaction.deleteMany({ where: { goalId, source: PURCHASE } });
  });
}

module.exports = { NOWHERE, findOrCreateCategory, dropUnused, settleFrozen, findOwn, record, recordAll, replace, remove, moveTo, settleDebt, pay, settleAuto, release, completeGoal, reopenGoal };
