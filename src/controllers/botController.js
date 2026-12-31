const { GrammyError, HttpError } = require('grammy');
const bot = require('../core/bot');
const User = require('../models/User');
const Account = require('../models/Account');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const Transaction = require('../models/Transaction');
const ledger = require('../core/ledger');
const { accountsOf } = require('../core/accounts');
const { classifyAll, pickAccount, isBorrowing } = require('../core/classify');
const { BASE, convert } = require('../core/currency');
const { ratesOf } = require('../core/rates');
const { periodOf, totalOf } = require('../core/overview');
const { SPENDING, isIncoming, titleOf, spentOf } = require('../core/kinds');
const { InputError } = require('../core/input');
const { getWebAppUrl, applyLanguage } = require('../core/webapp');
const { LANGUAGES, textsFor } = require('../i18n');
const h = require('../core/helpers');

const e = h.escapeHtml;
const HTML = { parse_mode: 'HTML' };
const SKIP_WORDS = ['0', 'нет', 'ноль', 'ничего', 'не было', 'пропустить', "yo'q", 'yoq', 'nol', 'hech narsa', "bo'lmadi"];
const MAX_LINES = 15;

// ── Тексты ─────────────────────────────────────────────────────
function examples(t) {
  return t.examples.map((text) => `<code>${text}</code>`).join('\n');
}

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

function entryLine(tx, t) {
  const note = tx.note ? `, ${e(tx.note)}` : '';
  return `${e(titleOf(tx, t))}${note}: ${isIncoming(tx) ? '+' : '−'}${t.money(tx.value ?? tx.amount, tx.currency || BASE)}`;
}

function transferLine({ from, to, sent, received }, t) {
  const got = from.currency === to.currency ? '' : ` → ${t.money(received, to.currency)}`;
  return `${e(from.title)} → ${e(to.title)}: ${t.money(sent, from.currency)}${got}`;
}

function debtLine({ title, amount, left, currency, due }, today, t) {
  const part = left < amount ? ` (${t.debtWas(t.money(amount, currency))})` : '';
  return `${e(title)}: <b>${t.money(left, currency)}</b>${part}${due ? `, ${t.payBack(due, today)}` : ''}`;
}

function accountName({ title, digits }) {
  return digits ? `${title} •• ${digits}` : title;
}

function accountLine(account, t) {
  return `${e(accountName(account))}: <b>${t.money(account.balance, account.currency)}</b>`;
}

function totalLines(sums, t) {
  return [`${t.income}: <b>${t.money(sums.income)}</b>`, `${t.spent}: <b>${t.money(spentOf(sums))}</b>`];
}

// Общий остаток складывается по курсу, поэтому с другими валютами он приблизительный
function totalText(accounts, t) {
  const foreign = accounts.some(({ currency, balance }) => currency !== BASE && balance);
  return `<b>${foreign ? '≈ ' : ''}${t.money(totalOf(accounts))}</b>`;
}

// Пока счетов нет, остаток ничего не значит
function leftLines(accounts, t) {
  return accounts.length ? [`${t.left}: ${totalText(accounts, t)}`] : [];
}

async function dayText(user, day, title, t) {
  const [{ sums, rows }, accounts] = await Promise.all([periodOf(user, day, day), accountsOf(user)]);
  const lines = rows.slice(0, MAX_LINES).map((tx) => entryLine(tx, t));
  if (rows.length > MAX_LINES) lines.push(t.more(rows.length - MAX_LINES));
  return [`<b>${title}</b>`, '', ...(lines.length ? lines : [t.nothingToday]), '', ...totalLines(sums, t), ...leftLines(accounts, t)].join('\n');
}

async function periodText(user, from, to, title, t) {
  const [{ sums, rows }, accounts] = await Promise.all([periodOf(user, from, to), accountsOf(user)]);
  if (!rows.length) return null;
  const spent = spentOf(sums);
  const groups = SPENDING.filter((kind) => sums[kind] > 0)
    .map((kind) => `${t.kinds[kind]}: ${h.formatNumber(sums[kind])}, ${Math.round((sums[kind] / spent) * 100)}%`);
  return [`<b>${title}</b>`, '', ...totalLines(sums, t), ...(groups.length ? ['', ...groups] : []), '', ...leftLines(accounts, t)].join('\n').trim();
}

