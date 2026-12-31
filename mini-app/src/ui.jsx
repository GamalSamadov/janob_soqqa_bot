import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Banknote, CreditCard } from 'lucide-react';
import { useApp } from './context';
import { BASE, dayLabel, num, parseAmount, short, signOf, typing } from './format';
import { t } from './i18n';
import { isIncoming } from './kinds';
import { hasBackButton } from './telegram';

export function Header({ title, children }) {
  const { nested, back } = useApp();
  return (
    <header className="header">
      {nested && !hasBackButton && <RoundButton Icon={ArrowLeft} label={t.back} onClick={back} />}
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

// Главное действие экрана. С onClick работает само, без него отправляет форму
export function Submit({ children, disabled, onClick }) {
  const { busy } = useApp();
  return (
    <button type={onClick ? 'button' : 'submit'} className="submit" disabled={disabled || busy} onClick={onClick}>
      {children}
      <span className="round"><ArrowRight size={20} /></span>
    </button>
  );
}

// Удаляет со второго нажатия, чтобы не открывать отдельное окно с вопросом. warning — что пропадёт вместе с этим
export function DeleteButton({ onDelete, warning, label = t.remove, sure = t.removeSure }) {
  const { busy } = useApp();
  const [asked, setAsked] = useState(false);
  return (
    <button type="button" className="quiet danger" disabled={busy} onBlur={() => setAsked(false)} onClick={() => (asked ? onDelete() : setAsked(true))}>
      {asked ? sure : label}
      {asked && warning && <small>{warning}</small>}
    </button>
  );
}

// before — знак перед суммой: «+» или «≈»
export function Money({ value, currency, before = '' }) {
  return <span className="money">{before}{num(value, currency)} <small>{signOf(currency)}</small></span>;
}

export function Bar({ share, tone = '' }) {
  return <span className={`bar ${tone}`} aria-hidden="true">{share > 0 && <span style={{ width: `${Math.min(share, 1) * 100}%` }} />}</span>;
}

// ── Счета ──
export function accountName({ title, digits }) {
  return digits ? `${title} •• ${digits}` : title;
}

export function accountOptions(accounts) {
  return accounts.map((account) => ({ id: account.id, text: accountName(account) }));
}

const TONES = 6;

// Счёт картой, как в приложении банка
export function BankCard({ account: { title, kind, digits, balance, currency, tone } }) {
  const Icon = kind === 'cash' ? Banknote : CreditCard;
  return (
    <span className={`bank tone-${tone % TONES}`}>
      <span className="bank-title"><span>{title}</span><Icon size={22} strokeWidth={1.75} /></span>
      <strong className={num(balance, currency).length > 11 ? 'long' : ''}><Money value={balance} currency={currency} /></strong>
      <small>{digits ? `•• ${digits}` : t.accountKinds[kind]}</small>
    </span>
  );
}

// ── Поля ──
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

// Сумма с пробелами между разрядами. Кнопка «000» дописывает тысячи: суммы в сумах длинные
export function AmountField({ label, value, currency = BASE, onChange }) {
  const input = useRef(null);
  const afterCaret = useRef(null);
  const [text, setText] = useState('');
  // набранное помним как есть: в «12,» уже есть запятая, а в числе её нет
  const typed = typing(text, currency);
  const kept = parseAmount(typed) === value ? typed : '';
  const shown = kept || (value ? num(value, currency) : '');

  const edit = (event) => {
    const { value: next, selectionStart } = event.target;
    afterCaret.current = next.slice(selectionStart).replace(/[^\d,.]/g, '').length;
    setText(next);
    onChange(parseAmount(typing(next, currency)));
  };

  // Пробелы переставились, поэтому возвращаем курсор к той же цифре
  useLayoutEffect(() => {
    if (afterCaret.current === null) return;
    const { value: current } = input.current;
    let caret = current.length;
    for (let left = afterCaret.current; left > 0 && caret > 0; caret -= 1) if (/[\d,]/.test(current[caret - 1])) left -= 1;
    input.current.setSelectionRange(caret, caret);
    afterCaret.current = null;
  });

  return (
    <div className="field">
      {label && <span>{label}</span>}
      <div className="box amount">
        <input ref={input} inputMode={currency === BASE ? 'numeric' : 'decimal'} autoComplete="off" aria-label={label || t.amount} placeholder="0" value={shown} onChange={edit} />
        {currency === BASE && value > 0 && value < 1e9 && (
          <button type="button" aria-label={t.addZeros} onPointerDown={(event) => event.preventDefault()} onClick={() => onChange(value * 1000)}>000</button>
        )}
        <span>{signOf(currency)}</span>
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

// Выбор с подписью сверху
export function Choice({ label, ...props }) {
  return (
    <div className="field">
      <span>{label}</span>
      <Chips label={label} {...props} />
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
      <Submit onClick={onAction}>{action}</Submit>
    </section>
  );
}

// Список записей: нажатие открывает правку. Перевод между счетами лежит в поле transfer
export function Records({ items, withDay = false }) {
  const { open } = useApp();
  return (
    <section className="card">
      {items.map((item) => {
        const { transfer, id, kind, title, note, date, value, currency } = item;
        const details = [withDay && dayLabel(date), note].filter(Boolean).join(', ');
        return (
          <button key={`${transfer ? 'transfer' : 'record'}-${id}`} type="button" className="row" onClick={() => (transfer ? open('transfer', { transfer }) : open('record', { item }))}>
            <span className="name">{title}{details && <small>{details}</small>}</span>
            <span className="number">{isIncoming(kind) ? '+' : ''}{short(value, currency)}</span>
          </button>
        );
      })}
    </section>
  );
}
