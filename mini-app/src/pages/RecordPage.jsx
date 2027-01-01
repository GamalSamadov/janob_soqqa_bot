import { useState } from 'react';
import { useApp } from '../context';
import { dayTitle } from '../format';
import { t } from '../i18n';
import { KINDS } from '../kinds';
import RecordForm from '../RecordForm';
import { DeleteButton, Field, Header, Money } from '../ui';

export default function RecordPage({ item }) {
  const { state, change, back } = useApp();
  const [date, setDate] = useState(item.date);
  const send = async (...args) => {
    if (await change(...args)) back();
  };
  const isLess = item.value < 0;

  return (
    <>
      {/* у возврата и долга в самой форме не видно, что это */}
      <Header title={KINDS.includes(item.kind) && !isLess ? t.recordTitle : item.title} />
      {isLess ? <Less item={item} /> : (
        // seen — какой была сумма: доход из школы растёт и сам, и то, что пришло, пока её правили, не потеряется
        <RecordForm initial={item} submitLabel={t.save} onSubmit={(fields) => send('PUT', `/records/${item.id}`, { ...fields, seen: item.value, date: date || item.date })}>
          <Field label={t.date}>
            <input className="box" type="date" max={state.today} value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        </RecordForm>
      )}
      <DeleteButton onDelete={() => send('DELETE', `/records/${item.id}`)} />
    </>
  );
}

// В школе прибыль за день вышла меньше нуля. Руками такую сумму не введёшь, её можно только убрать
function Less({ item: { date, value, currency } }) {
  const { state: { today } } = useApp();
  return (
    <>
      <section className="card hero">
        <small>{dayTitle(date, today)}</small>
        <strong><Money value={value} currency={currency} /></strong>
      </section>
      <p className="hint">{t.school.less}</p>
    </>
  );
}
