// Сообщения бота: из чего складывается текст и какие под ним кнопки
const Debt = require('../models/Debt');
const { accountsOf } = require('./accounts');
const { BASE, roundTo } = require('./currency');
const { SPENDING, isIncoming, kindOf, titleOf, spentOf } = require('./kinds');
const { periodOf, totalOf } = require('./overview');
const { getWebAppUrl } = require('./webapp');
const h = require('./helpers');

const e = h.escapeHtml;
const HTML = { parse_mode: 'HTML' };
const MAX_LINES = 15;
// В одно сообщение Telegram помещается 4096 знаков
const MAX_ROWS = 30;
const MAX_QUOTE = 900;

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
function examples(t) {
  return t.examples.map((text) => `<code>${text}</code>`).join('\n');
}

// today передают, когда записи могут быть за разные дни: тогда у прошлых видна дата
function when({ date }, t, today) {
  return today && date !== today ? `, ${t.day(date)}` : '';
}

function entryLine(tx, t, today) {
  const note = tx.note ? `, ${e(tx.note)}` : '';
  return `${e(titleOf(tx, t))}${note}${when(tx, t, today)}: ${isIncoming(tx) ? '+' : '−'}${t.money(tx.value ?? tx.amount, tx.currency || BASE)}`;
}

function transferLine({ from, to, sent, received, date }, t, today) {
  const got = from.currency === to.currency ? '' : ` → ${t.money(received, to.currency)}`;
  return `${e(from.title)} → ${e(to.title)}${when({ date }, t, today)}: ${t.money(sent, from.currency)}${got}`;
}

// Слова зависят от того, чей это долг
const aboutDebt = ({ lent }, t) => t.debts[lent ? 'lent' : 'mine'];

