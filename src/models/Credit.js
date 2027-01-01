const { prisma } = require('../database/connection');

const ID = 1;
const UNKNOWN = { had: null, spent: 0, isEmpty: false, told: null };

const get = async () => (await prisma.credit.findUnique({ where: { id: ID } })) || { id: ID, ...UNKNOWN };

const save = (data) => prisma.credit.upsert({ where: { id: ID }, update: data, create: { id: ID, ...data } });

// Раз за это заплачено, деньги на счёте есть. Был пуст — значит, его пополнили, а на сколько, мы не знаем
function spend(usd, hour) {
  return prisma.$transaction([
    prisma.credit.updateMany({ where: { id: ID, isEmpty: true }, data: UNKNOWN }),
    prisma.credit.upsert({ where: { id: ID }, update: { spent: { increment: usd } }, create: { id: ID, spent: usd } }),
    prisma.spending.upsert({ where: { hour }, update: { usd: { increment: usd } }, create: { hour, usd } }),
  ]);
}

const listSpending = (since) => prisma.spending.findMany({ where: { hour: { gte: since } } });

module.exports = { UNKNOWN, get, save, spend, listSpending };
