const { GrammyError, HttpError } = require('grammy');
const bot = require('../core/bot');
const User = require('../models/User');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const ledger = require('../core/ledger');
const { classifyAll } = require('../core/classify');
const { balanceOf, periodOf } = require('../core/overview');
const { KINDS, SPENDING, titleOf, spentOf } = require('../core/kinds');
const { InputError } = require('../core/input');
const { getWebAppUrl } = require('../core/webapp');
const h = require('../core/helpers');

const e = h.escapeHtml;
const HTML = { parse_mode: 'HTML' };
const SKIP_WORDS = ['0', 'нет', 'ноль', 'ничего', 'не было', 'пропустить', 'yo‘q', "yo'q", 'yoq'];
const EXAMPLES = ['бензин 120к', 'маме 500к, энергетик 15к', '+3 млн зарплата'];
const MAX_LINES = 15;

// ── Тексты ─────────────────────────────────────────────────────
function examples() {
  return EXAMPLES.map((text) => `<code>${text}</code>`).join('\n');
}

function keyboard(...rows) {
  return { reply_markup: { inline_keyboard: rows.filter(Boolean) } };
}

function appButton(text, path = '') {
  const url = getWebAppUrl();
  return url ? [{ text, web_app: { url: url + path } }] : null;
}

function entryLine(tx) {
  const note = tx.note ? `, ${e(tx.note)}` : '';
  return `${e(titleOf(tx))}${note}: ${tx.type === 'INCOME' ? '+' : '−'}${h.formatNumber(tx.amount)}`;
}

function paymentLine(payment, today) {
  return `${e(payment.title)}, ${h.formatMoney(payment.amount)}: ${h.dueLabel(payment.nextDue, today)}`;
}

function totalLines(sums) {
  return [`Доход: <b>${h.formatMoney(sums.income)}</b>`, `Расходы: <b>${h.formatMoney(spentOf(sums))}</b>`];
}

// Пока человек не указал, сколько у него денег, остаток ничего не значит
async function leftLines(user) {
  return user.balance === null ? [] : [`Осталось: <b>${h.formatMoney(await balanceOf(user))}</b>`];
}

async function dayText(user, day, title) {
  const { sums, rows } = await periodOf(user, day, day);
  const lines = rows.slice(0, MAX_LINES).map(entryLine);
  if (rows.length > MAX_LINES) lines.push(`…и ещё ${rows.length - MAX_LINES}`);
  return [`<b>${title}</b>`, '', ...(lines.length ? lines : ['Ничего не записано.']), '', ...totalLines(sums), ...(await leftLines(user))].join('\n');
}

async function periodText(user, from, to, title) {
  const { sums, rows } = await periodOf(user, from, to);
  if (!rows.length) return null;
  const spent = spentOf(sums);
  const groups = SPENDING.filter((kind) => sums[kind] > 0)
    .map((kind) => `${KINDS[kind].label}: ${h.formatNumber(sums[kind])}, ${Math.round((sums[kind] / spent) * 100)}%`);
  return [`<b>${title}</b>`, '', ...totalLines(sums), ...(groups.length ? ['', ...groups] : []), '', ...(await leftLines(user))].join('\n').trim();
}

function daysTitle(name, from, to) {
  return `${name}: ${h.formatDay(from)} — ${h.formatDay(to)}`;
}

// ── Команды ────────────────────────────────────────────────────
async function clearState(ctx) {
  if (ctx.user.botState) await User.update(ctx.user.id, { botState: null });
}

// Кнопки первой версии остались у человека под полем ввода, убираем их
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } };

