const { prisma } = require('../database/connection');

const RELATIONS = { category: true, payment: true, goal: true };
const NEWEST_FIRST = [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];

function create(data) {
  return prisma.transaction.create({ data, include: RELATIONS });
}

function update(id, data) {
  return prisma.transaction.update({ where: { id }, data, include: RELATIONS });
}

function findById(id) {
  return prisma.transaction.findUnique({ where: { id }, include: RELATIONS });
}

function listByUser(userId, { from, to }) {
  return prisma.transaction.findMany({
    where: { userId, date: { gte: from, lte: to } },
    include: RELATIONS,
    orderBy: NEWEST_FIRST,
  });
}

async function sumByType(where) {
  const rows = await prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true } });
  return Object.fromEntries(rows.map((r) => [r.type, r._sum.amount || 0]));
}

// Суммы за всё время по названиям (те же, что в titleOf). Сами записи не читаем: за годы их наберутся тысячи
function totalsByTitle(userId) {
  return prisma.$queryRaw`
    SELECT t."type", COALESCE(t."kind", c."kind") AS "kind", COALESCE(p."title", g."title", c."name") AS "title", SUM(t."amount") AS "amount"
    FROM "Transaction" t
    LEFT JOIN "Category" c ON c."id" = t."categoryId"
    LEFT JOIN "Payment" p ON p."id" = t."paymentId"
    LEFT JOIN "Goal" g ON g."id" = t."goalId"
    WHERE t."userId" = ${userId}
    GROUP BY 1, 2, 3`;
}

function listForAdmin({ from, to, type, categoryId, userId, search, limit = 500 } = {}) {
  const where = {};
  if (from || to) where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (type) where.type = type;
  if (categoryId) where.categoryId = categoryId;
  if (userId) where.userId = userId;
  if (search) where.note = { contains: search, mode: 'insensitive' };
  return prisma.transaction.findMany({
    where,
    include: { ...RELATIONS, user: true },
    orderBy: NEWEST_FIRST,
    take: limit,
  });
}

function lastId() {
  return prisma.transaction.findFirst({ orderBy: { id: 'desc' }, select: { id: true } });
}

module.exports = { create, update, findById, listByUser, sumByType, totalsByTitle, listForAdmin, lastId };
