import { useState } from 'react';
import { useApp } from '../context';
import { convert } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Chips, Choice, DeleteButton, Field, Header, Submit, Toggle } from '../ui';

// Подписки обычно списываются с карты сами
const ideasFor = () => [
  { id: t.rent }, { id: t.carRent }, { id: t.school }, { id: 'iCloud', auto: true }, { id: 'YouTube Premium', auto: true },
].map((idea) => ({ ...idea, text: idea.id }));

export default function PaymentPage({ payment }) {
  const { state, change, back } = useApp();
  const { accounts, payments, rates, today } = state;
  const [form, setForm] = useState(payment || { title: '', amount: 0, nextDue: today, period: 'month', auto: false });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const path = payment ? `/payments/${payment.id}` : '/payments';
  const ideas = ideasFor().filter(({ id }) => !payments.some(({ title }) => title === id));
  // новый платёж по умолчанию с основного счёта. Сумма всегда в валюте счёта
  const accountId = form.accountId ?? (payment ? null : accounts[0]?.id ?? null);
  const currencyWith = (id) => accounts.find((account) => account.id === id)?.currency || form.currency;
  const currency = currencyWith(accountId);
  const pickAccount = (id) => {
    // прежнюю сумму переводим в валюту другого счёта, а набранную сейчас оставляем
    const kept = form.amount === payment?.amount ? convert(form.amount, currency, currencyWith(id), rates) : form.amount;
    set({ accountId: id, amount: kept });
  };

  const send = async (method, body) => {
    if (await change(method, path, body)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    const { title, amount, nextDue, period, auto } = form;
    send(payment ? 'PUT' : 'POST', { title, amount, currency, accountId, nextDue, period, auto });
  };

  return (
    <>
      <Header title={payment ? t.payment : t.newPayment} />
      <form className="stack" onSubmit={submit}>
        <Field label={t.paymentFor}>
          <input className="box" maxLength={40} placeholder={t.rent} value={form.title} onChange={(event) => set({ title: event.target.value })} />
        </Field>
        {!payment && !form.title && ideas.length > 0 && (
          <Chips label={t.ideas} options={ideas} onPick={(id) => set({ title: id, auto: Boolean(ideas.find((idea) => idea.id === id).auto) })} />
        )}
        <AmountField label={t.howMuch} value={form.amount} currency={currency} onChange={(amount) => set({ amount })} />
        {(accounts.length > 1 || (accounts.length === 1 && !accountId)) && (
          <Choice label={t.paidFrom} options={accountOptions(accounts)} value={accountId} onPick={pickAccount} />
        )}
        <Field label={t.nextPayment}>
          <input className="box" type="date" value={form.nextDue} onChange={(event) => set({ nextDue: event.target.value })} />
        </Field>
        <Choice label={t.howOften} options={Object.entries(t.periods).map(([id, text]) => ({ id, text }))} value={form.period} onPick={(period) => set({ period })} />
        <Toggle label={t.auto} hint={t.autoHint} value={form.auto} onChange={(auto) => set({ auto })} />
        <Submit disabled={!form.title.trim() || !form.amount || !form.nextDue}>{t.save}</Submit>
      </form>
      {payment && <DeleteButton onDelete={() => send('DELETE')} />}
    </>
  );
}