async function start(ctx) {
  await clearState(ctx);
  const name = ctx.from.first_name ? `, ${e(ctx.from.first_name)}` : '';
  const question = ctx.user.remindersOn
    ? `Каждый вечер в ${ctx.user.reminderTime} я спрошу, сколько заработано и потрачено.`
    : 'Вечерний вопрос сейчас выключен, его можно включить в настройках приложения.';
  const text = [
    `Привет${name}.`,
    '',
    `${question} О платежах напомню накануне, в срок и каждый день после, пока не отметишь оплату.`,
    '',
    'Записать можно и прямо здесь, одним сообщением:',
    examples(),
  ].join('\n');
  await ctx.reply(text, { ...HTML, ...NO_KEYBOARD });
  const button = appButton('Открыть');
  if (button) await ctx.reply('Куда уходят деньги и сколько осталось — в приложении.', keyboard(button));
}

async function help(ctx) {
  await clearState(ctx);
  const text = [
    '<b>Записать</b>',
    'Напиши, на что и сколько:',
    examples(),
    '',
    'Регулярный платёж закроется сам, если назвать его и сумму: <code>аренда дома 3 млн</code>.',
    '',
    '/checkin — записать день',
    '/today — что записано сегодня',
    '/week — последние 7 дней',
    '',
    'Платежи, цели, остаток и время вечернего вопроса — в приложении, кнопка слева от поля ввода.',
  ].join('\n');
  await ctx.reply(text, HTML);
}

async function today(ctx) {
  await clearState(ctx);
  const day = h.todayStr(ctx.user.timezone);
  await ctx.reply(await dayText(ctx.user, day, `Сегодня, ${h.formatDay(day)}`), HTML);
}

async function week(ctx) {
  await clearState(ctx);
  const to = h.todayStr(ctx.user.timezone);
  const from = h.addDays(to, -6);
  await ctx.reply((await periodText(ctx.user, from, to, daysTitle('7 дней', from, to))) || 'За последние 7 дней ничего не записано.', HTML);
}

const OLD_MENU = { '📝 Итог дня': startCheckin, '📊 Сегодня': today, '💡 Совет': help, '📅 Неделя': week, '❓ Помощь': help };

async function onOldMenu(ctx, handler) {
  await ctx.reply('Этих кнопок больше нет: приложение открывается слева от поля ввода, команды — в меню «/».', NO_KEYBOARD);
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
  const { user } = ctx;
  const { sums } = await periodOf(user, day, day);
  await User.update(user.id, { botState: `${step}:${day}:${Date.now()}` });

  const now = h.todayStr(user.timezone);
  const when = day === now ? 'сегодня' : day === h.addDays(now, -1) ? 'вчера' : h.formatDay(day);
  const income = step === 'income';
  const done = income ? sums.income : spentOf(sums);
  const lines = [
    `<b>Сколько ${income ? 'заработано' : 'потрачено'} ${when}?</b>`,
    ...(done ? [`Уже записано: ${h.formatMoney(done)}`] : []),
    '',
    income ? 'Например: <code>зарплата 3 млн</code>' : 'Можно списком: <code>бензин 120к, маме 500к, энергетик 15к</code>',
  ];
  await ctx.reply(lines.join('\n'), {
    ...HTML,
    ...keyboard([{ text: done ? 'Больше ничего' : 'Ничего', callback_data: `ci:${income ? 'spent' : 'done'}:${day}` }]),
  });
}

function startCheckin(ctx) {
  return ask(ctx, 'income', h.todayStr(ctx.user.timezone));
}

async function answer(ctx, text, { step, day }) {
  if (!SKIP_WORDS.includes(text.toLowerCase())) {
    const created = await saveEntries(ctx.user, text, day, step === 'income');
    if (!created.length) return ctx.reply('Не вижу суммы. Например: <code>250к</code>. Если ничего не было, напиши <code>0</code>.', HTML);
  }
  return step === 'income' ? ask(ctx, 'spent', day) : finishCheckin(ctx, day);
}

async function finishCheckin(ctx, day) {
  await User.addCheckin(ctx.user, day, { botState: null });
  const button = appButton('Исправить', '/?tab=day');
  await ctx.reply(await dayText(ctx.user, day, `${h.formatDay(day)}: день записан`), { ...HTML, ...(button ? keyboard(button) : {}) });
}

