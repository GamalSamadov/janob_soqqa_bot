import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useApp } from '../context';
import { t } from '../i18n';
import { openLink } from '../telegram';
import { DeleteButton, Field, Header, Submit } from '../ui';

const STEPS = {
  topUp: 'https://platform.openai.com/settings/organization/billing/overview',
  createKey: 'https://platform.openai.com/api-keys',
};

// Голосовые понимает ИИ. Он платный, поэтому владелец один раз вставляет свой ключ OpenAI
export default function Voice() {
  const { state } = useApp();
  return (
    <>
      <Header title={t.voice} />
      {state.voice?.on ? <Connected fixed={state.voice.fixed} /> : <Connect />}
    </>
  );
}

function Connect() {
  const { change, busy } = useApp();
  const [key, setKey] = useState('');
  const submit = (event) => {
    event.preventDefault();
    change('POST', '/voice', { key });
  };

  return (
    <>
      <p>{t.voiceAbout}</p>
      <section className="card">
        {Object.entries(STEPS).map(([step, url], index) => (
          <button key={step} type="button" className="row" onClick={() => openLink(url)}>
            <span className="name">{index + 1}. {t.voiceSteps[step].title}<small>{t.voiceSteps[step].hint}</small></span>
            <ArrowUpRight size={20} />
          </button>
        ))}
      </section>
      <form className="stack" onSubmit={submit}>
        <Field label={t.pasteKey}>
          <input className="box" placeholder="sk-…" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false" value={key} onChange={(event) => setKey(event.target.value)} />
        </Field>
        <Submit disabled={!key.trim()}>{busy ? t.checkingKey : t.connect}</Submit>
      </form>
      <p className="hint">{t.voicePrivacy}</p>
    </>
  );
}

function Connected({ fixed }) {
  const { change } = useApp();
  return (
    <>
      <p>{t.voiceReady}</p>
      <section className="card">
        {t.voiceExamples.map((example) => <p key={example} className="row">{example}</p>)}
      </section>
      <p className="hint">{t.voicePrivacy}</p>
      {!fixed && <DeleteButton label={t.disconnect} sure={t.disconnectSure} onDelete={() => change('DELETE', '/voice')} />}
    </>
  );
}
