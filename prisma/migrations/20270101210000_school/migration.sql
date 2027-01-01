-- Онлайн-школа человека: её счёт ведёт программа, доход и забранные деньги приходят оттуда сами
CREATE TABLE "School" (
    "userId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "owner" TEXT NOT NULL,
    "profitFrom" DOUBLE PRECISION NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "refused" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "School_pkey" PRIMARY KEY ("userId")
);

CREATE UNIQUE INDEX "School_accountId_key" ON "School"("accountId");

ALTER TABLE "School" ADD CONSTRAINT "School_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "School" ADD CONSTRAINT "School_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
