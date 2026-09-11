const bot = require('../core/bot');
const config = require('../config/default');
const User = require('../models/User');
const Category = require('../models/Category');
const Transaction = require('../models/Transaction');
const { getWebAppUrl } = require('../core/webapp');
const { buildStats, pickAdvice, buildPeriodReport } = require('../core/advisor');
const h = require('../core/helpers');

const m = h.formatMoney;
const e = h.escapeHtml;
const HTML = { parse_mode: 'HTML' };

const MENU = {
  checkin: '📝 Итог дня',
  today: '📊 Сегодня',
  advice: '💡 Совет',
  week: '📅 Неделя',
  help: '❓ Помощь',
};

const mainKeyboard = {
  keyboard: [[{ text: MENU.checkin }, { text: MENU.today }], [{ text: MENU.advice }, { text: MENU.week }], [{ text: MENU.help }]],
  resize_keyboard: true,
  is_persistent: true,
};

const TYPE_LABEL = { INCOME: '💰 Доход', EXPENSE: '💸 Расход', SAVING: '🐷 Копилка' };
const SKIP_WORDS = ['0', 'нет', 'ноль', 'ничего', 'не было', 'пропустить', 'yo‘q', "yo'q", 'yoq'];

function appButton(text = '📱 Открыть приложение') {
  const url = getWebAppUrl();
  return url ? [{ text, web_app: { url } }] : null;
}

function chatId(user) {
  return Number(user.telegramId);
}

function send(user, text, extra = {}) {
  return bot.api.sendMessage(chatId(user), text, { ...HTML, ...extra });
}

function signed(value) {
  return `${value >= 0 ? '+' : '−'}${h.formatNumber(Math.abs(value))} ${config.currency}`;
}

function change(cur, prev) {
  if (!prev) return '';
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return ' (как раньше)';
  return ` (${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%)`;
}

function entryLine(tx) {
  const cat = tx.category ? `${tx.category.emoji} ${e(tx.category.name)}` : TYPE_LABEL[tx.type];
  const sign = tx.type === 'INCOME' ? '+' : tx.type === 'EXPENSE' ? '−' : '→ ';
  const note = tx.note ? ` <i>(${e(tx.note)})</i>` : '';
  return `• ${cat}: <b>${sign}${h.formatNumber(tx.amount)}</b>${note}`;
}

function allowanceLine(stats) {
  const a = stats.allowance;
  if (!a) return '🎯 Запиши доход или задай бюджет в приложении — и я посчитаю, сколько можно тратить в день.';
  if (a.leftToday >= 0) return `🎯 Сегодня можно потратить ещё: <b>${m(a.leftToday)}</b>`;
  return `⚠️ Дневной лимит (${m(a.daily)}) превышен на <b>${m(-a.leftToday)}</b>`;
}

function tomorrowLine(stats) {
  const a = stats.allowance;
  if (!a || stats.daysLeft <= 1) return '';
  const tomorrow = Math.floor(Math.max(0, a.leftMonth / (stats.daysLeft - 1)) / 1000) * 1000;
  return `\n🎯 Завтра можно потратить: <b>${m(tomorrow)}</b>`;
}

// ── Итог дня (общий текст для бота и Mini App) ─────────────────
function daySummaryText(stats, title) {
  const t = stats.todayTotals;
  const lines = [
    `${title} — ${h.formatDay(stats.today)}`,
    '',
    `💰 Доход: <b>${m(t.income)}</b>`,
    `💸 Расход: <b>${m(t.expense)}</b>`,
  ];
  if (t.saving > 0) lines.push(`🐷 В копилку: <b>${m(t.saving)}</b>`);
  lines.push(`📊 Баланс дня: <b>${signed(t.income - t.expense)}</b>`);
  if (t.expense === 0) lines.push('🌿 Сегодня без трат — отличный день!');
  lines.push('', `🔥 Серия: ${stats.streak} ${h.plural(stats.streak, ['день', 'дня', 'дней'])} подряд`);
  if (stats.goal) lines.push(`🐷 Цель «${e(stats.goal.title)}»: ${stats.goal.pct}% (${m(stats.goal.saved)} из ${m(stats.goal.amount)})`);
  const tomorrow = tomorrowLine(stats);
  if (tomorrow) lines.push(tomorrow.trim());
  lines.push('', `💡 <b>Совет:</b> ${e(pickAdvice(stats, 1)[0])}`);
  return lines.join('\n');
}

