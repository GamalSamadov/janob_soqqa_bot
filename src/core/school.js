// Онлайн-школа человека, app.janob.io. Его чистая прибыль там — это его доход здесь: расходы, зарплату команды и чужие доли школа уже вычла.
// Отдельного счёта у школы нет: деньги из неё лежат на его же картах. Выросла там прибыль — вырос доход на той карте, куда она пришла.
// Чужое, что лежит вместе с ней, сюда не попадает, а остальное на своих картах он ведёт сам
const fs = require('fs');
const config = require('../config/default');
const { prisma } = require('../database/connection');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const { textsFor } = require('../i18n');
const { accountsOf, findAccount } = require('./accounts');
const { listBatch } = require('./batch');
const bot = require('./bot');
const { BASE, CODES, isCurrency, roundTo } = require('./currency');
const { freezeIncome } = require('./freeze');
const { InputError } = require('./input');
const ledger = require('./ledger');
const { HTML, appButton, contextOf, isWaiting, keyboard, plain, receiptOf, savedMessage, whereLine } = require('./messages');
const { ratesOf } = require('./rates');
const h = require('./helpers');

const CURRENCY = 'USD'; // прибыль в школе считают в долларах
const SOURCE = 'school';
const EVERY_MS = 30 * 1000;
const FRESH_MS = 5 * 1000; // спросили только что — ещё раз незачем
const PATIENCE_MS = 2000; // дольше никого ждать не заставляем: ответ школы применится и без этого
const SILENT_MS = 10 * 60 * 1000;
const PAGE = 200;

// ── Ключ ───────────────────────────────────────────────────────
// Его присылают и вместе с другими словами
const KEY = /janob_[\w-]{20,}/;
const hasKey = (text) => KEY.test(text);
const hideKey = (text) => text.replace(new RegExp(KEY, 'g'), 'janob_…');

// ── Что отвечает школа ─────────────────────────────────────────
// Чем кончился последний вопрос, это видно в /api/health: ok, schoolKey — ключ не подошёл, schoolDown — школа не ответила, и на что, failed — ответ не удалось записать
let outcome = null;
const getOutcome = () => outcome;

