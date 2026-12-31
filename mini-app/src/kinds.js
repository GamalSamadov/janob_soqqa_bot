// Доход и пять видов расходов: те же группы, что в src/core/kinds.js на сервере. Названия — в i18n, поле kinds
export const SPENDING = ['fixed', 'vital', 'extra', 'goal', 'invest'];
export const KINDS = ['income', ...SPENDING];

export function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}
