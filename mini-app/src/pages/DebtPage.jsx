import { useState } from 'react';
import { CalendarDays, Image, Pencil } from 'lucide-react';
import { useAccounts, useApp } from '../context';
import { dueText, wordsFor } from '../debts';
import { short } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Bar, Choice, Header, Money, Records, RoundButton, Submit } from '../ui';

export default function DebtPage({ id }) {
  const { state, busy, change, back, open, notify } = useApp();
  const accounts = useAccounts();
  const debt = state.debts.find((item) => item.id === id);
  const [typed, setTyped] = useState(null); // { amount, currency }, пока сумму не исправили, возвращаем всё
  const [picked, setPicked] = useState(null);
  if (!debt) return null; // долг только что удалили

  const { title, lent, amount, left, currency, done, items } = debt;
  const words = wordsFor(debt);
  const sum = typed || { amount: left, currency };
  const same = accounts.filter((item) => item.currency === currency);
  // куда пришли деньги, угадываем, только если счёт в этой валюте один
  const usual = lent && accounts.length > 1 ? same.length === 1 && same[0] : same[0] || accounts[0];
  const account = accounts.find((item) => item.id === picked) || usual || null;

  const giveBack = async (event) => {
    event.preventDefault();
    if (!(await change('POST', '/records', { kind: lent ? 'returned' : 'debt', debtId: id, ...sum, accountId: account?.id }))) return;
    notify({ text: t.recorded });
    back();
  };
  const mark = async (action) => {
    if (await change('POST', `/debts/${id}/${action}`)) back();
  };

  return (
    <>
      <Header title={title}>
        {lent && !done && <RoundButton Icon={Image} label={t.look} onClick={() => open('look', { id, lent })} />}
        <RoundButton Icon={Pencil} label={t.edit} onClick={() => open('debtForm', { debt })} />
      </Header>
      <div className="debt">
        <p className="total"><Money value={done ? amount : left} currency={currency} /> <small>{done ? words.closed : words.left}</small></p>
        {!done && left < amount && <Bar share={1 - left / amount} tone="lime" />}
        {!done && left < amount && <small>{words.part(short(amount - left, currency), short(amount, currency))}</small>}
        {!done && <Due debt={debt} />}
      </div>
      {!done && (
        <form className="stack" onSubmit={giveBack}>
          <AmountField
            label={words.howMuch}
            value={sum.amount}
            currency={sum.currency}
            into={account?.currency}
            onChange={(value) => setTyped({ ...sum, amount: value })}
            onCurrency={(code, value) => setTyped({ currency: code, amount: value })}
          />
          {accounts.length > 1 && <Choice label={lent ? t.cameTo : t.paidFrom} options={accountOptions(accounts)} value={account?.id} onPick={setPicked} />}
          <Submit disabled={!sum.amount || (accounts.length > 0 && !account)}>{words.back}</Submit>
        </form>
      )}
      {items.length > 0 && (
        <>
          <h2>{t.history}</h2>
          {/* чей это долг, уже видно в заголовке */}
          <Records items={items.map((item) => ({ ...item, title: ['loan', 'lent'].includes(item.kind) ? words.more : words.less }))} withDay />
        </>
      )}
      {!done && <button type="button" className="quiet" disabled={busy} onClick={() => mark('done')}>{words.mark}<small>{words.markHint}</small></button>}
      {/* возвращённый полностью откроется сам, если удалить запись о возврате */}
      {done && left > 0 && <button type="button" className="quiet" disabled={busy} onClick={() => mark('reopen')}>{t.returnDebt}</button>}
    </>
  );
}

// Срок меняют прямо здесь, даже если он уже прошёл: поверх слов лежит прозрачное поле с датой
function Due({ debt }) {
  const { state: { today }, change } = useApp();
  const { id, due } = debt;
  return (
    <label className={`due ${due && due < today ? 'danger' : ''}`}>
      <CalendarDays size={18} /> <span>{due ? dueText(debt, today) : t.setDue}</span>
      <input type="date" aria-label={wordsFor(debt).dueDate} value={due || ''} onChange={(event) => change('PUT', `/debts/${id}`, { due: event.target.value })} />
    </label>
  );
}
