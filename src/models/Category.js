const { prisma } = require('../database/connection');

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

// Свои категории идут первыми: их пользователь завёл сам, значит, они нужнее.
// Доход подключённой онлайн-школы записывает программа: выберут его вручную — он посчитается дважды, поэтому его категории здесь нет
function listFor(userId) {
  return prisma.category.findMany({
    where: { isActive: true, OR: [{ userId: null }, { userId }], NOT: { transactions: { some: { source: 'school' } }, user: { school: { off: false } } } },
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

// Общая для всех: её имя в базе всегда по-русски
function findShared(name) {
  return prisma.category.findFirst({ where: { userId: null, name, isActive: true } });
}

function create(data) {
  return prisma.category.create({ data });
}

function remove(id) {
  return prisma.category.delete({ where: { id } });
}

module.exports = { listFor, listAll, findById, findShared, create, remove };