// ── Быстрая запись ─────────────────────────────────────────────
async function saveEntries(user, text, day, expected) {
  const entries = h.parseEntries(text);
  if (!entries.length) return [];
  const [categories, payments, goals] = await Promise.all([Category.listFor(user.id), Payment.listActive(user.id), Goal.listByUser(user.id)]);
  const book = { categories, payments, goals: goals.filter((goal) => !goal.doneAt) };
  const inputs = classifyAll(entries, book, expected).map((input) => ({ ...input, date: day }));
  return ledger.recordAll(user, inputs, 'bot');
}

async function quickEntry(ctx, text) {
  const entries = h.parseEntries(text);
  if (!entries.length) return ctx.reply(`Не вижу суммы. Напиши, например:\n${examples()}`, HTML);
  const [{ amount, note, sign }] = entries;
  if (entries.length === 1 && !note && !sign) return askKind(ctx, amount);
  return replySaved(ctx, await saveEntries(ctx.user, text, h.todayStr(ctx.user.timezone)));
}

async function replySaved(ctx, created) {
  const next = created
    .filter((tx) => tx.payment)
    .map(({ payment, paymentDue }) => `${e(payment.title)}, следующий платёж: ${h.formatDay(h.nextDue(paymentDue, payment.period, payment.dueDay))}`);
  const lines = ['<b>Записано</b>', ...created.map(entryLine), ...(next.length ? ['', ...next] : []), '', ...(await leftLines(ctx.user))];
  const undo = `undo:${created.map((tx) => tx.id).join('.')}`;
  // Telegram принимает в кнопке не больше 64 байт
  const button = undo.length <= 64 ? keyboard([{ text: 'Отменить', callback_data: undo }]) : {};
  await ctx.reply(lines.join('\n').trim(), { ...HTML, ...button });
}

// Прислали одно число: спрашиваем, что это
function askKind(ctx, amount) {
  const buttons = Object.entries(KINDS).map(([kind, { label }]) => ({ text: label, callback_data: `qa:${kind}:${amount}` }));
  return ctx.reply(`${h.formatMoney(amount)}. Что это?`, keyboard(buttons.slice(0, 2), buttons.slice(2, 4), buttons.slice(4)));
}

async function onKind(ctx, kind, amount, ref) {
  const { user } = ctx;
  if (ref === undefined && (kind === 'fixed' || kind === 'goal')) {
    const items = kind === 'fixed' ? await Payment.listActive(user.id) : (await Goal.listByUser(user.id)).filter((goal) => !goal.doneAt);
    if (items.length) {
      const rows = [...items, { id: 0, title: 'Другое' }].map((item) => [{ text: item.title, callback_data: `qa:${kind}:${amount}:${item.id}` }]);
      return ctx.editMessageText(`${h.formatMoney(Number(amount))}. ${KINDS[kind].label}:`, keyboard(...rows));
    }
  }
  if (!(await takeButtons(ctx))) return null;
  const input = { kind, amount };
  if (Number(ref) && kind === 'fixed') {
    const payment = await Payment.findActive(user.id, Number(ref));
    Object.assign(input, { paymentId: Number(ref), due: payment?.nextDue });
  }
  if (Number(ref) && kind === 'goal') input.goalId = Number(ref);
  return replySaved(ctx, await ledger.recordAll(user, [input], 'bot'));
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

async function undo(ctx, ids) {
  if (!(await takeButtons(ctx))) return;
  const removed = [];
  for (const id of ids) {
    const tx = await ledger.remove(ctx.user, id).catch((error) => {
      if (!(error instanceof InputError)) throw error;
    });
    if (tx) removed.push(entryLine(tx));
  }
  await ctx.reply(removed.length ? ['<b>Отменено</b>', ...removed].join('\n') : 'Эти записи уже удалены.', HTML);
}

async function payFromReminder(ctx, id, due) {
  const payment = await Payment.findActive(ctx.user.id, Number(id));
  if (!payment) throw new InputError('Этого платежа больше нет в списке');
  try {
    await replySaved(ctx, [await ledger.pay(ctx.user, payment, due, 'bot')]);
  } finally {
    const { text, extra } = (await paymentReminder(ctx.user)) || { text: 'Все платежи отмечены.', extra: {} };
    await ctx.editMessageText(text, { ...HTML, ...extra }).catch(() => {});
  }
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
  } else if (action === 'qa') {
    await onKind(ctx, ...args);
  } else if (action === 'undo') {
    await undo(ctx, args[0].split('.'));
  } else if (action === 'pay') {
    await payFromReminder(ctx, ...args);
  }
}

