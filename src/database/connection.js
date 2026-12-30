const { PrismaClient } = require('@prisma/client');

// Neon засыпает без запросов: на первую транзакцию даём время проснуться
const prisma = new PrismaClient({ transactionOptions: { maxWait: 10000, timeout: 15000 } });

async function connectDatabase() {
  await prisma.$connect();
  await Promise.all(Array.from({ length: 4 }, () => prisma.$queryRaw`SELECT 1`));
  console.log('🗄  База данных подключена (Neon PostgreSQL)');
}

async function disconnectDatabase() {
  await prisma.$disconnect();
}

module.exports = { prisma, connectDatabase, disconnectDatabase };
