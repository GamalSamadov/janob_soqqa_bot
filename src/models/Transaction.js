const { prisma } = require('../database/connection');

const WITH_CATEGORY = { category: true };

function create(data) {
  return prisma.transaction.create({ data, include: WITH_CATEGORY });
}

function createMany(items) {
  return prisma.transaction.createManyAndReturn({ data: items, include: WITH_CATEGORY });
}

function findById(id) {
  return prisma.transaction.findUnique({ where: { id }, include: WITH_CATEGORY });
}

function update(id, data) {
  return prisma.transaction.update({ where: { id }, data, include: WITH_CATEGORY });
}

function remove(id) {
  return prisma.transaction.delete({ where: { id } });
}

function listByUser(userId, { from, to, limit } = {}) {
  const date = {};
  if (from) date.gte = from;
  if (to) date.lte = to;
  return prisma.transaction.findMany({
    where: { userId, ...(from || to ? { date } : {}) },
    include: WITH_CATEGORY,
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    ...(limit ? { take: limit } : {}),
  });
}

async function savingsTotal(userId) {
  const result = await prisma.transaction.aggregate({
    where: { userId, type: 'SAVING' },
    _sum: { amount: true },
  });
  return result._sum.amount || 0;
}

function listForAdmin({ from, to, type, categoryId, userId, search, afterId, limit = 500 } = {}) {
  const where = {};
  if (from || to) where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (type) where.type = type;
  if (categoryId) where.categoryId = categoryId;
  if (userId) where.userId = userId;
  if (afterId) where.id = { gt: afterId };
  if (search) where.note = { contains: search, mode: 'insensitive' };
  return prisma.transaction.findMany({
    where,
    include: { category: true, user: true },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: limit,
  });
}

function lastId() {
  return prisma.transaction.findFirst({ orderBy: { id: 'desc' }, select: { id: true } });
}

module.exports = {
  create,
  createMany,
  findById,
  update,
  remove,
  listByUser,
  savingsTotal,
  listForAdmin,
  lastId,
};