// ── Команды ────────────────────────────────────────────────────
async function clearState(ctx) {
  if (ctx.user.botState) await User.update(ctx.user.id, { botState: null });
}

// Кнопки первой версии остались у человека под полем ввода, убираем их
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } };

function languageButtons() {
  return Object.entries(LANGUAGES).map(([code, { language }]) => ({ text: language, callback_data: `lang:${code}` }));
}

async function start(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  await applyLanguage(user);
  const text = [
    t.hello(e(ctx.from.first_name)),
    '',
    `${user.remindersOn ? t.everyEvening(user.reminderTime) : t.eveningOff} ${t.aboutPayments}`,
    '',
    t.writeHere,
    examples(t),
  ].join('\n');
  await ctx.reply(text, { ...HTML, ...NO_KEYBOARD });
  await ctx.reply(t.inApp, keyboard(appButton(t.buttons.open), languageButtons()));
}

async function chooseLanguage(ctx) {
  await ctx.reply(ctx.t.commands.language, keyboard(languageButtons()));
}

async function setLanguage(ctx, language) {
  if (!Object.hasOwn(LANGUAGES, language)) return;
  const t = textsFor(language);
  await applyLanguage(await User.update(ctx.user.id, { language }));
  await ctx.reply([t.languageSet, '', t.writeHere, examples(t)].join('\n'), { ...HTML, ...keyboard(appButton(t.buttons.open)) });
}

async function help(ctx) {
  const { t } = ctx;
  await clearState(ctx);
  const text = [
    t.help.write,
    examples(t),
    '',
    t.help.currency,
    `<code>${t.help.currencyExample}</code>`,
    '',
    t.help.payment,
    `<code>${t.help.paymentExample}</code>`,
    '',
    ...Object.entries(t.commands).filter(([name]) => name !== 'help').map(([name, text]) => `/${name} — ${text}`),
    '',
    t.help.app,
  ].join('\n');
  await ctx.reply(text, HTML);
}

async function showAccounts(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  const accounts = await accountsOf(user);
  if (!accounts.length) return ctx.reply(t.noAccounts, keyboard(appButton(t.buttons.open)));
  const total = accounts.length > 1 ? ['', `${t.total}: ${totalText(accounts, t)}`] : [];
  return ctx.reply([`<b>${t.accounts}</b>`, '', ...accounts.map((account) => accountLine(account, t)), ...total].join('\n'), HTML);
}

async function showDebts(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  const [debts, rates] = await Promise.all([Debt.listOpen(user.id), ratesOf()]);
  const inApp = keyboard(appButton(t.buttons.open, '/?tab=payments'));
  if (!debts.length) return ctx.reply(t.noDebts, inApp);
  const day = h.todayStr(user.timezone);
  const foreign = debts.some(({ currency }) => currency !== BASE);
  const sum = debts.reduce((all, { left, currency }) => all + convert(left, currency, BASE, rates), 0);
  const total = debts.length > 1 ? ['', `${t.total}: <b>${foreign ? '≈ ' : ''}${t.money(sum)}</b>`] : [];
  return ctx.reply([`<b>${t.kinds.debt}</b>`, '', ...debts.map((debt) => debtLine(debt, day, t)), ...total].join('\n'), { ...HTML, ...inApp });
}

async function today(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  const day = h.todayStr(user.timezone);
  await ctx.reply(await dayText(user, day, t.todayTitle(day), t), HTML);
}

async function week(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  const to = h.todayStr(user.timezone);
  const from = h.addDays(to, -6);
  await ctx.reply((await periodText(user, from, to, t.last7(from, to), t)) || t.nothingLast7, HTML);
}

const OLD_MENU = { '📝 Итог дня': startCheckin, '📊 Сегодня': today, '💡 Совет': help, '📅 Неделя': week, '❓ Помощь': help };

async function onOldMenu(ctx, handler) {
  await ctx.reply(ctx.t.oldMenu, NO_KEYBOARD);
  return handler(ctx);
}

// ── Запись дня: сначала доход, потом расходы ───────────────────
// Ответа ждём 6 часов: потом сообщение с суммой — это уже новая запись, а не ответ на старый вопрос
const ANSWER_MS = 6 * 60 * 60 * 1000;

