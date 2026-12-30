import { Check, Plus, Repeat } from 'lucide-react';
import { useApp } from '../context';
import { dayLabel, dueLabel, num } from '../format';
import { Empty, Header, Money, RoundButton } from '../ui';
import { usePay } from '../usePay';

const TIMES_A_MONTH = { week: 52 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 };

export default function Payments() {
  const { state, busy, open } = useApp();
  const { today, payments } = state;
  const pay = usePay();
  const monthly = payments.reduce((sum, { amount, period }) => sum + amount * TIMES_A_MONTH[period], 0);

  return (
    <>
      <Header title="Платежи">
        <RoundButton Icon={Plus} label="Добавить платёж" onClick={() => open('payment')} />
      </Header>
      {payments.length === 0 ? (
        <Empty
          text="Аренда, школа, подписки: всё, что платишь по расписанию. Бот напомнит накануне, в срок и каждый день после, пока не отметишь оплату."
          action="Добавить платёж"
          onAction={() => open('payment')}
        />
      ) : (
        <>
          <p className="total"><Money value={monthly} /> <small>в месяц</small></p>
          <section className="card">
            {payments.map((payment) => (
              <div key={payment.id} className="row">
                {payment.auto
                  ? <span className="mark" title="Списывается само"><Repeat size={18} /></span>
                  : <button type="button" className="mark check" aria-label={`Оплачено: ${payment.title}`} disabled={busy} onClick={() => pay(payment)}><Check size={18} /></button>}
                <button type="button" className="row" onClick={() => open('payment', { payment })}>
                  <span className="name">
                    {payment.title}
                    <small className={payment.nextDue < today ? 'danger' : ''}>{payment.auto ? `спишется ${dayLabel(payment.nextDue)}` : dueLabel(payment.nextDue, today)}</small>
                  </span>
                  <span className="number">{num(payment.amount)}</span>
                </button>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
