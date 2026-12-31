import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useApp } from '../context';
import { short } from '../format';
import { payBack } from '../debts';
import { t } from '../i18n';
import { accountOptions, AmountField, Bar, Choice, Header, Money, Records, RoundButton, Submit } from '../ui';

export default function DebtPage({ id }) {
  const { state, busy, change, back, open, notify } = useApp();
  const { accounts, debts, today } = state;
  const debt = debts.find((item) => item.id === id);
  const [typed, setTyped] = useState(null); // { amount, currency }, пока сумму не исправили, отдаём всё
  const [picked, setPicked] = useState(null);
  if (!debt) return null; // долг только что удалили

  const { title, amount, left, currency, due, done, items } = debt;
  const sum = typed || { amount: left, currency };
  const account = accounts.find((item) => (picked ? item.id === picked : item.currency === currency)) || accounts[0];

  const repay = async (event) => {
    event.preventDefault();
    if (!(await change('POST', '/records', { kind: 'debt', debtId: id, ...sum, accountId: account?.id }))) return;
    notify({ text: t.recorded });
    back();
  };
  const mark = async (action) => {
    if (await change('POST', `/debts/${id}/${action}`)) back();
  };

  return (
    <>
      <Header title={title}>
        <RoundButton Icon={Pencil} label={t.edit} onClick={() => open('debtForm', { debt })} />
      </Header>
      <div className="debt">
        <p className="total"><Money value={done ? amount : left} currency={currency} /> <small>{done ? t.repaidAll : t.leftToPay}</small></p>
        {!done && left < amount && <Bar share={1 - left / amount} tone="lime" />}
        {!done && left < amount && <small>{t.repaidOf(short(amount - left, currency), short(amount, currency))}</small>}
        {!done && due && <small className={due < today ? 'danger' : ''}>{payBack(due, today)}</small>}
      </div>
      {!done && (
        <form className="stack" onSubmit={repay}>
          <AmountField
            label={t.givingBack}
            value={sum.amount}
            currency={sum.currency}
            into={account?.currency}
            onChange={(value) => setTyped({ ...sum, amount: value })}
            onCurrency={(code, value) => setTyped({ currency: code, amount: value })}
          />
          {accounts.length > 1 && <Choice label={t.paidFrom} options={accountOptions(accounts)} value={account.id} onPick={setPicked} />}
          <Submit disabled={!sum.amount}>{t.giveBack}</Submit>
        </form>
      )}
      {items.length > 0 && (
        <>
          <h2>{t.history}</h2>
          {/* чей это долг, уже видно в заголовке */}
          <Records items={items.map((item) => ({ ...item, title: item.kind === 'loan' ? t.borrowed : t.repaid }))} withDay />
        </>
      )}
      {!done && <button type="button" className="quiet" disabled={busy} onClick={() => mark('done')}>{t.markRepaid}<small>{t.markRepaidHint}</small></button>}
      {/* отданный полностью вернётся сам, если удалить запись о возврате */}
      {done && left > 0 && <button type="button" className="quiet" disabled={busy} onClick={() => mark('reopen')}>{t.returnDebt}</button>}
    </>
  );
}
