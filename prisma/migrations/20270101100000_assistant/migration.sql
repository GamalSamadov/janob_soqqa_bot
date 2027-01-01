-- Помощник: память о человеке, разговор, его имя и голос, важность целей. Только добавляет: прежняя версия сервера
-- продолжит работать с этой базой, пока новая разворачивается

-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "position" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "assistantName" TEXT,
ADD COLUMN     "assistantVoice" TEXT NOT NULL DEFAULT 'male',
ADD COLUMN     "chatFrom" TIMESTAMP(3),
ADD COLUMN     "freezePercent" INTEGER NOT NULL DEFAULT 50;

-- CreateTable
CREATE TABLE "Fact" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "about" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Fact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "spoken" BOOLEAN NOT NULL DEFAULT false,
    "photo" BYTEA,
    "seen" TEXT,
    "receipt" JSONB,
    "batch" INTEGER,
    "undone" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Fact_userId_idx" ON "Fact"("userId");

-- CreateIndex
CREATE INDEX "Message_userId_id_idx" ON "Message"("userId", "id");

-- AddForeignKey
ALTER TABLE "Fact" ADD CONSTRAINT "Fact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
