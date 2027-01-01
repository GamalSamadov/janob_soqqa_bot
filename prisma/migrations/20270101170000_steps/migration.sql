-- Что помощник для этого сделал, по шагам: их видно по нажатию в чате
ALTER TABLE "Message" ADD COLUMN "steps" JSONB;