async function onText(ctx) {
  const text = ctx.message.text.trim();
  if (Object.hasOwn(OLD_MENU, text)) return onOldMenu(ctx, OLD_MENU[text]);
  if (text.startsWith('/')) return help(ctx);
  const step = stepOf(ctx.user);
  return step ? answer(ctx, text, step) : quickEntry(ctx, text);
}

async function loadUser(ctx, next) {
  if (ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;
  ctx.user = await User.findOrCreate(ctx.from);
  try {
    await next();
  } catch (error) {
    if (error instanceof InputError) {
      await ctx.reply(error.message);
      return;
    }
    // запись могла успеть сохраниться, поэтому не просим отправить ещё раз вслепую
    if (!(error instanceof GrammyError || error instanceof HttpError)) await ctx.reply('Что-то пошло не так. Проверь, что записано: /today');
    throw error;
  }
}

// ── Сообщения по расписанию ────────────────────────────────────
function send(user, text, extra = {}) {
  return bot.api.sendMessage(Number(user.telegramId), text, { ...HTML, ...extra });
}

async function unpaidOf(user, until) {
  return (await Payment.listActive(user.id)).filter((payment) => !payment.auto && payment.nextDue <= until);
}

async function paymentReminder(user) {
  const day = h.todayStr(user.timezone);
  const payments = await unpaidOf(user, h.addDays(day, 1));
  if (!payments.length) return null;
  return {
    text: ['<b>Платежи</b>', ...payments.map((payment) => paymentLine(payment, day))].join('\n'),
    extra: keyboard(...payments.map((payment) => [{ text: `Оплачено: ${payment.title}`, callback_data: `pay:${payment.id}:${payment.nextDue}` }])),
  };
}

async function sendPaymentReminder(user) {
  const reminder = await paymentReminder(user);
  if (reminder) await send(user, reminder.text, reminder.extra);
}

async function sendDailyQuestion(user) {
  const day = h.todayStr(user.timezone);
  const [{ sums, rows }, unpaid] = await Promise.all([periodOf(user, day, day), unpaidOf(user, day)]);
  const lines = ['<b>Сколько сегодня заработано и потрачено?</b>'];
  if (rows.length) lines.push('', `Уже записано: доход ${h.formatNumber(sums.income)}, расходы ${h.formatNumber(spentOf(sums))}`);
  if (unpaid.length) lines.push('', 'Не оплачено:', ...unpaid.map((payment) => paymentLine(payment, day)));
  await send(user, lines.join('\n'), keyboard(appButton('Записать', '/?tab=day'), [{ text: 'Ответить здесь', callback_data: `ci:income:${day}` }]));
}

async function sendWeeklyReport(user) {
  const day = h.todayStr(user.timezone);
  const from = h.addDays(day, -7);
  const to = h.addDays(day, -1);
  const text = await periodText(user, from, to, daysTitle('Неделя', from, to));
  if (text) await send(user, text);
}

async function sendMonthlyReport(user) {
  const from = h.prevMonthStart(h.todayStr(user.timezone));
  const text = await periodText(user, from, h.monthEnd(from), h.monthName(from));
  if (text) await send(user, text);
}

module.exports = {
  loadUser,
  start,
  help,
  today,
  week,
  startCheckin,
  onText,
  onCallback,
  sendPaymentReminder,
  sendDailyQuestion,
  sendWeeklyReport,
  sendMonthlyReport,
};
