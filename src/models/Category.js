const { prisma } = require('../database/connection');

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

// Свои категории идут первыми: их пользователь завёл сам, значит, они нужнее
function listFor(userId) {
  return prisma.category.findMany({
    where: { isActive: true, OR: [{ userId: null }, { userId }] },
    orderBy: [{ userId: { sort: 'asc', nulls: 'last' } }, ...ORDER],
  });
}

function listAll() {
  return prisma.category.findMany({
    orderBy: ORDER,
    include: { _count: { select: { transactions: true } } },
  });
}

function findById(id) {
  return prisma.category.findUnique({ where: { id } });
}

function create(data) {
  return prisma.category.create({ data });
}

function remove(id) {
  return prisma.category.delete({ where: { id } });
}

module.exports = { listFor, listAll, findById, create, remove };
