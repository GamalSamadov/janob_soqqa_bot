import { Fragment, useState } from 'react';
import { Settings } from 'lucide-react';
import { useApp } from '../context';
import { openDebts, owed, wordsFor } from '../debts';
import { dueLabel, money, monthOf, num, percent, short, shown } from '../format';
import { t } from '../i18n';
import { SPENDING, spentOf, sumOf } from '../kinds';
import Period from '../Period';
import { accountOptions, Bar, Chips, RoundButton, Submit, Total } from '../ui';
import { PaidFrom, usePay } from '../usePay';
import Wallet from '../Wallet';

export default function Overview() {
  const { state, open } = useApp();
  const [allTime, setAllTime] = useState(false);
  const { today, accounts, balance, unassigned, payments, month: { month, until } } = state;
  const { sums } = allTime ? state.total : state.month;
  const untilNow = allTime || until === monthOf(today);
  const current = !allTime && untilNow && month === until;
  const known = untilNow && accounts.length > 0;
  const spent = spentOf(sums);
  const left = known ? balance : sums.income - spent - sums.frozen;
  // Другие валюты посчитаны по курсу, поэтому сумма приблизительная
  const foreign = known && accounts.some((account) => account.currency !== shown && account.balance);
  const before = (foreign && '≈ ') || (!known && left > 0 && '+') || '';
  // Все деньги за это время: потраченные, замороженные и оставшиеся. Каждая полоска — доля от этой суммы
  const gone = Math.max(0, spent) + sums.frozen;
  const whole = known ? gone + Math.max(0, balance) : Math.max(sums.income, gone);
  const share = (value) => (whole > 0 ? Math.max(0, value) / whole : 0);
  const due = current ? payments.filter((payment) => !payment.auto && payment.nextDue <= today) : [];
  const debts = openDebts(state);
  const lent = openDebts(state, true);
  const dueDebts = current ? [...debts, ...lent].filter((debt) => debt.due && debt.due <= today) : [];
  const total = owed(state);
  const lentTotal = owed(state, true);
  // кто ничего не должен, строку о долгах не видит
  const flows = SPENDING.filter((kind) => kind !== 'debt' || sums.debt || debts.length);

  return (
    <>
      <Period name={allTime && t.allTime} onPick={() => setAllTime(false)}>
        <RoundButton Icon={Settings} label={t.settings} onClick={() => open('settings')} />
      </Period>

      {accounts.length + lent.length > 0 && <Wallet />}
      {accounts.length === 0 && untilNow && <NoAccounts />}
      {untilNow && accounts.length > 0 && unassigned.length > 0 && <WhereTo item={unassigned[0]} />}
      {due.length + dueDebts.length > 0 && <DueCard payments={due} debts={dueDebts} />}

      <section className="card">
        <div className="hero">
          <div className="period">
            {known ? t.left : t.result}
            <button type="button" className="chip" aria-pressed={allTime} onClick={() => setAllTime(!allTime)}>{t.allTime}</button>
          </div>
          <strong><Total value={left} before={before} /></strong>
          {untilNow && lent.length > 0 && <small>{t.lentToo(lentTotal.before + money(lentTotal.value, shown))}</small>}
          <Bar share={share(left)} tone="lime" />
          <div className="pair">
            <button type="button" disabled={!sums.income} onClick={() => open('group', { kind: 'income', allTime })}>
              <small>{t.kinds.income}</small>{sums.income > 0 ? '+' : ''}{num(sums.income, shown)}
            </button>
            <p><small>{t.spent}</small>{num(spent, shown)}</p>
          </div>
        </div>
        {flows.map((kind) => (
          <button key={kind} type="button" className="row flow" disabled={!sumOf(sums, kind) && kind !== 'debt'} onClick={() => open('group', { kind, allTime })}>
            <span className="name">{t.kinds[kind]}{kind === 'debt' && debts.length > 0 && <small>{t.stillOwe(total.before + short(total.value, shown))}</small>}</span>
            {share(sumOf(sums, kind)) > 0 && <small>{percent(share(sumOf(sums, kind)))}</small>}
            <span className="number">{num(sumOf(sums, kind), shown)}</span>
            <Bar share={share(sumOf(sums, kind))} />
          </button>
        ))}
      </section>
    </>
  );
}

function NoAccounts() {
  const { open } = useApp();
  return (
    <section className="card cream padded">
      <h2>{t.whereMoney}</h2>
      <p>{t.whereMoneyText}</p>
      <Submit onClick={() => open('accountForm')}>{t.addAccount}</Submit>
    </section>
  );
}

// Доход записан, но не сказано, на какой счёт он пришёл. Счета в той же валюте первые, как и у бота
function WhereTo({ item }) {
  const { state, change } = useApp();
  const other = ({ currency }) => Number(currency !== item.currency);
  const accounts = [...state.accounts].sort((a, b) => other(a) - other(b));
  return (
    <section className="card cream padded">
      <h2>{t.whereTo}</h2>
      <p>{[item.title, item.note].filter(Boolean).join(', ')}: +{short(item.value, item.currency)}</p>
      <Chips label={t.whereTo} options={accountOptions(accounts)} onPick={(accountId) => change('POST', `/records/${item.id}/account`, { accountId })} />
    </section>
  );
}

function DueCard({ payments, debts }) {
  const { state, busy, open } = useApp();
  const { asked, pay } = usePay();
  return (
    <section className="card cream">
      {payments.map((payment) => (
        <Fragment key={payment.id}>
          <div className="row">
            <span className="name">{payment.title}<small>{short(payment.amount, payment.currency)}, {dueLabel(payment.nextDue, state.today)}</small></span>
            <button type="button" className="chip" aria-expanded={asked === payment.id} disabled={busy} onClick={() => pay(payment)}>{t.paid}</button>
          </div>
          {asked === payment.id && <PaidFrom onPick={(accountId) => pay(payment, accountId)} />}
        </Fragment>
      ))}
      {debts.map((debt) => (
        <div key={`debt-${debt.id}`} className="row">
          <span className="name">{wordsFor(debt).what(debt.title)}<small>{short(debt.left, debt.currency)}, {dueLabel(debt.due, state.today)}</small></span>
          <button type="button" className="chip" onClick={() => open('debt', { id: debt.id })}>{wordsFor(debt).back}</button>
        </div>
      ))}
    </section>
  );
}
