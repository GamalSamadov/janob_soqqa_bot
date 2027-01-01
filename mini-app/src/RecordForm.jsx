import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAccounts, useApp } from './context';
import { wordsFor } from './debts';
import { BASE, convert, dayLabel, shown } from './format';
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
    options = payments.filter((payment) => !payment.auto).map(({ id, title, amount, currency, nextDue }) => {
      const option = toOption({ paymentId: id, title });
      return { ...option, amount, currency, due: nextDue, fields: { ...option.fields, due: nextDue } };
    });
  }
  if (kind === 'debt') {
    options = debts.filter((debt) => !debt.done || debt.id === initial.debtId).map(({ id, title, lent, earned, left, currency }) => {
      const same = accounts.filter((account) => account.currency === currency);
      const plan = { amount: left, currency, accountId: lent && same.length > 1 ? undefined : same[0]?.id };
      if (!lent) return { ...toOption({ debtId: id, title }), ...plan };
      return { ...toOption({ debtId: id, title: `${wordsFor({ lent, earned }).back}: ${title}` }), ...plan, fields: { debtId: id, kind: 'returned' } };
    });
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

const NOWHERE = 0; // деньги прошли мимо его счетов: заплатил кто-то другой

export default function RecordForm({ initial = {}, submitLabel, onSubmit, children }) {
  const { state, open } = useApp();
  const { rates } = state;
  const accounts = useAccounts();
  const [kind, setKind] = useState(initial.kind);
  const [amount, setAmount] = useState(initial.value || 0);
  const [choice, setChoice] = useState(toOption(initial)?.id);
  const [picked, setPicked] = useState(initial.outside ? NOWHERE : initial.accountId || null);
  const [own, setOwn] = useState(null); // валюта, которую выбрали нажатием на неё: дальше от счёта она не зависит
  const [ownName, setOwnName] = useState(null);
  const [note, setNote] = useState(initial.note || '');

  const options = kind ? optionsOf({ ...state, accounts }, kind, initial) : [];
  const chosen = options.find(({ id }) => id === choice);
  // у платежа своя сумма и валюта, но у прошлой оплаты они уже записаны
  const planned = chosen?.id === toOption(initial)?.id ? null : chosen;

  // ── Счёт: расход по умолчанию с основного. Куда пришли деньги и с какого счёта платёж, спрашиваем ──
  const incoming = isIncoming(chosen?.fields.kind || kind);
  const asks = (incoming || Boolean(planned?.due)) && accounts.length > 1;
  const accountId = picked ?? planned?.accountId ?? (asks ? null : accounts[0]?.id) ?? null;
  const currencyOf = (id) => accounts.find((account) => account.id === id)?.currency;
  const currencyWith = (id) => own || planned?.currency || currencyOf(id) || initial.currency || (initial.id ? BASE : shown);
  const currency = currencyWith(accountId);
  // записи закрытого счёта остаются на нём, а прошедшие мимо счетов — мимо них
  const closed = initial.accountId && !accounts.some(({ id }) => id === initial.accountId) ? [{ id: initial.accountId, text: t.closedAccount }] : [];
  const outside = initial.outside ? [{ id: NOWHERE, text: t.notMine }] : [];
  const accountChoice = [...closed, ...outside, ...accountOptions(accounts)];

  // Сумму платежа или долга подставили сами: без него она ни к чему. Набранную не трогаем
  const filled = Boolean(planned?.amount) && amount === convert(planned.amount, planned.currency, currency, rates);
  const unpick = () => {
    setChoice(undefined);
    setOwnName(null);
    if (!filled) return;
    setAmount(0);
    setOwn(null);
  };
  const pickKind = (next) => {
    unpick();
    setKind(next);
  };
  const pickOption = (id) => {
    if (id === choice) return unpick();
    const option = options.find((item) => item.id === id);
    setChoice(id);
    setOwnName(null);
    if (option.amount && (!amount || filled)) {
      setAmount(option.amount);
      setOwn(null);
    } else if (option.amount && !own && option.currency !== currency && amount > option.amount) {
      // набирали в другой валюте: миллион сумов не станет миллионом долларов
      setAmount(convert(amount, currency, option.currency, rates));
    }
    return undefined;
  };
  // Прежнюю сумму переводим в валюту другого счёта, а набранную сейчас оставляем
  const pickAccount = (id) => {
    if (!own && amount === initial.value && currencyKnown(initial)) setAmount(convert(amount, currency, currencyWith(id), rates));
    setPicked(id);
  };
  const pickCurrency = (next, value) => {
    setOwn(next);
    setAmount(value);
  };
  const add = () => {
    if (kind === 'fixed') return open('payment');
    if (kind === 'debt') return open('debtForm');
    if (kind === 'goal') return open('goal');
    unpick();
    return setOwnName('');
  };
  const submit = (event) => {
    event.preventDefault();
    onSubmit({ kind, amount, currency, accountId, note, title: ownName || '', ...chosen?.fields });
  };

  return (
    <form className="stack" onSubmit={submit}>
      <AmountField value={amount} currency={currency} into={currencyOf(accountId)} onChange={setAmount} onCurrency={pickCurrency} />
      {/* взятое, данное и возвращённое остаётся в своём долге: меняются только сумма, счёт и дата */}
      {(!kind || KINDS.includes(kind)) && <Chips label={t.whatIsIt} options={KINDS.map((id) => ({ id, text: t.kinds[id] }))} value={kind} onPick={pickKind} />}
      {KINDS.includes(kind) && (
        <div className="choice">
          <Chips label={t.whatFor} options={options} value={choice} onPick={pickOption}>
            {ownName === null
              ? <button type="button" className="chip add" aria-label={t.add} onClick={add}><Plus size={18} /></button>
              : <input className="chip" autoFocus aria-label={t.name} placeholder={t.name} maxLength={40} value={ownName} onChange={(event) => setOwnName(event.target.value)} onBlur={() => ownName.trim() || setOwnName(null)} />}
          </Chips>
          {planned?.due && <p><small>{t.closesDue(dayLabel(planned.due, state.today))}</small></p>}
        </div>
      )}
      {kind && accountChoice.length > 1 && (
        <Choice label={incoming ? t.cameTo : t.paidFrom} options={accountChoice} value={accountId} onPick={pickAccount} />
      )}
      {kind && (
        <input className="line" aria-label={t.note} placeholder={t.note} maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} />
      )}
      {children}
      {/* чей это долг, старая запись может и не знать */}
      <Submit disabled={!amount || !kind || (kind === 'debt' && !chosen && initial.kind !== 'debt') || (asks && accountId === null)}>{submitLabel}</Submit>
    </form>
  );
}