function limitAlerts(stats, created) {
  const touched = new Map();
  for (const tx of created) {
    if (tx.type !== 'EXPENSE' || !tx.categoryId) continue;
    touched.set(tx.categoryId, (touched.get(tx.categoryId) || 0) + tx.amount);
  }
  const alerts = [];
  for (const c of stats.byCategory) {
    if (!touched.has(c.id) || !(c.monthlyLimit > 0)) continue;
    const before = ((c.month - touched.get(c.id)) / c.monthlyLimit) * 100;
    const after = (c.month / c.monthlyLimit) * 100;
    if (before < 100 && after >= 100) {
      alerts.push(`🚨 Лимит на «${e(c.name)}» превышен: ${m(c.month)} из ${m(c.monthlyLimit)}.`);
    } else if (before < 80 && after >= 80) {
      alerts.push(`⚠️ На «${e(c.name)}» ушло ${Math.round(after)}% лимита. Осталось ${m(c.monthlyLimit - c.month)} до конца месяца.`);
    }
  }
  return alerts;
}

async function clearState(ctx) {
  if (ctx.user.botState) await User.setState(ctx.user.id, null);
}

// ── Команды ────────────────────────────────────────────────────
async function start(ctx) {
  await clearState(ctx);
  const name = e(ctx.from.first_name || 'друг');
  const text = [
    `👋 Привет, ${name}!`,
    '',
    `Я — <b>${config.appName}</b>, твой личный финансовый помощник.`,
    '',
    `Каждый вечер в <b>${ctx.user.reminderTime}</b> я спрошу, сколько ты заработал и потратил, посчитаю итоги и дам совет, как сэкономить.`,
    '',
    '✍️ Записывать можно в любой момент — просто напиши:',
    '• <code>такси 15к</code>',
    '• <code>обед 45000</code>',
    '• <code>+3 млн зарплата</code>',
    '• <code>отложил 200к</code>',
  ].join('\n');
  await ctx.reply(text, { ...HTML, reply_markup: mainKeyboard });
  const button = appButton();
  if (button) {
    await ctx.reply('📱 В приложении — категории, графики, копилка и история:', { reply_markup: { inline_keyboard: [button] } });
  }
}

async function help(ctx) {
  const text = [
    '❓ <b>Как пользоваться</b>',
    '',
    '<b>Быстрая запись</b> — напиши сумму и на что:',
    '• <code>кофе 25000</code> → ☕ Кафе',
    '• <code>такси 15к</code> → 🚕 Транспорт',
    '• <code>+2,5 млн фриланс</code> → 💻 Доход',
    '• <code>отложил 100к</code> → 🐷 Копилка',
    '• Несколько сразу: <code>обед 40к, такси 20к</code>',
    '',
    `<b>${MENU.checkin}</b> — подвести итог дня (я спрошу доход и расход)`,
    `<b>${MENU.today}</b> — что записано сегодня и сколько ещё можно потратить`,
    `<b>${MENU.advice}</b> — советы по твоим цифрам`,
    `<b>${MENU.week}</b> — итоги последних 7 дней`,
    '',
    '📱 Лимиты, цель, время напоминания и история — в приложении (кнопка «💰 Открыть» слева от поля ввода).',
  ].join('\n');
  await ctx.reply(text, { ...HTML, reply_markup: mainKeyboard });
}

async function today(ctx) {
  await clearState(ctx);
  const stats = await buildStats(ctx.user);
  const t = stats.todayTotals;
  const lines = [`📊 <b>Сегодня, ${h.formatDay(stats.today)}</b>`, '', `💰 Доход: <b>${m(t.income)}</b>`, `💸 Расход: <b>${m(t.expense)}</b>`];
  if (t.saving > 0) lines.push(`🐷 В копилку: <b>${m(t.saving)}</b>`);
  if (stats.todayItems.length) {
    lines.push('', ...stats.todayItems.slice(0, 12).map(entryLine));
    if (stats.todayItems.length > 12) lines.push(`…и ещё ${stats.todayItems.length - 12}`);
  } else {
    lines.push('', 'Сегодня пока пусто. Напиши, например, <code>обед 45к</code>.');
  }
  lines.push('', allowanceLine(stats), `📅 За месяц: +${h.formatNumber(stats.month.income)} / −${h.formatNumber(stats.month.expense)}`);
  const buttons = [[{ text: '📝 Подвести итог дня', callback_data: 'checkin' }]];
  const app = appButton();
  if (app) buttons.push(app);
  await ctx.reply(lines.join('\n'), { ...HTML, reply_markup: { inline_keyboard: buttons } });
}

