// Счета: карты и наличные, каждый в своей валюте. И переводы между ними
const { prisma, atomic } = require('../database/connection');
const Account = require('../models/Account');
const { isCurrency, roundTo, convert } = require('./currency');
const ledger = require('./ledger');
const { setPicture } = require('./pictures');
const { ratesOf } = require('./rates');
const { MAX_AMOUNT, InputError, readAmount, readText, readDay } = require('./input');
const h = require('./helpers');

const KINDS = ['card', 'cash'];

// Счета вместе с остатками. worth — остаток в валюте итогов по сегодняшнему курсу
async function accountsOf(user, db = prisma) {
  const [accounts, rates] = await Promise.all([Account.listWithBalance(user.id, db), ratesOf(db)]);
  return accounts.map((account) => {
    const balance = roundTo(account.balance, account.currency);
    return { ...account, balance, worth: convert(balance, account.currency, user.currency, rates) };
  });
}

async function findAny(user, id, db = prisma) {
  const account = await Account.findActive(user.id, Number(id) || 0, db);
  if (!account) throw new InputError('account', 404);
  return account;
}

// Счёт, деньгами на котором человек распоряжается сам: не школьный
async function findAccount(user, id, db = prisma) {
  const account = await findAny(user, id, db);
  if (account.kind === Account.SCHOOL) throw new InputError('school');
  return account;
}

// ── Счета ──────────────────────────────────────────────────────
function readAccount(body) {
  const kind = KINDS.includes(body.kind) ? body.kind : 'card';
  const title = readText(body.title, 30);
  if (!title) throw new InputError('accountTitle');
  // даже если прислали номер карты целиком, храним только последние 4 цифры
  const digits = String(body.digits ?? '').replace(/\D/g, '').slice(-4);
  return { title, kind, digits: kind === 'card' && digits.length === 4 ? digits : null };
}

// Остаток, который назвал пользователь. Записи до этого момента в нём уже учтены
function balanceNow(user, value, currency) {
  const balance = roundTo(value || 0, currency);
  if (!(Math.abs(balance) <= MAX_AMOUNT)) throw new InputError('amount');
  return { balance, balanceAt: new Date(), balanceDay: h.todayStr(user.timezone) };
}

async function createAccount(user, body, { batch = null, db = prisma } = {}) {
  if (!isCurrency(body.currency)) throw new InputError('currency');
  const { currency } = body;
  const [total, main] = await Promise.all([Account.count(user.id, db), Account.findMain(user.id, db)]);
  const account = await db.account.create({
    data: { ...readAccount(body), ...balanceNow(user, body.balance, currency), currency, tone: total, isMain: !main, userId: user.id, batch },
  });
  if (main && body.isMain) await Account.setMain(user.id, account.id, db);
  return account;
}

// Валюту не меняем: в ней уже посчитаны записи счёта. Школьный можно только назвать по-своему
async function updateAccount(user, id, body, db = prisma) {
  const account = await findAny(user, id, db);
  const fields = readAccount({ ...account, ...body });
  if (account.kind === Account.SCHOOL) {
    if (body.balance !== undefined || body.isMain) throw new InputError('school');
    return db.account.update({ where: { id: account.id }, data: { title: fields.title } });
  }
  const balance = body.balance === undefined ? {} : balanceNow(user, body.balance, account.currency);
  const updated = await db.account.update({ where: { id: account.id }, data: { ...fields, ...balance } });
  if (body.isMain && !account.isMain) await Account.setMain(user.id, account.id, db);
  return updated;
}

// Как выглядит карта: цвет и картинка поверх него
async function setAccountLook(user, id, { tone, picture }) {
  const account = await findAny(user, id);
  if (Number.isInteger(tone)) await prisma.account.update({ where: { id: account.id }, data: { tone: Math.abs(tone) % 100 } });
  if (picture !== undefined) await setPicture({ accountId: account.id }, picture);
}

// Счёт убираем из списка, но не из базы: прошлые записи помнят, откуда ушли деньги
function closeAccount(user, id, options = {}) {
  return atomic(options.db, async (db) => {
    const account = await findAccount(user, id, db);
    await db.account.update({ where: { id: account.id }, data: { isActive: false, isMain: false } });
    await db.payment.updateMany({ where: { accountId: account.id }, data: { accountId: null } });
    await db.picture.updateMany({ where: { accountId: account.id }, data: { accountId: null } });
    if (account.isMain) await Account.keepMain(user.id, db);
    return account;
  });
}

