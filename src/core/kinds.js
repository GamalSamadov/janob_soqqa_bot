// Группы записей: доход и пять видов расходов. В этом порядке их показывают приложение и бот, названия — в src/i18n.
// type SAVING — деньги не потрачены, а отложены, но из остатка они тоже уходят
const KINDS = {
  income: { type: 'INCOME' },
  fixed: { type: 'EXPENSE' }, // регулярные: аренда, школа, подписки
  vital: { type: 'EXPENSE' }, // без чего не прожить: семья, бензин, продукты
  extra: { type: 'EXPENSE' }, // можно и не тратить: кафе, энергетики
  goal: { type: 'SAVING' }, // крупные покупки, на которые копим
  invest: { type: 'SAVING' },
};

const SPENDING = ['fixed', 'vital', 'extra', 'goal', 'invest'];
const FALLBACK = { INCOME: 'income', EXPENSE: 'extra', SAVING: 'goal' };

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
  return tx.payment?.title || tx.goal?.title || (tx.category && nameOf(tx.category, t)) || t.kinds[kindOf(tx)];
}

function sumByKind(rows) {
  const sums = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, 0]));
  for (const row of rows) sums[kindOf(row)] += row.amount;
  return sums;
}

function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}

module.exports = { KINDS, SPENDING, FALLBACK, kindOf, nameOf, titleOf, sumByKind, spentOf };