// isFine(data) — это то, о чём спрашивали
async function get(key, path, isFine) {
  const response = await fetch(config.schoolUrl + path, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  const data = response?.ok && await response.json().catch(() => null);
  if (data && isFine(data)) return data;
  const isRefused = response?.status === 401;
  outcome = isRefused ? 'schoolKey' : `schoolDown ${path.split('?')[0]}`;
  throw isRefused ? new InputError('schoolKey') : new InputError('schoolDown', 502);
}

// Всё, что в школе случилось с деньгами после операции с этим номером, по порядку
async function operationsAfter(key, id) {
  const found = [];
  for (let [after, more] = [id, true]; more;) {
    const page = await get(key, `/operations?after=${after}&limit=${PAGE}`, ({ operations }) => Array.isArray(operations));
    found.push(...page.operations);
    more = Boolean(page.more) && page.last_id > after;
    after = page.last_id;
  }
  return found;
}

// profit — сколько он заработал в школе за всё время, left — сколько из этого ещё не забрал. Бывает и меньше, чем было: отменили оплату, пересчитали бонус.
// operations — что там случилось с прошлого раза, accounts — сколько лежит на каждой карте школы: по ним видно, куда пришли деньги. Второе нужно, пока не записано ничего.
// Не ответила хоть на что-то — спросим в следующий раз: записанное не на ту карту хуже, чем на полминуты позже. known — что мы об этой школе уже знаем
async function ask(key, known) {
  const { owner, at, net_profit: profit, withdrawn } = await get(key, '/profit', (data) => data.owner && data.currency === CURRENCY && [data.net_profit, data.withdrawn, Date.parse(data.at)].every(Number.isFinite));
  const isKnown = known?.owner === String(owner) && known.profit !== null;
  const operations = await operationsAfter(key, isKnown ? known.lastId : 0);
  const { accounts, usd_rate: inDollar } = isKnown ? { accounts: [] } : await get(key, '/accounts', (data) => Array.isArray(data.accounts));
  outcome = 'ok';
  return { owner: String(owner), at: new Date(at), profit, left: profit - withdrawn, operations, accounts: accounts.map((account) => ({ ...account, rate: inDollar?.[account.currency] })) };
}

// ── Подключение ────────────────────────────────────────────────
// Ключ на сервере один, поэтому и школа одна
const find = () => prisma.school.findFirst({ where: { off: false }, include: { user: true } });

// Подключить школу или дать ей новый ключ вместо удалённого: тогда всё продолжится с того же места.
// Возвращает сообщение о том, что оттуда сразу пришло, или null
async function connect(user, text) {
  const [key] = KEY.exec(text) || [];
  if (!key) throw new InputError('schoolKey');
  const now = await ask(key, await prisma.school.findUnique({ where: { userId: user.id } }));
  await prisma.$transaction(async (db) => {
    // двое сразу её не подключат: второй подождёт и увидит, что школа уже есть
    await db.$executeRaw`LOCK TABLE "School" IN SHARE ROW EXCLUSIVE MODE`;
    const known = await db.school.findUnique({ where: { userId: user.id } });
    const isSame = known?.owner === now.owner;
    // у другой школы и прибыль другая: разница стала бы доходом
    if ((known && !known.off && !isSame) || (await db.school.count({ where: { off: false, userId: { not: user.id } } }))) throw new InputError('schoolOther', 409);
    const fresh = { owner: now.owner, at: now.at, profit: null, lastId: 0, cards: {}, refused: false, off: false };
    await db.school.upsert({ where: { userId: user.id }, create: { ...fresh, userId: user.id }, update: isSame ? { refused: false, off: false } : fresh });
    fs.writeFileSync(config.schoolKeyFile, key, { mode: 0o600 });
  });
  config.schoolKey = key;
  return tell(user, await settle(user, now, true));
}

// Всё записанное остаётся
async function disconnect(user) {
  const school = await find();
  if (school?.userId !== user.id) return;
  fs.rmSync(config.schoolKeyFile, { force: true });
  config.schoolKey = '';
  await prisma.school.update({ where: { userId: user.id }, data: { off: true } });
}

// Что об этом видно в приложении, null — школа не подключена. status: ok, silent — давно не отвечает, refused — ключ больше не подходит.
// cards — на какой счёт приходят деньги в каждой валюте, accountId null — не понятно, на какой, и об этом спросим
async function viewOf(user) {
  const school = await find();
  if (school?.userId !== user.id) return null;
  const isRefused = school.refused || !config.schoolKey;
  const [cards, accounts] = await Promise.all([cardsOf(prisma, school), Account.listActive(user.id)]);
  return {
    status: (isRefused && 'refused') || (Date.now() - school.at > SILENT_MS ? 'silent' : 'ok'),
    cards: CODES.filter((code) => cards[code]).map((code) => ({ currency: code, accountId: accountFor(code, cards, accounts)?.id ?? null })),
  };
}

// ── На какую карту ─────────────────────────────────────────────
// Какие это карты, школа не говорит, только в какой они валюте. В базе у каждой валюты счёт и записи об этих деньгах вместе с тем, куда их положили,
// а здесь records — сами записи. Перенёс он запись на другой счёт, неважно где, — значит, деньги приходят туда
async function cardsOf(db, { cards }) {
  const found = await db.transaction.findMany({ where: { id: { in: Object.values(cards).flatMap(({ records }) => Object.keys(records).map(Number)) } }, orderBy: { id: 'desc' } });
  return Object.fromEntries(Object.entries(cards).map(([code, { account, records: put }]) => {
    const records = found.filter(({ id }) => Object.hasOwn(put, id));
    const moved = records.find(({ id, accountId }) => accountId && accountId !== put[id]);
    return [code, { account: moved?.accountId ?? account, records }];
  }));
}

const packed = (cards) => Object.fromEntries(Object.entries(cards).map(([code, { account, records }]) => [
  code, { account, records: Object.fromEntries(records.map(({ id, accountId }) => [id, accountId])) },
]));

// Не говорил он, на какой счёт, — это единственная карта в такой валюте, а нет её — единственный счёт. Иначе undefined
function accountFor(code, cards, accounts) {
  const only = (list) => (list.length === 1 ? list[0] : undefined);
  return accounts.find(({ id }) => id === cards[code]?.account) || only(accounts.filter(({ kind, currency }) => kind !== 'cash' && currency === code)) || only(accounts);
}

// Он сам выбрал счёт для денег в этой валюте. То, что пришло сегодня или ждёт ответа, куда оно пришло, переезжает сразу
function setCard(user, { currency: code, accountId }) {
  return prisma.$transaction(async (db) => {
    const school = await lock(db, user);
    const cards = school ? await cardsOf(db, school) : {};
    if (!Object.hasOwn(cards, String(code))) throw new InputError('currency', 404);
    const [account, rates] = await Promise.all([findAccount(user, accountId, db), ratesOf(db)]);
    const today = h.todayStr(user.timezone);
    const records = [];
    for (const { id } of cards[code].records.filter((tx) => tx.kind === 'income' && !tx.outside && (!tx.accountId || tx.date === today))) {
      const old = await Transaction.lock(user.id, id, db);
      const { currency } = account;
      const value = old.currency === currency ? old.value : rounded(old.amount / rates[currency], currency);
      const tx = await db.transaction.update({ where: { id }, data: { accountId: account.id, currency, value } });
      await ledger.settleFrozen(db, old, tx);
      if (!old.accountId) await freezeIncome(user, [tx], { source: tx.source, batch: tx.batch, db });
      records.push(tx);
    }
    await db.school.update({ where: { userId: user.id }, data: { cards: packed({ ...cards, [code]: { account: account.id, records } }) } });
  });
}

// ── Доход ──────────────────────────────────────────────────────
// Спросить школу могли сразу двое: расписание и приложение. Записывают они по очереди
async function lock(db, user) {
  const [school] = await db.$queryRaw`SELECT * FROM "School" WHERE "userId" = ${user.id} AND NOT "off" FOR UPDATE`;
  return school;
}

// Записать то, что он заработал с прошлого раза, а в первый раз — всё, что ещё не забрал. Сохранится либо всё сразу, либо ничего, и тогда повторится в следующий раз.
// isLoud — сказать обо всём, иначе говорим, только когда не знаем, на какую карту пришли деньги. Возвращает то, что нужно сказать, см. tell
function settle(user, now, isLoud = false) {
  return prisma.$transaction(async (db) => {
    const school = await lock(db, user);
    // старый ответ после нового уже ничего не значит
    if (!school || now.at < school.at) return null;
    const isFirst = school.profit === null;
    const operations = now.operations.filter(({ id, at }) => id > school.lastId && !(new Date(at) > now.at));
    const total = roundTo(isFirst ? Math.max(0, now.left) : now.profit - school.profit, CURRENCY);
    const data = { at: now.at, refused: false, profit: now.profit, lastId: Math.max(school.lastId, ...operations.map(({ id }) => id)) };
    let news = null;
    if (total) {
      const [cards, rates, accounts] = await Promise.all([cardsOf(db, school), ratesOf(db), accountsOf(user, db)]);
      const main = mainOf(cards, accounts);
      const parts = split(total, isFirst ? lying(now.accounts, rates) : changes(operations), main);
      news = await earn(db, user, { parts, main, cards, rates, isLoud: isFirst || isLoud });
      data.cards = packed(cards);
    }
    await db.school.update({ where: { userId: user.id }, data });
    return news;
  });
}

// Сколько денег на картах школы и сколько на них пришло или ушло: value — в валюте карты, sum — в долларах, по курсу самой школы.
// Выплаты команде и поправки остатков прибыль не меняют
const lying = (accounts, rates) => accounts.filter(({ currency }) => isCurrency(currency)).map(({ currency, balance, rate }) => ({
  currency, value: Number(balance) || 0, sum: (Number(balance) || 0) / (rate || (currency === CURRENCY ? 1 : rates[CURRENCY] / rates[currency])),
}));
const changes = (operations) => operations.filter(({ type }) => !/^(payout|balance)/.test(type)).map(({ currency, amount, amount_usd: sum }) => ({ currency, value: Number(amount) || 0, sum: Number(sum) || 0 }));

// Валюта карты школы, на которой сейчас больше всего: сюда идёт всё, о чём школа не говорит, на какой оно карте
function mainOf(cards, accounts) {
  const known = accounts.map(({ id, worth }) => ({ worth, code: Object.keys(cards).find((code) => cards[code].account === id) })).filter(({ code }) => code);
  return known.sort((a, b) => b.worth - a.worth)[0]?.code || CURRENCY;
}

// Его часть в каждой валюте школа не называет, поэтому делим её так же, как разошлись все деньги: [{ code, sum, value }], value — в валюте карты.
// Деньги не двигались, а прибыль другая — поменяли проценты или бонус: тогда value нет
function split(total, moves, main) {
  const all = {};
  for (const { currency, value, sum } of moves) {
    const code = isCurrency(currency) ? currency : main;
    all[code] ||= { code, value: 0, sum: 0 };
    all[code].value += value;
    all[code].sum += sum;
  }
  const same = Object.values(all).filter(({ sum }) => sum * total > 0);
  if (!same.length) return [{ code: main, sum: total }];
  const whole = same.reduce((result, { sum }) => result + sum, 0);
  // округляем не части, а сумму всех до этой: иначе целое не сойдётся на цент
  let passed = 0;
  let given = 0;
  return same.map(({ code, value, sum }) => {
    const before = given;
    passed += sum;
    given = roundTo((total * passed) / whole, CURRENCY);
    const part = roundTo(given - before, CURRENCY);
    return { code, sum: part, value: (value * part) / sum };
  }).filter(({ sum }) => sum);
}

// Убыло ровно столько, сколько пришло, — не должно остаться ни сума: обычное округление половину всегда прибавляет
const rounded = (value, currency) => Math.sign(value) * roundTo(Math.abs(value), currency);

// Остаток счёта назвали уже после этой записи — значит, она в нём учтена, и то, что к ней прибавят, на счёте не появится
const isCounted = ({ date, createdAt }, { balanceDay, balanceAt }) => date < balanceDay || (date === balanceDay && createdAt <= balanceAt);

// parts — сколько заработано в каждой валюте школы, меньше нуля — на столько прибыль стала меньше. За день на каждую карту это одна запись, и она растёт.
// То, о чём говорим, записываем отдельно: это можно отменить или перенести, не задев остального. cards меняет на месте
async function earn(db, user, { parts, main, cards, rates, isLoud }) {
  const t = textsFor(user.language);
  const today = h.todayStr(user.timezone);
  const [accounts, lost] = await Promise.all([Account.listActive(user.id, db), Transaction.listWithoutAccount(user.id, db)]);
  // запись он мог исправить на что-то другое
  const recordsOf = (code) => (cards[code]?.records || []).filter(({ kind }) => kind === 'income');
  // о деньгах в этой валюте уже спросили и ждём ответа: второй раз не спрашиваем
  const waitingIn = (code) => recordsOf(code).find((tx) => tx.currency === code && lost.some(({ id }) => id === tx.id) && !accounts.some((account) => isCounted(tx, account)));
  const came = [];
  let message;

  for (const part of parts) {
    const { sum } = part;
    const waiting = !accountFor(part.code, cards, accounts) && waitingIn(part.code);
    // убыль ни о чём не спрашивает: не понятно, с какой она карты, — значит, с той, где больше всего
    const isLoss = sum < 0 && !waiting;
    const code = isLoss && !accountFor(part.code, cards, accounts) ? main : part.code;
    const known = accountFor(code, cards, accounts);
    const account = known || (isLoss && accounts[0]) || null;
    const currency = account?.currency || code;
    // на карте столько, сколько на ней прибавилось на самом деле, а в общих суммах — столько долларов, сколько назвала школа
    const value = rounded((currency === part.code && part.value) || (sum * rates[CURRENCY]) / rates[currency], currency);
    const money = { value, amount: rounded(sum * rates[CURRENCY], BASE) };
    // пояс мог смениться, а записанное раньше дня, когда назвали остаток, на счёте не появится
    const date = account?.balanceDay > today ? account.balanceDay : today;

    const isNews = (isLoud && sum > 0) || (accounts.length > 0 && !account && !waiting);
    if (isNews) message ||= await db.message.create({ data: { userId: user.id, role: 'assistant', text: '' } });
    const old = !isNews && (waiting || recordsOf(code).find((tx) => tx.accountId === (account?.id ?? null) && tx.date === date && !tx.batch && !(account && isCounted(tx, account))));
    const tx = old ? await add(db, user, old, money) : await db.transaction.create({
      data: {
        userId: user.id, type: 'INCOME', kind: 'income', categoryId: await categoryOf(db, user, t), accountId: account?.id ?? null, currency, ...money,
        date, source: SOURCE, batch: isNews ? -message.id : null,
      },
    });
    // за день вышло меньше нуля — откладывать не из чего
    if (tx && account && sum > 0) came.push({ ...tx, value: Math.min(value, tx.value) });
    const before = (cards[code]?.records || []).filter(({ id, date: day, accountId }) => id !== old?.id && (day === date || !accountId));
    cards[code] = { account: known?.currency === code ? known.id : cards[code]?.account ?? null, records: [...before, tx].filter(Boolean) };
  }
  // из всего, что пришло, часть сразу уходит на цель, как с любого дохода
  for (const tx of came) await freezeIncome(user, [tx], { source: SOURCE, batch: tx.batch, db, isPart: !tx.batch });
  if (!message) return null;

  const batch = -message.id;
  const made = await listBatch(user, batch, db);
  const news = { made, title: isLoud ? t.school.earned : t.school.came, hint: isLoud ? t.school.counted : undefined };
  const waiting = accounts.length > 0 && made.record.find(isWaiting);
  const text = [`${news.title}.`, news.hint, waiting && plain(whereLine(waiting, made.record, t))].filter(Boolean).join(' ');
  const receipt = receiptOf(await contextOf({ user, t }, db), made);
  return { ...news, message: await db.message.update({ where: { id: message.id }, data: { batch, text, receipt } }) };
}

// Доход остаётся под тем же названием, даже если язык поменяли
async function categoryOf(db, user, t) {
  const last = await db.transaction.findFirst({ where: { userId: user.id, source: SOURCE, type: 'INCOME', categoryId: { not: null } }, orderBy: { id: 'desc' } });
  return last?.categoryId ?? (await ledger.findOrCreateCategory(db, user, 'income', t.school.title)).id;
}

// Прибавить к записи или убавить. Не осталось ничего — нет и записи
async function add(db, user, { id }, money) {
  const old = await Transaction.lock(user.id, id, db);
  const value = roundTo(old.value + money.value, old.currency);
  const amount = roundTo(old.amount + money.amount, BASE);
  const tx = value ? await db.transaction.update({ where: { id }, data: { value, amount } }) : null;
  if (money.value < 0) await ledger.settleFrozen(db, old, tx);
  if (tx) return tx;
  await db.transaction.delete({ where: { id } });
  await ledger.dropUnused(db, old.category);
  return null;
}

// ── Сказать об этом ────────────────────────────────────────────
// Возвращает сообщение, каким оно осталось в чате приложения
async function tell(user, news) {
  if (!news) return null;
  const { message, made, title, hint } = news;
  await send(user, ...(await savedMessage({ user, t: textsFor(user.language) }, made, { title, hint })));
  return message;
}

async function send(user, text, extra) {
  if (!config.botToken) return;
  await bot.api.sendMessage(Number(user.telegramId), text, { ...HTML, ...extra }).catch((error) => console.error('⚠️  Сообщение о школе не отправлено:', error.message));
}

// ── Спрашивать ─────────────────────────────────────────────────
// Ключ удалили. Сказать об этом нужно один раз, даже если серверов сейчас два
async function refuse({ userId, user }) {
  const { count } = await prisma.school.updateMany({ where: { userId, refused: false }, data: { refused: true } });
  const t = textsFor(user.language);
  if (count) await send(user, t.school.refused, keyboard(appButton(t.buttons.open, '/?page=school')));
}

async function sync() {
  const key = config.schoolKey;
  const school = await find();
  if (!school || school.refused) return;
  // пока спрашивали, школу могли отключить или дать ей новый ключ
  const isSame = () => key === config.schoolKey;
  try {
    const now = await ask(key, school);
    if (isSame()) await tell(school.user, await settle(school.user, now));
  } catch (error) {
    if (!(error instanceof InputError)) {
      outcome = 'failed';
      throw error;
    }
    if (error.message === 'schoolKey' && isSame()) await refuse(school);
  }
}

let asking = null; // тот, кто спросил вторым, ждёт того же ответа
let askedAt = 0;

// Узнать, что нового. Расписание делает это само, а ещё — когда открыли приложение или заговорили с помощником: доход оттуда должен быть уже здесь.
// Школа не ответила — всё остальное работает как обычно
function refresh() {
  if (!config.schoolKey) return undefined;
  if (!asking && Date.now() - askedAt > FRESH_MS) {
    askedAt = Date.now();
    asking = sync().catch((error) => console.error('⚠️  Школа:', error.message)).finally(() => { asking = null; });
  }
  return asking && Promise.race([asking, new Promise((resolve) => { setTimeout(resolve, PATIENCE_MS).unref(); })]);
}

function startSchool() {
  refresh();
  setInterval(refresh, EVERY_MS).unref();
}

module.exports = { hasKey, hideKey, connect, disconnect, viewOf, setCard, getOutcome, sync, refresh, startSchool };
