-- Счета в разных валютах, переводы между ними и язык. Только добавляет таблицы и поля: прежняя версия
-- сервера продолжит работать с этой базой, пока новая разворачивается, и после отката.

-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'UZS';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "accountId" INTEGER,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'UZS';

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "accountId" INTEGER,
ADD COLUMN     "batch" INTEGER,
ADD COLUMN     "currency" TEXT,
ADD COLUMN     "value" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isOwner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'ru';

-- CreateTable
CREATE TABLE "Account" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'card',
    "currency" TEXT NOT NULL DEFAULT 'UZS',
    "digits" TEXT,
    "tone" INTEGER NOT NULL DEFAULT 0,
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balanceAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "balanceDay" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "fromId" INTEGER NOT NULL,
    "toId" INTEGER NOT NULL,
    "sent" DOUBLE PRECISION NOT NULL,
    "received" DOUBLE PRECISION NOT NULL,
    "date" TEXT NOT NULL,
    "batch" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rate" (
    "currency" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rate_pkey" PRIMARY KEY ("currency")
);

-- CreateIndex
CREATE INDEX "Account_userId_isActive_idx" ON "Account"("userId", "isActive");

-- CreateIndex
CREATE INDEX "Transfer_userId_date_idx" ON "Transfer"("userId", "date");

-- CreateIndex
CREATE INDEX "Transfer_fromId_idx" ON "Transfer"("fromId");

-- CreateIndex
CREATE INDEX "Transfer_toId_idx" ON "Transfer"("toId");

-- CreateIndex
CREATE INDEX "Transaction_accountId_idx" ON "Transaction"("accountId");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- ── Перенос данных ────────────────────────────────────────────

-- Курсы Центрального банка Узбекистана на 31.12.2026: сервер обновляет их сам, а эти нужны для первого запуска
INSERT INTO "Rate" ("currency", "value", "updatedAt") VALUES
  ('USD', 12303.85, '2026-12-31'),
  ('EUR', 13049.46, '2026-12-31'),
  ('UAH', 271.56, '2026-12-31'),
  ('RUB', 147.66, '2026-12-31'),
  ('TRY', 237.97, '2026-12-31');

-- Владелец — тот, кто первым открыл бота
UPDATE "User" SET "isOwner" = true WHERE "id" = (SELECT MIN("id") FROM "User");

-- Общий остаток становится первым счётом, прежние записи относятся к нему
INSERT INTO "Account" ("userId", "title", "kind", "isMain", "balance", "balanceAt", "balanceDay", "updatedAt")
SELECT "id", 'Мои деньги', 'cash', true, "balance", "balanceAt",
  TO_CHAR("balanceAt" AT TIME ZONE 'UTC' AT TIME ZONE "timezone", 'YYYY-MM-DD'), CURRENT_TIMESTAMP
FROM "User"
WHERE "balance" IS NOT NULL;

UPDATE "Transaction" SET "value" = "amount", "currency" = 'UZS';

UPDATE "Transaction" AS t SET "accountId" = a."id" FROM "Account" AS a WHERE a."userId" = t."userId";

-- Общие категории узнают и узбекские слова
UPDATE "Category" AS c SET "keywords" = c."keywords" || ', ' || n."words"
FROM (VALUES
  ('Семья', 'otam, ayol, erim, bola, farzand, qizim, o‘g‘lim, ukam, opam, akam'),
  ('Бензин', 'metan, propan, zapravka, yoqilg‘i'),
  ('Продукты', 'bozor, do‘kon, go‘sht, sabzavot, meva, sut, supermarket, korzinka, makro'),
  ('Для себя', 'o‘zim, sartarosh, soch'),
  ('Транспорт', 'metro, avtobus, mashina, parkovka'),
  ('Здоровье и спорт', 'shifokor, doktor, klinika, tish, sport, zal'),
  ('Образование', 'kurs, kitob, maktab, o‘qish, repetitor, universitet, bog‘cha'),
  ('Дом и счета', 'kommunal, svet, gaz, suv, internet, telefon, aloqa'),
  ('Кафе и рестораны', 'kafe, restoran, tushlik, nonushta, lavash, osh, somsa, burger, pitsa'),
  ('Мелочи', 'energetik, shirinlik, shokolad, muzqaymoq, sigaret'),
  ('Покупки', 'oyoq, xarid, texnika'),
  ('Развлечения', 'kino, o‘yin, konsert, obuna'),
  ('Подарки и помощь', 'to‘y, yordam, bayram'),
  ('Другое', 'boshqa'),
  ('Зарплата', 'avans, premiya'),
  ('Фриланс и проекты', 'frilans, buyurtma, loyiha, mijoz'),
  ('Бизнес и продажи', 'biznes, savdo, sotdim, foyda, keshbek, foiz'),
  ('Другие доходы', 'boshqa, qaytardi, qarz'),
  ('Копилка', 'jamg‘arma, yig‘dim, omonat, depozit'),
  ('Инвестиции', 'investitsiya, aksiya, kripto, bitkoin, oltin')
) AS n ("name", "words")
WHERE c."userId" IS NULL AND c."name" = n."name";
