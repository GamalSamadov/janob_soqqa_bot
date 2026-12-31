const { prisma } = require('../database/connection');

// Основной счёт первый: на него записываем, если другой не назвали. Остальные по порядку карт на главном экране
const MAIN_FIRST = [{ isMain: 'desc' }, { position: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];

// Остаток = сколько назвал пользователь + всё, что пришло и ушло с того момента.
// Запись задним числом остаток не меняет: эти деньги ушли раньше, чем их пересчитали
function listWithBalance(userId, db = prisma) {
  return db.$queryRaw`
    SELECT a."id", a."title", a."kind", a."currency", a."digits", a."tone", a."position", a."isMain", a."balance" + COALESCE(SUM(m."value"), 0) AS "balance",
      (SELECT p."id" FROM "Picture" p WHERE p."accountId" = a."id") AS "picture"
    FROM "Account" a
    LEFT JOIN (
      SELECT "accountId", "date", "createdAt", CASE WHEN "type" IN ('INCOME', 'LOAN') THEN "value" ELSE -"value" END AS "value"
      FROM "Transaction" WHERE "userId" = ${userId}
      UNION ALL SELECT "fromId", "date", "createdAt", -"sent" FROM "Transfer" WHERE "userId" = ${userId}
      UNION ALL SELECT "toId", "date", "createdAt", "received" FROM "Transfer" WHERE "userId" = ${userId}
    ) m ON m."accountId" = a."id"
      AND (m."date" > a."balanceDay" OR (m."date" = a."balanceDay" AND m."createdAt" > a."balanceAt"))
    WHERE a."userId" = ${userId} AND a."isActive"
    GROUP BY a."id"
    ORDER BY a."isMain" DESC, a."position" NULLS LAST, a."id"`;
}

function listActive(userId, db = prisma) {
  return db.account.findMany({ where: { userId, isActive: true }, orderBy: MAIN_FIRST });
}

function findActive(userId, id, db = prisma) {
  return db.account.findFirst({ where: { id, userId, isActive: true } });
}

// Основной счёт. Когда его закрывают, вместо него становится самый первый из оставшихся
function findMain(userId, db = prisma) {
  return db.account.findFirst({ where: { userId, isActive: true }, orderBy: MAIN_FIRST });
}

async function setMain(userId, id, db = prisma) {
  await db.account.updateMany({ where: { userId, isMain: true }, data: { isMain: false } });
  await db.account.update({ where: { id }, data: { isMain: true } });
}

// Основного счёта больше нет — им становится следующий
async function keepMain(userId, db = prisma) {
  const next = await findMain(userId, db);
  if (next && !next.isMain) await setMain(userId, next.id, db);
}

function count(userId, db = prisma) {
  return db.account.count({ where: { userId } });
}

module.exports = { listWithBalance, listActive, findActive, findMain, setMain, keepMain, count };
