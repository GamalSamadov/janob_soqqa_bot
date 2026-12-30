import { useState } from 'react';
import { useApp } from '../context';
import { AmountField, Chips, DeleteButton, Field, Header, Submit, Toggle } from '../ui';

const PERIODS = [
  { id: 'week', text: 'Неделя' },
  { id: 'month', text: 'Месяц' },
  { id: 'quarter', text: 'Квартал' },
  { id: 'year', text: 'Год' },
];
// Подписки обычно списываются с карты сами
const IDEAS = [
  { id: 'Аренда дома', text: 'Аренда дома' },
  { id: 'Аренда машины', text: 'Аренда машины' },
  { id: 'Школа', text: 'Школа' },
  { id: 'iCloud', text: 'iCloud', auto: true },
  { id: 'YouTube Premium', text: 'YouTube Premium', auto: true },
];

export default function PaymentPage({ payment }) {
  const { state, change, back } = useApp();
  const [form, setForm] = useState(payment || { title: '', amount: 0, nextDue: state.today, period: 'month', auto: false });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const path = payment ? `/payments/${payment.id}` : '/payments';
  const ideas = IDEAS.filter(({ id }) => !state.payments.some(({ title }) => title === id));

  const send = async (method, body) => {
    if (await change(method, path, body)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    const { title, amount, nextDue, period, auto } = form;
    send(payment ? 'PUT' : 'POST', { title, amount, nextDue, period, auto });
  };

  return (
    <>
      <Header title={payment ? 'Платёж' : 'Новый платёж'} />
      <form className="stack" onSubmit={submit}>
        <Field label="За что">
          <input className="box" maxLength={40} placeholder="Аренда дома" value={form.title} onChange={(event) => set({ title: event.target.value })} />
        </Field>
        {!payment && !form.title && ideas.length > 0 && (
          <Chips label="Подсказки" options={ideas} onPick={(id) => set({ title: id, auto: Boolean(IDEAS.find((idea) => idea.id === id).auto) })} />
        )}
        <AmountField label="Сколько" value={form.amount} onChange={(amount) => set({ amount })} />
        <Field label="Следующий платёж">
          <input className="box" type="date" value={form.nextDue} onChange={(event) => set({ nextDue: event.target.value })} />
        </Field>
        <div className="field">
          <span>Как часто</span>
          <Chips label="Как часто" options={PERIODS} value={form.period} onPick={(period) => set({ period })} />
        </div>
        <Toggle label="Списывается само" hint="Запишется в расходы без напоминаний" value={form.auto} onChange={(auto) => set({ auto })} />
        <Submit disabled={!form.title.trim() || !form.amount || !form.nextDue}>Сохранить</Submit>
      </form>
      {payment && <DeleteButton onDelete={() => send('DELETE')} />}
    </>
  );
}
