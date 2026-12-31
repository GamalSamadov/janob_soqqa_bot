import { Fragment, useState } from 'react';
import { ChevronLeft, ChevronRight, HandCoins, Plus, Settings } from 'lucide-react';
import { useApp } from '../context';
import { dueText, openDebts, owed, wordsFor } from '../debts';
import { convert, dueLabel, money, monthOf, monthTitle, num, percent, shiftMonth, short, shown } from '../format';
import { t } from '../i18n';
import { SPENDING, spentOf } from '../kinds';
import { accountOptions, BankCard, Bar, Chips, Header, Money, RoundButton, Submit, Total } from '../ui';
import { PaidFrom, usePay } from '../usePay';

export default function Overview() {
  const { state, busy, open, showMonth } = useApp();
  const [allTime, setAllTime] = useState(false);
  const { today, accounts, balance, unassigned, payments, month: { month } } = state;
  const { sums } = allTime ? state.total : state.month;
  const current = month === monthOf(today);
  const untilNow = allTime || current;
  const known = untilNow && accounts.length > 0;
  const spent = spentOf(sums);
  const left = known ? balance : sums.income - spent;
  // Другие валюты посчитаны по курсу, поэтому сумма приблизительная
  const foreign = known && accounts.some((account) => account.currency !== shown && account.balance);
  const before = (foreign && '≈ ') || (!known && left > 0 && '+') || '';
  // Все деньги за это время: потраченные и оставшиеся. Каждая полоска — доля от этой суммы
  const whole = known ? spent + Math.max(0, balance) : Math.max(sums.income, spent);
  const share = (value) => (whole > 0 ? Math.max(0, value) / whole : 0);
  const due = current && !allTime ? payments.filter((payment) => !payment.auto && payment.nextDue <= today) : [];
  const debts = openDebts(state);
  const lent = openDebts(state, true);
  const dueDebts = current && !allTime ? [...debts, ...lent].filter((debt) => debt.due && debt.due <= today) : [];
  const total = owed(state);
  const lentTotal = owed(state, true);
  // кто ничего не должен, строку о долгах не видит
  const flows = SPENDING.filter((kind) => kind !== 'debt' || sums.debt || debts.length);

  return (
    <>
      <Header title={allTime ? t.allTime : monthTitle(month, today)}>
        {!allTime && (
          <>
            <RoundButton Icon={ChevronLeft} label={t.prevMonth} disabled={busy} onClick={() => showMonth(shiftMonth(month, -1))} />
            <RoundButton Icon={ChevronRight} label={t.nextMonth} disabled={busy || current} onClick={() => showMonth(shiftMonth(month, 1))} />
          </>
        )}
        <RoundButton Icon={Settings} label={t.settings} onClick={() => open('settings')} />
      </Header>

      {accounts.length + lent.length > 0 && <Accounts lent={lent} />}
      {accounts.length === 0 && untilNow && <NoAccounts />}
      {untilNow && accounts.length > 0 && unassigned.length > 0 && <WhereTo item={unassigned[0]} />}
      {due.length + dueDebts.length > 0 && <DueCard payments={due} debts={dueDebts} />}

      <section className="card">
        <div className="hero">
          <div className="period">
            {known ? t.left : t.result}
            <button type="button" className="chip" aria-pressed={allTime} onClick={() => setAllTime(!allTime)}>{t.allTime}</button>
          </div>
          <strong className={(before + num(left, shown)).length > 10 ? 'long' : ''}><Total value={left} before={before} /></strong>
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
          <button key={kind} type="button" className="row flow" disabled={!sums[kind] && kind !== 'debt'} onClick={() => open('group', { kind, allTime })}>
            <span className="name">{t.kinds[kind]}{kind === 'debt' && debts.length > 0 && <small>{t.stillOwe(total.before + short(total.value, shown))}</small>}</span>
            {share(sums[kind]) > 0 && <small>{percent(share(sums[kind]))}</small>}
            <span className="number">{num(sums[kind], shown)}</span>
            <Bar share={share(sums[kind])} />
          </button>
        ))}
      </section>
    </>
  );
}

// Где сейчас деньги: счета картами, как в банке, а за ними то, что дано в долг
function Accounts({ lent }) {
  const { state: { accounts }, open } = useApp();
  return (
    <section className="banks" aria-label={t.accounts}>
      {accounts.map((account) => (
        <button key={account.id} type="button" onClick={() => open('account', { id: account.id })}><BankCard account={account} /></button>
      ))}
      {lent.map((debt) => (
        <button key={`debt-${debt.id}`} type="button" onClick={() => open('debt', { id: debt.id })}><LentCard debt={debt} /></button>
      ))}
      <button type="button" className="add" aria-label={t.addAccount} onClick={() => open('accountForm')}><Plus size={22} /></button>
    </section>
  );
}

function LentCard({ debt }) {
  const { state: { today, rates } } = useApp();
  const { title, left, currency, due } = debt;
  return (
    <span className="bank lent">
      <span className="bank-title"><span>{title}</span><HandCoins size={22} strokeWidth={1.75} /></span>
      <strong className={num(left, currency).length > 11 ? 'long' : ''}><Money value={left} currency={currency} /></strong>
      <small className={`bank-more ${due && due < today ? 'danger' : ''}`}>
        {due ? <span>{dueText(debt, today)}</span> : <span>{wordsFor(debt).more}</span>}
        {!due && currency !== shown && <Money value={convert(left, currency, shown, rates)} currency={shown} before="≈ " />}
      </small>
    </span>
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

// Доход записан, но не сказано, на какой счёт он пришёл
function WhereTo({ item }) {
  const { state: { accounts }, change } = useApp();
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
      {debts.map(({ id, title, lent, left, currency, due }) => (
        <div key={`debt-${id}`} className="row">
          <span className="name">{wordsFor({ lent }).what(title)}<small>{short(left, currency)}, {dueLabel(due, state.today)}</small></span>
          <button type="button" className="chip" onClick={() => open('debt', { id })}>{wordsFor({ lent }).back}</button>
        </div>
      ))}
    </section>
  );
}
