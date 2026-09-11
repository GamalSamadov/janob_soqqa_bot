const { prisma } = require('../database/connection');
const config = require('../config/default');

function serialize(user) {
  if (!user) return null;
  const { telegramId, botState, ...rest } = user;
  return { ...rest, telegramId: telegramId.toString() };
}

async function findOrCreate(tgUser) {
  const telegramId = BigInt(tgUser.id);
  const profile = {
    firstName: tgUser.first_name || null,
    lastName: tgUser.last_name || null,
    username: tgUser.username || null,
  };
  return prisma.user.upsert({
    where: { telegramId },
    update: profile,
    create: {
      telegramId,
      ...profile,
      timezone: config.timezone,
      reminderTime: config.defaultReminderTime,
    },
  });
}

function findByTelegramId(telegramId) {
  return prisma.user.findUnique({ where: { telegramId: BigInt(telegramId) } });
}

function findById(id) {
  return prisma.user.findUnique({ where: { id } });
}

function update(id, data) {
  return prisma.user.update({ where: { id }, data });
}

function setState(id, botState) {
  return prisma.user.update({ where: { id }, data: { botState } });
}

function addCheckin(user, day, extra = {}) {
  const checkins = Array.isArray(user.checkins) ? user.checkins : [];
  const next = checkins.includes(day) ? checkins : [...checkins, day].sort().slice(-400);
  return prisma.user.update({ where: { id: user.id }, data: { ...extra, checkins: next } });
}

function listWithReminders() {
  return prisma.user.findMany({ where: { remindersOn: true } });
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
  findByTelegramId,
  findById,
  update,
  setState,
  addCheckin,
  listWithReminders,
  listAll,
};
