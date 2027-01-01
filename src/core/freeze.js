// Заморозить деньги под цель: они остаются на счёте, но из свободных уходят. Помощник делает это сам, как только приходит доход
const { prisma } = require('../database/connection');
const { BASE, convert, roundTo } = require('./currency');
const { ratesOf } = require('./rates');
const { accountsOf } = require('./accounts');
const ledger = require('./ledger');
const { outlookOf } = require('./outlook');

const SMALLEST = 0.01; // доля цели, меньше которой откладывать незачем. Из школы доход приходит понемногу, но часто: там и мелочь складывается в цель

// 487,23 → 480: так сумму проще и сказать, и запомнить
function neat(value, currency) {
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return roundTo(Math.floor(value / step) * step, currency);
}

// incomes — записи о доходе, про которые уже известно, на какой счёт пришли деньги. Откладывает на самую важную цель, на которую их ещё не хватает:
// только свободное и не больше выбранной доли того, что пришло. Возвращает запись или null, если свободного нет.
// Из одного дохода откладываем один раз, даже если о нём ответили дважды: и в боте, и в приложении.
// isPart — это то, что прибавилось к прежнему доходу (см. school.js): тогда и отложенное прибавляется к прежнему
async function freezeIncome(user, incomes, { isPart = false, ...options } = {}) {
  if (!user.freezePercent || !incomes.length) return null;
  const { db = prisma } = options;
  const [{ free, goals, currency }, rates, accounts] = await Promise.all([outlookOf(user, db), ratesOf(db), accountsOf(user, db)]);
  const account = accounts.find(({ id }) => id === incomes.at(-1).accountId);
  if (!account) return null;
  const inOwn = (value, from) => convert(value, from, account.currency, rates);
  // на цель в сумах откладывали доллары: последние сумы меньше цента, и отложить их нельзя
  const goal = goals.find(({ left, currency: own }) => inOwn(left, own) > 0);
  if (!goal) return null;

  const came = incomes.filter(({ accountId }) => accountId === account.id).reduce((sum, { value }) => sum + value, 0);
  const left = inOwn(goal.left, goal.currency);
  const most = Math.min(inOwn(free, currency), (came * user.freezePercent) / 100, account.balance);
  const isTiny = most < inOwn(goal.amount, goal.currency) * SMALLEST && incomes.at(-1).source !== 'school';
  if (!(most > 0) || isTiny) return null;
  // всё, чего не хватает цели, — без округления: иначе останутся копейки
  const sum = most >= left ? { amount: goal.left, currency: goal.currency } : { amount: neat(most, account.currency), currency: account.currency };
  const incomeId = incomes.at(-1).id;
  const before = await db.transaction.findFirst({ where: { incomeId, goalId: isPart ? goal.id : undefined } });
  if (before && !isPart) return null;
  const row = await ledger.record(user, { kind: 'goal', goalId: goal.id, accountId: account.id, ...sum }, { ...options, incomeId });
  if (!before) return row;
  await db.transaction.delete({ where: { id: row.id } });
  return db.transaction.update({ where: { id: before.id }, data: { value: roundTo(before.value + row.value, row.currency), amount: roundTo(before.amount + row.amount, BASE) } });
}

module.exports = { freezeIncome };
