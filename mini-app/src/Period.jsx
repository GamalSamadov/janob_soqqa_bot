import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useApp } from './context';
import { monthOf, periodTitle, shiftMonth } from './format';
import { t } from './i18n';
import { Chips, RoundButton } from './ui';

// Заголовок с месяцем, за который показаны записи. Нажали на название — под ним открывается календарь.
// name — что показать вместо месяца, onPick — месяц выбрали
export default function Period({ Title = 'h1', name, onPick, children }) {
  const { state: { today, month: period }, busy, showMonth } = useApp();
  const [opened, setOpened] = useState(false);
  const { month, until } = period;
  const now = monthOf(today);
  const single = !name && month === until;
  const title = name || periodTitle(period, today);
  const pick = (...months) => {
    setOpened(false);
    onPick?.();
    showMonth(...months);
  };

  return (
    <>
      <header className="header">
        <Title className={title.length > 16 ? 'long' : ''}>
          <button type="button" className="month" aria-expanded={opened} onClick={() => setOpened(!opened)}>{title}<ChevronDown size={20} /></button>
        </Title>
        {single ? (
          <>
            <RoundButton Icon={ChevronLeft} label={t.prevMonth} disabled={busy} onClick={() => showMonth(shiftMonth(month, -1))} />
            <RoundButton Icon={ChevronRight} label={t.nextMonth} disabled={busy || month === now} onClick={() => showMonth(shiftMonth(month, 1))} />
          </>
        ) : <RoundButton Icon={X} label={t.thisMonth} disabled={busy} onClick={() => pick(now)} />}
        {children}
      </header>
      {opened && <Calendar onPick={pick} />}
    </>
  );
}

// Один месяц выбирают одним нажатием, а период — двумя: первый месяц и последний
function Calendar({ onPick }) {
  const { state: { today, months, month: { month, until } } } = useApp();
  const now = monthOf(today);
  const yearOf = (value) => Number(value.slice(0, 4));
  const oldest = yearOf([month, ...months].sort()[0]); // раньше ничего не записано
  const [year, setYear] = useState(yearOf(until));
  const [several, setSeveral] = useState(month !== until);
  const [first, setFirst] = useState(null);
  const [from, to] = first ? [first, first] : [month, until];

  const tap = (value) => {
    if (!several) return onPick(value);
    return first ? onPick(...[first, value].sort()) : setFirst(value);
  };
  const setMode = (value) => {
    setSeveral(value);
    setFirst(null);
  };

  return (
    <section className="card padded">
      <div className="header">
        <Chips label={t.period} options={[{ id: false, text: t.oneMonth }, { id: true, text: t.period }]} value={several} onPick={setMode} />
        <span className="year">
          <RoundButton Icon={ChevronLeft} label={t.prevYear} disabled={year <= oldest} onClick={() => setYear(year - 1)} />
          <strong>{year}</strong>
          <RoundButton Icon={ChevronRight} label={t.nextYear} disabled={year >= yearOf(now)} onClick={() => setYear(year + 1)} />
        </span>
      </div>
      <div className="months">
        {t.months.map((name, index) => {
          const value = `${year}-${String(index + 1).padStart(2, '0')}`;
          return (
            <button key={value} type="button" className={months.includes(value) ? 'filled' : ''} disabled={value > now} aria-pressed={value >= from && value <= to} onClick={() => tap(value)}>{name}</button>
          );
        })}
      </div>
      {several && <p className="hint">{first ? t.pickLast : t.pickFirst}</p>}
    </section>
  );
}