function debtLine({ title, lent, amount, left, currency, due }, today, t) {
  const part = left < amount ? ` (${t.debtWas(t.money(amount, currency))})` : '';
  const when = due && (due < today ? t.due(due, today) : aboutDebt({ lent }, t).due(t.due(due, today)));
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
  payment: ({ title, amount, currency, period, nextDue }, t, today) => t.lines.payment(e(title), t.money(amount, currency), t.periods[period], t.due(nextDue, today)),
  goal: ({ title, amount, currency, doneAt }, t) => (doneAt ? t.lines.bought(e(title)) : t.lines.goal(e(title), t.money(amount, currency))),
  debt: (debt, t, today) => {
    const words = aboutDebt(debt, t);
    return debt.closedAt ? words.closed(e(debt.title)) : debtLine({ ...debt, title: words.name(debt.title) }, today, t);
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

// Слова из голосового под ответом, свёрнутые: по ним видно, что расслышал бот
function quoted(text) {
  return `<blockquote expandable>${e(text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text)}</blockquote>`;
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
  return joinBlocks([[`<b>${title}</b>`], totalLines(sums, user, t), groups, leftLines(accounts, user, t)]);
}

function periodName(from, to, today, t) {
  const year = (day) => (day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`);
  if (from === to) return t.day(from) + year(from);
  const wholeMonth = from === h.monthStart(from) && (to === h.monthEnd(from) || (to === today && from === h.monthStart(today)));
  return wholeMonth ? t.month(from) + year(from) : `${t.day(from)}${year(from)} — ${t.day(to)}${year(to)}`;
}

function sumByTitle(rows, t) {
  const sums = new Map();
  for (const tx of rows) sums.set(titleOf(tx, t), (sums.get(titleOf(tx, t)) || 0) + tx.worth);
  return [...sums].sort(([, a], [, b]) => b - a);
}

// Сколько ушло и пришло за период. match оставляет только то, о чём спросили: например, бензин.
// currency — если просили посчитать в другой валюте
async function reportText(user, { from, to, match, currency: asked }, t) {
  const today = h.todayStr(user.timezone);
  const currency = asked || user.currency;
  const { rows: all } = await periodOf({ ...user, currency }, from, to);
  const rows = match ? all.filter(match) : all;
  // «за всё время» начинается с первой записи
  const first = all.at(-1)?.date;
  const title = periodName(first && from < h.monthStart(first) ? first : from, to, today, t);
  if (!rows.length) return `<b>${title}</b>\n${t.nothing}`;

  const total = (list) => t.money(roundTo(list.reduce((sum, { worth }) => sum + worth, 0), currency), currency);
  const income = rows.filter(({ type }) => type === 'INCOME');
  const spent = rows.filter((tx) => SPENDING.includes(kindOf(tx)));
  const lines = match
    ? rows.map((tx) => entryLine(tx, t, today))
    : sumByTitle(spent, t).map(([name, sum]) => `${e(name)}: ${t.money(sum, currency)}`);
  return joinBlocks([
    [`<b>${title}</b>`],
    [...(income.length || !match ? [`${t.income}: <b>${total(income)}</b>`] : []), ...(spent.length || !match ? [`${t.spent}: <b>${total(spent)}</b>`] : [])],
    [...lines.slice(0, MAX_LINES), ...(lines.length > MAX_LINES ? [t.more(lines.length - MAX_LINES)] : [])],
  ]);
}

// ── Что записано и сколько теперь на счетах ────────────────────
// Деньги пришли, но пользователь не сказал, на какой счёт
const isWaiting = (tx) => isIncoming(tx) && !tx.accountId;

// Сколько ещё осталось по долгам, которые изменила запись
function debtsLeft(debts, records, t) {
  const ids = new Set(records.map((tx) => tx.debtId).filter(Boolean));
  return debts.filter(({ id }) => ids.has(id)).map((debt) => {
    const words = aboutDebt(debt, t);
    return debt.left ? words.left(e(debt.title), t.money(debt.left, debt.currency)) : words.closed(e(debt.title));
  });
}

// made — всё, что появилось из одного сообщения, по видам, как в batch.js.
// changed и removed — исправленное и удалённое: [['record', запись], …]
async function savedMessage({ user, t }, made, { changed = [], removed = [] } = {}) {
  const today = h.todayStr(user.timezone);
  const [accounts, debts] = await Promise.all([accountsOf(user), Debt.listByUser(user.id)]);
  const fresh = { account: accounts, debt: debts };
  const line = ([name, row]) => LINES[name](fresh[name]?.find(({ id }) => id === row.id) || row, t, today);
  const more = (rows) => (rows.length > MAX_ROWS ? [t.more(rows.length - MAX_ROWS)] : []);
  const block = (title, rows) => (rows.length ? [`<b>${title}</b>`, ...rows.slice(0, MAX_ROWS).map(line), ...more(rows)] : []);

  const added = Object.keys(LINES).flatMap((name) => (made[name] || []).map((row) => [name, row]));
  const all = [...added, ...changed, ...removed];
  const recordsOf = (rows) => rows.filter(([name]) => name === 'record').map(([, tx]) => tx);
  const records = recordsOf(all);
  const isTouched = ({ id }) => all.some(([name, row]) => (name === 'account' ? row.id === id : [row.accountId, row.fromId, row.toId].includes(id)));
  const touched = accounts.filter(isTouched);

  const paid = (made.record || []).filter((tx) => tx.payment).map(({ payment, paymentDue }) => t.next(e(payment.title), h.nextDue(paymentDue, payment.period, payment.dueDay)));
  const owed = debtsLeft(debts.filter(({ id }) => !(made.debt || []).some((debt) => debt.id === id)), records, t);
  const only = accounts.length === 1 && records.length && accounts[0];
  const left = only ? [`${t.left}: <b>${t.money(only.balance, only.currency)}</b>`] : touched.map((account) => accountLine(account, t));
  const waiting = accounts.length > 0 && recordsOf([...added, ...changed]).find(isWaiting);
  const question = waiting ? [`<b>${records.length > 1 ? `${e(titleOf(waiting, t))}. ` : ''}${t.whereTo}</b>`] : [];
  const text = joinBlocks([
    block(t.saved, added), block(t.changed, changed), block(t.removed, removed),
    [...paid, ...owed], left, question,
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
  e, HTML, keyboard, pairs, appButton, accountButtons, examples, entryLine, aboutDebt, debtLine, accountLine, totalText,
  quoted, dayText, periodText, reportText, isWaiting, savedMessage, cancelledText,
};
