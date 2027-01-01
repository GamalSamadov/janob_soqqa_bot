import { useState } from 'react';
import { useAccounts, useApp, useSchool } from '../context';
import { convert, dayTitle } from '../format';
import { t } from '../i18n';
import { accountOptions, AmountField, Choice, DeleteButton, Field, Header, Money, Submit } from '../ui';

export default function TransferPage({ transfer, fromId }) {
  const school = useSchool();
  const isFromSchool = Boolean(school && transfer) && [transfer.fromId, transfer.toId].includes(school.id);
  return isFromSchool ? <Taken transfer={transfer} school={school} /> : <Transfer transfer={transfer} fromId={fromId} />;
}

function Transfer({ transfer, fromId }) {
  const { state, change, back } = useApp();
  const { rates, today } = state;
  const accounts = useAccounts();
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

// Забрали деньги из школы или вернули туда. Сколько и когда, известно от неё, а на какой счёт они пришли и сколько дошло — нет
function Taken({ transfer, school }) {
  const { state: { rates, today }, change, back } = useApp();
  const accounts = useAccounts();
  const isReturned = transfer.toId === school.id;
  const [side, sum, value, there] = isReturned ? ['fromId', 'sent', transfer.sent, transfer.received] : ['toId', 'received', transfer.received, transfer.sent];
  const [id, setId] = useState(transfer[side]);
  const [own, setOwn] = useState(value); // на другом счёте считаем заново по курсу
  const currency = accounts.find((account) => account.id === id)?.currency;
  const amount = own ?? convert(there, school.currency, currency, rates);

  const pick = (next) => {
    setId(next);
    setOwn(next === transfer[side] ? value : null);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (await change('PUT', `/transfers/${transfer.id}`, { [side]: id, [sum]: amount })) back();
  };

  return (
    <>
      <Header title={isReturned ? t.transferTo(transfer.to) : t.transferFrom(transfer.from)} />
      <section className="card hero">
        <small>{dayTitle(transfer.date, today)}</small>
        <strong><Money value={there} currency={school.currency} /></strong>
      </section>
      <form className="stack" onSubmit={submit}>
        <Choice label={isReturned ? t.from : t.to} options={accountOptions(accounts)} value={id} onPick={pick} />
        {currency && <AmountField label={t[sum]} value={amount} currency={currency} onChange={setOwn} />}
        <Submit disabled={!currency || !amount}>{t.save}</Submit>
      </form>
      <p className="hint">{t.school.transfer}</p>
    </>
  );
}
