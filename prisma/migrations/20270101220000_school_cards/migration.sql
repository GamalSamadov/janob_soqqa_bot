-- Отдельного счёта у онлайн-школы больше нет: заработанное приходит прямо на карты человека (src/core/school.js)
ALTER TABLE "School"
    ADD COLUMN "profit" DOUBLE PRECISION,
    ADD COLUMN "lastId" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "cards" JSONB NOT NULL DEFAULT '{}',
    ADD COLUMN "off" BOOLEAN NOT NULL DEFAULT false,
    ALTER COLUMN "accountId" DROP NOT NULL,
    ALTER COLUMN "profitFrom" DROP NOT NULL,
    DROP CONSTRAINT "School_accountId_fkey";

DROP INDEX "School_accountId_key";

-- Сначала сохраняем всё, что с этим счётом связано: отсюда его можно вернуть таким же, как был
CREATE TABLE "SchoolBefore" (
    "name" TEXT NOT NULL,
    "row" JSONB NOT NULL
);

INSERT INTO "SchoolBefore" ("name", "row")
SELECT 'School', to_jsonb(s) FROM "School" s
UNION ALL SELECT 'Account', to_jsonb(a) FROM "Account" a JOIN "School" s ON s."accountId" = a."id"
UNION ALL SELECT 'Transaction', to_jsonb(x) FROM "Transaction" x JOIN "School" s ON s."accountId" = x."accountId"
UNION ALL SELECT 'Transfer', to_jsonb(x) FROM "Transfer" x JOIN "School" s ON s."accountId" IN (x."fromId", x."toId")
UNION ALL SELECT 'Picture', to_jsonb(p) FROM "Picture" p JOIN "School" s ON s."accountId" = p."accountId";

-- Забранное оттуда — это доход там, куда деньги пришли, а возвращённое — наоборот
INSERT INTO "Transaction" ("userId", "type", "kind", "categoryId", "accountId", "currency", "value", "amount", "date", "source", "batch", "createdAt")
SELECT x."userId", 'INCOME'::"TxType", 'income', (SELECT MAX(i."categoryId") FROM "Transaction" i WHERE i."accountId" = s."accountId"),
    own."id", own."currency", moved."value", ROUND((moved."value" * COALESCE(rate."value", 1))::NUMERIC), x."date", 'school', x."batch", x."createdAt"
FROM "School" s
JOIN "Transfer" x ON s."accountId" IN (x."fromId", x."toId")
JOIN "Account" own ON own."id" IN (x."fromId", x."toId") AND own."id" <> s."accountId"
CROSS JOIN LATERAL (SELECT CASE WHEN x."toId" = own."id" THEN x."received" ELSE -x."sent" END AS "value") moved
LEFT JOIN "Rate" rate ON rate."currency" = own."currency";

-- Отложенное на цель из забранных денег — теперь из этого дохода
UPDATE "Transaction" f SET "incomeId" = i."id" FROM "Transaction" i
WHERE i."userId" = f."userId" AND i."batch" = f."batch" AND i."source" = 'school' AND i."type" = 'INCOME'
    AND f."source" = 'school' AND f."goalId" IS NOT NULL AND f."incomeId" IS NULL;

-- Остальное, что он заработал и ещё не забрал, программа запишет на карты сама, как только школа ответит.
-- Прежняя версия, пока её не остановили, без этого счёта ничего записать не может
DELETE FROM "Transaction" x USING "School" s WHERE x."accountId" = s."accountId";
DELETE FROM "Account" a USING "School" s WHERE a."id" = s."accountId";
