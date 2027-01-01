const { Prisma } = require('@prisma/client');
const { prisma } = require('../database/connection');
const { roundTo } = require('../core/currency');

// amount — сколько всего взято или дано, left — сколько осталось вернуть, before — та часть, что была до первой записи.
// Всё в валюте долга
async function list(where, db) {
  const rows = await db.$queryRaw`
    SELECT d."id", d."title", d."lent", d."earned", d."currency", d."due", d."remindedOn", d."closedAt", d."position", d."amount" AS "before",
      (SELECT p."id" FROM "Picture" p WHERE p."debtId" = d."id") AS "picture",
      COALESCE(SUM(t."debtValue") FILTER (WHERE t."kind" IN ('loan', 'lent')), 0) AS "more",
      COALESCE(SUM(t."debtValue") FILTER (WHERE t."kind" NOT IN ('loan', 'lent')), 0) AS "less",
      COUNT(t."id")::int AS "records"
    FROM "Debt" d
    LEFT JOIN "Transaction" t ON t."debtId" = d."id"
    WHERE ${where}
    GROUP BY d."id"
    ORDER BY d."due" NULLS LAST, d."id"`;
  return rows.map(({ more, less, ...debt }) => {
    const amount = roundTo(debt.before + more, debt.currency);
    return { ...debt, amount, left: Math.max(0, roundTo(amount - less, debt.currency)) };
  });
}

// Сначала те, у которых раньше срок
function listByUser(userId, db = prisma) {
  return list(Prisma.sql`d."userId" = ${userId}`, db);
}

// mine — кому должен пользователь, lent — кто должен ему
async function listOpen(userId, db = prisma) {
  const open = (await listByUser(userId, db)).filter((debt) => !debt.closedAt);
  return { mine: open.filter(({ lent }) => !lent), lent: open.filter(({ lent }) => lent) };
}

async function find(userId, id, db = prisma) {
  const [debt] = await list(Prisma.sql`d."userId" = ${userId} AND d."id" = ${id}`, db);
  return debt || null;
}

// Пока одна запись меняет долг, другая ждёт: двойное нажатие не вернёт его дважды
async function lock(userId, id, db) {
  await db.$queryRaw`SELECT "id" FROM "Debt" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
  return find(userId, id, db);
}

function markReminded(ids, day) {
  return prisma.debt.updateMany({ where: { id: { in: ids } }, data: { remindedOn: day } });
}

module.exports = { listByUser, listOpen, find, lock, markReminded };
