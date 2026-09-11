const config = require('../config/default');
const User = require('../models/User');
const botController = require('../controllers/botController');
const h = require('./helpers');

const REMINDER_WINDOW_MIN = 180;
// Список пользователей берём из базы раз в 30 минут, а каждую минуту сверяемся с памятью:
// так Neon успевает заснуть и не тратит лимит бесплатного тарифа
const USERS_REFRESH_MS = 30 * 60 * 1000;

let running = false;
let users = [];
let usersLoadedAt = 0;

function minutes(hm) {
  const [hours, mins] = hm.split(':').map(Number);
  return hours * 60 + mins;
}

function dueTasks(user) {
  const today = h.todayStr(user.timezone);
  const now = h.nowHM(user.timezone);
  const late = minutes(now) - minutes(user.reminderTime);
  const reportDue = now >= config.reportTime;
  return {
    today,
    reminder: late >= 0 && late <= REMINDER_WINDOW_MIN && user.lastReminderDate !== today,
    weekly: reportDue && h.weekday(today) === 1 && user.lastWeeklyReport !== today,
    monthly: reportDue && today.endsWith('-01') && user.lastMonthlyReport !== today,
  };
}

function isDue(user) {
  const { reminder, weekly, monthly } = dueTasks(user);
  return reminder || weekly || monthly;
}

async function processUser(user) {
  const { today, reminder, weekly, monthly } = dueTasks(user);
  const checkins = Array.isArray(user.checkins) ? user.checkins : [];

  if (reminder) {
    await User.update(user.id, { lastReminderDate: today });
    if (!checkins.includes(today)) await botController.sendDailyReminder(user);
  }
  if (weekly) {
    await User.update(user.id, { lastWeeklyReport: today });
    await botController.sendWeeklyReport(user);
  }
  if (monthly) {
    await User.update(user.id, { lastMonthlyReport: today });
    await botController.sendMonthlyReport(user);
  }
}

async function tick() {
  if (running) return;
  running = true;
  try {
    if (Date.now() - usersLoadedAt > USERS_REFRESH_MS) {
      users = await User.listWithReminders();
      usersLoadedAt = Date.now();
    }
    const due = users.filter(isDue);
    // после рассылки перечитаем список на следующей минуте, чтобы не отправить повторно
    if (due.length) usersLoadedAt = 0;
    for (const cached of due) {
      try {
        // свежие данные: пользователь мог уже подвести итог дня или выключить напоминания
        const user = await User.findById(cached.id);
        if (user?.remindersOn) await processUser(user);
      } catch (error) {
        if (error?.error_code === 403) {
          await User.update(cached.id, { remindersOn: false });
        } else {
          console.error(`⚠️  Рассылка для пользователя ${cached.id}:`, error.message);
        }
      }
    }
  } catch (error) {
    console.error('⚠️  Планировщик:', error.message);
  } finally {
    running = false;
  }
}

function startScheduler() {
  tick();
  setInterval(tick, 60 * 1000).unref();
  console.log('⏰ Планировщик напоминаний запущен');
}

module.exports = { startScheduler };
