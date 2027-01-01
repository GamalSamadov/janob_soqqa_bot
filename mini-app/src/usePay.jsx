import { useState } from 'react';
import { useApp } from './context';
import { t } from './i18n';
import { accountOptions, Choice } from './ui';

// Отметить оплату и дать отменить случайное нажатие. Платят то с одного счёта, то с другого, поэтому первое
// нажатие спрашивает счёт: у платежа с этим id (asked) показываем список счетов
export function usePay() {
  const { state: { accounts }, change, notify } = useApp();
  const [asked, setAsked] = useState(null);
  const pay = async (payment, accountId) => {
    if (!accountId && accounts.length > 1) return setAsked(asked === payment.id ? null : payment.id);
    const next = await change('POST', `/payments/${payment.id}/pay`, { due: payment.nextDue, accountId });
    if (!next) return null;
    setAsked(null);
    return notify({ text: t.paidWhat(payment.title), undo: () => change('DELETE', `/records/${next.recordId}`) });
  };
  return { asked, pay };
}

export function PaidFrom({ onPick }) {
  const { state: { accounts } } = useApp();
  return <div className="asked"><Choice label={t.paidFrom} options={accountOptions(accounts)} onPick={onPick} /></div>;
}