function stepOf(user) {
  const [step, day, askedAt] = (user.botState || '').split(':');
  return h.isValidDay(day) && Date.now() - Number(askedAt) < ANSWER_MS ? { step, day } : null;
}

async function ask(ctx, step, day) {
  const { user, t } = ctx;
  const { sums } = await periodOf(user, day, day);
  await User.update(user.id, { botState: `${step}:${day}:${Date.now()}` });

  const income = step === 'income';
  const when = t.when(day, h.todayStr(user.timezone));
  const done = income ? sums.income : spentOf(sums);
  const lines = [
    `<b>${income ? t.askIncome(when) : t.askSpent(when)}</b>`,
    ...(done ? [t.already(t.money(done))] : []),
    '',
    income ? t.incomeExample : t.spentExample,
  ];
  await ctx.reply(lines.join('\n'), {
    ...HTML,
    ...keyboard([{ text: done ? t.buttons.nothingMore : t.buttons.nothing, callback_data: `ci:${income ? 'spent' : 'done'}:${day}` }]),
  });
}

function startCheckin(ctx) {
  return ask(ctx, 'income', h.todayStr(ctx.user.timezone));
}

async function answer(ctx, text, { step, day }) {
  if (!SKIP_WORDS.includes(h.sameQuotes(text).toLowerCase())) {
    const created = await saveEntries(ctx, text, day, step === 'income');
    if (!created.length) return ctx.reply(ctx.t.noAmountInAnswer, HTML);
    if (created.some(isWaiting)) await replySaved(ctx, created);
  }
  return step === 'income' ? ask(ctx, 'spent', day) : finishCheckin(ctx, day);
}

async function finishCheckin(ctx, day) {
  const { user, t } = ctx;
  await User.addCheckin(user, day, { botState: null });
  await ctx.reply(await dayText(user, day, t.dayDone(day), t), { ...HTML, ...keyboard(appButton(t.buttons.fix, '/?tab=day')) });
}

// ── Запись одним сообщением ────────────────────────────────────
async function saveEntries({ user, batch }, text, day, expected) {
  const entries = h.parseEntries(text);
  if (!entries.length) return [];
  const [accounts, categories, payments, debts, goals] = await Promise.all([
    Account.listActive(user.id), Category.listFor(user.id), Payment.listActive(user.id), Debt.listOpen(user.id), Goal.listByUser(user.id),
  ]);
  const book = { accounts, categories, payments, debts, goals: goals.filter((goal) => !goal.doneAt) };
  const inputs = classifyAll(entries, book, expected).map((input) => ({ ...input, date: day }));
  return ledger.recordAll(user, inputs, { source: 'bot', batch });
}

async function quickEntry(ctx, text) {
  const { user, t } = ctx;
  const entries = h.parseEntries(text);
  if (!entries.length) {
    return (await answerAccount(ctx, text)) || ctx.reply(`${t.noAmount}\n${examples(t)}`, HTML);
  }
  const [{ amount, currency, note, sign }] = entries;
  if (entries.length === 1 && !note && !sign) return askKind(ctx, amount, currency);
  return replySaved(ctx, await saveEntries(ctx, text, h.todayStr(user.timezone)));
}

// Одно название счёта без суммы — это ответ на вопрос, куда пришли деньги
async function answerAccount(ctx, text) {
  const { user } = ctx;
  const [accounts, [waiting]] = await Promise.all([Account.listActive(user.id), Transaction.listWithoutAccount(user.id)]);
  const account = waiting && pickAccount(accounts, text);
  return account ? replySaved(ctx, await moveWaiting(user, waiting.id, account.id)) : null;
}

// ── Что записано и сколько теперь на счетах ────────────────────
// Деньги пришли, но пользователь не сказал, на какой счёт
const isWaiting = (tx) => isIncoming(tx) && !tx.accountId;

// Счета, где уже лежат деньги в этой валюте, идут первыми
function accountButtons(accounts, action, currency) {
  const other = (account) => Number(account.currency !== currency);
  return pairs([...accounts].sort((a, b) => other(a) - other(b)).map((account) => ({ text: accountName(account), callback_data: `${action}:${account.id}` })));
}

