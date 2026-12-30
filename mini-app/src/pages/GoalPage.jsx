import { useState } from 'react';
import { useApp } from '../context';
import { num } from '../format';
import { AmountField, DeleteButton, Field, Header, Money, Submit } from '../ui';

export default function GoalPage({ goal }) {
  const { busy, change, back } = useApp();
  const [title, setTitle] = useState(goal?.title || '');
  const [amount, setAmount] = useState(goal?.amount || 0);
  const path = goal ? `/goals/${goal.id}` : '/goals';
  const missing = goal ? goal.amount - goal.saved : 0;

  const send = async (...args) => {
    if (await change(...args)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    send(goal ? 'PUT' : 'POST', path, { title, amount });
  };

  if (goal?.done) {
    return (
      <>
        <Header title={goal.title} />
        <p className="total"><Money value={goal.amount} /> <small>куплено</small></p>
        <button type="button" className="quiet" disabled={busy} onClick={() => send('POST', `${path}/reopen`)}>Вернуть в цели</button>
      </>
    );
  }

  return (
    <>
      <Header title={goal ? 'Цель' : 'Новая цель'} />
      <form className="stack" onSubmit={submit}>
        <Field label="На что">
          <input className="box" maxLength={40} placeholder="MacBook" value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <AmountField label="Сколько стоит" value={amount} onChange={setAmount} />
        <Submit disabled={!title.trim() || !amount}>Сохранить</Submit>
      </form>
      {goal && (
        <>
          <button type="button" className="quiet" disabled={busy} onClick={() => send('POST', `${path}/done`)}>
            Куплено{missing > 0 && <small>{num(missing)} спишется из остатка</small>}
          </button>
          <DeleteButton warning={goal.saved > 0 && 'Её пополнения тоже удалятся'} onDelete={() => send('DELETE', path)} />
        </>
      )}
    </>
  );
}
