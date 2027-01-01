import { useState } from 'react';
import { useApp, useSchool } from '../context';
import { dayTitle } from '../format';
import { t } from '../i18n';
import { KINDS } from '../kinds';
import RecordForm from '../RecordForm';
import { DeleteButton, Field, Header, Money } from '../ui';

export default function RecordPage({ item }) {
  const school = useSchool();
  return school && school.id === item.accountId ? <Earned item={item} /> : <Record item={item} />;
}

function Record({ item }) {
  const { state, change, back } = useApp();
  const [date, setDate] = useState(item.date);
  const send = async (...args) => {
    if (await change(...args)) back();
  };

  return (
    <>
      {/* у возврата и долга в самой форме не видно, что это */}
      <Header title={KINDS.includes(item.kind) ? t.recordTitle : item.title} />
      <RecordForm initial={item} submitLabel={t.save} onSubmit={(fields) => send('PUT', `/records/${item.id}`, { ...fields, date: date || item.date })}>
        <Field label={t.date}>
          <input className="box" type="date" max={state.today} value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
      </RecordForm>
      <DeleteButton onDelete={() => send('DELETE', `/records/${item.id}`)} />
    </>
  );
}

// Доход школы меняется только вместе с ней
function Earned({ item: { title, date, value, currency } }) {
  const { state: { today } } = useApp();
  return (
    <>
      <Header title={title} />
      <section className="card hero">
        <small>{dayTitle(date, today)}</small>
        <strong><Money value={value} currency={currency} before={value > 0 ? '+' : ''} /></strong>
      </section>
      <p className="hint">{t.school.income}</p>
    </>
  );
}
