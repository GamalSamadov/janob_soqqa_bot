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
const { remember } = require('../core/assistant');
const { listBatch, removeBatch } = require('../core/batch');
const { classifyAll, pickAccount, isBorrowing } = require('../core/classify');
const { convert } = require('../core/currency');
const { ratesOf } = require('../core/rates');
const { periodOf } = require('../core/overview');
const { SPENDING, spentOf } = require('../core/kinds');
const { InputError } = require('../core/input');
const {
  e, HTML, keyboard, pairs, appButton, accountButtons, examples, debtLine, accountLine, totalText,
  quoted, dayText, periodText, isWaiting, savedMessage, cancelledText,
} = require('../core/messages');
const { saveSettings } = require('../core/settings');
const { applyLanguage } = require('../core/webapp');
const assistant = require('./assistantController');
const { LANGUAGES, textsFor, languageOf } = require('../i18n');
const h = require('../core/helpers');

const SKIP_WORDS = ['0', 'нет', 'ноль', 'ничего', 'не было', 'пропустить', "yo'q", 'yoq', 'nol', 'hech narsa', "bo'lmadi"];

// ── Команды ────────────────────────────────────────────────────
async function clearState(ctx) {
  if (ctx.user.botState) await User.update(ctx.user.id, { botState: null });
}

// Кнопки первой версии остались у человека под полем ввода, убираем их
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } };

function languageButtons() {
  return Object.entries(LANGUAGES).map(([code, { language }]) => ({ text: language, callback_data: `lang:${code}` }));
}

// Как рассказывать боту: с ИИ — любыми словами, без него — короткими сообщениями
function howTo(t) {
  return assistant.canTalk() ? [t.ai.help] : [t.writeHere, examples(t)];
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
    ...howTo(t),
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
  await saveSettings(ctx.user, { language });
  await ctx.reply([t.languageSet, '', ...howTo(t)].join('\n'), { ...HTML, ...keyboard(appButton(t.buttons.open)) });
}