// Сколько ещё отдавать тем, чей долг изменила запись
async function debtsLeft(user, records, t) {
  const ids = new Set(records.map((tx) => tx.debtId).filter(Boolean));
  if (!ids.size) return [];
  return (await Debt.listByUser(user.id)).filter(({ id }) => ids.has(id))
    .map(({ title, left, currency }) => (left ? t.debtLeft(e(title), t.money(left, currency)) : t.debtClosed(e(title))));
}

async function savedMessage({ user, t }, records) {
  const [accounts, debts] = await Promise.all([accountsOf(user), debtsLeft(user, records, t)]);
  const [{ batch }] = records;
  const waiting = accounts.length > 0 && records.find(isWaiting);
  const touched = accounts.filter(({ id }) => records.some((tx) => tx.accountId === id));

  const next = records.filter((tx) => tx.payment).map(({ payment, paymentDue }) => t.next(e(payment.title), h.nextDue(paymentDue, payment.period, payment.dueDay)));
  const left = accounts.length > 1 ? touched.map((account) => accountLine(account, t)) : leftLines(accounts, t);
  const question = waiting ? [`<b>${records.length > 1 ? `${e(titleOf(waiting, t))}. ` : ''}${t.whereTo}</b>`] : [];
  const blocks = [[`<b>${t.saved}</b>`, ...records.map((tx) => entryLine(tx, t))], [...next, ...debts], left, question];

  const buttons = batch ? [{ text: t.buttons.undo, callback_data: `undo:${batch}` }] : [];
  // перенести на другой счёт можно, если все записи с одного
  if (batch && !waiting && accounts.length > 1 && touched.length === 1) buttons.push({ text: t.buttons.account, callback_data: `mv:${batch}` });
  const rows = [...(waiting ? accountButtons(accounts, `to:${waiting.id}`, waiting.currency) : []), buttons];
  return [blocks.filter((lines) => lines.length).map((lines) => lines.join('\n')).join('\n\n'), { ...HTML, ...keyboard(...rows) }];
}

async function replySaved(ctx, records) {
  return ctx.reply(...(await savedMessage(ctx, records)));
}

// Ответили, куда пришли деньги. Возвращает всё, что записано вместе с ним: там мог остаться ещё один такой же
async function moveWaiting(user, id, accountId) {
  const [tx] = await ledger.moveTo(user, [id], accountId);
  return tx.batch ? ledger.listBatch(user, tx.batch) : [tx];
}

async function onWhereTo(ctx, id, accountId) {
  await ctx.editMessageText(...(await savedMessage(ctx, await moveWaiting(ctx.user, id, accountId))));
}

// «Другой счёт»: сначала список счетов, потом переносим туда всё, что записано этим сообщением
async function onOtherAccount(ctx, batch, accountId) {
  const { user, t } = ctx;
  if (!accountId) return ctx.editMessageReplyMarkup(keyboard(...accountButtons(await Account.listActive(user.id), `mv:${batch}`)));
  const records = await ledger.listBatch(user, Number(batch));
  if (!records.length) return ctx.editMessageText(t.gone);
  await ledger.moveTo(user, records.filter((tx) => tx.accountId !== Number(accountId)).map((tx) => tx.id), accountId);
  return ctx.editMessageText(...(await savedMessage(ctx, await ledger.listBatch(user, Number(batch)))));
}

// ── Прислали одно число: спрашиваем, что это ───────────────────
async function askKind(ctx, amount, currency = '') {
  const { user, t } = ctx;
  const owes = (await Debt.listOpen(user.id)).length > 0;
  const kinds = ['income', ...SPENDING].filter((kind) => kind !== 'debt' || owes);
  const buttons = kinds.map((kind) => ({ text: t.kinds[kind], callback_data: `qa:${kind}:${amount}:${currency}` }));
  return ctx.reply(t.whatIsIt(currency ? t.money(amount, currency) : h.formatNumber(amount)), keyboard(...pairs(buttons)));
}

const CHOICES = {
  fixed: (user) => Payment.listActive(user.id),
  debt: (user) => Debt.listOpen(user.id),
  goal: async (user) => (await Goal.listByUser(user.id)).filter((goal) => !goal.doneAt),
};

