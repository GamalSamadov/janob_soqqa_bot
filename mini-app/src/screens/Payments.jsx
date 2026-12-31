import { Check, Plus, Repeat } from 'lucide-react';
import { useApp } from '../context';
import { DebtList, openDebts, owed } from '../debts';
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
      <Debts />
    </>
  );
}

// Кому и сколько осталось отдать. Отданное остаётся внизу списком
function Debts() {
  const { state, open } = useApp();
  const active = openDebts(state);
  const repaid = state.debts.filter((debt) => debt.done);
  const total = owed(state);

  return (
    <>
      <div className="header">
        <h2>{t.kinds.debt}</h2>
        <RoundButton Icon={Plus} label={t.addDebt} onClick={() => open('debtForm')} />
      </div>
      {active.length > 1 && <p className="total"><Money {...total} /> <small>{t.leftToPay}</small></p>}
      {active.length > 0 ? <DebtList debts={active} /> : <p className="hint">{t.debtsEmpty}</p>}
      {repaid.length > 0 && (
        <>
          <h2>{t.repaid}</h2>
          <DebtList debts={repaid} />
        </>
      )}
    </>
  );
}
