// Группы записей: доход и пять видов расходов. В этом порядке их показывают приложение и бот.
// type SAVING — деньги не потрачены, а отложены, но из остатка они тоже уходят
const KINDS = {
  income: { label: 'Доход', type: 'INCOME' },
  fixed: { label: 'Платежи', type: 'EXPENSE' }, // регулярные: аренда, школа, подписки
  vital: { label: 'Важное', type: 'EXPENSE' }, // без чего не прожить: семья, бензин, продукты
  extra: { label: 'Необязательное', type: 'EXPENSE' }, // можно и не тратить: кафе, энергетики
  goal: { label: 'Цели', type: 'SAVING' }, // крупные покупки, на которые копим
  invest: { label: 'Инвестиции', type: 'SAVING' },
};

const SPENDING = ['fixed', 'vital', 'extra', 'goal', 'invest'];
const FALLBACK = { INCOME: 'income', EXPENSE: 'extra', SAVING: 'goal' };

// Запись без группы могла оставить только прежняя версия сервера
function kindOf(tx) {
  if (KINDS[tx.kind]) return tx.kind;
  return KINDS[tx.category?.kind] ? tx.category.kind : FALLBACK[tx.type];
}

function titleOf(tx) {
  return tx.payment?.title || tx.goal?.title || tx.category?.name || KINDS[kindOf(tx)].label;
}

function sumByKind(rows) {
  const sums = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, 0]));
  for (const row of rows) sums[kindOf(row)] += row.amount;
  return sums;
}

function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}

module.exports = { KINDS, SPENDING, FALLBACK, kindOf, titleOf, sumByKind, spentOf };
