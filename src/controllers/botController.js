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
const { accountsOf, updateTransfer } = require('../core/accounts');
const { listBatch } = require('../core/batch');
const { classifyAll, pickAccount, isBorrowing, isLending } = require('../core/classify');
const { creditOf } = require('../core/credit');
const { convert } = require('../core/currency');
const { updateDebt } = require('../core/debts');
const { freezeIncome } = require('../core/freeze');
const { ratesOf } = require('../core/rates');
const { periodOf } = require('../core/overview');
const { SPENDING, spentOf, debtKinds, isAboutDebt } = require('../core/kinds');
const { InputError } = require('../core/input');
const {
  e, HTML, keyboard, pairs, appButton, accountButtons, examples, aboutDebt, debtLine, accountLine, totalText,
  dayText, periodText, isWaiting, savedMessage, cancelledText,
} = require('../core/messages');
const school = require('../core/school');
const { saveSettings } = require('../core/settings');
const { refresh, undo } = require('../core/talk');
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
  const [open, rates] = await Promise.all([Debt.listOpen(user.id), ratesOf()]);
  const day = h.todayStr(user.timezone);
  const blocks = Object.entries(open).filter(([, debts]) => debts.length).map(([whose, debts]) => {
    const foreign = debts.some(({ currency }) => currency !== user.currency);
    const sum = debts.reduce((all, { left, currency }) => all + convert(left, currency, user.currency, rates), 0);
    const total = debts.length > 1 ? ['', `${t.total}: <b>${foreign ? '≈ ' : ''}${t.money(sum, user.currency)}</b>`] : [];
    return [`<b>${t.debts[whose].title}</b>`, '', ...debts.map((debt) => debtLine(debt, day, t)), ...total].join('\n');
  });
  return ctx.reply(blocks.join('\n\n') || t.noDebts, { ...HTML, ...keyboard(appButton(t.buttons.open, '/?tab=payments')) });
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
  const book = { accounts, categories, payments, debts: debts.mine, lent: debts.lent, goals: goals.filter((goal) => !goal.doneAt) };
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
async function replySaved(ctx, made, others) {
  return ctx.reply(...(await savedMessage(ctx, made, others)));
}

// Под голосовым помощника текст — это подпись к нему
async function editSaved(ctx, made, batch) {
  const [text, extra] = await savedMessage(ctx, made);
  await (ctx.callbackQuery.message?.voice ? ctx.editMessageCaption({ caption: text, ...extra }) : ctx.editMessageText(text, extra));
  if (batch) await refresh(ctx, batch, made);
}

// Ответили, куда пришли деньги. Возвращает всё, что записано вместе с ним: там мог остаться ещё один такой же
async function moveWaiting(user, id, accountId) {
  const [tx] = await ledger.moveTo(user, [id], accountId);
  if (tx.type === 'INCOME') await freezeIncome(user, [tx], { source: 'bot', batch: tx.batch });
  return tx.batch ? listBatch(user, tx.batch) : { record: [tx] };
}

async function onWhereTo(ctx, id, accountId) {
  const made = await moveWaiting(ctx.user, id, accountId);
  await editSaved(ctx, made, made.record[0].batch);
}

// «Другой счёт»: сначала список счетов, потом переносим туда всё, что записано этим сообщением
async function onOtherAccount(ctx, batch, accountId) {
  const { user, t } = ctx;
  if (!accountId) return ctx.editMessageReplyMarkup(keyboard(...accountButtons(await Account.listActive(user.id), `mv:${batch}`)));
  const { record, transfer: [taken] } = await listBatch(user, Number(batch));
  if (!record.length && !taken) return ctx.reply(t.gone);
  // деньги из школы: вместе с ними переедет и то, что из них отложено
  if (taken) await updateTransfer(user, taken.id, { toId: Number(accountId) });
  else await ledger.moveTo(user, record.filter((tx) => tx.accountId !== Number(accountId)).map((tx) => tx.id), accountId);
  return editSaved(ctx, await listBatch(user, Number(batch)), Number(batch));
}

// ── Прислали одно число: спрашиваем, что это ───────────────────
async function askKind(ctx, amount, currency = '') {
  const { user, t } = ctx;
  const { mine, lent } = await Debt.listOpen(user.id);
  const kinds = ['income', ...(lent.length ? ['returned'] : []), ...SPENDING.filter((kind) => kind !== 'debt' || mine.length)];
  const buttons = kinds.map((kind) => ({ text: t.kinds[kind], callback_data: `qa:${kind}:${amount}:${currency}` }));
  return ctx.reply(t.whatIsIt(currency ? t.money(amount, currency) : h.formatNumber(amount)), keyboard(...pairs(buttons)));
}

