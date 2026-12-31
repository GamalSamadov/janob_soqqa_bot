import { useState } from 'react';
import { useApp } from '../context';
import { wordsFor } from '../debts';
import { shown } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Choice, DeleteButton, Field, Header, Submit } from '../ui';

const NOWHERE = 0; // остатки счетов не меняются: долг старый

export default function DebtForm({ debt }) {
  const { change, go } = useApp();
  const remove = async () => {
    if (await change('DELETE', `/debts/${debt.id}`)) go(debt.lent ? 'overview' : 'payments');
  };

  return (
    <>
      <Header title={debt ? t.debt : t.newDebt} />
      <DebtFields debt={debt} lent={debt?.lent} />
      {debt && <DeleteButton warning={debt.items.length > 0 && t.debtRecordsToo} onDelete={remove} />}
    </>
  );
}

// lent — должны нам. Такой долг заводят там же, где карты и наличные: см. AccountForm.jsx
export function DebtFields({ debt, lent = false }) {
  const { state: { accounts }, change, back } = useApp();
  const [form, setForm] = useState(debt ? { ...debt, due: debt.due || '' } : { title: '', amount: 0, currency: shown, due: '', accountId: NOWHERE });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const { title, amount, currency, due, accountId } = form;
  const words = wordsFor({ lent });
  // взятое и данное со счёта правят в самой записи, вместе с остатком счёта
  const ownAmount = !debt || debt.before > 0;

  const submit = async (event) => {
    event.preventDefault();
    const body = { title, currency, due, ...(ownAmount && { amount }) };
    if (await (debt ? change('PUT', `/debts/${debt.id}`, body) : change('POST', '/debts', { ...body, lent, accountId }))) back();
  };

  return (
    <form className="stack" onSubmit={submit}>
      <Field label={words.who}>
        <input className="box" maxLength={40} placeholder={words.example} value={title} onChange={(event) => set({ title: event.target.value })} />
      </Field>
      {ownAmount && (
        <AmountField
          label={debt ? t.debtTotal : t.howMuch}
          value={amount}
          currency={currency}
          into={accounts.find(({ id }) => id === accountId)?.currency}
          onChange={(value) => set({ amount: value })}
          onCurrency={debt?.items.length ? undefined : (id, value) => set({ currency: id, amount: value })}
        />
      )}
      {!debt && accounts.length > 0 && (
        <Choice label={words.account} options={[{ id: NOWHERE, text: words.nowhere }, ...accountOptions(accounts)]} value={accountId} onPick={(id) => set({ accountId: id })} />
      )}
      <Field label={words.dueDate}>
        <input className="box" type="date" value={due} onChange={(event) => set({ due: event.target.value })} />
      </Field>
      <Submit disabled={!title.trim() || (ownAmount && !amount)}>{t.save}</Submit>
    </form>
  );
}
