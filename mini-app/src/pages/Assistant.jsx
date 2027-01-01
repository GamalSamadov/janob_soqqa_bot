import { useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useApp } from '../context';
import { money } from '../format';
import { t } from '../i18n';
import { openLink } from '../telegram';
import { Choice, DeleteButton, Field, Header, Submit } from '../ui';

const STEPS = {
  topUp: 'https://platform.openai.com/settings/organization/billing/overview',
  createKey: 'https://platform.openai.com/api-keys',
};

// Помощник — это ИИ. Он платный, поэтому владелец один раз вставляет свой ключ OpenAI
export default function Assistant() {
  const { state } = useApp();
  return (
    <>
      <Header title={t.assistant} />
      {state.voice.on ? <Connected /> : <Connect />}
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
      <p>{t.assistantAbout}</p>
      <section className="card">
        {Object.entries(STEPS).map(([step, url], index) => (
          <button key={step} type="button" className="row" onClick={() => openLink(url)}>
            <span className="name">{index + 1}. {t.keySteps[step].title}<small>{t.keySteps[step].hint}</small></span>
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
      <p className="hint">{t.livePrice}</p>
      <p className="hint">{t.privacy}</p>
    </>
  );
}

// Всё это можно поменять и в разговоре: «теперь тебя зовут…», «говори женским голосом», «не замораживай сам»
function Connected() {
  const { state: { voice, settings, credit }, change, open } = useApp();
  return (
    <>
      <Character key={JSON.stringify(settings)} settings={settings} />
      <button type="button" className="toggle" onClick={() => open('profile')}>
        <span>{t.memory}<small>{t.profileAbout}</small></span>
        <ArrowRight size={20} />
      </button>
      <button type="button" className="toggle" onClick={() => open('credit')}>
        <span>{t.billing}<small>{credit.left === null ? t.credit.unknown : `≈ ${money(credit.left, 'USD')}`}</small></span>
        <ArrowRight size={20} />
      </button>
      <p className="hint">{t.livePrice}</p>
      <p className="hint">{t.privacy}</p>
      {!voice.fixed && <DeleteButton label={t.disconnect} sure={t.disconnectSure} onDelete={() => change('DELETE', '/voice')} />}
    </>
  );
}

const SHARES = [0, 20, 30, 50, 100];

function Character({ settings }) {
  const { change, notify } = useApp();
  const { assistantName, assistantVoice, freezePercent } = settings;
  const [name, setName] = useState(assistantName);
  // словами могли назвать и другую долю
  const shares = [...new Set([...SHARES, freezePercent])].sort((a, b) => a - b);
  // имя уходит вместе с остальным: набрали его, нажали на голос — оно не пропадёт
  const save = async (fields) => {
    if (await change('PATCH', '/settings', { assistantName: name, ...fields })) notify({ text: t.saved });
  };
  const submit = (event) => {
    event.preventDefault();
    save();
  };

  return (
    <form className="stack" onSubmit={submit}>
      <Field label={t.assistantName}>
        <input className="box" maxLength={30} placeholder="Janob Soqqa" enterKeyHint="done" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      {name.trim() !== assistantName && <Submit>{t.save}</Submit>}
      <Choice label={t.assistantVoice} options={Object.entries(t.voices).map(([id, text]) => ({ id, text }))} value={assistantVoice} onPick={(id) => save({ assistantVoice: id })} />
      <Choice label={t.freezePercent} options={shares.map((id) => ({ id, text: id ? `${id}%` : t.noFreeze }))} value={freezePercent} onPick={(id) => save({ freezePercent: id })} />
    </form>
  );
}
