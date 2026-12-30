// Доход и пять видов расходов: те же группы, что в src/core/kinds.js на сервере
export const KIND_LABEL = {
  income: 'Доход',
  fixed: 'Платежи',
  vital: 'Важное',
  extra: 'Необязательное',
  goal: 'Цели',
  invest: 'Инвестиции',
};

export const KINDS = Object.keys(KIND_LABEL);
export const SPENDING = KINDS.filter((kind) => kind !== 'income');

export function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}
