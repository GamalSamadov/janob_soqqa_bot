const { roundTo } = require('./currency');

// Группы записей: доход, расходы и долги. Названия — в src/i18n.
// type SAVING — деньги не потрачены, а отложены, но из остатка они тоже уходят
const KINDS = {
  income: { type: 'INCOME' },
  loan: { type: 'LOAN' }, // взяли в долг: остаток вырос, но это не доход
  lent: { type: 'LENT' }, // дали в долг: остаток уменьшился, но это не расход
  returned: { type: 'LOAN' }, // вернули то, что давали мы: это тоже не доход
  fixed: { type: 'EXPENSE' }, // регулярные: аренда, школа, подписки
  debt: { type: 'EXPENSE' }, // отдали долг
  vital: { type: 'EXPENSE' }, // без чего не прожить: семья, бензин, продукты
  extra: { type: 'EXPENSE' }, // можно и не тратить: кафе, энергетики
  goal: { type: 'SAVING' }, // крупные покупки, на которые копим
  invest: { type: 'SAVING' },
};

// Куда уходят деньги, в том порядке, в котором это показывают приложение и бот. Замороженное сюда не входит: оно ещё не потрачено
const SPENDING = ['fixed', 'debt', 'vital', 'extra', 'goal', 'invest'];
const FALLBACK = { INCOME: 'income', EXPENSE: 'extra', SAVING: 'goal', LOAN: 'loan', LENT: 'lent' };

// Деньги пришли на счёт, а не ушли с него
const isIncoming = ({ type }) => type === 'INCOME' || type === 'LOAN';

// Записи о долге: more его увеличивает, less уменьшает. lent — дали мы, а не нам
const debtKinds = ({ lent }) => (lent ? { more: 'lent', less: 'returned' } : { more: 'loan', less: 'debt' });
const isAboutDebt = (kind) => ['loan', 'debt', 'lent', 'returned'].includes(kind);

// Отложено на цель, которую ещё не купили: деньги лежат на счёте, но уже не свободны
const isFrozen = ({ goal }) => Boolean(goal && !goal.doneAt);

// Запись без группы могла оставить только прежняя версия сервера
function kindOf(tx) {
  if (KINDS[tx.kind]) return tx.kind;
  return KINDS[tx.category?.kind] ? tx.category.kind : FALLBACK[tx.type];
}

// t — тексты на языке пользователя. Общие категории в базе названы по-русски
function nameOf(category, t) {
  return t.names[category.name] || category.name;
}

function titleOf(tx, t) {
  if (tx.debt) return t.debtRecords[kindOf(tx)](tx.debt.title);
  return tx.payment?.title || tx.goal?.title || (tx.category && nameOf(tx.category, t)) || t.kinds[kindOf(tx)];
}

// worth у записей — сумма в этой же валюте, см. worthOf в currency.js
function sumByKind(rows, currency) {
  const sums = Object.fromEntries([...Object.keys(KINDS), 'frozen'].map((kind) => [kind, 0]));
  for (const row of rows) sums[isFrozen(row) ? 'frozen' : kindOf(row)] += row.worth;
  return Object.fromEntries(Object.entries(sums).map(([kind, sum]) => [kind, roundTo(sum, currency)]));
}

function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}

module.exports = { KINDS, SPENDING, FALLBACK, isIncoming, debtKinds, isAboutDebt, isFrozen, kindOf, nameOf, titleOf, sumByKind, spentOf };
