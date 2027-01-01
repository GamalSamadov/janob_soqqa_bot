// Доход и то, куда уходят деньги: те же группы, что в src/core/kinds.js на сервере. Названия — в i18n, поле kinds
export const SPENDING = ['fixed', 'debt', 'vital', 'extra', 'goal', 'invest'];
export const KINDS = ['income', ...SPENDING];

// Деньги пришли, а не ушли. loan — взято в долг, returned — вернули данное: остаток вырос, но это не доход
export const isIncoming = (kind) => ['income', 'loan', 'returned'].includes(kind);

// Счёт, который ведёт сама онлайн-школа: см. src/core/school.js на сервере
export const SCHOOL = 'school';

// Замороженное под цели ещё не потрачено, но ушло туда же
export const sumOf = (sums, kind) => sums[kind] + (kind === 'goal' ? sums.frozen : 0);

export function spentOf(sums) {
  return SPENDING.reduce((total, kind) => total + sums[kind], 0);
}
