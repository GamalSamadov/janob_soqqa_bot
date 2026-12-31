-- Деньги, данные в долг. Только добавляет: прежняя версия сервера продолжит работать с этой базой,
-- пока новая разворачивается

-- AlterEnum
ALTER TYPE "TxType" ADD VALUE 'LENT';

-- AlterTable
ALTER TABLE "Debt" ADD COLUMN "lent" BOOLEAN NOT NULL DEFAULT false;
