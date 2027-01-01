const { prisma } = require('../database/connection');
const config = require('../config/default');
const { isValidTimezone } = require('../core/helpers');
const { languageOf } = require('../i18n');

function serialize(user) {
  if (!user) return null;
  const { telegramId, botState, ...rest } = user;
  return { ...rest, telegramId: telegramId.toString() };
}

// Кому открыт бот, см. allowedIds в config/default.js
const allowed = () => (config.allowedIds.length ? { telegramId: { in: config.allowedIds.map(BigInt) } } : { isOwner: true });

async function isAllowed(telegramId) {
  if (config.allowedIds.length) return config.allowedIds.includes(String(telegramId));
  return (await prisma.user.count({ where: { telegramId, ...allowed() } })) > 0;
}

// Вернёт null, если человеку сюда нельзя: чужих в базе не заводим.
// timezone присылает приложение: «сегодня» и время напоминаний считаем по часам телефона
async function signIn(tgUser, timezone) {
  const telegramId = BigInt(tgUser.id);
  if (!(await isAllowed(telegramId))) return null;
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

const OPEN_DEBTS = { closedAt: null, due: { not: null } };
// facts — знает ли помощник, чем человек зарабатывает
const WITH_DUES = { payments: { where: { isActive: true } }, debts: { where: OPEN_DEBTS }, facts: { where: { about: { in: ['income', 'business'] } }, take: 1 } };

// Все, кому бот может написать сам: вечерний вопрос, отчёты, платежи или долги
function listForScheduler() {
  return prisma.user.findMany({
    where: { ...allowed(), OR: [{ remindersOn: true }, { payments: { some: { isActive: true } } }, { debts: { some: OPEN_DEBTS } }] },
    include: WITH_DUES,
  });
}

function findForScheduler(id) {
  return prisma.user.findUnique({ where: { id }, include: WITH_DUES });
}

function listAll() {
  return prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { transactions: true } } },
  });
}

module.exports = {
  serialize,
  signIn,
  findById,
  update,
  addCheckin,
  listForScheduler,
  findForScheduler,
  listAll,
};
