const { prisma } = require('../database/connection');

// Цели вместе с тем, сколько на них уже отложено
async function listByUser(userId) {
  const [goals, sums] = await Promise.all([
    prisma.goal.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
    prisma.transaction.groupBy({ by: ['goalId'], where: { userId, goalId: { not: null } }, _sum: { amount: true } }),
  ]);
  const saved = new Map(sums.map((s) => [s.goalId, s._sum.amount || 0]));
  return goals.map((goal) => ({ ...goal, saved: saved.get(goal.id) || 0 }));
}

function findActive(userId, id) {
  return prisma.goal.findFirst({ where: { id, userId, doneAt: null } });
}

function create(data) {
  return prisma.goal.create({ data });
}

function update(id, data) {
  return prisma.goal.update({ where: { id }, data });
}

// Вместе с целью удаляются и её пополнения: деньги возвращаются в остаток
function remove(id) {
  return prisma.goal.delete({ where: { id } });
}

module.exports = { listByUser, findActive, create, update, remove };
