import { useEffect, useRef, useState } from 'react';
import { KIND_LABEL, TYPE_LABEL, money, num, parseInputAmount, plural } from '../format';
import { haptic, onBackButton } from '../telegram';

const QUICK = {
  EXPENSE: [5000, 10000, 50000, 100000],
  SAVING: [10000, 50000, 100000, 500000],
  INCOME: [100000, 500000, 1000000, 5000000],
};

export default function CategorySheet({ category: c, focus, daysLeft, onClose, onAdd }) {
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState('');
  const inputRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const timer = focus ? setTimeout(() => inputRef.current?.focus(), 320) : null;
    const offBack = onBackButton(() => closeRef.current());
    return () => {
      document.body.style.overflow = '';
      clearTimeout(timer);
      offBack();
    };
  }, [focus]);

  const bullets = [
    ['В этом месяце', `${money(c.month)} · ${c.monthCount} ${plural(c.monthCount, ['запись', 'записи', 'записей'])}`],
    ['Прошлый месяц', money(c.prevMonth)],
    ['За 7 дней', money(c.week)],
  ];
  if (c.type === 'EXPENSE') {
    if (c.monthlyLimit > 0) {
      const left = c.monthlyLimit - c.month;
      bullets.push(['Лимит на месяц', money(c.monthlyLimit)]);
      bullets.push(left >= 0 ? ['Осталось', `${money(left)} (~${money(left / daysLeft)} в день)`] : ['Лимит превышен на', money(-left)]);
    } else {
      bullets.push(['Лимит', 'не задан']);
    }
  }

  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={c.name}>
        <div className="sheet-scroll">
          <div className="sheet-handle" />
          <div className="sheet-visual" style={{ background: c.color }}>
            {c.imageUrl ? <img src={c.imageUrl} alt="" /> : c.emoji}
          </div>
          <h2 className="sheet-title">{c.name}</h2>
          <div className="sheet-tags">
            <span className="tag">{TYPE_LABEL[c.type]}</span>
            {c.kind && <span className="tag">{KIND_LABEL[c.kind]}</span>}
            {c.limitPct !== null && <span className="tag">лимит {c.limitPct}%</span>}
          </div>
          {c.description && <p className="sheet-desc">{c.description}</p>}

          <ul className="bullets">
            {bullets.map(([label, value]) => (
              <li key={label}><span>{label}</span><b>{value}</b></li>
            ))}
          </ul>

          <div className="amount-box">
            <div className="amount-label">Сумма, сум</div>
            <input
              ref={inputRef}
              className="amount-input"
              inputMode="numeric"
              placeholder="0"
              value={amount ? num(amount) : ''}
              onChange={(e) => setAmount(parseInputAmount(e.target.value))}
            />
            <div className="quick">
              {QUICK[c.type].map((value) => (
                <button
                  key={value}
                  onClick={() => {
                    haptic('select');
                    setAmount((a) => a + value);
                  }}
                >
                  +{num(value)}
                </button>
              ))}
              {amount > 0 && <button onClick={() => setAmount(0)}>Сброс</button>}
            </div>
          </div>
          <input
            className="note-input"
            placeholder="Комментарий (необязательно)"
            maxLength={120}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="sheet-cta">
          <button className="btn btn-primary" disabled={!amount} onClick={() => onAdd(amount, note.trim())}>
            Добавить в итог дня{amount ? ` — ${money(amount)}` : ''}
          </button>
        </div>
      </div>
    </>
  );
}