// ── Переводы ───────────────────────────────────────────────────
async function readTransfer(user, body, db) {
  const [from, to] = await Promise.all([findAccount(user, body.fromId, db), findAccount(user, body.toId, db)]);
  if (from.id === to.id) throw new InputError('sameAccount');
  // при обмене могли назвать только одну сумму: вторую считаем по курсу
  const rates = await ratesOf(db);
  const sent = readAmount(body.sent || convert(body.received, to.currency, from.currency, rates), from.currency);
  const received = readAmount(body.received || convert(sent, from.currency, to.currency, rates), to.currency);
  return { fromId: from.id, toId: to.id, sent, received, date: readDay(user, body.date) };
}

async function transfer(user, body, { batch = null, db = prisma } = {}) {
  return db.transfer.create({ data: { ...(await readTransfer(user, body, db)), userId: user.id, batch }, include: { from: true, to: true } });
}

async function findTransfer(user, id, db = prisma) {
  const found = await db.transfer.findFirst({ where: { id: Number(id) || 0, userId: user.id }, include: { from: true, to: true } });
  if (!found) throw new InputError('transfer', 404);
  return found;
}

const isFromSchool = ({ from, to }) => [from, to].some(({ kind }) => kind === Account.SCHOOL);

// Забрали деньги из школы или вернули туда: сколько и когда, известно от неё. Сказать можно только, с каким своим счётом это было
// и сколько там прошло на самом деле. Чего в body нет, то остаётся прежним
async function readTaken(user, old, body, db) {
  const [side, sum, known, school] = old.from.kind === Account.SCHOOL
    ? ['toId', 'received', ['fromId', 'sent', 'date'], { value: old.sent, currency: old.from.currency }]
    : ['fromId', 'sent', ['toId', 'received', 'date'], { value: old.received, currency: old.to.currency }];
  if (known.some((key) => (body[key] ?? old[key]) !== old[key])) throw new InputError('school');
  const account = await findAccount(user, body[side] ?? old[side], db);
  const usual = account.id === old[side] ? old[sum] : convert(school.value, school.currency, account.currency, await ratesOf(db));
  return { [side]: account.id, [sum]: readAmount(body[sum] ?? usual, account.currency) };
}

function updateTransfer(user, id, body) {
  return prisma.$transaction(async (db) => {
    // пока перевод меняет он, школа ждёт: в ту же секунду она могла узнать, что забрали не столько
    await db.$queryRaw`SELECT "id" FROM "Transfer" WHERE "id" = ${Number(id) || 0} FOR UPDATE`;
    const old = await findTransfer(user, id, db);
    const fields = await (isFromSchool(old) ? readTaken(user, old, body, db) : readTransfer(user, body, db));
    const updated = await db.transfer.update({ where: { id: old.id }, data: fields, include: { from: true, to: true } });
    // из денег школы программа отложила на цель: отложенное лежит там же, где они
    if (isFromSchool(old) && updated.toId !== old.toId) {
      const frozen = await db.transaction.findMany({ where: { userId: user.id, batch: old.batch, goal: { doneAt: null } } });
      await ledger.moveTo(user, frozen.map((tx) => tx.id), updated.toId, { db });
    }
    return updated;
  });
}

async function removeTransfer(user, id) {
  const found = await findTransfer(user, id);
  if (isFromSchool(found)) throw new InputError('school');
  await prisma.transfer.deleteMany({ where: { id: found.id } });
  return found;
}

// Порядок карт на главном экране: a12 — счёт, d5 — деньги, данные в долг
async function orderCards(user, order) {
  const cards = [].concat(order ?? []).slice(0, 300).map((card, position) => ({ kind: String(card)[0], id: Number(String(card).slice(1)) || 0, position }));
  await prisma.$transaction(cards.map(({ kind, id, position }) => prisma[kind === 'd' ? 'debt' : 'account'].updateMany({ where: { id, userId: user.id }, data: { position } })));
}

module.exports = { accountsOf, isFromSchool, findAccount, createAccount, updateAccount, setAccountLook, orderCards, closeAccount, transfer, findTransfer, updateTransfer, removeTransfer };
