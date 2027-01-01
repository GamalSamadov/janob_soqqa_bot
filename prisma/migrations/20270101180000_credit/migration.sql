-- Счёт OpenAI: сколько на нём было и сколько потрачено с тех пор
CREATE TABLE "Credit" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "had" DOUBLE PRECISION,
    "spent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isEmpty" BOOLEAN NOT NULL DEFAULT false,
    "told" TEXT,

    CONSTRAINT "Credit_pkey" PRIMARY KEY ("id")
);

-- И сколько ИИ стоил по часам
CREATE TABLE "Spending" (
    "hour" TIMESTAMP(3) NOT NULL,
    "usd" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Spending_pkey" PRIMARY KEY ("hour")
);