async function advice(ctx) {
  await clearState(ctx);
  const stats = await buildStats(ctx.user);
  const tips = pickAdvice(stats, 3);
  const text = ['💡 <b>Советы на сегодня</b>', ...tips.map((tip, i) => `${i + 1}. ${e(tip)}`)].join('\n\n');
  await ctx.reply(text, HTML);
}

async function week(ctx) {
  await clearState(ctx);
  const todayDay = h.todayStr(ctx.user.timezone);
  const from = h.addDays(todayDay, -6);
  const report = await buildPeriodReport(ctx.user, from, todayDay, h.addDays(todayDay, -13), h.addDays(todayDay, -7));
  await ctx.reply(periodText('📅 <b>Последние 7 дней</b>', from, todayDay, report, await buildStats(ctx.user)), HTML);
}

function periodText(title, from, to, r, stats) {
  const lines = [
    `${title} (${h.formatDay(from)} — ${h.formatDay(to)})`,
    '',
    `💰 Доход: <b>${m(r.income)}</b>${change(r.income, r.prevIncome)}`,
    `💸 Расход: <b>${m(r.expense)}</b>${change(r.expense, r.prevExpense)}`,
  ];
  if (r.saving > 0) lines.push(`🐷 Отложено: <b>${m(r.saving)}</b>`);
  lines.push(`📊 Итог: <b>${signed(r.income - r.expense)}</b>`);
  if (r.top.length) {
    lines.push('', '🏆 Больше всего ушло на:');
    r.top.forEach(([name, sum], i) => lines.push(`${i + 1}. ${e(name)} — ${m(sum)}`));
  }
  if (r.maxDay) {
    lines.push('', `📌 Самый дорогой день: ${h.WEEKDAYS[h.weekday(r.maxDay[0])]}, ${h.formatDay(r.maxDay[0])} — ${m(r.maxDay[1])}`);
  }
  if (!r.count) lines.push('', 'Записей за этот период нет. Начни записывать — и отчёт оживёт 🙂');
  lines.push('', `💡 ${e(pickAdvice(stats, 1)[0])}`);
  return lines.join('\n');
}

// ── Опрос «Итог дня» ───────────────────────────────────────────
async function startCheckin(ctx) {
  const stats = await buildStats(ctx.user);
  const t = stats.todayTotals;
  await User.setState(ctx.user.id, 'CHECKIN_INCOME');
  const lines = [`📝 <b>Итог дня — ${h.formatDay(stats.today)}</b>`, ''];
  if (t.income || t.expense) lines.push(`Уже записано: 💰 +${h.formatNumber(t.income)} · 💸 −${h.formatNumber(t.expense)}`, '');
  lines.push(
    `💰 <b>Сколько ты ${t.income ? 'ещё ' : ''}заработал сегодня?</b>`,
    'Напиши сумму: <code>250000</code>, <code>250к</code> или <code>зарплата 3 млн</code>.',
  );
  await ctx.reply(lines.join('\n'), {
    ...HTML,
    reply_markup: { inline_keyboard: [[{ text: t.income ? '➡️ Больше не было' : '0 — дохода не было', callback_data: 'ci:skip' }]] },
  });
}

function isSkip(text) {
  return SKIP_WORDS.includes(text.trim().toLowerCase());
}

async function saveEntries(user, text, types, source) {
  const categories = await Category.listActive();
  const entries = h.parseEntries(text);
  const data = entries.map((entry) => {
    const category = h.detectCategory(entry.note, categories.filter((c) => types.includes(c.type)))
      || h.fallbackCategory(categories, types[0]);
    return {
      userId: user.id,
      categoryId: category?.id || null,
      type: category?.type || types[0],
      amount: entry.amount,
      note: entry.note || null,
      source,
      date: h.todayStr(user.timezone),
    };
  });
  return data.length ? Transaction.createMany(data) : [];
}

