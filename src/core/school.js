// Онлайн-школа человека, app.janob.io. Его чистая прибыль там — это его доход здесь: расходы, зарплату команды и чужие доли школа уже вычла.
// Заработанное, которое он ещё не забрал, лежит на отдельном счёте. Его ведёт программа, и остаток на нём всегда такой же, как в самой школе:
// выросла прибыль — вырос доход, забрал деньги — они перешли на его счёт
const fs = require('fs');
const config = require('../config/default');
const { prisma } = require('../database/connection');
const Account = require('../models/Account');
const { textsFor } = require('../i18n');
const { accountsOf, closeAccount, createAccount } = require('./accounts');
const { listBatch } = require('./batch');
const bot = require('./bot');
const { BASE, convert, roundTo } = require('./currency');
const { freezeIncome } = require('./freeze');
const { InputError } = require('./input');
const ledger = require('./ledger');
const { HTML, appButton, contextOf, keyboard, receiptOf, savedMessage } = require('./messages');
const { ratesOf } = require('./rates');
const h = require('./helpers');

const CURRENCY = 'USD'; // в школе всё в долларах
const SOURCE = 'school';
const EVERY_MS = 30 * 1000;
const FRESH_MS = 5 * 1000; // спросили только что — ещё раз незачем
const PATIENCE_MS = 2000; // дольше никого ждать не заставляем: ответ школы применится и без этого
const SILENT_MS = 10 * 60 * 1000;
const TRANSFER = { include: { from: true, to: true } };

// ── Ключ ───────────────────────────────────────────────────────
// Его присылают и вместе с другими словами
const KEY = /janob_[\w-]{20,}/;
const hasKey = (text) => KEY.test(text);
const hideKey = (text) => text.replace(new RegExp(KEY, 'g'), 'janob_…');

// Чем кончился последний вопрос: ok, schoolKey — ключ не подошёл, schoolDown — школа не ответила. Это видно в /api/health
let outcome = null;
const getOutcome = () => outcome;
const refusal = (key, status) => {
  outcome = key;
  return new InputError(key, status);
};

