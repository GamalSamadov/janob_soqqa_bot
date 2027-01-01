import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Image, Mic, Plus, Send, X } from 'lucide-react';
import { useApp } from '../context';
import { t } from '../i18n';
import { openPhoto } from '../picture';
import { dictate, openSound } from '../talk/ear';
import { useFeed, useTalk } from '../talk/feed';
import ring from '../talk/ring.webp';
import { hasBackButton } from '../telegram';
import { RoundButton } from '../ui';

// Чат с помощником. Здесь же остаётся текстом всё, что сказано вслух и отправлено боту
export default function Chat() {
  const { state: { settings, voice }, open, back } = useApp();
  const { messages, older, isLoaded, waiting } = useFeed();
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

  const say = (words) => {
    feed.current.scrollTop = 0;
    return talk.say(words);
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
          {messages.map((message) => <Said key={message.id} name={settings.assistantName} message={message} onUndo={talk.undo} />)}
          {waiting > 0 && <div className="said thinking" role="status" aria-label={t.thinking}><img src={ring} alt="" /></div>}
          {isLoaded && messages.length === 0 && (
            <div className="chat-empty">
              <img src={ring} alt="" />
              <p>{voice.on ? t.chatEmpty : t.chatOff}</p>
              {!voice.on && <button type="button" className="chip" onClick={() => open('assistant')}>{t.connect}</button>}
            </div>
          )}
        </div>
      </div>

      <Composer onSay={say} onLive={() => (voice.on ? open('live', { sound: openSound() }) : open('assistant'))} />
    </div>
  );
}

// Клавиатура айфона закрывает низ страницы, а не сжимает её: держим чат в той части, которую видно
function useVisibleHeight(screen) {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const fit = () => {
      screen.current.style.top = `${view.offsetTop}px`;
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

function Said({ name, message: { id, mine, text, spoken, photo, receipt, undone, canUndo }, onUndo }) {
  const { busy } = useApp();
  return (
    <article className={`said ${mine ? 'mine' : ''}`}>
      {!mine && <header><img src={ring} alt="" />{name}{spoken && <Mic size={14} aria-label={t.byVoice} />}</header>}
      {photo && <img src={photo} alt={t.photo} />}
      {text ? <p>{text}</p> : !photo && <p className="hearing" role="status" aria-label={t.thinking}><i /><i /><i /></p>}
      {receipt.length > 0 && (
        <div className={`receipt ${undone ? 'undone' : ''}`}>
          {receipt.map(({ what, lines }) => lines.map((line) => <small key={`${what}-${line}`}>{what === 'saved' ? line : `${t.receipt[what]}: ${line}`}</small>))}
          {canUndo && <button type="button" disabled={busy} onClick={() => onUndo(id)}>{t.undo}</button>}
          {undone && <span>{t.undone}</span>}
        </div>
      )}
    </article>
  );
}

// ── Что сказать ──
function Composer({ onSay, onLive }) {
  const { notify } = useApp();
  const [text, setText] = useState('');
  const [shot, setShot] = useState(null);
  const [dictation, setDictation] = useState(null); // null — пишут руками, иначе говорят
  const field = useRef(null);
  const wave = useRef(null);
  const canSend = Boolean(text.trim() || shot);

  // Поле растёт вместе с текстом. Пустому хватает одной строки, а под живым разговором его и не измерить
  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = '';
    if (text) field.current.style.height = `${field.current.scrollHeight}px`;
  }, [text, dictation]);

  const submit = async (event) => {
    event?.preventDefault();
    if (!canSend) return;
    setText('');
    setShot(null);
    // не дошло — слова возвращаются в поле, если там ещё не начали писать новое
    if (await onSay({ text: text.trim(), ...shot })) return;
    setText((now) => now || text);
    setShot((now) => now || shot);
  };
  const choose = async ({ target }) => {
    const [file] = target.files;
    target.value = ''; // чтобы тот же снимок можно было выбрать снова
    if (!file) return;
    try {
      setShot(await openPhoto(file));
    } catch {
      notify({ text: t.badPicture });
    }
  };

  const listen = async () => {
    setDictation({});
    try {
      setDictation(await dictate((level) => wave.current?.(level)));
    } catch (error) {
      setDictation(null);
      notify({ text: error.message });
    }
  };
  const stop = (isSent) => {
    setDictation(null);
    if (isSent) onSay({ wav: dictation.finish() });
    else dictation.cancel();
  };
  // ушли с экрана — микрофон больше не слушает
  const left = useRef(null);
  left.current = dictation;
  useEffect(() => () => left.current?.cancel?.(), []);

  if (dictation) {
    return (
      <div className="composer">
        <div className="composer-field">
          <button type="button" aria-label={t.cancel} disabled={!dictation.cancel} onClick={() => stop(false)}><X size={20} /></button>
          <Wave push={wave} />
        </div>
        <button type="button" className="composer-send" aria-label={t.send} disabled={!dictation.finish} onClick={() => stop(true)}><Send size={20} /></button>
      </div>
    );
  }
  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-field">
        {shot && <span className="shot"><img src={shot.preview} alt={t.photo} /><button type="button" aria-label={t.removePhoto} onClick={() => setShot(null)}><X size={14} /></button></span>}
        <label><Image size={20} /><input type="file" accept="image/*" aria-label={t.addPhoto} onChange={choose} /></label>
        <textarea
          ref={field} rows={1} aria-label={t.askHint} placeholder={t.askHint} enterKeyHint="send" value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }}
        />
        <button type="button" aria-label={t.dictate} onClick={listen}><Mic size={20} /></button>
      </div>
      <button type="button" className="composer-ring" aria-label={t.talkLive} onClick={onLive}><img src={ring} alt="" /></button>
      <button type="submit" className="composer-send" aria-label={t.send} disabled={!canSend} onPointerDown={(event) => event.preventDefault()}><Send size={20} /></button>
    </form>
  );
}

// Пока говорят, видно, что микрофон слышит: столбики бегут справа налево
const BARS = 32;

function Wave({ push }) {
  const bars = useRef(null);
  useEffect(() => {
    const levels = new Array(BARS).fill(0);
    let heard = 0;
    push.current = (level) => {
      heard += 1;
      if (heard % 3) return;
      levels.push(level);
      levels.shift();
      [...bars.current.children].forEach((bar, i) => { bar.style.transform = `scaleY(${0.1 + levels[i] * 0.9})`; });
    };
    return () => { push.current = null; };
  }, [push]);
  return <span className="wave" ref={bars} role="status" aria-label={t.listening}>{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</span>;
}
