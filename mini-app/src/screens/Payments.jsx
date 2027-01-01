import { Fragment } from 'react';
import { Check, Plus, Repeat } from 'lucide-react';
import { useApp } from '../context';
import { DebtList, openDebts, owed, wordsFor } from '../debts';
import { convert, dayLabel, dueLabel, shown } from '../format';
import { t } from '../i18n';
import { Amount, Empty, Header, RoundButton, Total } from '../ui';
import { PaidFrom, usePay } from '../usePay';

const TIMES_A_MONTH = { once: 0, week: 52 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 };

export default function Payments() {
  const { state, busy, open } = useApp();
  const { today, payments, rates } = state;
  const { asked, pay } = usePay();
  const monthly = payments.reduce((sum, { amount, currency, period }) => sum + convert(amount, currency, shown, rates) * TIMES_A_MONTH[period], 0);
  const foreign = payments.some(({ currency }) => currency !== shown);

  return (
    <>
      <Header title={t.tabs.payments}>
        <RoundButton Icon={Plus} label={t.addPayment} onClick={() => open('payment')} />
      </Header>
      {payments.length === 0 ? (
        <Empty text={t.paymentsEmpty} action={t.addPayment} onAction={() => open('payment')} />
      ) : (
        <>
          {monthly > 0 && <p className="total"><Total value={monthly} before={foreign ? '≈ ' : ''} /> <small>{t.perMonth}</small></p>}
          <section className="card">
            {payments.map((payment) => (
              <Fragment key={payment.id}>
                <div className="row">
                  {payment.auto
                    ? <span className="mark" title={t.auto}><Repeat size={18} /></span>
                    : <button type="button" className="mark check" aria-label={`${t.paid}: ${payment.title}`} aria-expanded={asked === payment.id} disabled={busy} onClick={() => pay(payment)}><Check size={18} /></button>}
                  <button type="button" className="row" onClick={() => open('payment', { payment })}>
                    <span className="name">
                      {payment.title}
                      <small className={payment.nextDue < today ? 'danger' : ''}>
                        {payment.auto ? t.willCharge(dayLabel(payment.nextDue, today)) : dueLabel(payment.nextDue, today)}{payment.times ? `, ${t.timesLeft(payment.times)}` : ''}
                      </small>
                    </span>
                    <Amount value={payment.amount} currency={payment.currency} />
                  </button>
                </div>
                {asked === payment.id && <PaidFrom onPick={(accountId) => pay(payment, accountId)} />}
              </Fragment>
            ))}
          </section>
        </>
      )}
      <Debts />
      {state.debts.some(({ lent }) => lent) && <Debts lent />}
    </>
  );
}

// Кому и сколько осталось отдать, а с lent — кто должен нам. Возвращённое остаётся внизу списком
function Debts({ lent = false }) {
  const { state, open } = useApp();
  const words = wordsFor({ lent });
  const active = openDebts(state, lent);
  const closed = state.debts.filter((debt) => debt.lent === lent && debt.done);

  return (
    <>
      <div className="header">
        <h2>{words.title}</h2>
        <RoundButton Icon={Plus} label={words.add} onClick={() => (lent ? open('accountForm', { lent }) : open('debtForm'))} />
      </div>
      {active.length > 1 && <p className="total"><Total {...owed(state, lent)} /> <small>{words.left}</small></p>}
      {active.length > 0 && <DebtList debts={active} />}
      {!active.length && !lent && <p className="hint">{t.debtsEmpty}</p>}
      {closed.length > 0 && (
        <>
          <h2>{words.less}</h2>
          <DebtList debts={closed} />
        </>
      )}
    </>
  );
}
