import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, Mic, Plus } from 'lucide-react';
import { useApp } from '../context';
import { glued, money } from '../format';
import { t } from '../i18n';
import Composer from '../talk/Composer';
import { openSound } from '../talk/ear';
import { useFeed, useTalk } from '../talk/feed';
import LiveBar from '../talk/LiveBar';
import ring from '../talk/ring.webp';
import Steps, { useOneByOne } from '../talk/Steps';
import { hasBackButton, openLink } from '../telegram';
import { RoundButton, keepFocus } from '../ui';

// Чат с помощником. Здесь же остаётся текстом всё, что сказано вслух и отправлено боту.
// live — сразу начать живой разговор: { sound, topic }, см. talk/LiveBar.jsx
export default function Chat({ live: given }) {
  const { state: { settings, voice, credit }, open, back } = useApp();
  const { messages, older, isLoaded, waiting, doing } = useFeed();
  const [isOpen, setOpen] = useState(false); // смотрят, что он делает: и у ответа шаги будут открыты
  const [live, setLive] = useState(voice.on && given);
  const call = useRef(null);
  const talk = useTalk();
  const screen = useRef(null);
  const feed = useRef(null);
  useVisibleHeight(screen);

  useEffect(() => {
    const load = () => document.visibilityState === 'visible' && talk.load();
    load();
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, [talk]);

  useEffect(() => {
    if (!waiting) setOpen(false);
  }, [waiting]);

  const showLast = () => { feed.current.scrollTop = 0; };
  // идёт живой разговор — ответ прозвучит вслух
  const say = (words) => {
    showLast();
    (call.current?.tell || talk.say)(words);
  };
  // Что он делает, а если уже ответил — что сделал. Ещё раз — спрятать
  const showSteps = () => {
    showLast();
    const last = feed.current.firstChild.lastElementChild;
    const steps = last.matches('.did') ? last : last.querySelector('.did');
    if (steps) steps.open = !steps.open;
  };

  return (
    <div className="chat" ref={screen}>
      <header className="chat-top">
        {hasBackButton ? <span /> : <RoundButton Icon={ArrowLeft} label={t.back} onClick={back} />}
        <button type="button" onClick={() => open('assistant')}><h1>{settings.assistantName}</h1></button>
        {messages.length > 0 ? <RoundButton Icon={Plus} label={t.newChat} onClick={talk.startNew} /> : <span />}
      </header>

      {/* лента растёт снизу вверх: новое всегда на виду, а прежнее, когда его догрузили, ничего не сдвигает */}
      <div className="feed" ref={feed}>
        <div>
          {older !== null && <button type="button" className="chip older" onClick={talk.loadOlder}>{t.older}</button>}
          {messages.map((message) => <Said key={message.id} name={settings.assistantName} message={message} isOpen={isOpen} onUndo={talk.undo} />)}
          {waiting > 0 && <Doing steps={doing || undefined} isOpen={isOpen} onToggle={setOpen} />}
          {isLoaded && messages.length === 0 && (
            <div className="chat-empty">
              {!live && <img src={ring} alt="" />}
              <p>{voice.on ? t.chatEmpty : t.chatOff}</p>
              {!voice.on && <button type="button" className="chip" onClick={() => open('assistant')}>{t.connect}</button>}
            </div>
          )}
        </div>
      </div>

      {['low', 'empty'].includes(credit?.status) && <CreditLine credit={credit} />}
      <Composer isLive={Boolean(live)} onSay={say} onLive={() => (voice.on ? setLive({ sound: openSound() }) : open('assistant'))} />
      {live && <LiveBar {...live} call={call} onPress={showSteps} onClose={() => setLive(null)} />}
    </div>
  );
}

// Деньги на счёте OpenAI кончаются или уже кончились: пополнить можно прямо отсюда
function CreditLine({ credit: { status, left, url } }) {
  const isEmpty = status === 'empty';
  return (
    <button type="button" className="credit-line" onPointerDown={keepFocus} onClick={() => openLink(url)}>
      <span>{t.billing}: {isEmpty ? '' : '≈ '}{money(left, 'USD')}{isEmpty && <small>{t.credit.empty}</small>}</span>
      <b>{t.topUp}</b>
    </button>
  );
}

// Клавиатура айфона закрывает низ страницы, а не сжимает её: держим чат в той части, которую видно
function useVisibleHeight(screen) {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const fit = () => {
      document.documentElement.style.setProperty('--view-top', `${view.offsetTop}px`);
      screen.current.style.top = 'var(--view-top)';
      screen.current.style.height = `${view.height}px`;
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, [screen]);
}

// Ответа ещё нет, но уже видно, чем он занят. Нажали — что именно он делает
function Doing({ steps, isOpen, onToggle }) {
  const shown = useOneByOne(steps);
  return (
    <details className="did thinking" open={isOpen} onToggle={({ target }) => onToggle(target.open)}>
      <summary><img src={ring} alt="" /><span role="status">{shown.length > 1 ? t.doing.working : t.doing.thinking}</span><ChevronDown size={16} /></summary>
      <Steps steps={shown} />
    </details>
  );
}

// Ссылка нажимается, а длинная не растягивает сообщение
const LINK = /(https?:\/\/[^\s<>"«»]*[^\s<>"«».,;:!?…)])/;
const LONGEST_LINK = 42;
const shortLink = (link) => {
  const short = link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return short.length > LONGEST_LINK ? `${short.slice(0, LONGEST_LINK)}…` : short;
};

function Words({ text }) {
  const open = (event) => {
    event.preventDefault();
    openLink(event.currentTarget.href);
  };
  return text.split(LINK).map((part, i) => (i % 2 ? <a key={i} href={part} onClick={open}>{shortLink(part)}</a> : part));
}

const MOST_COLUMNS = 5;

function Said({ name, message: { id, mine, text, spoken, photos, receipt, steps, undone, canUndo }, isOpen, onUndo }) {
  const { busy } = useApp();
  const [wasOpen] = useState(isOpen);
  return (
    <article className={`said ${mine ? 'mine' : ''}`}>
      {!mine && <header><img src={ring} alt="" />{name}{spoken && <Mic size={14} aria-label={t.byVoice} />}</header>}
      {steps.length > 0 && (
        <details className="did" open={wasOpen}>
          <summary>{t.doing.steps}<ChevronDown size={16} /></summary>
          <Steps steps={steps} />
        </details>
      )}
      {photos.length > 0 && <div className="photos" style={{ '--columns': Math.min(MOST_COLUMNS, Math.ceil(Math.sqrt(photos.length))) }}>{photos.map((photo, i) => <img key={i} src={photo} alt={t.photo} />)}</div>}
      {text ? <p><Words text={text} /></p> : photos.length === 0 && <p className="hearing" role="status" aria-label={t.thinking}><i /><i /><i /></p>}
      {receipt.length > 0 && (
        <div className={`receipt ${undone ? 'undone' : ''}`}>
          {receipt.map(({ what, lines }) => lines.map((line) => <small key={`${what}-${line}`}>{glued(what === 'saved' ? line : `${t.receipt[what]}: ${line}`)}</small>))}
          {canUndo && <button type="button" disabled={busy} onClick={() => onUndo(id)}>{t.undo}</button>}
          {undone && <span>{t.undone}</span>}
        </div>
      )}
    </article>
  );
}
