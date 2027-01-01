import { HandCoins } from 'lucide-react';
import { useApp } from './context';
import { convert, dueLabel, short, shown } from './format';
import { t } from './i18n';
import { Amount, Bar, Card, Money } from './ui';

// lent — деньги, которые должны нам
export const openDebts = ({ debts }, lent = false) => debts.filter((debt) => debt.lent === lent && !debt.done);

// Слова о долге: свой он или чужой, а если за работу (earned), то его не возвращают, а платят
export const wordsFor = ({ lent, earned }) => (lent ? { ...t.debts.lent, ...(earned && t.debts.earned) } : t.debts.mine);

// Сколько всего осталось вернуть. Другие валюты посчитаны по курсу, поэтому сумма приблизительная
export function owed({ debts, rates }, lent) {
  const open = openDebts({ debts }, lent);
  return {
    value: open.reduce((sum, { left, currency }) => sum + convert(left, currency, shown, rates), 0),
    before: open.some(({ currency }) => currency !== shown) ? '≈ ' : '',
  };
}

// «просрочен на 2 дня», «отдать 15 января», «вернут 15 января»
export function dueText(debt, today) {
  return debt.due < today ? dueLabel(debt.due, today) : wordsFor(debt).due(dueLabel(debt.due, today));
}

// Деньги, данные в долг, стоят среди карт
export function LentCard({ debt, photo }) {
  const { state: { today, rates } } = useApp();
  const { title, left, currency, due, picture } = debt;
  return (
    <Card title={title} Icon={HandCoins} picture={picture} photo={photo} className="lent">
      <Money value={left} currency={currency} />
      <>
        <span className={due && due < today ? 'danger' : ''}>{due ? dueText(debt, today) : wordsFor(debt).more}</span>
        {!due && currency !== shown && <Money value={convert(left, currency, shown, rates)} currency={shown} before="≈ " />}
      </>
    </Card>
  );
}

export function DebtList({ debts }) {
  const { state: { today }, open } = useApp();
  return (
    <section className="card">
      {debts.map((debt) => {
        const { id, title, amount, left, currency, due, done } = debt;
        const part = !done && left < amount;
        const late = !done && due && due < today;
        const details = [part && t.debtWas(short(amount, currency)), !done && due && dueText(debt, today)].filter(Boolean).join(', ');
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
