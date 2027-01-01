import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context';
import { addDays, dayTitle, monthOf } from '../format';
import { t } from '../i18n';
import RecordForm from '../RecordForm';
import { Header, Records, RoundButton } from '../ui';

export default function Day({ preset }) {
  const { state, busy, change, showMonth, notify } = useApp();
  const { today, month } = state;
  const [day, setDay] = useState(today);
  const [saved, setSaved] = useState(0);
  const items = month.items.filter((item) => item.date === day);

  const shift = async (count) => {
    const next = addDays(day, count);
    if (monthOf(next) !== month.month && !(await showMonth(monthOf(next)))) return;
    setDay(next);
  };
  const submit = async (fields) => {
    if (!(await change('POST', '/records', { ...fields, date: day }))) return;
    notify({ text: t.recorded });
    setSaved(saved + 1); // новая пустая форма
  };

  return (
    <>
      <Header title={dayTitle(day, today)}>
        <RoundButton Icon={ChevronLeft} label={t.prevDay} disabled={busy} onClick={() => shift(-1)} />
        <RoundButton Icon={ChevronRight} label={t.nextDay} disabled={busy || day >= today} onClick={() => shift(1)} />
      </Header>
      <RecordForm key={saved} initial={saved ? undefined : preset} submitLabel={t.record} onSubmit={submit} />
      {items.length > 0 && <Records items={items} />}
    </>
  );
}
