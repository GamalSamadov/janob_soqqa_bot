const { prisma } = require('../database/connection');

function listByUser(userId) {
  return prisma.fact.findMany({ where: { userId }, orderBy: { id: 'asc' } });
}

function create(data) {
  return prisma.fact.create({ data });
}

// Возвращает, сколько нашлось: 0 — такого уже нет
async function update(userId, id, data) {
  return (await prisma.fact.updateMany({ where: { id, userId }, data })).count;
}

async function remove(userId, id) {
  return (await prisma.fact.deleteMany({ where: { id, userId } })).count;
}

module.exports = { listByUser, create, update, remove };
