import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useApp } from './context';
import { dayLabel, num, parseAmount } from './format';
import { hasBackButton } from './telegram';

export function Header({ title, children }) {
  const { nested, back } = useApp();
  return (
    <header className="header">
      {nested && !hasBackButton && <RoundButton Icon={ArrowLeft} label="Назад" onClick={back} />}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export function RoundButton({ Icon, label, className = '', ...props }) {
  return (
    <button type="button" className={`round ${className}`} aria-label={label} {...props}>
      <Icon size={20} strokeWidth={2} />
    </button>
  );
}

// Главное действие экрана
export function Submit({ children, disabled }) {
  const { busy } = useApp();
  return (
    <button type="submit" className="submit" disabled={disabled || busy}>
      {children}
      <span className="round"><ArrowRight size={20} /></span>
    </button>
  );
}

// Удаляет со второго нажатия, чтобы не открывать отдельное окно с вопросом. warning — что пропадёт вместе с этим
export function DeleteButton({ onDelete, warning }) {
  const { busy } = useApp();
  const [asked, setAsked] = useState(false);
  return (
    <button type="button" className="quiet danger" disabled={busy} onBlur={() => setAsked(false)} onClick={() => (asked ? onDelete() : setAsked(true))}>
      {asked ? 'Нажми ещё раз, чтобы удалить' : 'Удалить'}
      {asked && warning && <small>{warning}</small>}
    </button>
  );
}

export function Money({ value, plus = false }) {
  const { state } = useApp();
  return <span className="money">{plus && value > 0 ? '+' : ''}{num(value)} <small>{state.currency}</small></span>;
}

export function Bar({ share, tone = '' }) {
  return <span className={`bar ${tone}`} aria-hidden="true">{share > 0 && <span style={{ width: `${Math.min(share, 1) * 100}%` }} />}</span>;
}

export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

// Сумма с пробелами между разрядами. Кнопка «000» дописывает тысячи: суммы в сумах длинные
export function AmountField({ label, value, onChange, placeholder = '0' }) {
  const { state } = useApp();
  const input = useRef(null);
  const digitsAfterCaret = useRef(null);

  const edit = (event) => {
    const { value: text, selectionStart } = event.target;
    digitsAfterCaret.current = text.slice(selectionStart).replace(/\D/g, '').length;
    onChange(parseAmount(text));
  };

  // Пробелы переставились, поэтому возвращаем курсор к той же цифре
  useLayoutEffect(() => {
    if (digitsAfterCaret.current === null) return;
    const text = input.current.value;
    let caret = text.length;
    for (let left = digitsAfterCaret.current; left > 0 && caret > 0; caret -= 1) if (/\d/.test(text[caret - 1])) left -= 1;
    input.current.setSelectionRange(caret, caret);
    digitsAfterCaret.current = null;
  });

  return (
    <div className="field">
      {label && <span>{label}</span>}
      <div className="box amount">
        <input ref={input} inputMode="numeric" autoComplete="off" aria-label={label || 'Сумма'} placeholder={placeholder} value={value ? num(value) : ''} onChange={edit} />
        {value > 0 && value < 1e9 && (
          <button type="button" aria-label="Добавить три нуля" onPointerDown={(event) => event.preventDefault()} onClick={() => onChange(value * 1000)}>000</button>
        )}
        <span>{state.currency}</span>
      </div>
    </div>
  );
}

export function Chips({ label, options, value, onPick, children }) {
  // После выбора клавиатура больше не нужна и только закрывает кнопку внизу
  const pick = (id) => {
    document.activeElement?.blur();
    onPick(id);
  };
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(({ id, text }) => (
        <button key={id} type="button" className="chip" aria-pressed={id === value} onClick={() => pick(id)}>{text}</button>
      ))}
      {children}
    </div>
  );
}

export function Toggle({ label, hint, value, onChange }) {
  return (
    <button type="button" className="toggle" role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      <span>{label}{hint && <small>{hint}</small>}</span>
      <i />
    </button>
  );
}

export function Empty({ text, action, onAction }) {
  return (
    <section className="empty">
      <p>{text}</p>
      <button type="button" className="submit" onClick={onAction}>
        {action}
        <span className="round"><ArrowRight size={20} /></span>
      </button>
    </section>
  );
}

// Список записей: нажатие открывает правку
export function Records({ items, withDay = false }) {
  const { open } = useApp();
  return (
    <section className="card">
      {items.map((item) => {
        const details = [withDay && dayLabel(item.date), item.note].filter(Boolean).join(', ');
        return (
          <button key={item.id} type="button" className="row" onClick={() => open('record', { item })}>
            <span className="name">{item.title}{details && <small>{details}</small>}</span>
            <span className="number">{item.kind === 'income' ? '+' : ''}{num(item.amount)}</span>
          </button>
        );
      })}
    </section>
  );
}
