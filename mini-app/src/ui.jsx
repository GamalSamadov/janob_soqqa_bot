import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Banknote, ChevronDown, CreditCard, GraduationCap, Snowflake } from 'lucide-react';
import { useApp } from './context';
import { BASE, capital, convert, dayLabel, digitsOf, isTiny, money, num, parseAmount, short, shown, signOf, typing } from './format';
import { t } from './i18n';
import { isIncoming, SCHOOL } from './kinds';
import { hasBackButton } from './telegram';

// Нажали рядом с полем, пока открыта клавиатура: без этого она закроется, всё сдвинется, и нажатие придётся мимо кнопки
export const keepFocus = (event) => event.preventDefault();

export function Header({ title, children }) {
  const { nested, back } = useApp();
  return (
    <header className="header">
      {nested && !hasBackButton && <RoundButton Icon={ArrowLeft} label={t.back} onClick={back} />}
      <h1 className={children && title.length > 16 ? 'long' : ''}>{title}</h1>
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

// ── Суммы ──
// before — знак перед суммой: «+» или «≈». С onPick знак валюты можно нажать.
// Сколько знаков в сумме, знает и styles.css: на карте длинная становится мельче
export function Money({ value, currency, before = '', onPick }) {
  const text = before + num(value, currency);
  const sign = signOf(currency);
  return (
    <span className="money" style={{ '--chars': text.length + sign.length + (onPick ? 3 : 1) }}>
      {text} <small>{onPick ? <Currency value={currency} amount={value} onPick={onPick} /> : sign}</small>
    </span>
  );
}

// Знак валюты, который можно нажать. Список рисует сам телефон: сначала свои валюты, потом все остальные.
// С amount сразу видно, сколько это в каждой
export function Currency({ value, amount, onPick, className = '', children }) {
  const { state: { rates, currencies: { own, other } } } = useApp();
  const option = ({ id, name }) => (
    <option key={id} value={id}>{capital(name)}{amount ? `: ${money(convert(amount, value, id, rates), id)}` : ''}</option>
  );
  return (
    <span className={`currency ${className}`}>
      {children || <>{signOf(value)}<ChevronDown size={16} /></>}
      <select aria-label={t.currency} value={value} onChange={(event) => onPick(event.target.value)}>
        {own.map(option)}
        <optgroup label={t.otherCurrencies}>{other.map(option)}</optgroup>
      </select>
    </span>
  );
}

// Общая сумма. Выбрали другую валюту — в ней сразу все общие суммы приложения
export function Total(props) {
  const { change } = useApp();
  return <Money {...props} currency={shown} onPick={(currency) => change('PATCH', '/settings', { currency })} />;
}

// Сумма в строке списка. Если она в другой валюте, ниже — сколько это в валюте общих сумм.
// worth — уже посчитано сервером по курсу того дня
export function Amount({ value, currency, worth, before = '' }) {
  const { state: { rates } } = useApp();
  const foreign = currency && currency !== shown && value !== 0;
  return (
    <span className="number">
      {before}{short(value, currency || BASE)}
      {foreign && <small>≈ {money(worth ?? convert(value, currency, shown, rates), shown)}</small>}
    </span>
  );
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

export const TONES = 6;
const ICONS = { cash: Banknote, [SCHOOL]: GraduationCap };

// Карта: сверху название, внизу сумма. Под ними картинка, а без неё цвет из className. photo — картинка, которую только выбирают
export function Card({ title, Icon, picture, photo, className, children }) {
  const back = photo || (picture && { backgroundImage: `url(/api/pictures/${picture})` });
  return (
    <span className={`bank ${back ? 'photo' : className}`}>
      {back && <span className="bank-back" style={back} />}
      <span className="bank-title"><span>{title}</span><Icon size={22} strokeWidth={1.75} /></span>
      <span className="bank-sum">
        <strong>{children[0]}</strong>
        <small className="bank-more">{children[1]}</small>
      </span>
    </span>
  );
}

// Счёт картой, как в приложении банка. Сверху свободные деньги, рядом со снежинкой — замороженные под цели.
// На странице счёта (whole) валюту общих сумм можно сменить и здесь
export function BankCard({ account: { title, kind, digits, balance, frozen, currency, worth, tone, picture }, whole, photo }) {
  const Shown = whole ? Total : Money;
  const Own = currency === shown ? Shown : Money;
  return (
    <Card title={title} Icon={ICONS[kind] || CreditCard} picture={picture} photo={photo} className={`tone-${tone % TONES}`}>
      <Own value={balance} currency={currency} />
      <>
        <span>{digits ? `•• ${digits}` : t.accountKinds[kind] || t.school.waiting}</span>
        {currency !== shown && balance !== 0 && <Shown value={worth} currency={shown} before="≈ " />}
        {frozen > 0 && <span className="frozen" aria-label={`${t.frozen}: ${money(frozen, currency)}`}><Snowflake size={12} strokeWidth={2.25} />{money(frozen, currency)}</span>}
      </>
    </Card>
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

// Сумма с пробелами между разрядами. Кнопка «000» дописывает тысячи: там, где нет копеек, суммы длинные.
// С onCurrency валюту можно сменить. into — валюта счёта, с которого заплатят: под полем видно, сколько это в ней
export function AmountField({ label, hint, value, currency = BASE, into, onChange, onCurrency }) {
  const { state: { rates } } = useApp();
  const input = useRef(null);
  const afterCaret = useRef(null);
  const [text, setText] = useState('');
  // набранное помним как есть: в «12,» уже есть запятая, а в числе её нет
  const typed = typing(text, currency);
  const kept = parseAmount(typed) === value ? typed : '';
  const near = into && into !== currency ? into : shown;
  const isWhole = digitsOf(currency) === 0;

  const edit = (event) => {
    const { value: next, selectionStart } = event.target;
    afterCaret.current = next.slice(selectionStart).replace(/[^\d,.]/g, '').length;
    setText(next);
    onChange(parseAmount(typing(next, currency)));
  };

  const pick = (next) => onCurrency(next, isTiny(value, currency, rates) ? value : convert(value, currency, next, rates));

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
        <input ref={input} inputMode={isWhole ? 'numeric' : 'decimal'} autoComplete="off" aria-label={label || t.amount} placeholder="0" value={kept || (value ? num(value, currency) : '')} onChange={edit} />
        {isWhole && value > 0 && value < 1e9 && (
          <button type="button" aria-label={t.addZeros} onPointerDown={(event) => event.preventDefault()} onClick={() => onChange(value * 1000)}>000</button>
        )}
        {onCurrency ? <Currency value={currency} amount={value} onPick={pick} /> : <span>{signOf(currency)}</span>}
      </div>
      {near !== currency && value > 0 && <small>≈ {money(convert(value, currency, near, rates), near)}</small>}
      {hint && <small>{hint}</small>}
    </div>
  );
}

// Ключ, которым подключают другой сервис: сервер сразу проверяет, подходит ли он
export function KeyForm({ label, placeholder, path }) {
  const { change, busy } = useApp();
  const [key, setKey] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (await change('POST', path, { key })) setKey('');
  };
  return (
    <form className="stack" onSubmit={submit}>
      <Field label={label}>
        <input className="box" placeholder={placeholder} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false" value={key} onChange={(event) => setKey(event.target.value)} />
      </Field>
      <Submit disabled={!key.trim()}>{busy ? t.checkingKey : t.connect}</Submit>
    </form>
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
  const { state: { today }, open } = useApp();
  return (
    <section className="card">
      {items.map((item) => {
        const { transfer, id, kind, title, note, date, value, currency, amount, frozen } = item;
        const details = [withDay && dayLabel(date, today), frozen && t.frozen.toLowerCase(), note].filter(Boolean).join(', ');
        return (
          <button key={`${transfer ? 'transfer' : 'record'}-${id}`} type="button" className="row" onClick={() => (transfer ? open('transfer', { transfer }) : open('record', { item }))}>
            <span className="name">{title}{details && <small>{details}</small>}</span>
            <Amount value={value} currency={currency} worth={amount} before={isIncoming(kind) && value > 0 ? '+' : ''} />
          </button>
        );
      })}
    </section>
  );
}
