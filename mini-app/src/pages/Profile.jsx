import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { request } from '../api';
import { useApp, useSchool } from '../context';
import { capital, money } from '../format';
import { t } from '../i18n';
import Composer from '../talk/Composer';
import { openSound } from '../talk/ear';
import { useFeed, useTalk } from '../talk/feed';
import ring from '../talk/ring.webp';
import { DeleteButton, Header, Submit } from '../ui';

// Из чего состоит профиль и какие записи куда попадают: about у них — как в src/core/memory.js
const PARTS = { income: ['income'], business: ['business'], plans: ['plans'], self: ['other', 'people', 'habits'] };
const TOPIC = 'profile';

// Что помощник знает о человеке: где он, кто ему платит, какое у него дело. Рассказать можно один раз и всё подряд, голосом или текстом:
// по местам это раскладывает помощник, а чего не хватает, спрашивает сам
export default function Profile() {
  const { state: { memory, settings, voice }, open } = useApp();
  const { waiting } = useFeed();
  const talk = useTalk();
  const [reply, setReply] = useState('');
  const [edited, setEdited] = useState(null);
  const isKnown = memory.some(({ about }) => about === 'income' || about === 'business');

  const say = async (words) => {
    const next = await talk.say({ ...words, topic: TOPIC });
    if (next) setReply(next.messages.at(-1).text);
    return next;
  };

  return (
    <>
      <Header title={t.profile} />
      {voice.on ? (
        <section className="card padded">
          {waiting > 0
            ? <p className="sorting" role="status"><img src={ring} alt="" />{t.sorting}</p>
            : <p>{reply || (isKnown ? t.profileMore : t.profileIntro)(settings.assistantName)}</p>}
          <Composer hint={t.profileHint} onSay={say} onLive={() => open('chat', { live: { sound: openSound(), topic: TOPIC } })} />
        </section>
      ) : (
        <section className="card padded">
          <p>{t.chatOff}</p>
          <button type="button" className="chip" onClick={() => open('assistant')}>{t.connect}</button>
        </section>
      )}
      <Place />
      {voice.on && <Balance />}
      {Object.entries(PARTS).map(([part, kinds]) => {
        const facts = memory.filter(({ about }) => kinds.includes(about));
        return (
          <section key={part} className="part">
            <h2>{t.about[part].title}</h2>
            {(facts.length > 0 || part === 'income') && (
              <div className="card">
                {part === 'income' && <School />}
                {facts.map((fact) => (fact.id === edited
                  ? <FactForm key={fact.id} fact={fact} onClose={() => setEdited(null)} />
                  : <Fact key={fact.id} text={fact.text} onClick={() => setEdited(fact.id)} />))}
              </div>
            )}
            {facts.length === 0 && <p className="hint">{t.about[part].hint}</p>}
          </section>
        );
      })}
    </>
  );
}

// Помощник живёт на деньги со счёта OpenAI: сколько их и надолго ли хватит
function Balance() {
  const { state: { credit }, open } = useApp();
  return (
    <section className="card">
      <button type="button" className="row" onClick={() => open('credit')}>
        <span className="name">{t.billing}<small>{credit.left === null ? t.credit.unknown : (credit.status !== 'empty' && t.credit.enough(credit.minutes)) || t.credit.empty}</small></span>
        {credit.left !== null && <span className="number">{credit.status === 'empty' ? '' : '≈ '}{money(credit.left, 'USD')}</span>}
      </button>
    </section>
  );
}

// Отсюда доход приходит сам, рассказывать о нём не нужно
function School() {
  const { state: { school: status }, open } = useApp();
  const account = useSchool();
  return (
    <button type="button" className="row" onClick={() => open('school')}>
      <span className="name">{t.school.title}<small>{status ? t.school.status[status] : t.school.offer}</small></span>
      {status && <span className="number">{money(account.balance, account.currency)}</span>}
    </button>
  );
}

// Страну видно по телефону. Ошибся — можно поправить, но переедешь — снова по телефону
function Place() {
  const { state: { place: { phone, country, currency } }, change, notify } = useApp();
  const [countries, setCountries] = useState([country].filter(Boolean));
  useEffect(() => {
    request('GET', '/countries').then(setCountries).catch(({ message }) => notify({ text: message }));
  }, [notify]);

  return (
    <section className="card">
      <div className="row">
        <span className="name">{t.place}{currency && <small>{t.pricesIn(currency.name)}</small>}</span>
        <span className="currency">
          {country?.name || t.noPlace}<ChevronDown size={16} />
          <select aria-label={t.place} value={!country || country.id === phone?.id ? '' : country.id} onChange={(event) => change('PATCH', '/settings', { country: event.target.value })}>
            <option value="">{phone ? t.byPhone(phone.name) : t.noPlace}</option>
            {countries.filter(({ id }) => id !== phone?.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </span>
      </div>
    </section>
  );
}

// «Азиз: реклама, 400 долларов каждый месяц» — сначала, о ком или о чём, потом подробности
const SHORT = 48;

function Fact({ text, onClick }) {
  const at = text.indexOf(': ');
  const hasName = at > 0 && at <= SHORT;
  const more = text.slice(at + 2);
  return (
    <button type="button" className="row" onClick={onClick}>
      {hasName ? <span className="name">{text.slice(0, at)}<small>{capital(more)}</small></span> : <span className="fact">{text}</span>}
    </button>
  );
}

function FactForm({ fact, onClose }) {
  const { change } = useApp();
  const [text, setText] = useState(fact.text);
  const field = useRef(null);
  useLayoutEffect(() => {
    field.current.style.height = '';
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [text]);

  const save = async (event) => {
    event.preventDefault();
    if (text.trim() === fact.text || await change('PUT', `/memory/${fact.id}`, { text })) onClose();
  };
  return (
    <form className="fact-form" onSubmit={save}>
      <textarea ref={field} className="box" rows={2} maxLength={1000} aria-label={t.about.edit} value={text} onChange={(event) => setText(event.target.value)} />
      <Submit disabled={!text.trim()}>{t.save}</Submit>
      <DeleteButton label={t.forget} sure={t.forgetSure} onDelete={() => change('DELETE', `/memory/${fact.id}`)} />
    </form>
  );
}