const CHOICES = {
  fixed: (user) => Payment.listActive(user.id),
  debt: async (user) => (await Debt.listOpen(user.id)).mine,
  returned: async (user) => (await Debt.listOpen(user.id)).lent,
  goal: async (user) => (await Goal.listByUser(user.id)).filter((goal) => !goal.doneAt),
};

async function onKind(ctx, kind, amount, currency, ref) {
  const { user, batch, t } = ctx;
  if (ref === undefined && CHOICES[kind]) {
    const items = await CHOICES[kind](user);
    if (items.length) {
      // долг всегда чей-то, а платёж или накопление бывают и без названия
      const buttons = [...items, ...(isAboutDebt(kind) ? [] : [{ id: 0, title: t.buttons.other }])].map(({ id, title }) => ({ text: title, callback_data: `qa:${kind}:${amount}:${currency}:${id}` }));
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
  if (isAboutDebt(kind)) input.debtId = Number(ref);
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

async function onUndo(ctx, batch) {
  if (!(await takeButtons(ctx))) return;
  await ctx.reply(await cancelledText(ctx, await undo(ctx.user, Number(batch))), HTML);
}

// В напоминании остаётся только то, что ещё не оплачено
async function showReminder(ctx) {
  const { text, extra } = (await dueReminder(ctx.user, ctx.t)) || { text: ctx.t.allPaid, extra: {} };
  await ctx.editMessageText(text, { ...HTML, ...extra }).catch(() => {});
}

// Вместо напоминания — вопрос о том, что в нём нажали
function askInReminder(ctx, title, question, buttons) {
  const back = [{ text: ctx.t.buttons.back, callback_data: 'due' }];
  return ctx.editMessageText(`<b>${e(title)}</b>\n${question}`, { ...HTML, ...keyboard(...buttons, back) });
}

// Отметили прямо в напоминании. Платят то с одного счёта, то с другого, поэтому сначала спрашиваем, с какого.
// action — нажатая кнопка, к ней допишется счёт
async function fromReminder(ctx, { action, title, question, currency, accountId }, write) {
  const { user, batch } = ctx;
  const accounts = accountId ? [] : await Account.listActive(user.id);
  if (accounts.length > 1) return askInReminder(ctx, title, question, accountButtons(accounts, action, currency));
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
    { action: `pay:${id}:${due}`, title: `${title}, ${ctx.t.money(amount, currency)}`, question: ctx.t.whereFrom, currency, accountId },
    (options) => ledger.pay(ctx.user, payment, { due, accountId }, options),
  );
}

async function debtInReminder(ctx, id) {
  const debt = await Debt.find(ctx.user.id, Number(id));
  if (!debt || debt.closedAt) {
    await showReminder(ctx);
    throw new InputError(debt ? 'repaid' : 'debt');
  }
  return { ...debt, name: `${aboutDebt(debt, ctx.t).what(debt.title)}, ${ctx.t.money(debt.left, debt.currency)}` };
}

async function repayFromReminder(ctx, debtId, accountId) {
  const { t } = ctx;
  const { name, lent, earned, currency } = await debtInReminder(ctx, debtId);
  await fromReminder(
    ctx,
    { action: `repay:${debtId}`, title: name, question: lent ? t.whereTo : t.whereFrom, currency, accountId },
    (options) => ledger.record(ctx.user, { kind: debtKinds({ lent, earned }).less, debtId, accountId }, options),
  );
}

// Новый срок считаем от сегодня, а если прежний ещё не наступил, то от него
async function postpone(ctx, debtId, days) {
  const { user, t } = ctx;
  const { name, id, due } = await debtInReminder(ctx, debtId);
  if (!Object.hasOwn(t.postponeFor, String(days))) {
    return askInReminder(ctx, name, t.postpone, [Object.entries(t.postponeFor).map(([count, text]) => ({ text, callback_data: `later:${id}:${count}` }))]);
  }
  const today = h.todayStr(user.timezone);
  await updateDebt(user, id, { due: h.addDays(due > today ? due : today, Number(days)) });
  await replySaved(ctx, {}, { changed: [['debt', { id }]] });
  return showReminder(ctx);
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
    await onUndo(ctx, args[0]);
  } else if (action === 'pay') {
    await payFromReminder(ctx, ...args);
  } else if (action === 'repay') {
    await repayFromReminder(ctx, ...args);
  } else if (action === 'later') {
    await postpone(ctx, ...args);
  } else if (action === 'due') {
    await showReminder(ctx);
  }
}

// Прислали ключ от своей школы, хоть и подписью к снимку: подключаем её, а сообщение убираем — ключу в переписке не место
async function onKey(ctx, next) {
  const { user, t, message } = ctx;
  const text = message.text ?? message.caption;
  if (!school.hasKey(text)) return next();
  try {
    const { balance, currency } = await school.connect(user, text);
    await ctx.reply(t.school.connected(t.money(balance, currency)), keyboard(appButton(t.buttons.open)));
  } finally {
    await ctx.deleteMessage().catch(() => {});
  }
  return undefined;
}

async function onText(ctx) {
  const text = ctx.message.text.trim();
  if (Object.hasOwn(OLD_MENU, text)) return onOldMenu(ctx, OLD_MENU[text]);
  if (text.startsWith('/')) return help(ctx);
  return assistant.canTalk() ? assistant.onText(ctx, text, onWords) : onWords(ctx, text);
}

// Без ИИ понимаем сообщение по словам и суммам
function onWords(ctx, text) {
  const debt = (isBorrowing(text) && 'debt') || (isLending(text) && 'lent');
  if (debt) return ctx.reply(ctx.t.inAppOnly[debt], keyboard(appButton(ctx.t.buttons.open, `/?page=${debt}`)));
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

// Платежи и долги, срок которых наступает до этого дня: строка для сообщения и кнопки под ним
async function unpaidOf(user, until, t) {
  const day = h.todayStr(user.timezone);
  const line = (title, amount, currency, due) => `${e(title)}, ${t.money(amount, currency)}: ${t.due(due, day)}`;
  const [payments, debts] = await Promise.all([Payment.listActive(user.id), Debt.listOpen(user.id)]);
  return [
    ...payments.filter(({ auto, nextDue }) => !auto && nextDue <= until).map(({ id, title, amount, currency, nextDue }) => ({
      line: line(title, amount, currency, nextDue),
      buttons: [{ text: t.buttons.paid(title), callback_data: `pay:${id}:${nextDue}` }],
    })),
    ...[...debts.mine, ...debts.lent].filter(({ due }) => due && due <= until).map((debt) => ({
      line: line(aboutDebt(debt, t).what(debt.title), debt.left, debt.currency, debt.due),
      buttons: [{ text: aboutDebt(debt, t).button(debt.title), callback_data: `repay:${debt.id}` }, { text: t.buttons.later, callback_data: `later:${debt.id}` }],
    })),
  ];
}

async function dueReminder(user, t) {
  const unpaid = await unpaidOf(user, h.addDays(h.todayStr(user.timezone), 1), t);
  if (!unpaid.length) return null;
  return {
    text: [`<b>${t.reminder}</b>`, ...unpaid.map(({ line }) => line)].join('\n'),
    extra: keyboard(...unpaid.map(({ buttons }) => buttons)),
  };
}

async function sendDueReminder(user) {
  const reminder = await dueReminder(user, textsFor(user.language));
  if (reminder) await send(user, reminder.text, reminder.extra);
}

async function sendDailyQuestion(user) {
  const t = textsFor(user.language);
  const day = h.todayStr(user.timezone);
  const nothing = [{ text: t.buttons.nothing, callback_data: `ci:done:${day}` }];
  if (await assistant.openEvening(user, keyboard(appButton(t.buttons.talk, '/?page=talk'), nothing))) return;

  const [{ sums, rows }, unpaid, credit] = await Promise.all([periodOf(user, day, day), unpaidOf(user, day, t), creditOf(user)]);
  const talks = assistant.canTalk();
  const isEmpty = talks && credit.status === 'empty';
  const lines = [`<b>${t.evening}</b>`, ...(talks ? [isEmpty ? `${t.errors.aiMoney}.` : t.ai.evening] : [])];
  if (rows.length) lines.push('', t.eveningAlready(t.money(sums.income, user.currency), t.money(spentOf(sums), user.currency)));
  if (unpaid.length) lines.push('', t.unpaid, ...unpaid.map(({ line }) => line));
  await send(user, lines.join('\n'), keyboard(
    appButton(t.buttons.write, '/?tab=day'), talks ? nothing : [{ text: t.buttons.answer, callback_data: `ci:income:${day}` }], isEmpty && assistant.topUpRow(t),
  ));
}

async function sendWeeklyReport(user) {
  const t = textsFor(user.language);
  const day = h.todayStr(user.timezone);
  const from = h.addDays(day, -7);
  const to = h.addDays(day, -1);
  const text = await periodText(user, from, to, t.weekTitle(from, to), t);
  if (text && !(await assistant.openWeek(user, from, to, text))) await send(user, text);
}

// Как заработать больше, знает только ИИ: без него молчим
async function sendIdea(user) {
  await assistant.openIdea(user);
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
  onKey,
  onText,
  onCallback,
  sendDueReminder,
  sendDailyQuestion,
  sendWeeklyReport,
  sendIdea,
  sendMonthlyReport,
};
