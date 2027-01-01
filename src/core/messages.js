// Сообщения бота: из чего складывается текст и какие под ним кнопки
const Debt = require('../models/Debt');
const { accountsOf } = require('./accounts');
const { BASE, roundTo } = require('./currency');
const { SPENDING, isFrozen, isIncoming, aboutOf, groupOf, signed, titleOf, spentOf } = require('./kinds');
const { periodOf, totalOf } = require('./overview');
const { getWebAppUrl } = require('./webapp');
const h = require('./helpers');

const e = h.escapeHtml;
const HTML = { parse_mode: 'HTML' };
const MAX_LINES = 15;
// В одно сообщение Telegram помещается 4096 знаков
const MAX_ROWS = 30;

// ── Кнопки ─────────────────────────────────────────────────────
function keyboard(...rows) {
  return { reply_markup: { inline_keyboard: rows.filter((row) => row?.length) } };
}

// Кнопки по две в ряд
function pairs(buttons) {
  return buttons.flatMap((button, i) => (i % 2 ? [] : [buttons.slice(i, i + 2)]));
}

function appButton(text, path = '') {
  const url = getWebAppUrl();
  return url ? [{ text, web_app: { url: url + path } }] : null;
}

// Счета, где уже лежат деньги в этой валюте, идут первыми
function accountButtons(accounts, action, currency) {
  const other = (account) => Number(account.currency !== currency);
  return pairs([...accounts].sort((a, b) => other(a) - other(b)).map((account) => ({ text: accountName(account), callback_data: `${action}:${account.id}` })));
}

