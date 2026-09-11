const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function connectDatabase() {
  await prisma.$connect();
  await Promise.all(Array.from({ length: 4 }, () => prisma.$queryRaw`SELECT 1`));
  console.log('🗄  База данных подключена (Neon PostgreSQL)');
}

async function disconnectDatabase() {
  await prisma.$disconnect();
}

module.exports = { prisma, connectDatabase, disconnectDatabase };
