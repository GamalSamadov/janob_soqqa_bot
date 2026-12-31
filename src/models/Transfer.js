const { prisma } = require('../database/connection');

function listByUser(userId, { from, to }) {
  return prisma.transfer.findMany({
    where: { userId, date: { gte: from, lte: to } },
    include: { from: true, to: true },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });
}

module.exports = { listByUser };