async function onKind(ctx, kind, amount, currency, ref) {
  const { user, batch, t } = ctx;
  if (ref === undefined && CHOICES[kind]) {
    const items = await CHOICES[kind](user);
    if (items.length) {
      // отдать можно только кому-то, а платёж или накопление бывают и без названия
      const buttons = [...items, ...(kind === 'debt' ? [] : [{ id: 0, title: t.buttons.other }])].map(({ id, title }) => ({ text: title, callback_data: `qa:${kind}:${amount}:${currency}:${id}` }));
      return ctx.editMessageReplyMarkup(keyboard(...pairs(buttons)));
    }
  }
  if (!(await takeButtons(ctx))) return null;
  const input = { kind, amount, currency };
  if (Number(ref) && kind === 'fixed') {
    const payment = await Payment.findActive(user.id, Number(ref));
    Object.assign(input, { paymentId: Number(ref), due: payment?.nextDue, currency: currency || payment?.currency });
  }
  if (Number(ref) && kind === 'goal') input.goalId = Number(ref);
  if (kind === 'debt') input.debtId = Number(ref);
  return replySaved(ctx, [await ledger.record(user, input, { source: 'bot', batch })]);
}

// ── Нажатия на кнопки ──────────────────────────────────────────
// Кнопки убираем до записи. Второе нажатие подряд увидит, что их уже нет, и ничего не запишет дважды
async function takeButtons(ctx) {
  try {
    await ctx.editMessageReplyMarkup();
    return true;
  } catch (error) {
    return !/not modified/.test(error?.description);
  }
}

async function undo(ctx, batch) {
  const { user, t } = ctx;
  if (!(await takeButtons(ctx))) return;
  const { records, transfers } = await ledger.removeBatch(user, Number(batch));
  const lines = [...records.map((tx) => entryLine(tx, t)), ...transfers.map((transfer) => transferLine(transfer, t))];
  await ctx.reply(lines.length ? [`<b>${t.cancelled}</b>`, ...lines].join('\n') : t.gone, HTML);
}

// Отметили прямо в напоминании: в нём остаётся только то, что ещё не оплачено
async function fromReminder(ctx, write) {
  const { user, batch, t } = ctx;
  try {
    await replySaved(ctx, [await write({ source: 'bot', batch })]);
  } finally {
    const { text, extra } = (await dueReminder(user, t)) || { text: t.allPaid, extra: {} };
    await ctx.editMessageText(text, { ...HTML, ...extra }).catch(() => {});
  }
}

async function payFromReminder(ctx, id, due) {
  const payment = await Payment.findActive(ctx.user.id, Number(id));
  if (!payment) throw new InputError('payment');
  await fromReminder(ctx, (options) => ledger.pay(ctx.user, payment, due, options));
}

async function repayFromReminder(ctx, debtId) {
  await fromReminder(ctx, (options) => ledger.record(ctx.user, { kind: 'debt', debtId }, options));
}

async function onCallback(ctx) {
  await ctx.answerCallbackQuery().catch(() => {});
  const [action, ...args] = ctx.callbackQuery.data.split(':');

  if (action === 'ci' && h.isValidDay(args[1])) {
    if (!(await takeButtons(ctx))) return;
    const [step, day] = args;
    if (step === 'done') await finishCheckin(ctx, day);
    else await ask(ctx, step === 'spent' ? 'spent' : 'income', day);
  } else if (action === 'checkin' || action === 'ci') {
    // кнопка из сообщения первой версии
    await startCheckin(ctx);
  } else if (action === 'lang') {
    await setLanguage(ctx, args[0]);
  } else if (action === 'qa') {
    await onKind(ctx, ...args);
  } else if (action === 'to') {
    await onWhereTo(ctx, ...args);
  } else if (action === 'mv') {
    await onOtherAccount(ctx, ...args);
  } else if (action === 'undo') {
    await undo(ctx, args[0]);
  } else if (action === 'pay') {
    await payFromReminder(ctx, ...args);
  } else if (action === 'repay') {
    await repayFromReminder(ctx, args[0]);
  }
}

async function onText(ctx) {
  const text = ctx.message.text.trim();
  if (Object.hasOwn(OLD_MENU, text)) return onOldMenu(ctx, OLD_MENU[text]);
  if (text.startsWith('/')) return help(ctx);
  if (isBorrowing(text)) return ctx.reply(ctx.t.newDebt, keyboard(appButton(ctx.t.buttons.open, '/?tab=payments')));
  const step = stepOf(ctx.user);
  return step ? answer(ctx, text, step) : quickEntry(ctx, text);
}

