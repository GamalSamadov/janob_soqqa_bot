import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, Mic, Send, X } from 'lucide-react';
import { useApp } from '../context';
import { t } from '../i18n';
import { openPhoto } from '../picture';
import { keepFocus } from '../ui';
import { dictate } from './ear';
import ring from './ring.webp';

const MOST_PHOTOS = 30; // столько же разбирает за раз сервер
let lastPhoto = 0;

// Поле, в которое пишут, говорят и кладут снимки. hint — что в нём написано, пока оно пустое.
// Пока пустое, вместо «Отправить» микрофон: надиктовал, и слова ушли помощнику. isLive — идёт живой разговор: он слышит и так.
// onSay({ text, photos } или { wav }) — отправили, onLive — нажали на кольцо: живой разговор.
// Не дошло — сказанное возвращается сюда: слова в поле, а голос ждёт, пока его отправят ещё раз
export default function Composer({ hint = t.askHint, isLive = false, onSay, onLive }) {
  const { notify } = useApp();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState([]); // [{ id, photo, preview }], а пока снимок уменьшается — только id
  const [dictation, setDictation] = useState(null); // null — пишут руками, иначе говорят
  const [kept, setKept] = useState(null); // голос, который не дошёл
  const field = useRef(null);
  const wave = useRef(null);
  const strip = useRef(null);
  const isEmpty = !text.trim() && photos.length === 0;
  const canSend = !isEmpty && photos.every(({ photo }) => photo);

  // Поле растёт вместе с текстом, а пустому хватает одной строки
  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = '';
    if (text) field.current.style.height = `${field.current.scrollHeight}px`;
  }, [text, dictation]);

  // Добавили к тем, что уже были, — новые должно быть видно
  const before = useRef(0);
  useLayoutEffect(() => {
    if (before.current && photos.length > before.current) strip.current.scrollLeft = strip.current.scrollWidth;
    before.current = photos.length;
  }, [photos.length]);

  // если в поле уже пишут новое, прежнее его не затрёт
  const send = (words) => onSay({
    ...words,
    onLost: ({ text: lost, wav, photos: unsent = [] }) => {
      if (wav) setKept(wav);
      setText((now) => now || lost || '');
      setPhotos((now) => (now.length ? now : unsent));
    },
  });
  const submit = (event) => {
    event?.preventDefault();
    if (!canSend) return;
    setText('');
    setPhotos([]);
    send({ text: text.trim(), photos });
  };

  const drop = (id) => setPhotos((now) => now.filter((one) => one.id !== id));
  const add = async (files) => {
    const room = MOST_PHOTOS - photos.length;
    if (files.length > room) notify({ text: t.tooManyPhotos(MOST_PHOTOS) });
    const added = files.slice(0, room).map((file) => ({ id: lastPhoto += 1, file }));
    setPhotos((now) => [...now, ...added.map(({ id }) => ({ id }))]);
    let lost = 0;
    // по одному: все сразу телефон в памяти не удержит
    for (const { id, file } of added) {
      const opened = await openPhoto(file).catch(() => null);
      if (opened) {
        setPhotos((now) => now.map((one) => (one.id === id ? { id, ...opened } : one)));
      } else {
        lost += 1;
        drop(id);
      }
    }
    if (lost) notify({ text: t.lostPhotos(lost) });
  };
  const choose = ({ target }) => {
    const files = [...target.files];
    target.value = ''; // чтобы те же снимки можно было выбрать снова
    add(files);
  };
  const paste = (event) => {
    const files = [...event.clipboardData.files].filter(({ type }) => type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    add(files);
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
    if (isSent) send({ wav: dictation.finish() });
    else dictation.cancel();
  };
  const repeat = () => {
    setKept(null);
    send({ wav: kept });
  };
  // ушли с экрана — микрофон больше не слушает
  const left = useRef(null);
  left.current = dictation;
  useEffect(() => () => left.current?.cancel?.(), []);

  if (dictation || kept) {
    return (
      <div className="composer">
        <div className="composer-field">
          <button type="button" aria-label={t.cancel} disabled={dictation && !dictation.cancel} onClick={() => (dictation ? stop(false) : setKept(null))}><X size={20} /></button>
          {dictation ? <Wave push={wave} /> : <span className="kept">{t.keptVoice}</span>}
        </div>
        <button type="button" className="composer-send" aria-label={t.send} disabled={dictation && !dictation.finish} onClick={() => (dictation ? stop(true) : repeat())}><Send size={20} /></button>
      </div>
    );
  }
  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-field">
        {photos.length > 0 && (
          <div className="shots" ref={strip}>
            {photos.map(({ id, preview }) => (
              <span key={id}>
                {preview ? <img src={preview} alt={t.photo} /> : <i />}
                <button type="button" aria-label={t.removePhoto} onPointerDown={keepFocus} onClick={() => drop(id)}><X size={14} /></button>
              </span>
            ))}
          </div>
        )}
        <label onPointerDown={keepFocus}>
          <Image size={20} />{photos.length > 1 && <b>{photos.length}</b>}
          <input type="file" accept="image/*" multiple aria-label={t.addPhoto} onChange={choose} />
        </label>
        <textarea
          ref={field} rows={1} aria-label={hint} placeholder={hint} enterKeyHint="send" value={text}
          onChange={(event) => setText(event.target.value)} onPaste={paste}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }}
        />
      </div>
      {!isLive && <button type="button" className="composer-ring" aria-label={t.talkLive} onPointerDown={keepFocus} onClick={onLive}><img src={ring} alt="" /></button>}
      {!isEmpty || isLive
        ? <button key="send" type="submit" className="composer-send" aria-label={t.send} disabled={!canSend} onPointerDown={keepFocus}><Send size={20} /></button>
        : <button key="mic" type="button" className="composer-send" aria-label={t.dictate} onPointerDown={keepFocus} onClick={listen}><Mic size={22} /></button>}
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
