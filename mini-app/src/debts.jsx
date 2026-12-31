import { useApp } from './context';
import { BASE, convert, dueLabel, short } from './format';
import { t } from './i18n';
import { Bar } from './ui';

export const openDebts = ({ debts }) => debts.filter((debt) => !debt.done);

// Сколько всего осталось отдать, в сумах. Другие валюты посчитаны по курсу, поэтому сумма приблизительная
export function owed({ debts, rates }) {
  const open = openDebts({ debts });
  return {
    value: open.reduce((sum, { left, currency }) => sum + convert(left, currency, BASE, rates), 0),
    before: open.some(({ currency }) => currency !== BASE) ? '≈ ' : '',
  };
}

// «просрочен на 2 дня», «отдать 15 января»
export function payBack(due, today) {
  return due < today ? dueLabel(due, today) : t.payBack(dueLabel(due, today));
}

export function DebtList({ debts }) {
  const { state: { today }, open } = useApp();
  return (
    <section className="card">
      {debts.map(({ id, title, amount, left, currency, due, done }) => {
        const part = !done && left < amount;
        const late = !done && due && due < today;
        const details = [part && t.debtWas(short(amount, currency)), !done && due && payBack(due, today)].filter(Boolean).join(', ');
        return (
          <button key={id} type="button" className="row flow" onClick={() => open('debt', { id })}>
            <span className="name">{title}{details && <small className={late ? 'danger' : ''}>{details}</small>}</span>
            <span className="number">{short(done ? amount : left, currency)}</span>
            {part && <Bar share={1 - left / amount} tone="lime" />}
          </button>
        );
      })}
    </section>
  );
}