// ── Строки ─────────────────────────────────────────────────────
// То же без разметки: для приложения и для того, что прозвучит вслух
function plain(html) {
  return html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function examples(t) {
  return t.examples.map((text) => `<code>${text}</code>`).join('\n');
}

// today передают, когда записи могут быть за разные дни: тогда у прошлых видна дата
function when({ date }, t, today) {
  return today && date !== today ? `, ${t.day(date)}` : '';
}

// old — как было до правки: что изменилось, видно вместе с прежним
function wasLine(now, old, t, parts) {
  const before = old ? parts.filter((part) => part(old) !== part(now)).map((part) => part(old)).filter(Boolean) : [];
  return before.length ? ` (${t.was(before.join(', '))})` : '';
}

// О чём запись: «Продукты, супермаркет, 30 декабря»
function aboutLine(tx, t, today) {
  return `${e(titleOf(tx, t))}${tx.note ? `, ${e(tx.note)}` : ''}${when(tx, t, today)}`;
}

function entryLine(tx, t, today, old) {
  const title = (row) => e(titleOf(row, t));
  const day = ({ date }) => t.day(date, today);
  const sum = (row) => t.money(Math.abs(row.value ?? row.amount), row.currency || BASE);
  // доход от школы за день бывает и меньше нуля: прибыль там пересчитали
  const isMore = isIncoming(tx) === tx.amount >= 0;
  return `${aboutLine(tx, t, today)}: ${isMore ? '+' : '−'}${sum(tx)}${wasLine(tx, old, t, [title, day, sum])}`;
}

function transferLine({ from, to, sent, received, date }, t, today) {
  const got = from.currency === to.currency ? '' : ` → ${t.money(received, to.currency)}`;
  return `${e(from.title)} → ${e(to.title)}${when({ date }, t, today)}: ${t.money(sent, from.currency)}${got}`;
}

// Слова зависят от того, чей это долг и за что он: за работу платят, а не возвращают
const aboutDebt = ({ lent, earned }, t) => (lent ? { ...t.debts.lent, ...(earned && t.debts.earned) } : t.debts.mine);

function debtLine({ title, lent, earned, amount, left, currency, due }, today, t) {
  const part = left < amount ? ` (${t.debtWas(t.money(amount, currency))})` : '';
  const when = due && (due < today ? t.due(due, today) : aboutDebt({ lent, earned }, t).due(t.due(due, today)));
  return `${e(title)}: <b>${t.money(left, currency)}</b>${part}${when ? `, ${when}` : ''}`;
}

function accountName({ title, digits }) {
  return digits ? `${title} •• ${digits}` : title;
}

function accountLine(account, t) {
  return `${e(accountName(account))}: <b>${t.money(account.balance, account.currency)}</b>`;
}

// Строка о том, что завели или исправили. Остаток счёта в сообщении есть и так
const LINES = {
  account: (account, t) => t.lines.account(e(accountName(account))),
  payment: (payment, t, today, old) => {
    const sum = ({ amount, currency }) => t.money(amount, currency);
    const due = ({ nextDue }) => t.due(nextDue, today);
    const times = h.timesLeft(payment);
    const period = [t.periods[payment.period], times && t.times(times)].filter(Boolean).join(', ');
    return t.lines.payment(e(payment.title), sum(payment), period, due(payment)) + wasLine(payment, old, t, [sum, due]);
  },
  goal: (goal, t, today, old) => {
    const sum = ({ amount, currency }) => t.money(amount, currency);
    return goal.doneAt ? t.lines.bought(e(goal.title)) : t.lines.goal(e(goal.title), sum(goal)) + wasLine(goal, old, t, [sum]);
  },
  debt: (debt, t, today, old) => {
    const words = aboutDebt(debt, t);
    const due = ({ due: day }) => day && t.due(day, today);
    return debt.closedAt ? words.closed(e(debt.title)) : debtLine({ ...debt, title: words.name(debt.title) }, today, t) + wasLine(debt, old, t, [due]);
  },
  record: entryLine,
  transfer: transferLine,
};

// Общие суммы — в той валюте, которую выбрал пользователь
function totalLines(sums, { currency }, t) {
  return [`${t.income}: <b>${t.money(sums.income, currency)}</b>`, `${t.spent}: <b>${t.money(spentOf(sums), currency)}</b>`];
}

// Общий остаток складывается по курсу, поэтому с другими валютами он приблизительный
function totalText(accounts, user, t) {
  const foreign = accounts.some(({ currency, balance }) => currency !== user.currency && balance);
  return `<b>${foreign ? '≈ ' : ''}${t.money(totalOf(accounts), user.currency)}</b>`;
}

// Пока счетов нет, остаток ничего не значит
function leftLines(accounts, user, t) {
  return accounts.length ? [`${t.left}: ${totalText(accounts, user, t)}`] : [];
}

const joinBlocks = (blocks) => blocks.filter((lines) => lines.length).map((lines) => lines.join('\n')).join('\n\n');

// ── День, период, ответ на вопрос «сколько» ────────────────────
async function dayText(user, day, title, t) {
  const [{ sums, rows }, accounts] = await Promise.all([periodOf(user, day, day), accountsOf(user)]);
  const lines = rows.slice(0, MAX_LINES).map((tx) => entryLine(tx, t));
  if (rows.length > MAX_LINES) lines.push(t.more(rows.length - MAX_LINES));
  return joinBlocks([[`<b>${title}</b>`], lines.length ? lines : [t.nothing], [...totalLines(sums, user, t), ...leftLines(accounts, user, t)]]);
}

async function periodText(user, from, to, title, t) {
  const [{ sums, rows }, accounts] = await Promise.all([periodOf(user, from, to), accountsOf(user)]);
  if (!rows.length) return null;
  const spent = spentOf(sums);
  const groups = SPENDING.filter((kind) => sums[kind] > 0)
    .map((kind) => `${t.kinds[kind]}: ${t.money(sums[kind], user.currency)}, ${Math.round((sums[kind] / spent) * 100)}%`);
  if (sums.frozen) groups.push(`${t.frozen}: ${t.money(sums.frozen, user.currency)}`);
  return joinBlocks([[`<b>${title}</b>`], totalLines(sums, user, t), groups, leftLines(accounts, user, t)]);
}

function periodName(from, to, today, t) {
  const year = (day) => (day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`);
  if (from === to) return t.day(from) + year(from);
  const wholeMonth = from === h.monthStart(from) && (to === h.monthEnd(from) || (to === today && from === h.monthStart(today)));
  return wholeMonth ? t.month(from) + year(from) : `${t.day(from)}${year(from)} — ${t.day(to)}${year(to)}`;
}

function sumByTitle(rows, t, currency) {
  const sums = new Map();
  for (const tx of rows) {
    const title = (!tx.debt && aboutOf(tx, t)) || titleOf(tx, t);
    sums.set(title, (sums.get(title) || 0) + signed(tx));
  }
  return [...sums].map(([title, sum]) => ({ title, sum: roundTo(sum, currency) })).sort((a, b) => b.sum - a.sum);
}

// Сколько ушло и пришло за период. match оставляет только то, о чём спросили: например, бензин.
// currency — если просили посчитать в другой валюте
async function reportOf(user, { from, to, kind, match, currency: asked }, t) {
  const currency = asked || user.currency;
  const { rows: all } = await periodOf({ ...user, currency }, from, to);
  const rows = match ? all.filter(match) : all;
  const total = (list) => roundTo(list.reduce((sum, tx) => sum + signed(tx), 0), currency);
  const spent = rows.filter((tx) => SPENDING.includes(groupOf(tx)) && !isFrozen(tx));
  const income = rows.filter(({ type }) => type === 'INCOME');
  // «за всё время» начинается с первой записи
  const first = all.at(-1)?.date;
  return {
    from: first && from < h.monthStart(first) ? first : from, to, kind, currency, rows, part: Boolean(match),
    income: income.length || !match ? total(income) : null, spent: spent.length || !match ? total(spent) : null,
    frozen: total(rows.filter(isFrozen)), titles: sumByTitle(spent, t, currency), sources: sumByTitle(income, t, currency),
  };
}

// То же для помощника: отвечает он по этим числам, а не складывает сам
function reportData({ kind, rows, part, titles, sources, ...report }) {
  return { ...report, came_from: sources.slice(0, 5), spent_on: titles.slice(0, 10), ...(part && { times: rows.length }) };
}

function reportText({ from, to, currency, rows, part, income, spent, titles }, user, t) {
  const today = h.todayStr(user.timezone);
  const title = `<b>${periodName(from, to, today, t)}</b>`;
  if (!rows.length) return `${title}\n${t.nothing}`;
  const lines = part ? rows.map((tx) => entryLine(tx, t, today)) : titles.map(({ title: name, sum }) => `${e(name)}: ${t.money(sum, currency)}`);
  return joinBlocks([
    [title],
    [...(income === null ? [] : [`${t.income}: <b>${t.money(income, currency)}</b>`]), ...(spent === null ? [] : [`${t.spent}: <b>${t.money(spent, currency)}</b>`])],
    [...lines.slice(0, MAX_LINES), ...(lines.length > MAX_LINES ? [t.more(lines.length - MAX_LINES)] : [])],
  ]);
}

// ── Что записано и сколько теперь на счетах ────────────────────
// Деньги пришли, но пользователь не сказал, на какой счёт
const isWaiting = (tx) => isIncoming(tx) && !tx.accountId && !tx.outside;

// О какой из записей вопрос, видно по названию, а если таких несколько — ещё и по сумме
function whereLine(waiting, records, t) {
  const title = titleOf(waiting, t);
  const isOne = records.filter((tx) => titleOf(tx, t) === title).length === 1;
  const about = [e(title), !isOne && t.money(waiting.value, waiting.currency || BASE)].filter(Boolean).join(', ');
  return `<b>${records.length > 1 ? `${about}. ` : ''}${t.whereTo}</b>`;
}

// Когда теперь платить, если заплатили за этот срок. Срок был последний — null
function nextLine({ payment, paymentDue }, t) {
  const next = paymentDue ? h.nextDue(paymentDue, payment) : payment.nextDue;
  return next ? t.next(e(payment.title), next) : null;
}

// Сколько ещё осталось по долгам, которые изменила запись
function debtsLeft(debts, records, t) {
  const ids = new Set(records.map((tx) => tx.debtId).filter(Boolean));
  return debts.filter(({ id }) => ids.has(id)).map((debt) => {
    const words = aboutDebt(debt, t);
    return debt.left ? words.left(e(debt.title), t.money(debt.left, debt.currency)) : words.closed(e(debt.title));
  });
}

// Строка о том, что завели, исправили или удалили: [что, как теперь, как было]. fresh — счета и долги с остатками на сейчас
const lineOf = ([name, row, old], { fresh, t, today }) => LINES[name](fresh[name]?.find(({ id }) => id === row.id) || row, t, today, old);
const addedOf = (made) => Object.keys(LINES).flatMap((name) => (made[name] || []).map((row) => [name, row]));

// Всё, что нужно строкам: счета и долги с остатками на сейчас, тексты и сегодняшний день
async function contextOf({ user, t }, db) {
  const [account, debt] = await Promise.all([accountsOf(user, db), Debt.listByUser(user.id, db)]);
  return { fresh: { account, debt }, t, today: h.todayStr(user.timezone) };
}

// То же для чата в приложении: [{ what: saved, lines: ['Кола: −12 000 сум, Visa'] }, …]
function receiptOf(context, made, { changed = [], removed = [] } = {}) {
  const { account: accounts } = context.fresh;
  const from = ([name, row]) => (name === 'record' && accounts.length > 1 && accounts.find(({ id }) => id === row.accountId)?.title) || '';
  const line = (item) => [plain(lineOf(item, context)), from(item)].filter(Boolean).join(', ');
  return Object.entries({ saved: addedOf(made), changed, removed }).filter(([, rows]) => rows.length).map(([what, rows]) => ({ what, lines: rows.slice(0, MAX_ROWS).map(line) }));
}

// made — всё, что появилось из одного сообщения, по видам, как в batch.js.
// changed и removed — исправленное и удалённое: [['record', запись], …].
// told — помощник уже сказал об этом сам и сам спросил, куда пришли деньги: остаются строки и кнопки.
// title — что написать сверху, hint — что добавить, когда записано это не по его словам
async function savedMessage({ user, t }, made, { changed = [], removed = [], told = false, title = t.saved, hint } = {}) {
  const context = await contextOf({ user, t });
  const { account: accounts, debt: debts } = context.fresh;
  const line = (item) => lineOf(item, context);
  const added = addedOf(made);
  const plainly = told && [added, changed, removed].filter((rows) => rows.length).length === 1;
  const more = (rows) => (rows.length > MAX_ROWS ? [t.more(rows.length - MAX_ROWS)] : []);
  const block = (title, rows) => (rows.length ? [...(plainly ? [] : [`<b>${title}</b>`]), ...rows.slice(0, MAX_ROWS).map(line), ...more(rows)] : []);

  const all = [...added, ...changed, ...removed];
  const recordsOf = (rows) => rows.filter(([name]) => name === 'record').map(([, tx]) => tx);
  const records = recordsOf(all);
  const isTouched = ({ id }) => all.some(([name, row]) => (name === 'account' ? row.id === id : [row.accountId, row.fromId, row.toId].includes(id)));
  const touched = accounts.filter(isTouched);

  const paid = (made.record || []).filter((tx) => tx.payment).map((tx) => nextLine(tx, t)).filter(Boolean);
  const owed = debtsLeft(debts.filter(({ id }) => !(made.debt || []).some((debt) => debt.id === id)), records, t);
  const only = accounts.length === 1 && records.length && accounts[0];
  const left = only ? [`${t.left}: <b>${t.money(only.balance, only.currency)}</b>`] : touched.map((account) => accountLine(account, t));
  const waiting = accounts.length > 0 && recordsOf([...added, ...changed]).find(isWaiting);
  const question = waiting && !told ? [whereLine(waiting, records, t)] : [];
  const text = joinBlocks([
    block(title, added), block(t.changed, changed), block(t.removed, removed),
    [...paid, ...owed], left, hint ? [hint] : [], question,
  ]);

  const batch = added.find(([, row]) => row.batch)?.[1].batch;
  const buttons = batch ? [{ text: t.buttons.undo, callback_data: `undo:${batch}` }] : [];
  // перенести на другой счёт можно, если все записи с одного
  const same = (made.record || []).length > 0 && !changed.length && added.every(([name]) => name === 'record') && touched.length === 1;
  if (batch && !waiting && accounts.length > 1 && same) buttons.push({ text: t.buttons.account, callback_data: `mv:${batch}` });
  const rows = [...(waiting ? accountButtons(accounts, `to:${waiting.id}`, waiting.currency) : []), buttons];
  return [text, { ...HTML, ...keyboard(...rows) }];
}

async function cancelledText({ user, t }, removed) {
  const today = h.todayStr(user.timezone);
  // взятое или данное в долг через это сообщение видно по самой записи
  const debt = removed.debt.filter(({ amount }) => amount).map((row) => ({ ...row, left: row.amount }));
  const lines = Object.entries(LINES).flatMap(([name, line]) => ({ ...removed, debt })[name].map((row) => line(row, t, today)));
  return lines.length ? [`<b>${t.cancelled}</b>`, ...lines].join('\n') : t.gone;
}

module.exports = {
  e, HTML, plain, keyboard, pairs, appButton, accountButtons, examples, aboutLine, entryLine, aboutDebt, debtLine, accountName, accountLine, totalText,
  dayText, periodText, periodName, reportOf, reportData, reportText, isWaiting, whereLine, nextLine, debtsLeft, contextOf, lineOf, receiptOf, savedMessage, cancelledText,
};
