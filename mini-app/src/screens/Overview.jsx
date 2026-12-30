import { useState } from 'react';
import { ChevronLeft, ChevronRight, Settings } from 'lucide-react';
import { useApp } from '../context';
import { dueLabel, monthOf, monthTitle, num, percent, shiftMonth } from '../format';
import { KIND_LABEL, SPENDING, spentOf } from '../kinds';
import { AmountField, Bar, Header, Money, RoundButton, Submit } from '../ui';
import { usePay } from '../usePay';

export default function Overview() {
  const { state, busy, open, showMonth } = useApp();
  const [allTime, setAllTime] = useState(false);
  const { today, balance, balanceKnown, payments, month: { month } } = state;
  const { sums } = allTime ? state.total : state.month;
  const current = month === monthOf(today);
  const untilNow = allTime || current;
  const known = untilNow && balanceKnown;
  const spent = spentOf(sums);
  const left = known ? balance : sums.income - spent;
  // Все деньги за это время: потраченные и оставшиеся. Каждая полоска — доля от этой суммы
  const whole = known ? spent + Math.max(0, balance) : Math.max(sums.income, spent);
  const share = (value) => (whole > 0 ? Math.max(0, value) / whole : 0);
  const due = current && !allTime ? payments.filter((payment) => !payment.auto && payment.nextDue <= today) : [];

  return (
    <>
      <Header title={allTime ? 'Всё время' : monthTitle(month, today)}>
        {!allTime && (
          <>
            <RoundButton Icon={ChevronLeft} label="Прошлый месяц" disabled={busy} onClick={() => showMonth(shiftMonth(month, -1))} />
            <RoundButton Icon={ChevronRight} label="Следующий месяц" disabled={busy || current} onClick={() => showMonth(shiftMonth(month, 1))} />
          </>
        )}
        <RoundButton Icon={Settings} label="Настройки" onClick={() => open('settings')} />
      </Header>

      {untilNow && !balanceKnown && <BalanceCard />}
      {due.length > 0 && <DueCard payments={due} />}

      <section className="card">
        <div className="hero">
          <div className="period">
            {known ? 'Осталось' : 'Итог'}
            <button type="button" className="chip" aria-pressed={allTime} onClick={() => setAllTime(!allTime)}>Всё время</button>
          </div>
          <strong className={num(left).length > 10 ? 'long' : ''}><Money value={left} plus={!known} /></strong>
          <Bar share={share(left)} tone="lime" />
          <div className="pair">
            <button type="button" disabled={!sums.income} onClick={() => open('group', { kind: 'income', allTime })}>
              <small>Доход</small>{sums.income > 0 ? '+' : ''}{num(sums.income)}
            </button>
            <p><small>Расход</small>{num(spent)}</p>
          </div>
        </div>
        {SPENDING.map((kind) => (
          <button key={kind} type="button" className="row flow" disabled={!sums[kind]} onClick={() => open('group', { kind, allTime })}>
            <span className="name">{KIND_LABEL[kind]}</span>
            {share(sums[kind]) > 0 && <small>{percent(share(sums[kind]))}</small>}
            <span className="number">{num(sums[kind])}</span>
            <Bar share={share(sums[kind])} />
          </button>
        ))}
      </section>
    </>
  );
}

function BalanceCard() {
  const { change } = useApp();
  const [amount, setAmount] = useState(0);
  const submit = (event) => {
    event.preventDefault();
    change('PATCH', '/settings', { balance: amount });
  };
  return (
    <form className="card cream padded" onSubmit={submit}>
      <h2>Сколько денег у тебя сейчас?</h2>
      <p>Наличные и карты вместе. Дальше остаток посчитается сам.</p>
      <AmountField value={amount} onChange={setAmount} />
      <Submit disabled={!amount}>Сохранить</Submit>
    </form>
  );
}

function DueCard({ payments }) {
  const { state, busy } = useApp();
  const pay = usePay();
  return (
    <section className="card cream">
      {payments.map((payment) => (
        <div key={payment.id} className="row">
          <span className="name">{payment.title}<small>{num(payment.amount)}, {dueLabel(payment.nextDue, state.today)}</small></span>
          <button type="button" className="chip" disabled={busy} onClick={() => pay(payment)}>Оплачено</button>
        </div>
      ))}
    </section>
  );
}
