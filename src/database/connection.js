const { PrismaClient } = require('@prisma/client');

// База может отвечать не сразу после перезапуска или сна: на первую транзакцию даём больше времени
const prisma = new PrismaClient({ transactionOptions: { maxWait: 10000, timeout: 15000 } });

// db приходит, когда вместе с этим меняется что-то ещё: сохранится либо всё сразу, либо ничего
function atomic(db, work) {
  return db ? work(db) : prisma.$transaction(work);
}

async function connectDatabase() {
  await prisma.$connect();
  await Promise.all(Array.from({ length: 4 }, () => prisma.$queryRaw`SELECT 1`));
  console.log('🗄  База данных подключена');
}

async function disconnectDatabase() {
  await prisma.$disconnect();
}

module.exports = { prisma, atomic, connectDatabase, disconnectDatabase };
