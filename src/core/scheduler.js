// Всё, о чём бот пишет сам: вечерний вопрос, платежи, долги, отчёты и советы
const config = require('../config/default');
const User = require('../models/User');
const Payment = require('../models/Payment');
const Debt = require('../models/Debt');
const botController = require('../controllers/botController');
const ledger = require('./ledger');
const h = require('./helpers');

const QUESTION_WINDOW_MIN = 180;
// Список пользователей берём из базы раз в 30 минут, а каждую минуту сверяемся с памятью,
// чтобы не нагружать базу лишними запросами
const USERS_REFRESH_MS = 30 * 60 * 1000;

let running = false;
let users = [];
let usersLoadedAt = 0;

function minutes(hm) {
  const [hours, mins] = hm.split(':').map(Number);
  return hours * 60 + mins;
}

// Что пора сделать для пользователя прямо сейчас
function dueTasks(user, date = new Date()) {
  const today = h.todayStr(user.timezone, date);
  const now = h.nowHM(user.timezone, date);
  const late = minutes(now) - minutes(user.reminderTime);
  const morning = now >= config.morningTime;
  // напоминаем накануне, в срок и каждый день после, пока платёж или долг не отмечен
  const soon = h.addDays(today, 1);
  const remind = morning && now < config.quietTime;
  return {
    today,
    settle: user.payments.some((p) => p.auto && p.nextDue <= today),
    payments: user.payments.filter((p) => remind && !p.auto && p.nextDue <= soon && p.remindedOn !== today),
    debts: user.debts.filter((d) => remind && d.due <= soon && d.remindedOn !== today),
    question: user.remindersOn && late >= 0 && late <= QUESTION_WINDOW_MIN && user.lastReminderDate !== today,
    weekly: user.remindersOn && morning && h.weekday(today) === 1 && user.lastWeeklyReport !== today,
    monthly: user.remindersOn && morning && today.endsWith('-01') && user.lastMonthlyReport !== today,
    // в понедельник совет уже есть в отчёте, поэтому этот — в четверг. Не знаем его дела — советовать нечего
    idea: user.remindersOn && now >= config.ideaTime && now < config.quietTime && h.weekday(today) === 4 && user.lastIdea !== today && user.facts.length > 0,
  };
}

function isDue(user) {
  const { settle, payments, debts, question, weekly, monthly, idea } = dueTasks(user);
  return settle || payments.length > 0 || debts.length > 0 || question || weekly || monthly || idea;
}

// Сначала отмечаем, потом отправляем: лучше один раз промолчать, чем прислать одно и то же дважды.
// Если Telegram недоступен, отметку снимаем и пробуем снова через минуту
async function sendOnce(mark, unmark, send) {
  await mark();
  try {
    await send();
  } catch (error) {
    const refused = error?.error_code >= 400 && error.error_code < 500 && ![401, 429].includes(error.error_code);
    if (!refused) await unmark();
    throw error;
  }
}

function sendDated(user, field, today, send) {
  return sendOnce(
    () => User.update(user.id, { [field]: today }),
    () => User.update(user.id, { [field]: user[field] }),
    () => send(user),
  );
}

async function processUser(user) {
  const { today, settle, payments, debts, question, weekly, monthly, idea } = dueTasks(user);

  if (settle) await ledger.settleAuto(user);
  if (payments.length || debts.length) {
    const mark = (day) => Promise.all([Payment.markReminded(payments.map((p) => p.id), day), Debt.markReminded(debts.map((d) => d.id), day)]);
    await sendOnce(() => mark(today), () => mark(null), () => botController.sendDueReminder(user));
  }
  if (weekly) await sendDated(user, 'lastWeeklyReport', today, botController.sendWeeklyReport);
  if (monthly) await sendDated(user, 'lastMonthlyReport', today, botController.sendMonthlyReport);
  if (idea) await sendDated(user, 'lastIdea', today, botController.sendIdea);
  if (question) {
    const recorded = Array.isArray(user.checkins) && user.checkins.includes(today);
    await sendDated(user, 'lastReminderDate', today, recorded ? async () => {} : botController.sendDailyQuestion);
  }
}

async function tick() {
  if (running || !config.botToken) return;
  running = true;
  try {
    if (Date.now() - usersLoadedAt > USERS_REFRESH_MS) {
      usersLoadedAt = Date.now();
      users = await User.listForScheduler();
    }
    const due = users.filter((user) => isDue(user));
    // после рассылки перечитаем список на следующей минуте, чтобы не отправить повторно
    if (due.length) usersLoadedAt = 0;
    for (const cached of due) {
      try {
        // свежие данные: пользователь мог уже записать день или оплатить
        const user = await User.findForScheduler(cached.id);
        if (user) await processUser(user);
      } catch (error) {
        // бота заблокировали: больше не пишем, пока человек сам не включит вопрос снова
        if (error?.error_code === 403) await User.update(cached.id, { remindersOn: false });
        else console.error(`⚠️  Рассылка для пользователя ${cached.id}:`, error.message);
      }
    }
  } catch (error) {
    usersLoadedAt = 0;
    console.error('⚠️  Планировщик:', error.message);
  } finally {
    running = false;
  }
}

// Пользователь изменил платёж или время вопроса: не ждать полчаса до следующего обновления
function refreshSchedule() {
  usersLoadedAt = 0;
}

function startScheduler() {
  tick();
  setInterval(tick, 60 * 1000).unref();
  console.log('⏰ Планировщик напоминаний запущен');
}

module.exports = { startScheduler, refreshSchedule, dueTasks, tick };
