-- Снимки теперь в "photos". Пока шла прошлая выкладка, что-то могло попасть и в прежнюю колонку
UPDATE "Message" SET "photos" = ARRAY["photo"] WHERE "photo" IS NOT NULL AND cardinality("photos") = 0;
ALTER TABLE "Message" DROP COLUMN "photo";
