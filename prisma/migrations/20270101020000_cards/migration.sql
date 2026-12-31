-- Свой порядок карт на главном экране и картинка на фоне каждой. Только добавляет: прежняя версия сервера
-- продолжит работать с этой базой, пока новая разворачивается

-- AlterTable
ALTER TABLE "Account" ADD COLUMN "position" INTEGER;

-- AlterTable
ALTER TABLE "Debt" ADD COLUMN "position" INTEGER;

-- CreateTable
CREATE TABLE "Picture" (
    "id" TEXT NOT NULL,
    "accountId" INTEGER,
    "debtId" INTEGER,
    "data" BYTEA,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Picture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Picture_accountId_key" ON "Picture"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "Picture_debtId_key" ON "Picture"("debtId");

-- AddForeignKey
ALTER TABLE "Picture" ADD CONSTRAINT "Picture_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Picture" ADD CONSTRAINT "Picture_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "Debt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
