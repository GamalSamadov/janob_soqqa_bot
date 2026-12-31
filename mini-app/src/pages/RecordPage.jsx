import { useState } from 'react';
import { useApp } from '../context';
import { t } from '../i18n';
import RecordForm from '../RecordForm';
import { DeleteButton, Field, Header } from '../ui';

export default function RecordPage({ item }) {
  const { state, change, back } = useApp();
  const [date, setDate] = useState(item.date);
  const send = async (...args) => {
    if (await change(...args)) back();
  };

  return (
    <>
      <Header title={t.recordTitle} />
      <RecordForm initial={item} submitLabel={t.save} onSubmit={(fields) => send('PUT', `/records/${item.id}`, { ...fields, date: date || item.date })}>
        <Field label={t.date}>
          <input className="box" type="date" max={state.today} value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
      </RecordForm>
      <DeleteButton onDelete={() => send('DELETE', `/records/${item.id}`)} />
    </>
  );
}
