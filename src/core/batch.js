// Всё, что появилось из одного сообщения боту: показать вместе и отменить вместе
const { prisma } = require('../database/connection');
const Account = require('../models/Account');
const { RELATIONS } = require('../models/Transaction');
const ledger = require('./ledger');

const BY_ID = { orderBy: { id: 'asc' } };

async function listBatch(user, batch, db = prisma) {
  const where = { userId: user.id, batch };
  const [record, transfer, account, payment, goal, debt] = await Promise.all([
    db.transaction.findMany({ where, include: RELATIONS, ...BY_ID }),
    db.transfer.findMany({ where, include: { from: true, to: true }, ...BY_ID }),
    db.account.findMany({ where: { ...where, isActive: true }, ...BY_ID }),
    db.payment.findMany({ where: { ...where, isActive: true }, ...BY_ID }),
    db.goal.findMany({ where, ...BY_ID }),
    db.debt.findMany({ where, ...BY_ID }),
  ]);
  return { record, transfer, account, payment, goal, debt };
}

// Возвращает то, что удалено. Счёт, платёж, цель или долг, которыми уже успели воспользоваться, остаются
function removeBatch(user, batch) {
  return prisma.$transaction(async (db) => {
    const made = await listBatch(user, batch, db);
    for (const { id } of made.record) await ledger.remove(user, id, { db });
    const where = { userId: user.id, batch };
    const unused = { ...where, transactions: { none: {} } };
    await db.transfer.deleteMany({ where });
    await db.payment.deleteMany({ where: unused });
    await db.goal.deleteMany({ where: unused });
    await db.debt.deleteMany({ where: unused });
    const { count } = await db.account.deleteMany({ where: { ...unused, sent: { none: {} }, received: { none: {} } } });
    if (count) await Account.keepMain(user.id, db);

    const left = await listBatch(user, batch, db);
    return Object.fromEntries(Object.entries(made).map(([name, rows]) => [name, rows.filter(({ id }) => !left[name].some((row) => row.id === id))]));
  });
}

module.exports = { listBatch, removeBatch };
