import { useState } from 'react';
import { ChevronLeft, ChevronRight, Settings } from 'lucide-react';
import { useApp } from '../context';
import { dueLabel, monthOf, monthTitle, num, percent, shiftMonth } from '../format';
import { KIND_LABEL, SPENDING, spentOf } from '../kinds';
import { AmountField, Bar, Header, Money, RoundButton, Submit } from '../ui';
import { usePay } from '../usePay';

export default function Overview() {
  const { state, busy, open, showMonth } = useApp();
  const { today, balance, balanceKnown, payments, month: { month, sums } } = state;
  const current = month === monthOf(today);
  const known = !current || balanceKnown;
  const spent = spentOf(sums);
  const left = current ? balance : sums.income - spent;
  // Все деньги месяца: потраченные и оставшиеся. Каждая полоска — доля от этой суммы
  const whole = current && balanceKnown ? spent + Math.max(0, balance) : Math.max(sums.income, spent);
  const share = (value) => (whole > 0 ? Math.max(0, value) / whole : 0);
  const due = current ? payments.filter((payment) => !payment.auto && payment.nextDue <= today) : [];

  return (
    <>
      <Header title={monthTitle(month, today)}>
        <RoundButton Icon={ChevronLeft} label="Прошлый месяц" disabled={busy} onClick={() => showMonth(shiftMonth(month, -1))} />
        <RoundButton Icon={ChevronRight} label="Следующий месяц" disabled={busy || current} onClick={() => showMonth(shiftMonth(month, 1))} />
        <RoundButton Icon={Settings} label="Настройки" onClick={() => open('settings')} />
      </Header>

      {!known && <BalanceCard />}
      {due.length > 0 && <DueCard payments={due} />}

      <section className="card">
        {known && (
          <div className="hero">
            <p>{current ? 'Осталось' : 'Итог месяца'}</p>
            <strong className={num(left).length > 10 ? 'long' : ''}><Money value={left} plus={!current} /></strong>
            <Bar share={share(left)} tone="lime" />
            {whole > 0 && <p><small>Потрачено {num(spent)} из {num(whole)}</small></p>}
          </div>
        )}
        <GroupRow kind="income" amount={sums.income} />
        {SPENDING.map((kind) => <GroupRow key={kind} kind={kind} amount={sums[kind]} share={share(sums[kind])} />)}
      </section>
    </>
  );
}

function GroupRow({ kind, amount, share }) {
  const { open } = useApp();
  return (
    <button type="button" className="row flow" disabled={!amount} onClick={() => open('group', { kind })}>
      <span className="name">{KIND_LABEL[kind]}</span>
      {share > 0 && <small>{percent(share)}</small>}
      <span className="number">{kind === 'income' && amount > 0 ? '+' : ''}{num(amount)}</span>
      {share !== undefined && <Bar share={share} />}
    </button>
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
