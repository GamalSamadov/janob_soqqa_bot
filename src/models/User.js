const { prisma } = require('../database/connection');
const config = require('../config/default');
const { isValidTimezone } = require('../core/helpers');
const { languageOf } = require('../i18n');

function serialize(user) {
  if (!user) return null;
  const { telegramId, botState, ...rest } = user;
  return { ...rest, telegramId: telegramId.toString() };
}

// timezone присылает приложение: «сегодня» и время напоминаний считаем по часам телефона
async function findOrCreate(tgUser, timezone) {
  const telegramId = BigInt(tgUser.id);
  const profile = {
    firstName: tgUser.first_name || null,
    lastName: tgUser.last_name || null,
    username: tgUser.username || null,
    ...(isValidTimezone(timezone) ? { timezone } : {}),
  };
  return prisma.user.upsert({
    where: { telegramId },
    update: profile,
    create: {
      telegramId,
      timezone: config.timezone,
      reminderTime: config.defaultReminderTime,
      language: languageOf(tgUser.language_code),
      ...profile,
    },
  });
}

function findById(id) {
  return prisma.user.findUnique({ where: { id } });
}

function update(id, data) {
  return prisma.user.update({ where: { id }, data });
}

function addCheckin(user, day, extra = {}) {
  const checkins = Array.isArray(user.checkins) ? user.checkins : [];
  const next = checkins.includes(day) ? checkins : [...checkins, day].sort().slice(-400);
  return prisma.user.update({ where: { id: user.id }, data: { ...extra, checkins: next } });
}

const WITH_PAYMENTS = { payments: { where: { isActive: true }, orderBy: [{ nextDue: 'asc' }, { id: 'asc' }] } };

// Все, кому бот может написать сам: вечерний вопрос, отчёты или платежи
function listForScheduler() {
  return prisma.user.findMany({
    where: { OR: [{ remindersOn: true }, { payments: { some: { isActive: true } } }] },
    include: WITH_PAYMENTS,
  });
}

function findForScheduler(id) {
  return prisma.user.findUnique({ where: { id }, include: WITH_PAYMENTS });
}

function listAll() {
  return prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { transactions: true } } },
  });
}

module.exports = {
  serialize,
  findOrCreate,
  findById,
  update,
  addCheckin,
  listForScheduler,
  findForScheduler,
  listAll,
};
