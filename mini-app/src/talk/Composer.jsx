import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, Mic, Send, X } from 'lucide-react';
import { useApp } from '../context';
import { t } from '../i18n';
import { openPhoto } from '../picture';
import { dictate } from './ear';
import ring from './ring.webp';

// Поле, в которое пишут, говорят и кладут снимок. hint — что в нём написано, пока оно пустое.
// onSay({ text } или { wav }, снимок) — отправили, onLive — нажали на кольцо: поговорить вслух.
// isVoiceFirst — здесь удобнее говорить: пока поле пустое, вместо «Отправить» микрофон
export default function Composer({ hint = t.askHint, isVoiceFirst = false, onSay, onLive }) {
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
          ref={field} rows={1} aria-label={hint} placeholder={hint} enterKeyHint="send" value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }}
        />
        {!isVoiceFirst && <button type="button" aria-label={t.dictate} onClick={listen}><Mic size={20} /></button>}
      </div>
      <button type="button" className="composer-ring" aria-label={t.talkLive} onClick={onLive}><img src={ring} alt="" /></button>
      {isVoiceFirst && !canSend
        ? <button key="mic" type="button" className="composer-send" aria-label={t.dictate} onClick={listen}><Mic size={20} /></button>
        : <button key="send" type="submit" className="composer-send" aria-label={t.send} disabled={!canSend} onPointerDown={(event) => event.preventDefault()}><Send size={20} /></button>}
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
