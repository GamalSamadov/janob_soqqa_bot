const { prisma } = require('../database/connection');

// Всё, что нужно, чтобы назвать запись и показать её счёт
const RELATIONS = { category: true, payment: true, goal: true, debt: true, account: true };
const NEWEST_FIRST = [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];

function update(id, data) {
  return prisma.transaction.update({ where: { id }, data, include: RELATIONS });
}

function findById(id) {
  return prisma.transaction.findUnique({ where: { id }, include: RELATIONS });
}

// Сумма записи бывает, что меняется и сама (src/core/school.js): пока запись меняет один, второй ждёт
async function lock(userId, id, db) {
  await db.$queryRaw`SELECT "id" FROM "Transaction" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
  return db.transaction.findFirst({ where: { id, userId }, include: RELATIONS });
}

function listByUser(userId, { from, to }, db = prisma) {
  return db.transaction.findMany({
    where: { userId, date: { gte: from, lte: to } },
    include: RELATIONS,
    orderBy: NEWEST_FIRST,
  });
}

// Деньги пришли, а на какой счёт, ещё не сказали. Записанное до первого счёта не спрашиваем: это уже учтено в его остатке
async function listWithoutAccount(userId, db = prisma) {
  const first = await db.account.findFirst({ where: { userId, isActive: true }, orderBy: { id: 'asc' } });
  if (!first) return [];
  return db.transaction.findMany({
    where: { userId, accountId: null, outside: false, type: { in: ['INCOME', 'LOAN'] }, createdAt: { gt: first.createdAt } },
    include: RELATIONS,
    orderBy: NEWEST_FIRST,
  });
}

// Заработанное, начиная с этого дня. Сначала последнее
function listIncomes(userId, from) {
  return prisma.transaction.findMany({ where: { userId, type: 'INCOME', date: { gte: from } }, include: RELATIONS, orderBy: NEWEST_FIRST });
}

// История всех долгов: что взяли и что отдали
function listForDebts(userId) {
  return prisma.transaction.findMany({ where: { userId, debtId: { not: null } }, include: RELATIONS, orderBy: NEWEST_FIRST });
}

// С какого дня ведутся записи
async function firstDay(userId, db = prisma) {
  return (await db.transaction.findFirst({ where: { userId }, orderBy: { date: 'asc' }, select: { date: true } }))?.date;
}

// Месяцы, в которых есть записи или переводы
async function listMonths(userId) {
  const rows = await prisma.$queryRaw`
    SELECT LEFT("date", 7) AS "month" FROM "Transaction" WHERE "userId" = ${userId}
    UNION SELECT LEFT("date", 7) FROM "Transfer" WHERE "userId" = ${userId}
    ORDER BY 1`;
  return rows.map(({ month }) => month);
}

// Суммы за всё время по названиям. Сами записи не читаем: за годы их наберутся тысячи
async function totalsByTitle(userId) {
  const rows = await prisma.$queryRaw`
    SELECT t."type", COALESCE(t."kind", c."kind") AS "kind", p."title" AS "payment", g."title" AS "goal", g."doneAt", d."title" AS "debt", c."name" AS "category", c."kind" AS "group", t."currency",
      SUM(t."amount") AS "amount", SUM(t."value") AS "value"
    FROM "Transaction" t
    LEFT JOIN "Category" c ON c."id" = t."categoryId"
    LEFT JOIN "Payment" p ON p."id" = t."paymentId"
    LEFT JOIN "Goal" g ON g."id" = t."goalId"
    LEFT JOIN "Debt" d ON d."id" = t."debtId"
    WHERE t."userId" = ${userId}
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9`;
  // такой же вид, как у самих записей: дальше с ними работают одни и те же функции
  return rows.map(({ payment, goal, doneAt, debt, category, group, ...row }) => ({
    ...row,
    payment: payment && { title: payment },
    goal: goal && { title: goal, doneAt },
    debt: debt && { title: debt },
    category: category && { name: category, kind: group },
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

module.exports = { RELATIONS, update, findById, lock, listByUser, listWithoutAccount, listIncomes, listForDebts, firstDay, listMonths, totalsByTitle, listForAdmin, lastId };
