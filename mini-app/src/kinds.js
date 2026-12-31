// Доход и то, куда уходят деньги: те же группы, что в src/core/kinds.js на сервере. Названия — в i18n, поле kinds
export const SPENDING = ['fixed', 'debt', 'vital', 'extra', 'goal', 'invest'];
export const KINDS = ['income', ...SPENDING];

// Деньги пришли, а не ушли. loan — взято в долг, returned — вернули данное: остаток вырос, но это не доход
export const isIncoming = (kind) => ['income', 'loan', 'returned'].includes(kind);

export function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}
