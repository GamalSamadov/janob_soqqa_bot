import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from './context';
import { dayLabel } from './format';
import { KINDS, KIND_LABEL } from './kinds';
import { AmountField, Chips, Field, Submit } from './ui';

const KIND_OPTIONS = KINDS.map((kind) => ({ id: kind, text: KIND_LABEL[kind] }));

// К чему относится запись: { id, text, fields }, где fields уйдут на сервер
function toOption({ paymentId, goalId, categoryId, title }) {
  if (paymentId) return { id: `payment-${paymentId}`, text: title, fields: { paymentId } };
  if (goalId) return { id: `goal-${goalId}`, text: title, fields: { goalId } };
  return categoryId ? { id: `category-${categoryId}`, text: title, fields: { categoryId } } : null;
}

function optionsOf({ payments, goals, categories }, kind, initial) {
  let options = [];
  if (kind === 'fixed') {
    options = payments.filter((payment) => !payment.auto).map(({ id, title, amount, nextDue }) => {
      const option = toOption({ paymentId: id, title });
      return { ...option, amount, due: nextDue, fields: { ...option.fields, due: nextDue } };
    });
  }
  if (kind === 'goal') options = goals.filter((goal) => !goal.done).map(({ id, title }) => toOption({ goalId: id, title }));
  // общая «Копилка» нужна, только пока нет ни одной цели
  if (kind !== 'goal' || !options.length) {
    options.push(...categories.filter((c) => c.kind === kind && c.name !== KIND_LABEL[kind]).map(({ id, name }) => toOption({ categoryId: id, title: name })));
  }
  // правим старую запись: её цель уже куплена или платёж удалён, но выбор должен остаться виден
  const own = initial.kind === kind ? toOption(initial) : null;
  return own && !options.some(({ id }) => id === own.id) ? [own, ...options] : options;
}

export default function RecordForm({ initial = {}, submitLabel, onSubmit, children }) {
  const { state, open } = useApp();
  const [kind, setKind] = useState(initial.kind);
  const [amount, setAmount] = useState(initial.amount || 0);
  const [choice, setChoice] = useState(toOption(initial)?.id);
  const [ownName, setOwnName] = useState(null);
  const [note, setNote] = useState(initial.note || '');

  const options = kind ? optionsOf(state, kind, initial) : [];
  const chosen = options.find(({ id }) => id === choice);

  const pickKind = (next) => {
    setKind(next);
    setChoice(undefined);
    setOwnName(null);
  };
  const pickOption = (id) => {
    const option = options.find((item) => item.id === id);
    setChoice(id === choice ? undefined : id);
    setOwnName(null);
    // сумма платежа известна заранее; введённую вручную не трогаем
    if (option.amount && (!amount || amount === chosen?.amount)) setAmount(option.amount);
  };
  const add = () => {
    if (kind === 'fixed') return open('payment');
    if (kind === 'goal') return open('goal');
    setChoice(undefined);
    return setOwnName('');
  };
  const submit = (event) => {
    event.preventDefault();
    onSubmit({ kind, amount, note, title: ownName || '', ...chosen?.fields });
  };

  return (
    <form className="stack" onSubmit={submit}>
      <AmountField value={amount} onChange={setAmount} />
      <Chips label="Что это" options={KIND_OPTIONS} value={kind} onPick={pickKind} />
      {kind && (
        <div className="choice">
          <Chips label="На что" options={options} value={choice} onPick={pickOption}>
            {ownName === null
              ? <button type="button" className="chip add" aria-label="Добавить" onClick={add}><Plus size={18} /></button>
              : <input className="chip" autoFocus aria-label="Название" placeholder="Название" maxLength={40} value={ownName} onChange={(event) => setOwnName(event.target.value)} onBlur={() => ownName.trim() || setOwnName(null)} />}
          </Chips>
          {chosen?.due && <p><small>Закроет срок: {dayLabel(chosen.due)}</small></p>}
        </div>
      )}
      {kind && (
        <input className="line" aria-label="Комментарий" placeholder="Комментарий" maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} />
      )}
      {children}
      <Submit disabled={!amount || !kind}>{submitLabel}</Submit>
    </form>
  );
}
