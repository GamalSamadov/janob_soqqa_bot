const config = require('../config/default');
const User = require('../models/User');
const botController = require('../controllers/botController');
const h = require('./helpers');

const REMINDER_WINDOW_MIN = 180;
let running = false;

function minutes(hm) {
  const [hours, mins] = hm.split(':').map(Number);
  return hours * 60 + mins;
}

async function processUser(user) {
  const today = h.todayStr(user.timezone);
  const now = h.nowHM(user.timezone);
  const late = minutes(now) - minutes(user.reminderTime);
  const checkins = Array.isArray(user.checkins) ? user.checkins : [];

  if (late >= 0 && late <= REMINDER_WINDOW_MIN && user.lastReminderDate !== today) {
    await User.update(user.id, { lastReminderDate: today });
    if (!checkins.includes(today)) await botController.sendDailyReminder(user);
  }

  const reportDue = now >= config.reportTime;
  if (reportDue && h.weekday(today) === 1 && user.lastWeeklyReport !== today) {
    await User.update(user.id, { lastWeeklyReport: today });
    await botController.sendWeeklyReport(user);
  }
  if (reportDue && today.endsWith('-01') && user.lastMonthlyReport !== today) {
    await User.update(user.id, { lastMonthlyReport: today });
    await botController.sendMonthlyReport(user);
  }
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const users = await User.listWithReminders();
    for (const user of users) {
      try {
        await processUser(user);
      } catch (error) {
        if (error?.error_code === 403) {
          await User.update(user.id, { remindersOn: false });
        } else {
          console.error(`⚠️  Рассылка для пользователя ${user.id}:`, error.message);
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
