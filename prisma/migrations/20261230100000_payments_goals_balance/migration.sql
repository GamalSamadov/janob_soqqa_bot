-- Только добавляет таблицы и поля: прежняя версия сервера продолжит работать с этой базой,
-- пока новая разворачивается, и после отката.

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "userId" INTEGER;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "goalId" INTEGER,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "paymentDue" TEXT,
ADD COLUMN     "paymentId" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "balance" DOUBLE PRECISION,
ADD COLUMN     "balanceAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "reminderTime" SET DEFAULT '20:00';

-- CreateTable
CREATE TABLE "Payment" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "period" TEXT NOT NULL DEFAULT 'month',
    "dueDay" INTEGER NOT NULL,
    "nextDue" TEXT NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "remindedOn" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Goal" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payment_userId_isActive_idx" ON "Payment"("userId", "isActive");

-- CreateIndex
CREATE INDEX "Goal_userId_idx" ON "Goal"("userId");

-- CreateIndex
CREATE INDEX "Category_userId_idx" ON "Category"("userId");

-- CreateIndex
CREATE INDEX "Transaction_paymentId_idx" ON "Transaction"("paymentId");

-- CreateIndex
CREATE INDEX "Transaction_goalId_idx" ON "Transaction"("goalId");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "Goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Перенос данных ────────────────────────────────────────────

-- Нужды и желания → группы новой версии
UPDATE "Category" SET "kind" = CASE
  WHEN "type" = 'INCOME' THEN 'income'
  WHEN "type" = 'SAVING' THEN 'goal'
  WHEN "name" = 'Дом и счета' THEN 'fixed'
  WHEN "kind" = 'need' THEN 'vital'
  ELSE 'extra'
END;

UPDATE "Transaction" AS t SET "kind" = c."kind" FROM "Category" AS c WHERE c."id" = t."categoryId";

UPDATE "Transaction" SET "kind" = CASE "type"
  WHEN 'INCOME' THEN 'income'
  WHEN 'SAVING' THEN 'goal'
  ELSE 'extra'
END
WHERE "kind" IS NULL;

-- Новые общие категории. В пустую базу их добавит prisma/seed.js
INSERT INTO "Category" ("name", "emoji", "type", "kind", "color", "description", "keywords", "sortOrder", "updatedAt")
SELECT n.*, CURRENT_TIMESTAMP
FROM (VALUES
  ('Семья', '👪', 'EXPENSE'::"TxType", 'vital', '#FFEDD5', 'Маме, жене, мужу, детям', 'мам, пап, жен, муж, семь, родител, дочер, дочк, сын, ребен, детск, oila, onam, xotin', 1),
  ('Бензин', '⛽', 'EXPENSE'::"TxType", 'vital', '#E0F2FE', 'Заправка машины', 'бензин, заправ, метан, пропан, азс, benzin', 2),
  ('Для себя', '🙂', 'EXPENSE'::"TxType", 'vital', '#DCFCE7', 'Нужные вещи для себя', 'себе, себя, стриж, парикмахер, барбер, гигиен', 3),
  ('Мелочи', '🥤', 'EXPENSE'::"TxType", 'extra', '#FEF3C7', 'Энергетики, напитки, сладкое', 'энергетик, напит, снек, сладк, шоколад, морожен, сигарет', 9),
  ('Инвестиции', '📈', 'SAVING'::"TxType", 'invest', '#E0E7FF', 'Деньги, которые работают', 'инвест, акци, облигац, крипт, биткоин, золот, недвижим', 16)
) AS n ("name", "emoji", "type", "kind", "color", "description", "keywords", "sortOrder")
WHERE EXISTS (SELECT 1 FROM "Category")
  AND NOT EXISTS (SELECT 1 FROM "Category" AS c WHERE c."name" = n."name");

-- Единственная цель из профиля → таблица целей, вместе с накопленным
INSERT INTO "Goal" ("userId", "title", "amount", "updatedAt")
SELECT "id", COALESCE(NULLIF(TRIM("goalTitle"), ''), 'Моя цель'), "goalAmount", CURRENT_TIMESTAMP
FROM "User"
WHERE "goalAmount" > 0;

UPDATE "Transaction" AS t SET "goalId" = g."id"
FROM "Goal" AS g
WHERE g."userId" = t."userId" AND t."type" = 'SAVING';

-- Вечерний вопрос по умолчанию теперь в 20:00. Кто выбрал своё время, у того оно остаётся
UPDATE "User" SET "reminderTime" = '20:00' WHERE "reminderTime" = '21:00';
