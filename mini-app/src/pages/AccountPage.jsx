import { useAccounts, useApp } from '../context';
import { t } from '../i18n';
import { SCHOOL } from '../kinds';
import Period from '../Period';
import { BankCard, Header, Records } from '../ui';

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
  const { state: { accounts, month }, open } = useApp();
  const own = useAccounts();
  const account = accounts.find((item) => item.id === id);
  if (!account) return null; // счёт только что удалили

  const items = [...month.items.filter((item) => item.accountId === id), ...transferItems(month.transfers, id, account.currency)]
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <Header title={account.title} />
      <div className="whole-card"><BankCard account={account} whole /></div>
      <div className="actions">
        {account.kind === SCHOOL ? <button type="button" className="quiet" onClick={() => open('school')}>{t.school.connection}</button> : (
          <>
            {own.length > 1 && <button type="button" className="quiet" onClick={() => open('transfer', { fromId: id })}>{t.transfer}</button>}
            <button type="button" className="quiet" onClick={() => open('accountForm', { account })}>{t.edit}</button>
          </>
        )}
        <button type="button" className="quiet" onClick={() => open('look', { id })}>{t.look}</button>
      </div>
      <Period Title="h2" />
      {items.length > 0 ? <Records items={items} withDay /> : <p className="hint">{t.nothingInMonth}</p>}
    </>
  );
}
