-- Голосом можно завести и счёт, и платёж, и долг. По номеру сообщения бот отменит их вместе с записями.
-- Только добавляет поля: прежняя версия сервера продолжит работать с этой базой, пока новая разворачивается

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "batch" INTEGER;

-- AlterTable
ALTER TABLE "Debt" ADD COLUMN     "batch" INTEGER;

-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "batch" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "batch" INTEGER;
