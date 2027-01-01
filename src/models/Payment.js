const { prisma } = require('../database/connection');

function listActive(userId, db = prisma) {
  return db.payment.findMany({ where: { userId, isActive: true }, orderBy: [{ nextDue: 'asc' }, { id: 'asc' }] });
}

function findActive(userId, id) {
  return prisma.payment.findFirst({ where: { id, userId, isActive: true } });
}

function create(data) {
  return prisma.payment.create({ data });
}

function update(id, data) {
  return prisma.payment.update({ where: { id }, data });
}

function markReminded(ids, day) {
  return prisma.payment.updateMany({ where: { id: { in: ids } }, data: { remindedOn: day } });
}

module.exports = { listActive, findActive, create, update, markReminded };
