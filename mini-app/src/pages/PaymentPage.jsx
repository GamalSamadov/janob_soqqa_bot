import { useState } from 'react';
import { useAccounts, useApp } from '../context';
import { shown } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Chips, Choice, DeleteButton, Field, Header, Submit, Toggle } from '../ui';

// Подписка — последняя в списке — обычно списывается с карты сама
const ideasFor = () => t.ideaNames.map((id) => ({ id, text: id, auto: id === t.ideaNames.at(-1) }));

export default function PaymentPage({ payment }) {
  const { state, change, back } = useApp();
  const { payments, today } = state;
  const accounts = useAccounts();
  const [form, setForm] = useState(payment || { title: '', amount: 0, currency: shown, nextDue: today, period: 'month', auto: false });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const path = payment ? `/payments/${payment.id}` : '/payments';
  const ideas = ideasFor().filter(({ id }) => !payments.some(({ title }) => title === id));
  const isOnce = form.period === 'once';
  // Счёт нужен заранее, только если деньги списываются сами. Иначе его спросим при оплате: платят то с одного, то с другого
  const account = form.auto ? accounts.find(({ id }) => id === form.accountId) || accounts[0] : null;

  const send = async (method, body) => {
    if (await change(method, path, body)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    send(payment ? 'PUT' : 'POST', { ...form, accountId: account?.id });
  };

  return (
    <>
      <Header title={payment ? t.payment : t.newPayment} />
      <form className="stack" onSubmit={submit}>
        <Field label={t.paymentFor}>
          <input className="box" maxLength={40} placeholder={t.ideaNames[0]} value={form.title} onChange={(event) => set({ title: event.target.value })} />
        </Field>
        {!payment && !form.title && ideas.length > 0 && (
          <Chips label={t.ideas} options={ideas} onPick={(id) => set({ title: id, auto: Boolean(ideas.find((idea) => idea.id === id).auto) })} />
        )}
        <AmountField
          label={t.howMuch}
          value={form.amount}
          currency={form.currency}
          into={account?.currency}
          onChange={(amount) => set({ amount })}
          onCurrency={(currency, amount) => set({ currency, amount })}
        />
        <Field label={t.nextPayment}>
          <input className="box" type="date" value={form.nextDue} onChange={(event) => set({ nextDue: event.target.value })} />
        </Field>
        <Choice label={t.howOften} options={Object.entries(t.periods).map(([id, text]) => ({ id, text }))} value={form.period} onPick={(period) => set({ period })} />
        {!isOnce && (
          <Field label={t.timesToPay}>
            <input className="box" inputMode="numeric" autoComplete="off" placeholder={t.endless} value={form.times || ''} onChange={(event) => set({ times: Number(event.target.value.replace(/\D/g, '').slice(0, 3)) || null })} />
          </Field>
        )}
        <Toggle label={t.auto} hint={t.autoHint} value={form.auto} onChange={(auto) => set({ auto })} />
        {account && accounts.length > 1 && <Choice label={t.paidFrom} options={accountOptions(accounts)} value={account.id} onPick={(accountId) => set({ accountId })} />}
        <Submit disabled={!form.title.trim() || !form.amount || !form.nextDue}>{t.save}</Submit>
      </form>
      {payment && <DeleteButton onDelete={() => send('DELETE')} />}
    </>
  );
}
