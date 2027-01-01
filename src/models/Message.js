const { prisma } = require('../database/connection');

// Последние сообщения разговора, старые первыми. photos — вместе со снимками
async function listLast(userId, { take, since, before, photos = false }) {
  const rows = await prisma.message.findMany({
    where: { userId, ...(since && { createdAt: { gte: since } }), ...(before && { id: { lt: before } }) },
    omit: { photos: !photos },
    orderBy: { id: 'desc' },
    take,
  });
  return rows.reverse();
}

// Номер сообщения, которое было перед этим, а без id — самого последнего
async function previous(userId, id) {
  const row = await prisma.message.findFirst({ where: { userId, ...(id && { id: { lt: id } }) }, orderBy: { id: 'desc' }, select: { id: true } });
  return row?.id ?? null;
}

function find(userId, id) {
  return prisma.message.findFirst({ where: { id, userId }, omit: { photos: true } });
}

function create(data) {
  return prisma.message.create({ data });
}

function update(id, data) {
  return prisma.message.update({ where: { id }, data });
}

function remove(id) {
  return prisma.message.delete({ where: { id } });
}

// Ответ, под которым показано всё, что записано вместе. О деньгах из школы помощник говорит сам, и номер у них — от этого же сообщения
function updateBatch(userId, batch, data) {
  return prisma.message.updateMany({ where: { userId, OR: [{ batch }, { id: -batch, role: 'assistant' }] }, data });
}

module.exports = { listLast, previous, find, create, update, remove, updateBatch };
