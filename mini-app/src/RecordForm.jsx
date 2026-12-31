import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from './context';
import { BASE, convert, dayLabel } from './format';
import { t } from './i18n';
import { isIncoming, KINDS } from './kinds';
import { accountOptions, AmountField, Chips, Choice, Submit } from './ui';

// К чему относится запись: { id, text, fields }, где fields уйдут на сервер
function toOption({ paymentId, goalId, debtId, categoryId, title }) {
  if (paymentId) return { id: `payment-${paymentId}`, text: title, fields: { paymentId } };
  if (debtId) return { id: `debt-${debtId}`, text: title, fields: { debtId } };
  if (goalId) return { id: `goal-${goalId}`, text: title, fields: { goalId } };
  return categoryId ? { id: `category-${categoryId}`, text: title, fields: { categoryId } } : null;
}

function optionsOf({ payments, debts, goals, categories, accounts }, kind, initial) {
  let options = [];
  if (kind === 'fixed') {
    options = payments.filter((payment) => !payment.auto).map(({ id, title, amount, currency, accountId, nextDue }) => {
      const option = toOption({ paymentId: id, title });
      return { ...option, amount, currency, accountId, due: nextDue, fields: { ...option.fields, due: nextDue } };
    });
  }
  if (kind === 'debt') {
    options = debts.filter((debt) => !debt.done || debt.id === initial.debtId).map(({ id, title, left, currency }) => (
      { ...toOption({ debtId: id, title }), amount: left, currency, accountId: accounts.find((account) => account.currency === currency)?.id }
    ));
  }
  if (kind === 'goal') options = goals.filter((goal) => !goal.done).map(({ id, title }) => toOption({ goalId: id, title }));
  // общая «Копилка» нужна, только пока нет ни одной цели
  if (kind !== 'goal' || !options.length) {
    options.push(...categories.filter((c) => c.kind === kind).map(({ id, name }) => toOption({ categoryId: id, title: name })));
  }
  // правим старую запись: её цель уже куплена или платёж удалён, но выбор должен остаться виден
  const own = initial.kind === kind ? toOption(initial) : null;
  return own && !options.some(({ id }) => id === own.id) ? [own, ...options] : options;
}

// Без валюты — это сумма из чата, где её не назвали: сервер считает миллионы сумами, остальное — валютой счёта
const currencyKnown = ({ currency, value }) => Boolean(currency) || value >= 1e6;

export default function RecordForm({ initial = {}, submitLabel, onSubmit, children }) {
  const { state, open } = useApp();
  const { accounts, rates } = state;
  const [kind, setKind] = useState(initial.kind);
  const [amount, setAmount] = useState(initial.value || 0);
  const [choice, setChoice] = useState(toOption(initial)?.id);
  const [picked, setPicked] = useState(initial.accountId || null);
  const [ownName, setOwnName] = useState(null);
  const [note, setNote] = useState(initial.note || '');

  const options = kind ? optionsOf(state, kind, initial) : [];
  const chosen = options.find(({ id }) => id === choice);
  // у платежа своя сумма и валюта, но у прошлой оплаты они уже записаны
  const planned = chosen?.id === toOption(initial)?.id ? null : chosen;

  // ── Счёт: расход по умолчанию с основного, а куда пришёл доход, спрашиваем ──
  const asks = isIncoming(kind) && accounts.length > 1;
  const accountId = picked || planned?.accountId || (asks ? null : accounts[0]?.id) || null;
  const currencyWith = (id) => planned?.currency || accounts.find((account) => account.id === id)?.currency || initial.currency || BASE;
  const currency = currencyWith(accountId);
  // записи закрытого счёта остаются на нём
  const closed = initial.accountId && !accounts.some(({ id }) => id === initial.accountId) ? [{ id: initial.accountId, text: t.closedAccount }] : [];
  const accountChoice = [...closed, ...accountOptions(accounts)];

  const pickKind = (next) => {
    setKind(next);
    setChoice(undefined);
    setOwnName(null);
  };
  const pickOption = (id) => {
    const option = options.find((item) => item.id === id);
    setChoice(id === choice ? undefined : id);
    setOwnName(null);
    if (!option.amount || id === choice) return;
    // сумма платежа или долга известна заранее, введённую вручную не трогаем. Но если в другой валюте
    // она больше, чем нужно, значит, набирали в прежней: миллион сумов не станет миллионом долларов
    if (!amount || amount === chosen?.amount) setAmount(option.amount);
    else if (option.currency !== currency && amount > option.amount) setAmount(convert(amount, currency, option.currency, rates));
  };
  // Прежнюю сумму переводим в валюту другого счёта, а набранную сейчас оставляем
  const pickAccount = (id) => {
    if (amount === initial.value && currencyKnown(initial)) setAmount(convert(amount, currency, currencyWith(id), rates));
    setPicked(id);
  };
  const add = () => {
    if (kind === 'fixed') return open('payment');
    if (kind === 'debt') return open('debtForm');
    if (kind === 'goal') return open('goal');
    setChoice(undefined);
    return setOwnName('');
  };
  const submit = (event) => {
    event.preventDefault();
    onSubmit({ kind, amount, currency, accountId, note, title: ownName || '', ...chosen?.fields });
  };

  return (
    <form className="stack" onSubmit={submit}>
      <AmountField value={amount} currency={currency} onChange={setAmount} />
      {/* взятое в долг остаётся в своём долге: меняются только сумма, счёт и дата */}
      {kind !== 'loan' && <Chips label={t.whatIsIt} options={KINDS.map((id) => ({ id, text: t.kinds[id] }))} value={kind} onPick={pickKind} />}
      {kind && kind !== 'loan' && (
        <div className="choice">
          <Chips label={t.whatFor} options={options} value={choice} onPick={pickOption}>
            {ownName === null
              ? <button type="button" className="chip add" aria-label={t.add} onClick={add}><Plus size={18} /></button>
              : <input className="chip" autoFocus aria-label={t.name} placeholder={t.name} maxLength={40} value={ownName} onChange={(event) => setOwnName(event.target.value)} onBlur={() => ownName.trim() || setOwnName(null)} />}
          </Chips>
          {planned?.due && <p><small>{t.closesDue(dayLabel(planned.due))}</small></p>}
        </div>
      )}
      {kind && accountChoice.length > 1 && (
        <Choice label={isIncoming(kind) ? t.cameTo : t.paidFrom} options={accountChoice} value={accountId} onPick={pickAccount} />
      )}
      {kind && (
        <input className="line" aria-label={t.note} placeholder={t.note} maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} />
      )}
      {children}
      <Submit disabled={!amount || !kind || (kind === 'debt' && !chosen) || (asks && !accountId)}>{submitLabel}</Submit>
    </form>
  );
}