async function checkinIncome(ctx, text) {
  if (!isSkip(text)) {
    const created = await saveEntries(ctx.user, text, ['INCOME'], 'checkin');
    if (!created.length) {
      return ctx.reply('🤔 Не понял сумму. Напиши число, например <code>150000</code> или <code>150к</code>. Если дохода не было — <code>0</code>.', HTML);
    }
    await ctx.reply(`✅ Доход записан:\n${created.map(entryLine).join('\n')}`, HTML);
  }
  await askExpense(ctx);
}

async function askExpense(ctx) {
  await User.setState(ctx.user.id, 'CHECKIN_EXPENSE');
  await ctx.reply(
    [
      '💸 <b>Сколько потратил сегодня?</b>',
      'Можно одной суммой: <code>120000</code>',
      'Или подробно: <code>обед 45к, такси 20к, продукты 80к</code>',
    ].join('\n'),
    { ...HTML, reply_markup: { inline_keyboard: [[{ text: '0 — ничего не тратил 💪', callback_data: 'ci:skip' }]] } },
  );
}

async function checkinExpense(ctx, text) {
  let created = [];
  if (!isSkip(text)) {
    created = await saveEntries(ctx.user, text, ['EXPENSE', 'SAVING'], 'checkin');
    if (!created.length) {
      return ctx.reply('🤔 Не понял сумму. Напиши, например, <code>120000</code> или <code>обед 45к, такси 20к</code>. Ничего не тратил — <code>0</code>.', HTML);
    }
  }
  await finishCheckin(ctx.user, created);
}

async function sendDaySummary(user, created = [], title = '✅ <b>Итог дня сохранён!</b>') {
  const stats = await buildStats(user);
  const alerts = limitAlerts(stats, created);
  const text = daySummaryText(stats, title) + (alerts.length ? `\n\n${alerts.join('\n')}` : '');
  const app = appButton('📱 Подробнее в приложении');
  await send(user, text, app ? { reply_markup: { inline_keyboard: [app] } } : {});
}

async function finishCheckin(user, created = []) {
  const fresh = await User.addCheckin(user, h.todayStr(user.timezone), { botState: null });
  await sendDaySummary(fresh, created);
}

// ── Быстрая запись ─────────────────────────────────────────────
async function quickEntry(ctx, text) {
  const entries = h.parseEntries(text);
  if (!entries.length) {
    return ctx.reply('🤔 Не нашёл сумму. Напиши, например: <code>такси 15к</code> или <code>+2 млн зарплата</code>.\nВсе команды — «❓ Помощь».', HTML);
  }
  if (entries.length === 1 && !entries[0].note && !entries[0].sign) {
    const amount = entries[0].amount;
    return ctx.reply(`Что это за <b>${m(amount)}</b>?`, {
      ...HTML,
      reply_markup: {
        inline_keyboard: [[
          { text: '💸 Расход', callback_data: `qa:EXPENSE:${amount}` },
          { text: '💰 Доход', callback_data: `qa:INCOME:${amount}` },
          { text: '🐷 Копилка', callback_data: `qa:SAVING:${amount}` },
        ]],
      },
    });
  }

  const categories = await Category.listActive();
  const data = entries.map((entry) => {
    let category;
    if (entry.sign === '+') {
      category = h.detectCategory(entry.note, categories, 'INCOME') || h.fallbackCategory(categories, 'INCOME');
    } else if (entry.sign === '-') {
      category = h.detectCategory(entry.note, categories.filter((c) => c.type !== 'INCOME')) || h.fallbackCategory(categories, 'EXPENSE');
    } else {
      category = h.detectCategory(entry.note, categories) || h.fallbackCategory(categories, 'EXPENSE');
    }
    return {
      userId: ctx.user.id,
      categoryId: category?.id || null,
      type: category?.type || 'EXPENSE',
      amount: entry.amount,
      note: entry.note || null,
      source: 'bot',
      date: h.todayStr(ctx.user.timezone),
    };
  });
  const created = await Transaction.createMany(data);
  await replySaved(ctx, created);
}

async function replySaved(ctx, created) {
  const stats = await buildStats(ctx.user);
  const alerts = limitAlerts(stats, created);
  const lines = ['✅ Записал:', ...created.map(entryLine), '', `💸 Сегодня потрачено: <b>${m(stats.todayTotals.expense)}</b>`, allowanceLine(stats)];
  if (alerts.length) lines.push('', ...alerts);
  const ids = created.map((tx) => tx.id).join('.');
  const keyboard = ids.length <= 55 ? [[{ text: '↩️ Отменить', callback_data: `undo:${ids}` }]] : [];
  await ctx.reply(lines.join('\n'), { ...HTML, reply_markup: { inline_keyboard: keyboard } });
}

