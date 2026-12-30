const { PrismaClient } = require('@prisma/client');

// База может отвечать не сразу после перезапуска или сна: на первую транзакцию даём больше времени
const prisma = new PrismaClient({ transactionOptions: { maxWait: 10000, timeout: 15000 } });

async function connectDatabase() {
  await prisma.$connect();
  await Promise.all(Array.from({ length: 4 }, () => prisma.$queryRaw`SELECT 1`));
  console.log('🗄  База данных подключена');
}

async function disconnectDatabase() {
  await prisma.$disconnect();
}

module.exports = { prisma, connectDatabase, disconnectDatabase };
