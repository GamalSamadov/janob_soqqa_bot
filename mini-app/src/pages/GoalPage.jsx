import { useState } from 'react';
import { useApp } from '../context';
import { short, shown } from '../format';
import { t } from '../i18n';
import { AmountField, DeleteButton, Field, Header, Money, Submit } from '../ui';

export default function GoalPage({ goal }) {
  const { busy, change, back } = useApp();
  const [title, setTitle] = useState(goal?.title || '');
  const [amount, setAmount] = useState(goal?.amount || 0);
  const [currency, setCurrency] = useState(goal?.currency || shown);
  const path = goal ? `/goals/${goal.id}` : '/goals';
  const missing = goal ? goal.amount - goal.saved : 0;

  const send = async (...args) => {
    if (await change(...args)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    send(goal ? 'PUT' : 'POST', path, { title, amount, currency });
  };

  if (goal?.done) {
    return (
      <>
        <Header title={goal.title} />
        <p className="total"><Money value={goal.amount} currency={goal.currency} /> <small>{t.boughtPrice}</small></p>
        <button type="button" className="quiet" disabled={busy} onClick={() => send('POST', `${path}/reopen`)}>{t.returnGoal}</button>
      </>
    );
  }

  return (
    <>
      <Header title={goal ? t.goal : t.newGoal} />
      <form className="stack" onSubmit={submit}>
        <Field label={t.goalFor}>
          <input className="box" maxLength={40} placeholder="MacBook" value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <AmountField label={t.price} value={amount} currency={currency} onChange={setAmount} onCurrency={(code, value) => { setCurrency(code); setAmount(value); }} />
        <Submit disabled={!title.trim() || !amount}>{t.save}</Submit>
      </form>
      {goal && (
        <>
          <button type="button" className="quiet" disabled={busy} onClick={() => send('POST', `${path}/done`)}>
            {t.bought}{missing > 0 && <small>{t.missing(short(missing, goal.currency))}</small>}
          </button>
          {goal.saved > 0 && <button type="button" className="quiet" disabled={busy} onClick={() => send('POST', `${path}/release`)}>{t.release(short(goal.saved, goal.currency))}</button>}
          <DeleteButton warning={goal.saved > 0 && t.savedToo} onDelete={() => send('DELETE', path)} />
        </>
      )}
    </>
  );
}