// ── Обработчики ────────────────────────────────────────────────
async function onText(ctx) {
  const text = ctx.message.text.trim();
  if (text.startsWith('/')) return help(ctx);
  if (ctx.user.botState === 'CHECKIN_INCOME') return checkinIncome(ctx, text);
  if (ctx.user.botState === 'CHECKIN_EXPENSE') return checkinExpense(ctx, text);
  return quickEntry(ctx, text);
}

async function onCallback(ctx) {
  const data = ctx.callbackQuery.data || '';
  await ctx.answerCallbackQuery().catch(() => {});

  if (data === 'checkin') return startCheckin(ctx);

  if (data === 'ci:skip') {
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (ctx.user.botState === 'CHECKIN_INCOME') return askExpense(ctx);
    if (ctx.user.botState === 'CHECKIN_EXPENSE') return finishCheckin(ctx.user, []);
    return startCheckin(ctx);
  }

  if (data.startsWith('qa:')) {
    const [, type, rawAmount] = data.split(':');
    const categories = await Category.listActive();
    const category = h.fallbackCategory(categories, type);
    const created = await Transaction.createMany([{
      userId: ctx.user.id,
      categoryId: category?.id || null,
      type,
      amount: Number(rawAmount),
      source: 'bot',
      date: h.todayStr(ctx.user.timezone),
    }]);
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return replySaved(ctx, created);
  }

  if (data.startsWith('undo:')) {
    const ids = data.slice(5).split('.').map(Number).filter(Boolean);
    let removed = 0;
    for (const id of ids) {
      const tx = await Transaction.findById(id);
      if (tx && tx.userId === ctx.user.id) {
        await Transaction.remove(id);
        removed += 1;
      }
    }
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }).catch(() => {});
    return ctx.reply(removed ? '↩️ Отменил. Этих записей больше нет.' : 'Эти записи уже удалены.');
  }
}

async function loadUser(ctx, next) {
  if (ctx.chat && ctx.chat.type !== 'private') return;
  if (ctx.from && !ctx.from.is_bot) ctx.user = await User.findOrCreate(ctx.from);
  return next();
}

// ── Рассылки по расписанию ─────────────────────────────────────
async function sendDailyReminder(user) {
  const stats = await buildStats(user);
  const t = stats.todayTotals;
  const lines = [
    `🌙 ${e(user.firstName || 'Привет')}, как прошёл день?`,
    '',
    'Расскажи, сколько заработал и сколько потратил — посчитаю итоги и дам совет.',
  ];
  if (t.income || t.expense) lines.push('', `Уже записано: 💰 +${h.formatNumber(t.income)} · 💸 −${h.formatNumber(t.expense)}`);
  const buttons = [[{ text: '✍️ Ответить здесь', callback_data: 'checkin' }]];
  const app = appButton('📱 Заполнить в приложении');
  if (app) buttons.push(app);
  await send(user, lines.join('\n'), { reply_markup: { inline_keyboard: buttons } });
}

async function sendWeeklyReport(user) {
  const todayDay = h.todayStr(user.timezone);
  const from = h.addDays(todayDay, -7);
  const to = h.addDays(todayDay, -1);
  const report = await buildPeriodReport(user, from, to, h.addDays(todayDay, -14), h.addDays(todayDay, -8));
  if (!report.count) return false;
  await send(user, periodText('📅 <b>Итоги недели</b>', from, to, report, await buildStats(user)));
  return true;
}

async function sendMonthlyReport(user) {
  const todayDay = h.todayStr(user.timezone);
  const from = h.prevMonthStart(todayDay);
  const to = h.addDays(h.monthStart(todayDay), -1);
  const prevFrom = h.prevMonthStart(from);
  const report = await buildPeriodReport(user, from, to, prevFrom, h.addDays(from, -1));
  if (!report.count) return false;
  await send(user, periodText(`🗓 <b>Итоги месяца: ${h.monthName(from)}</b>`, from, to, report, await buildStats(user)));
  return true;
}

module.exports = {
  MENU,
  loadUser,
  start,
  help,
  today,
  advice,
  week,
  startCheckin,
  onText,
  onCallback,
  finishCheckin,
  sendDaySummary,
  sendDailyReminder,
  sendWeeklyReport,
  sendMonthlyReport,
};
