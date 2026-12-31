import { useState } from 'react';
import { useApp } from '../context';
import { BASE, CURRENCIES, signOf } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Choice, DeleteButton, Field, Header, Submit } from '../ui';

const NOWHERE = 0; // деньги на счёт не приходят: долг старый или их уже потратили

export default function DebtForm({ debt }) {
  const { state: { accounts }, change, back, go } = useApp();
  const [form, setForm] = useState(debt ? { ...debt, due: debt.due || '' } : { title: '', amount: 0, currency: BASE, due: '', accountId: NOWHERE });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const { title, amount, currency, due, accountId } = form;
  // взятое на счёт правят в самой записи, вместе с остатком счёта
  const ownAmount = !debt || debt.before > 0;

  const submit = async (event) => {
    event.preventDefault();
    const body = { title, currency, due, ...(ownAmount && { amount }) };
    if (await (debt ? change('PUT', `/debts/${debt.id}`, body) : change('POST', '/debts', { ...body, accountId }))) back();
  };
  const remove = async () => {
    if (await change('DELETE', `/debts/${debt.id}`)) go('payments');
  };

  return (
    <>
      <Header title={debt ? t.debt : t.newDebt} />
      <form className="stack" onSubmit={submit}>
        <Field label={t.lender}>
          <input className="box" maxLength={40} placeholder={t.lenderExample} value={title} onChange={(event) => set({ title: event.target.value })} />
        </Field>
        {ownAmount && <AmountField label={debt ? t.debtTotal : t.howMuch} value={amount} currency={currency} onChange={(value) => set({ amount: value })} />}
        {!debt?.items.length && <Choice label={t.currency} options={CURRENCIES.map((id) => ({ id, text: signOf(id) }))} value={currency} onPick={(id) => set({ currency: id })} />}
        {!debt && accounts.length > 0 && (
          <Choice label={t.loanTo} options={[{ id: NOWHERE, text: t.nowhere }, ...accountOptions(accounts)]} value={accountId} onPick={(id) => set({ accountId: id })} />
        )}
        <Field label={t.dueDate}>
          <input className="box" type="date" value={due} onChange={(event) => set({ due: event.target.value })} />
        </Field>
        <Submit disabled={!title.trim() || (ownAmount && !amount)}>{t.save}</Submit>
      </form>
      {debt && <DeleteButton warning={debt.items.length > 0 && t.debtRecordsToo} onDelete={remove} />}
    </>
  );
}
