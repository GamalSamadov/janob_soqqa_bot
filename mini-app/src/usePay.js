import { useApp } from './context';

// Отметить оплату и дать отменить случайное нажатие
export function usePay() {
  const { change, notify } = useApp();
  return async (payment) => {
    const next = await change('POST', `/payments/${payment.id}/pay`, { due: payment.nextDue });
    if (next) notify({ text: `${payment.title}: оплачено`, undo: () => change('DELETE', `/records/${next.recordId}`) });
  };
}
