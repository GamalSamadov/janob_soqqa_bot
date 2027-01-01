-- Замороженное помнит, из какого дохода оно взято: исправят или удалят доход — изменится и оно
ALTER TABLE "Transaction" ADD COLUMN "incomeId" INTEGER;
CREATE INDEX "Transaction_incomeId_idx" ON "Transaction"("incomeId");
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_incomeId_fkey" FOREIGN KEY ("incomeId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Должны за работу или товар: когда заплатят, это доход, а не возврат своего
ALTER TABLE "Debt" ADD COLUMN "earned" BOOLEAN NOT NULL DEFAULT false;

-- Деньги прошли мимо его счетов: платил кто-то другой, удержали из залога, наличные, о которых он не рассказывал
ALTER TABLE "Transaction" ADD COLUMN "outside" BOOLEAN NOT NULL DEFAULT false;
