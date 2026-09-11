const { prisma } = require('../database/connection');

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

function listActive() {
  return prisma.category.findMany({ where: { isActive: true }, orderBy: ORDER });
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

function update(id, data) {
  return prisma.category.update({ where: { id }, data });
}

function remove(id) {
  return prisma.category.delete({ where: { id } });
}

module.exports = { listActive, listAll, findById, create, update, remove };
