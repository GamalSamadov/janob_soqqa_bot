-- Снимков в одном сообщении бывает много. Прежняя колонка "photo" пока остаётся: пока идёт выкладка, в неё ещё пишет прошлая версия
ALTER TABLE "Message" ADD COLUMN "photos" BYTEA[] DEFAULT ARRAY[]::BYTEA[];
UPDATE "Message" SET "photos" = ARRAY["photo"] WHERE "photo" IS NOT NULL;
