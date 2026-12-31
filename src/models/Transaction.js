const { prisma } = require('../database/connection');

const RELATIONS = { category: true, payment: true, goal: true, account: true };
const NEWEST_FIRST = [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];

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

// Доходы, у которых ещё не выбран счёт. Записанные до первого счёта не в счёт: их остаток уже учёл
async function listWithoutAccount(userId) {
  const first = await prisma.account.findFirst({ where: { userId, isActive: true }, orderBy: { id: 'asc' } });
  if (!first) return [];
  return prisma.transaction.findMany({
    where: { userId, accountId: null, type: 'INCOME', createdAt: { gt: first.createdAt } },
    include: RELATIONS,
    orderBy: NEWEST_FIRST,
  });
}

// Суммы за всё время по названиям. Сами записи не читаем: за годы их наберутся тысячи
async function totalsByTitle(userId) {
  const rows = await prisma.$queryRaw`
    SELECT t."type", COALESCE(t."kind", c."kind") AS "kind", p."title" AS "payment", g."title" AS "goal", c."name" AS "category", SUM(t."amount") AS "amount"
    FROM "Transaction" t
    LEFT JOIN "Category" c ON c."id" = t."categoryId"
    LEFT JOIN "Payment" p ON p."id" = t."paymentId"
    LEFT JOIN "Goal" g ON g."id" = t."goalId"
    WHERE t."userId" = ${userId}
    GROUP BY 1, 2, 3, 4, 5`;
  // такой же вид, как у самих записей: дальше с ними работают одни и те же функции
  return rows.map(({ payment, goal, category, ...row }) => ({
    ...row, payment: payment && { title: payment }, goal: goal && { title: goal }, category: category && { name: category },
  }));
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

module.exports = { update, findById, listByUser, listWithoutAccount, totalsByTitle, listForAdmin, lastId };