// Сколько он заработал в школе за всё время (profit) и сколько из этого забрал (withdrawn). Бывает и меньше, чем было: отменили оплату, пересчитали бонус
async function ask(key) {
  const response = await fetch(`${config.schoolUrl}/profit`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (response?.status === 401) throw refusal('schoolKey');
  const { owner, currency, at, net_profit: profit, withdrawn } = (response?.ok && await response.json().catch(() => null)) || {};
  if (!owner || currency !== CURRENCY || ![profit, withdrawn, Date.parse(at)].every(Number.isFinite)) throw refusal('schoolDown', 502);
  outcome = 'ok';
  return { owner: String(owner), at: new Date(at), profit, withdrawn };
}

// Ключ на сервере один, поэтому и школа одна
const find = () => prisma.school.findFirst({ include: { user: true } });

// Подключить школу или дать ей новый ключ вместо удалённого: тогда всё продолжится с того же места. Возвращает её счёт
async function connect(user, text) {
  const [key] = KEY.exec(text) || [];
  if (!key) throw new InputError('schoolKey');
  const now = await ask(key);
  await prisma.$transaction(async (db) => {
    // двое сразу её не подключат: второй подождёт и увидит, что школа уже есть
    await db.$executeRaw`LOCK TABLE "School" IN SHARE ROW EXCLUSIVE MODE`;
    const known = await db.school.findFirst();
    // у другой школы и прибыль другая: разница стала бы доходом
    if (known && (known.userId !== user.id || known.owner !== now.owner)) throw new InputError('schoolOther', 409);
    if (!known) await open(db, user, now);
    fs.writeFileSync(config.schoolKeyFile, key, { mode: 0o600 });
  });
  config.schoolKey = key;
  await tell(user, await settle(user, now));
  return (await accountsOf(user)).find(({ kind }) => kind === Account.SCHOOL);
}

// Заработанное раньше доходом не записываем: оно уже потрачено или лежит на счетах
async function open(db, user, { owner, at, profit, withdrawn }) {
  const { id: accountId } = await createAccount(user, { title: textsFor(user.language).school.title, currency: CURRENCY, balance: profit - withdrawn }, { db });
  await db.account.update({ where: { id: accountId }, data: { kind: Account.SCHOOL, isMain: false } });
  await db.school.create({ data: { userId: user.id, accountId, owner, at, profitFrom: profit } });
}

// Всё записанное остаётся: дальше это обычный закрытый счёт
async function disconnect(user) {
  const school = await find();
  if (school?.userId !== user.id) return;
  fs.rmSync(config.schoolKeyFile, { force: true });
  config.schoolKey = '';
  await prisma.$transaction(async (db) => {
    await db.school.delete({ where: { userId: user.id } });
    await db.account.update({ where: { id: school.accountId }, data: { kind: 'card' } });
    await closeAccount(user, school.accountId, { db });
  });
}

// ok, silent — школа давно не отвечает, refused — ключ больше не подходит, null — не подключена
async function statusOf(user) {
  const school = await find();
  if (school?.userId !== user.id) return null;
  if (school.refused || !config.schoolKey) return 'refused';
  return Date.now() - school.at > SILENT_MS ? 'silent' : 'ok';
}

// ── Доход и забранное ──────────────────────────────────────────
// Сделать здесь всё таким же, как в школе: сохранится либо всё сразу, либо ничего, и тогда повторится в следующий раз.
// Возвращает, что стало с деньгами, которые он забрал или вернул, см. move
function settle(user, { at, profit, withdrawn }) {
  return prisma.$transaction(async (db) => {
    // спросить школу могли сразу двое: расписание и приложение. Применяем по очереди, и старый ответ после нового ничего не портит
    const [school] = await db.$queryRaw`SELECT * FROM "School" WHERE "userId" = ${user.id} FOR UPDATE`;
    if (!school || at < school.at) return null;
    await db.school.update({ where: { userId: user.id }, data: { at, refused: false } });

    const account = await db.account.findUnique({ where: { id: school.accountId } });
    // пояс мог смениться, а записанное раньше дня подключения остаток не меняет
    const date = [h.todayStr(user.timezone), account.balanceDay].sort().at(-1);
    await setIncome(db, user, account, { date, total: profit - school.profitFrom });
    const { balance } = (await accountsOf(user, db)).find(({ id }) => id === account.id);
    const gone = roundTo(balance - (profit - withdrawn), CURRENCY);
    return gone ? move(db, user, account, { date, gone }) : null;
  });
}

// За день это одна запись: сколько прибавилось с тех пор, как школу подключили, кроме записанного в прошлые дни.
// Прибыль там пересчитали вниз — запись станет меньше, а то и ниже нуля
async function setIncome(db, user, { id: accountId, title }, { date, total }) {
  const records = await db.transaction.findMany({ where: { accountId }, orderBy: { id: 'asc' } });
  const now = records.find((tx) => tx.date === date);
  const before = records.filter((tx) => tx !== now).reduce((sum, { value }) => sum + value, 0);
  const value = roundTo(total - before, CURRENCY);
  if (value === (now?.value ?? 0)) return;
  if (!value) {
    await db.transaction.delete({ where: { id: now.id } });
    await ledger.dropUnused(db, { id: now.categoryId, userId: user.id });
    return;
  }
  const money = { value, amount: roundTo(value * (await ratesOf(db))[CURRENCY], BASE) };
  if (now) {
    await db.transaction.update({ where: { id: now.id }, data: money });
    return;
  }
  // карту или язык могли поменять, а доход остаётся под тем же названием
  const categoryId = records.at(-1)?.categoryId ?? (await ledger.findOrCreateCategory(db, user, 'income', title)).id;
  await db.transaction.create({ data: { userId: user.id, type: 'INCOME', kind: 'income', categoryId, accountId, currency: CURRENCY, ...money, date, source: SOURCE } });
}

// gone — сколько ушло из школы на его счета, меньше нуля — сколько вернулось. Из пришедшего часть сразу откладываем на цель, как с любого дохода.
// Об этом он узнаёт и в чате приложения: там видно, что записано. Возвращает то же для бота: [что появилось, { changed, removed }], см. savedMessage
async function move(db, user, school, { date, gone }) {
  const own = await ownOf(db, user, school);
  if (!own) { // других счетов у него здесь нет, и показать перевод негде
    await db.account.update({ where: { id: school.id }, data: { balance: { decrement: gone } } });
    return null;
  }
  const { changed, removed, left } = gone < 0 ? await takeBack(db, school, { date, sum: -gone }) : { changed: [], removed: [], left: gone };
  const t = textsFor(user.language);
  const text = (left && (gone > 0 ? t.school.taken : t.school.returned)) || t.school.corrected;
  const { id } = await db.message.create({ data: { userId: user.id, role: 'assistant', text } });
  const batch = -id; // под этим номером и перевод, и отложенное из него
  if (left) {
    const there = { account: school, sum: left };
    const here = { account: own, sum: convert(left, CURRENCY, own.currency, await ratesOf(db)) };
    const [from, to] = gone > 0 ? [there, here] : [here, there];
    await db.transfer.create({ data: { userId: user.id, fromId: from.account.id, toId: to.account.id, sent: from.sum, received: to.sum, date, batch } });
    if (gone > 0) await freezeIncome(user, [{ accountId: to.account.id, value: to.sum }], { source: SOURCE, batch, db });
  }
  const made = await listBatch(user, batch, db);
  await db.message.update({ where: { id }, data: { receipt: receiptOf(await contextOf({ user, t }, db), made, { changed, removed }) } });
  return [made, { changed, removed }];
}

// Деньги приходят туда же, куда в прошлый раз, а в первый раз — на основной счёт
async function ownOf(db, user, { id }) {
  const last = await db.transfer.findFirst({ where: { fromId: id, to: { isActive: true } }, orderBy: { id: 'desc' }, include: { to: true } });
  return last?.to || Account.findMain(user.id, db);
}

// В тот же день это поправка: записали в школе не столько или не то. Поэтому убираем лишнее из сегодняшних переводов, начиная с последнего,
// вместе с тем, что из этих денег отложено на цель. left — чего в них не нашлось: эти деньги он вернул
async function takeBack(db, { id: fromId }, { date, sum }) {
  const changed = [];
  const removed = [];
  let left = sum;
  // пока меняем мы, ждёт он: в ту же секунду он мог выбрать другой счёт
  await db.$queryRaw`SELECT "id" FROM "Transfer" WHERE "fromId" = ${fromId} AND "date" = ${date} FOR UPDATE`;
  for (const old of await db.transfer.findMany({ where: { fromId, date }, orderBy: { id: 'desc' }, ...TRANSFER })) {
    const sent = roundTo(Math.max(0, old.sent - left), CURRENCY);
    left = roundTo(left - (old.sent - sent), CURRENCY);
    const share = sent / old.sent;
    const frozen = await db.transaction.findMany({ where: { userId: old.userId, batch: old.batch, goal: { doneAt: null } } });
    for (const { id, value, amount, currency } of frozen) {
      if (share) await db.transaction.update({ where: { id }, data: { value: roundTo(value * share, currency), amount: roundTo(amount * share, BASE) } });
      else await db.transaction.delete({ where: { id } });
    }
    if (share) changed.push(['transfer', await db.transfer.update({ where: { id: old.id }, data: { sent, received: roundTo(old.received * share, old.to.currency) }, ...TRANSFER }), old]);
    else removed.push(['transfer', await db.transfer.delete({ where: { id: old.id }, ...TRANSFER })]);
    if (!left) break;
  }
  return { changed, removed, left };
}

// ── Сказать об этом ────────────────────────────────────────────
async function tell(user, news) {
  if (news) await send(user, ...(await savedMessage({ user, t: textsFor(user.language) }, ...news)));
}

// Без звука: он сам только что взял эти деньги
async function send(user, text, extra) {
  if (!config.botToken) return;
  await bot.api.sendMessage(Number(user.telegramId), text, { ...HTML, ...extra, disable_notification: true }).catch((error) => console.error('⚠️  Сообщение о школе не отправлено:', error.message));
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
  try {
    await tell(school.user, await settle(school.user, await ask(key)));
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    // пока спрашивали, мог появиться новый ключ
    if (error.message === 'schoolKey' && key === config.schoolKey) await refuse(school);
  }
}

let asking = null; // тот, кто спросил вторым, ждёт того же ответа
let askedAt = 0;

// Узнать, что нового. Расписание делает это само, а ещё — когда открыли приложение или заговорили с помощником: он только что забрал деньги и уже рассказывает об этом.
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

module.exports = { hasKey, hideKey, connect, disconnect, statusOf, getOutcome, sync, refresh, startSchool };
