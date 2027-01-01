-- Валюта, в которой человек смотрит общие суммы
ALTER TABLE "User" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'UZS';

-- С какого счёта оплачено, теперь спрашиваем при оплате. Заранее счёт нужен только тем, что списываются сами
UPDATE "Payment" SET "accountId" = NULL WHERE NOT "auto";