async function help(ctx) {
  const { t } = ctx;
  await clearState(ctx);
  const text = [
    ...(assistant.canTalk() ? [t.ai.help, ''] : []),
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
  const total = accounts.length > 1 ? ['', `${t.total}: ${totalText(accounts, user, t)}`] : [];
  return ctx.reply([`<b>${t.accounts}</b>`, '', ...accounts.map((account) => accountLine(account, t)), ...total].join('\n'), HTML);
}

async function showDebts(ctx) {
  const { user, t } = ctx;
  await clearState(ctx);
  const [debts, rates] = await Promise.all([Debt.listOpen(user.id), ratesOf()]);
  const inApp = keyboard(appButton(t.buttons.open, '/?tab=payments'));
  if (!debts.length) return ctx.reply(t.noDebts, inApp);
  const day = h.todayStr(user.timezone);
  const foreign = debts.some(({ currency }) => currency !== user.currency);
  const sum = debts.reduce((all, { left, currency }) => all + convert(left, currency, user.currency, rates), 0);
  const total = debts.length > 1 ? ['', `${t.total}: <b>${foreign ? '≈ ' : ''}${t.money(sum, user.currency)}</b>`] : [];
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
  // с ИИ хватает одного вопроса: доходы и расходы он разберёт сам
  if (assistant.canTalk()) return sendDailyQuestion(user);
  const { sums } = await periodOf(user, day, day);
  await User.update(user.id, { botState: `${step}:${day}:${Date.now()}` });

  const income = step === 'income';
  const when = t.when(day, h.todayStr(user.timezone));
  const done = income ? sums.income : spentOf(sums);
  const lines = [
    `<b>${income ? t.askIncome(when) : t.askSpent(when)}</b>`,
    ...(done ? [t.already(t.money(done, user.currency))] : []),
    '',
    income ? t.incomeExample : t.spentExample,
  ];
  return ctx.reply(lines.join('\n'), {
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
    if (created.some(isWaiting)) await replySaved(ctx, { record: created });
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
  return replySaved(ctx, { record: await saveEntries(ctx, text, h.todayStr(user.timezone)) });
}

// Одно название счёта без суммы — это ответ на вопрос, куда пришли деньги
async function answerAccount(ctx, text) {
  const { user } = ctx;
  const [accounts, [waiting]] = await Promise.all([Account.listActive(user.id), Transaction.listWithoutAccount(user.id)]);
  const account = waiting && pickAccount(accounts, text);
  return account ? replySaved(ctx, await moveWaiting(user, waiting.id, account.id)) : null;
}

// ── Ответ о записанном и кнопки под ним ────────────────────────
async function replySaved(ctx, made) {
  return ctx.reply(...(await savedMessage(ctx, made)));
}

// Слова из голосового остаются в сообщении, когда под ним нажали кнопку
async function editSaved(ctx, made) {
  const { text: old = '', entities = [] } = ctx.callbackQuery.message;
  const quote = entities.find(({ type }) => type.endsWith('blockquote'));
  const [text, extra] = await savedMessage(ctx, made);
  return ctx.editMessageText(quote ? `${text}\n\n${quoted(old.slice(quote.offset, quote.offset + quote.length))}` : text, extra);
}

// Ответили, куда пришли деньги. Возвращает всё, что записано вместе с ним: там мог остаться ещё один такой же
async function moveWaiting(user, id, accountId) {
  const [tx] = await ledger.moveTo(user, [id], accountId);
  return tx.batch ? listBatch(user, tx.batch) : { record: [tx] };
}

async function onWhereTo(ctx, id, accountId) {
  await editSaved(ctx, await moveWaiting(ctx.user, id, accountId));
}

// «Другой счёт»: сначала список счетов, потом переносим туда всё, что записано этим сообщением
async function onOtherAccount(ctx, batch, accountId) {
  const { user, t } = ctx;
  if (!accountId) return ctx.editMessageReplyMarkup(keyboard(...accountButtons(await Account.listActive(user.id), `mv:${batch}`)));
  const { record } = await listBatch(user, Number(batch));
  if (!record.length) return ctx.editMessageText(t.gone);
  await ledger.moveTo(user, record.filter((tx) => tx.accountId !== Number(accountId)).map((tx) => tx.id), accountId);
  return editSaved(ctx, await listBatch(user, Number(batch)));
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
  return replySaved(ctx, { record: [await ledger.record(user, input, { source: 'bot', batch })] });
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
  if (!(await takeButtons(ctx))) return;
  const text = await cancelledText(ctx, await removeBatch(ctx.user, Number(batch)));
  // чтобы ИИ не считал отменённое записанным
  remember(ctx.user, { reply: text.replace(/<[^>]+>/g, '') });
  await ctx.reply(text, HTML);
}

// В напоминании остаётся только то, что ещё не оплачено
async function showReminder(ctx) {
  const { text, extra } = (await dueReminder(ctx.user, ctx.t)) || { text: ctx.t.allPaid, extra: {} };
  await ctx.editMessageText(text, { ...HTML, ...extra }).catch(() => {});
}

// Отметили прямо в напоминании. Платят то с одного счёта, то с другого, поэтому сначала спрашиваем, с какого.
// action — нажатая кнопка, к ней допишется счёт
async function fromReminder(ctx, { action, title, currency, accountId }, write) {
  const { user, batch, t } = ctx;
  const accounts = accountId ? [] : await Account.listActive(user.id);
  if (accounts.length > 1) {
    const buttons = [...accountButtons(accounts, action, currency), [{ text: t.buttons.back, callback_data: 'due' }]];
    return ctx.editMessageText(`<b>${e(title)}</b>\n${t.whereFrom}`, { ...HTML, ...keyboard(...buttons) });
  }
  try {
    return await replySaved(ctx, { record: [await write({ source: 'bot', batch })] });
  } finally {
    await showReminder(ctx);
  }
}

async function payFromReminder(ctx, id, due, accountId) {
  const payment = await Payment.findActive(ctx.user.id, Number(id));
  if (!payment || payment.nextDue !== due) {
    await showReminder(ctx);
    throw new InputError(payment ? 'paid' : 'payment');
  }
  const { title, amount, currency } = payment;
  await fromReminder(
    ctx,
    { action: `pay:${id}:${due}`, title: `${title}, ${ctx.t.money(amount, currency)}`, currency, accountId },
    (options) => ledger.pay(ctx.user, payment, { due, accountId }, options),
  );
}

async function repayFromReminder(ctx, debtId, accountId) {
  const debt = await Debt.find(ctx.user.id, Number(debtId));
  if (!debt || debt.closedAt) {
    await showReminder(ctx);
    throw new InputError(debt ? 'repaid' : 'debt');
  }
  const { title, left, currency } = debt;
  await fromReminder(
    ctx,
    { action: `repay:${debtId}`, title: `${ctx.t.debtRecords.debt(title)}, ${ctx.t.money(left, currency)}`, currency, accountId },
    (options) => ledger.record(ctx.user, { kind: 'debt', debtId, accountId }, options),
  );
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
    await repayFromReminder(ctx, ...args);
  } else if (action === 'due') {
    await showReminder(ctx);
  }
}

async function onText(ctx) {
  const text = ctx.message.text.trim();
  if (Object.hasOwn(OLD_MENU, text)) return onOldMenu(ctx, OLD_MENU[text]);
  if (text.startsWith('/')) return help(ctx);
  return assistant.canTalk() ? assistant.onText(ctx, text, onWords) : onWords(ctx, text);
}

// Без ИИ понимаем сообщение по словам и суммам
function onWords(ctx, text) {
  if (isBorrowing(text)) return ctx.reply(ctx.t.newDebt, keyboard(appButton(ctx.t.buttons.open, '/?tab=payments')));
  const step = stepOf(ctx.user);
  return step ? answer(ctx, text, step) : quickEntry(ctx, text);
}

async function loadUser(ctx, next) {
  if (ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;
  ctx.user = await User.signIn(ctx.from);
  if (!ctx.user) {
    if (ctx.msg) await ctx.reply(textsFor(languageOf(ctx.from.language_code)).closed(ctx.from.id));
    return;
  }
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
  const talks = assistant.canTalk();
  const lines = [`<b>${t.evening}</b>`, ...(talks ? [t.ai.evening] : [])];
  if (rows.length) lines.push('', t.eveningAlready(t.money(sums.income, user.currency), t.money(spentOf(sums), user.currency)));
  if (unpaid.length) lines.push('', t.unpaid, ...unpaid.map(({ line }) => line));
  const reply = talks ? { text: t.buttons.nothing, callback_data: `ci:done:${day}` } : { text: t.buttons.answer, callback_data: `ci:income:${day}` };
  if (talks) remember(user, { reply: t.evening });
  await send(user, lines.join('\n'), keyboard(appButton(t.buttons.write, '/?tab=day'), [reply]));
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
