const { prisma } = require('../database/connection');
const { roundTo } = require('../core/currency');
const { ratesOf } = require('../core/rates');

// Сначала самые важные
const ORDER = [{ position: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];

// Цели вместе с тем, сколько на них уже отложено. Отложенное в другой валюте считаем по сегодняшнему курсу
async function listByUser(userId, db = prisma) {
  const [goals, sums, rates] = await Promise.all([
    db.goal.findMany({ where: { userId }, orderBy: ORDER }),
    db.transaction.groupBy({ by: ['goalId', 'currency'], where: { userId, goalId: { not: null } }, _sum: { amount: true, value: true } }),
    ratesOf(db),
  ]);
  return goals.map((goal) => {
    const saved = sums
      .filter((sum) => sum.goalId === goal.id)
      .reduce((total, { currency, _sum }) => total + (currency === goal.currency ? _sum.value : _sum.amount / rates[goal.currency]), 0);
    return { ...goal, saved: roundTo(saved, goal.currency) };
  });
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
