import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../context';
import { LANGUAGES, t } from '../i18n';
import { Choice, Field, Header, Submit, Toggle } from '../ui';

export default function Settings() {
  const { state, change, open, back, notify } = useApp();
  const { settings } = state;
  const [remindersOn, setRemindersOn] = useState(settings.remindersOn);
  const [reminderTime, setReminderTime] = useState(settings.reminderTime);

  // Отправляем только то, что изменилось
  const changed = {
    ...(remindersOn !== settings.remindersOn && { remindersOn }),
    ...(reminderTime && reminderTime !== settings.reminderTime && { reminderTime }),
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!(await change('PATCH', '/settings', changed))) return;
    notify({ text: t.saved });
    back();
  };

  return (
    <>
      <Header title={t.settings} />
      <form className="stack" onSubmit={submit}>
        {state.botOff && <p className="hint">{t.botOff} <a href="/token">{t.connect}</a></p>}
        {/* язык меняется сразу, без кнопки «Сохранить» */}
        <Choice
          label={t.chooseLanguage}
          options={Object.entries(LANGUAGES).map(([id, { language }]) => ({ id, text: language }))}
          value={settings.language}
          onPick={(language) => change('PATCH', '/settings', { language })}
        />
        <button type="button" className="toggle" onClick={() => open('profile')}>
          <span>{t.profile}<small>{t.profileAbout}</small></span>
          <ArrowRight size={20} />
        </button>
        <button type="button" className="toggle" onClick={() => open('assistant')}>
          <span>{t.assistant}<small>{state.voice.on ? settings.assistantName : t.assistantOff}</small></span>
          <ArrowRight size={20} />
        </button>
        <Toggle label={t.evening} hint={t.eveningHint} value={remindersOn} onChange={setRemindersOn} />
        {remindersOn && (
          <Field label={t.eveningTime}>
            <input className="box" type="time" value={reminderTime} onChange={(event) => setReminderTime(event.target.value)} />
          </Field>
        )}
        <Submit disabled={!Object.keys(changed).length}>{t.save}</Submit>
      </form>
    </>
  );
}
