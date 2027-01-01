const { roundTo } = require('./currency');

// Группы записей: доход, расходы и долги. Названия — в src/i18n.
// type SAVING — деньги не потрачены, а отложены, но из остатка они тоже уходят
const KINDS = {
  income: { type: 'INCOME' },
  loan: { type: 'LOAN' }, // взяли в долг: остаток вырос, но это не доход
  lent: { type: 'LENT' }, // дали в долг: остаток уменьшился, но это не расход
  returned: { type: 'LOAN' }, // вернулось своё: данное в долг, плата за покупку, — это тоже не доход
  fixed: { type: 'EXPENSE' }, // платежи: аренда, школа, подписки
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

// Записи о долге: more его увеличивает, less уменьшает. lent — дали мы, а не нам. earned — должны за работу: когда заплатят, это доход
const debtKinds = ({ lent, earned }) => (lent ? { more: 'lent', less: earned ? 'income' : 'returned' } : { more: 'loan', less: 'debt' });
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

// На что или за что: платёж, цель, категория
function aboutOf(tx, t) {
  return tx.payment?.title || tx.goal?.title || (tx.category && nameOf(tx.category, t)) || null;
}

function titleOf(tx, t) {
  const kind = kindOf(tx);
  if (tx.debt) return t.debtRecords[kind]?.(tx.debt.title) || tx.debt.title;
  const about = aboutOf(tx, t);
  if (kind === 'returned') return about ? `${t.refund}: ${about}` : t.refund;
  return about || t.kinds[kind];
}

// Вернули за покупку или скинули свою долю: это не доход, а меньше трат там же, где сама покупка
const isRefund = (tx) => kindOf(tx) === 'returned' && !tx.debt && Boolean(tx.payment || tx.category);
const groupOf = (tx) => (isRefund(tx) ? (tx.payment && 'fixed') || tx.category.kind : kindOf(tx));
const signed = (tx) => (isRefund(tx) ? -tx.worth : tx.worth);

// worth у записей — сумма в этой же валюте, см. worthOf в currency.js
function sumByKind(rows, currency) {
  const sums = Object.fromEntries([...Object.keys(KINDS), 'frozen'].map((kind) => [kind, 0]));
  for (const row of rows) sums[isFrozen(row) ? 'frozen' : groupOf(row)] += signed(row);
  return Object.fromEntries(Object.entries(sums).map(([kind, sum]) => [kind, roundTo(sum, currency)]));
}

function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}

module.exports = { KINDS, SPENDING, FALLBACK, isIncoming, debtKinds, isAboutDebt, isFrozen, isRefund, kindOf, groupOf, signed, nameOf, aboutOf, titleOf, sumByKind, spentOf };
