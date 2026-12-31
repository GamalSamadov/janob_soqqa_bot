import { Check, Plus, Repeat } from 'lucide-react';
import { useApp } from '../context';
import { BASE, convert, dayLabel, dueLabel, short } from '../format';
import { t } from '../i18n';
import { Empty, Header, Money, RoundButton } from '../ui';
import { usePay } from '../usePay';

const TIMES_A_MONTH = { week: 52 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 };

export default function Payments() {
  const { state, busy, open } = useApp();
  const { today, payments, rates } = state;
  const pay = usePay();
  const monthly = payments.reduce((sum, { amount, currency, period }) => sum + convert(amount, currency, BASE, rates) * TIMES_A_MONTH[period], 0);
  const foreign = payments.some(({ currency }) => currency !== BASE);

  return (
    <>
      <Header title={t.tabs.payments}>
        <RoundButton Icon={Plus} label={t.addPayment} onClick={() => open('payment')} />
      </Header>
      {payments.length === 0 ? (
        <Empty text={t.paymentsEmpty} action={t.addPayment} onAction={() => open('payment')} />
      ) : (
        <>
          <p className="total"><Money value={monthly} before={foreign ? '≈ ' : ''} /> <small>{t.perMonth}</small></p>
          <section className="card">
            {payments.map((payment) => (
              <div key={payment.id} className="row">
                {payment.auto
                  ? <span className="mark" title={t.auto}><Repeat size={18} /></span>
                  : <button type="button" className="mark check" aria-label={`${t.paid}: ${payment.title}`} disabled={busy} onClick={() => pay(payment)}><Check size={18} /></button>}
                <button type="button" className="row" onClick={() => open('payment', { payment })}>
                  <span className="name">
                    {payment.title}
                    <small className={payment.nextDue < today ? 'danger' : ''}>{payment.auto ? t.willCharge(dayLabel(payment.nextDue)) : dueLabel(payment.nextDue, today)}</small>
                  </span>
                  <span className="number">{short(payment.amount, payment.currency)}</span>
                </button>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
