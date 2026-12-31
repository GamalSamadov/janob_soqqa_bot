import { useApp } from './context';
import { convert, dueLabel, short, shown } from './format';
import { t } from './i18n';
import { Amount, Bar } from './ui';

export const openDebts = ({ debts }) => debts.filter((debt) => !debt.done);

// Сколько всего осталось отдать. Другие валюты посчитаны по курсу, поэтому сумма приблизительная
export function owed({ debts, rates }) {
  const open = openDebts({ debts });
  return {
    value: open.reduce((sum, { left, currency }) => sum + convert(left, currency, shown, rates), 0),
    before: open.some(({ currency }) => currency !== shown) ? '≈ ' : '',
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
            <Amount value={done ? amount : left} currency={currency} />
            {part && <Bar share={1 - left / amount} tone="lime" />}
          </button>
        );
      })}
    </section>
  );
}
