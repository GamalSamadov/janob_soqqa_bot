-- Профиль: где он сейчас, если по телефону этого не видно, и когда приходил последний совет, как заработать больше. Только добавляет
ALTER TABLE "User" ADD COLUMN     "country" TEXT,
ADD COLUMN     "countryZone" TEXT,
ADD COLUMN     "lastIdea" TEXT;
