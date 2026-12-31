import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context';
import { BASE, monthOf, monthTitle, num, shiftMonth } from '../format';
import { t } from '../i18n';
import { BankCard, Header, Records, RoundButton } from '../ui';

// Переводы выглядят в списке как записи: пришло или ушло именно с этого счёта
function transferItems(transfers, accountId, currency) {
  return transfers.filter(({ fromId, toId }) => fromId === accountId || toId === accountId).map((transfer) => {
    const incoming = transfer.toId === accountId;
    return {
      id: transfer.id,
      transfer,
      date: transfer.date,
      currency,
      kind: incoming ? 'income' : 'transfer',
      title: incoming ? t.transferFrom(transfer.from) : t.transferTo(transfer.to),
      value: incoming ? transfer.received : transfer.sent,
    };
  });
}

export default function AccountPage({ id }) {
  const { state, busy, open, showMonth } = useApp();
  const { accounts, today, month } = state;
  const account = accounts.find((item) => item.id === id);
  if (!account) return null; // счёт только что удалили

  const items = [...month.items.filter((item) => item.accountId === id), ...transferItems(month.transfers, id, account.currency)]
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <Header title={t.account} />
      <div className="whole-card">
        <BankCard account={account} />
        {account.currency !== BASE && <small>≈ {num(account.base)} {t.sum}</small>}
      </div>
      <div className="actions">
        {accounts.length > 1 && <button type="button" className="quiet" onClick={() => open('transfer', { fromId: id })}>{t.transfer}</button>}
        <button type="button" className="quiet" onClick={() => open('accountForm', { account })}>{t.edit}</button>
      </div>
      <div className="header">
        <h2>{monthTitle(month.month, today)}</h2>
        <RoundButton Icon={ChevronLeft} label={t.prevMonth} disabled={busy} onClick={() => showMonth(shiftMonth(month.month, -1))} />
        <RoundButton Icon={ChevronRight} label={t.nextMonth} disabled={busy || month.month === monthOf(today)} onClick={() => showMonth(shiftMonth(month.month, 1))} />
      </div>
      {items.length > 0 ? <Records items={items} withDay /> : <p className="hint">{t.nothingInMonth}</p>}
    </>
  );
}