async function loadUser(ctx, next) {
  if (ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;
  ctx.user = await User.findOrCreate(ctx.from);
  ctx.t = textsFor(ctx.user.language);
  // всё, что записано из этого сообщения, можно отменить вместе
  ctx.batch = ctx.update.update_id;
  try {
    await next();
  } catch (error) {
    if (error instanceof InputError) {
      await ctx.reply(ctx.t.errors[error.message]);
      return;
    }
    // запись могла успеть сохраниться, поэтому не просим отправить ещё раз вслепую
    if (!(error instanceof GrammyError || error instanceof HttpError)) await ctx.reply(ctx.t.crashed);
    throw error;
  }
}

// ── Сообщения по расписанию ────────────────────────────────────
function send(user, text, extra = {}) {
  return bot.api.sendMessage(Number(user.telegramId), text, { ...HTML, ...extra });
}

// Платежи и долги, срок которых наступает до этого дня: строка для сообщения и кнопка, которая отмечает оплату
async function unpaidOf(user, until, t) {
  const day = h.todayStr(user.timezone);
  const line = (title, amount, currency, due) => `${e(title)}, ${t.money(amount, currency)}: ${t.due(due, day)}`;
  const [payments, debts] = await Promise.all([Payment.listActive(user.id), Debt.listOpen(user.id)]);
  return [
    ...payments.filter(({ auto, nextDue }) => !auto && nextDue <= until).map(({ id, title, amount, currency, nextDue }) => ({
      line: line(title, amount, currency, nextDue),
      button: { text: t.buttons.paid(title), callback_data: `pay:${id}:${nextDue}` },
    })),
    ...debts.filter(({ due }) => due && due <= until).map(({ id, title, left, currency, due }) => ({
      line: line(t.debtRecords.debt(title), left, currency, due),
      button: { text: t.buttons.repaid(title), callback_data: `repay:${id}` },
    })),
  ];
}

async function dueReminder(user, t) {
  const unpaid = await unpaidOf(user, h.addDays(h.todayStr(user.timezone), 1), t);
  if (!unpaid.length) return null;
  return {
    text: [`<b>${t.reminder}</b>`, ...unpaid.map(({ line }) => line)].join('\n'),
    extra: keyboard(...unpaid.map(({ button }) => [button])),
  };
}

async function sendDueReminder(user) {
  const reminder = await dueReminder(user, textsFor(user.language));
  if (reminder) await send(user, reminder.text, reminder.extra);
}

async function sendDailyQuestion(user) {
  const t = textsFor(user.language);
  const day = h.todayStr(user.timezone);
  const [{ sums, rows }, unpaid] = await Promise.all([periodOf(user, day, day), unpaidOf(user, day, t)]);
  const lines = [`<b>${t.evening}</b>`];
  if (rows.length) lines.push('', t.eveningAlready(t.money(sums.income), t.money(spentOf(sums))));
  if (unpaid.length) lines.push('', t.unpaid, ...unpaid.map(({ line }) => line));
  await send(user, lines.join('\n'), keyboard(appButton(t.buttons.write, '/?tab=day'), [{ text: t.buttons.answer, callback_data: `ci:income:${day}` }]));
}

async function sendWeeklyReport(user) {
  const t = textsFor(user.language);
  const day = h.todayStr(user.timezone);
  const from = h.addDays(day, -7);
  const to = h.addDays(day, -1);
  const text = await periodText(user, from, to, t.weekTitle(from, to), t);
  if (text) await send(user, text);
}

async function sendMonthlyReport(user) {
  const t = textsFor(user.language);
  const from = h.prevMonthStart(h.todayStr(user.timezone));
  const text = await periodText(user, from, h.monthEnd(from), t.month(from), t);
  if (text) await send(user, text);
}

module.exports = {
  loadUser,
  start,
  chooseLanguage,
  help,
  showAccounts,
  showDebts,
  today,
  week,
  startCheckin,
  onText,
  onCallback,
  sendDueReminder,
  sendDailyQuestion,
  sendWeeklyReport,
  sendMonthlyReport,
};
