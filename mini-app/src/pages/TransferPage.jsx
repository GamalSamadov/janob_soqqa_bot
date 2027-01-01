import { useState } from 'react';
import { useApp } from '../context';
import { convert } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Choice, DeleteButton, Field, Header, Submit } from '../ui';

export default function TransferPage({ transfer, fromId }) {
  const { state, change, back } = useApp();
  const { accounts, rates, today } = state;
  const [from, setFrom] = useState(transfer?.fromId ?? fromId);
  const [to, setTo] = useState(transfer?.toId ?? (accounts.length === 2 ? accounts.find(({ id }) => id !== fromId).id : null));
  const [sent, setSent] = useState(transfer?.sent || 0);
  // пока не исправили, сколько пришло, считаем по курсу
  const [own, setOwn] = useState(transfer?.received ?? null);
  const [date, setDate] = useState(transfer?.date || today);

  const currencyOf = (id) => accounts.find((account) => account.id === id)?.currency;
  const [given, taken] = [currencyOf(from), currencyOf(to)];
  const exchange = given && taken && given !== taken;
  const received = exchange ? own ?? convert(sent, given, taken, rates) : sent;

  // Выбрали тот же счёт с другой стороны — меняем их местами
  const pick = (side) => (id) => {
    if (side === 'from' && id === to) setTo(from);
    if (side === 'to' && id === from) setFrom(to);
    (side === 'from' ? setFrom : setTo)(id);
    setOwn(null);
  };
  const send = async (method, body) => {
    if (await change(method, transfer ? `/transfers/${transfer.id}` : '/transfers', body)) back();
  };
  const submit = (event) => {
    event.preventDefault();
    send(transfer ? 'PUT' : 'POST', { fromId: from, toId: to, sent, received, date });
  };

  return (
    <>
      <Header title={t.transferTitle} />
      <form className="stack" onSubmit={submit}>
        <Choice label={t.from} options={accountOptions(accounts)} value={from} onPick={pick('from')} />
        <Choice label={t.to} options={accountOptions(accounts)} value={to} onPick={pick('to')} />
        <AmountField label={exchange ? t.sent : t.amount} value={sent} currency={given} onChange={setSent} />
        {exchange && (
          <div className="choice">
            <AmountField label={t.received} value={received} currency={taken} onChange={setOwn} />
            {own === null && sent > 0 && <p><small>{t.byRate}</small></p>}
          </div>
        )}
        <Field label={t.date}>
          <input className="box" type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Submit disabled={!given || !taken || !sent || !received}>{transfer ? t.save : t.transfer}</Submit>
      </form>
      {transfer && <DeleteButton onDelete={() => send('DELETE')} />}
    </>
  );
}
