-- Аренда — это платёж, а не долг: взаймы её никто не давал. Помощник, пока не умел платежи на один раз, записывал её в долги.
-- Переносим такие долги в платежи: только заведённые в разговоре (batch < 0), открытые, со сроком, и по которым ещё ничего не отдали

CREATE TEMPORARY TABLE "Misplaced" ON COMMIT DROP AS
SELECT d."id", d."amount" + COALESCE((SELECT SUM(t."debtValue") FROM "Transaction" t WHERE t."debtId" = d."id" AND t."kind" = 'loan'), 0) AS "total"
FROM "Debt" d
WHERE NOT d."lent" AND d."closedAt" IS NULL AND d."due" IS NOT NULL AND d."batch" < 0
  AND d."title" ~* '(аренд|arenda|ijara|ижара|машин|mashina|moshina)' AND d."title" !~* '(кредит|kredit|банк|bank)'
  AND NOT EXISTS (SELECT 1 FROM "Transaction" t WHERE t."debtId" = d."id" AND t."kind" = 'debt');

-- Такой платёж уже есть — остаётся он
INSERT INTO "Payment" ("userId", "title", "amount", "currency", "period", "dueDay", "nextDue", "auto", "isActive", "batch", "updatedAt")
SELECT d."userId", d."title", m."total", d."currency", 'month', RIGHT(d."due", 2)::INTEGER, d."due", FALSE, TRUE, d."batch", CURRENT_TIMESTAMP
FROM "Misplaced" m JOIN "Debt" d ON d."id" = m."id"
WHERE m."total" > 0
  AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."userId" = d."userId" AND p."isActive" AND LOWER(p."title") = LOWER(d."title"));

-- Записи о таком долге уходят вместе с ним: этих денег никто не давал
DELETE FROM "Debt" WHERE "id" IN (SELECT "id" FROM "Misplaced");
