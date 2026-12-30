import { useState } from 'react';
import { useApp } from '../context';
import { num } from '../format';
import { AmountField, Field, Header, Submit, Toggle } from '../ui';

export default function Settings() {
  const { state, change, back, notify } = useApp();
  const { settings, balance, balanceKnown } = state;
  const [remindersOn, setRemindersOn] = useState(settings.remindersOn);
  const [reminderTime, setReminderTime] = useState(settings.reminderTime);
  const [amount, setAmount] = useState(0);

  // Отправляем только то, что изменилось
  const changed = {
    ...(remindersOn !== settings.remindersOn && { remindersOn }),
    ...(reminderTime && reminderTime !== settings.reminderTime && { reminderTime }),
    ...(amount > 0 && { balance: amount }),
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!(await change('PATCH', '/settings', changed))) return;
    notify({ text: 'Сохранено' });
    back();
  };

  return (
    <>
      <Header title="Настройки" />
      <form className="stack" onSubmit={submit}>
        {state.botOff && <p className="hint">Бот ещё не подключён: вопросы и напоминания не придут. <a href="/token">Подключить</a></p>}
        <Toggle label="Вечерний вопрос" hint="Бот спросит, сколько заработано и потрачено" value={remindersOn} onChange={setRemindersOn} />
        {remindersOn && (
          <Field label="Во сколько">
            <input className="box" type="time" value={reminderTime} onChange={(event) => setReminderTime(event.target.value)} />
          </Field>
        )}
        <AmountField label="Сколько денег сейчас на самом деле" placeholder={balanceKnown ? num(balance) : '0'} value={amount} onChange={setAmount} />
        <Submit disabled={!Object.keys(changed).length}>Сохранить</Submit>
      </form>
    </>
  );
}
