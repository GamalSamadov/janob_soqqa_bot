import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, Mic, MicOff, X } from 'lucide-react';
import { problemOf } from '../api';
import { useApp } from '../context';
import { glued, money } from '../format';
import { t } from '../i18n';
import { openPhoto } from '../picture';
import { openSound } from '../talk/ear';
import { useFeed, useTalk } from '../talk/feed';
import { sayEmpty, startCall } from '../talk/live';
import Ring from '../talk/Ring';
import Steps, { Step, useOneByOne } from '../talk/Steps';
import { openLink, paintTelegram } from '../telegram';

const NOTE_MS = 5000;
const READY_MS = 5000;
const SOUND_MS = 300;
const LAST_MS = 400; // последнее слово успевает доиграть
const BACKGROUND = '#2b2e29'; // верх экрана

// Живой разговор: во весь экран кольцо, которое слышит обоих. Всё сказанное остаётся в чате, он открыт под этим экраном.
// В кружке видно, чем занят помощник, а нажали на него — что именно он делает.
// sound — звук, открытый тем же нажатием, что и экран. topic — о чём позвали поговорить: profile — о нём самом и его деле
export default function Live({ sound: given, topic }) {
  const { state: { voice, settings, credit }, back, notify } = useApp();
  const talk = useTalk();
  const sound = useRef(given);
  const call = useRef(null);
  const unsaid = useRef([]); // слова, на которые не хватило денег
  const stops = useRef(0); // сколько раз денег не хватило
  const isLeft = useRef(false);
  const [isAsleep, setAsleep] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const [note, setNote] = useState([]); // что сейчас записано
  const [isHearing, setHearing] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const isEmpty = credit?.status === 'empty';

  const { doing, did, waiting } = useFeed();
  const [seen, setSeen] = useState(did); // о том, что сделано раньше, здесь уже не говорим
  const done = did !== seen && did;
  const work = doing || done;
  const shown = useOneByOne(work?.steps);
  // первый шаг — только посмотрел, что есть
  const stage = (isHearing && 'listening')
    || (waiting > 0 && (doing && shown.length > 1 ? 'working' : 'thinking'))
    || (done && (shown.length < done.steps.length ? 'working' : 'ready'));

  const start = async () => {
    setAsleep(false);
    setMuted(false);
    try {
      const started = await startCall({
        sound: sound.current,
        talk,
        topic,
        gender: settings.assistantVoice,
        unsaid: unsaid.current,
        hello: stops.current ? t.credit.paid : undefined,
        onHear: setHearing,
        onDone: ({ messages }) => {
          const lines = messages.at(-1).receipt.flatMap((part) => part.lines);
          if (lines.length) setNote(lines);
        },
        onEnd: () => {
          notify({ text: t.liveEnded });
          back();
        },
        onBroke: (error) => notify(problemOf(error)),
      });
      call.current = started;
      if (isLeft.current) started.end();
    } catch (error) {
      if (isLeft.current) return;
      notify(problemOf(error));
      back();
    }
  };
  // Из бота сюда попадают без нажатия, и после оплаты возвращаются тоже без него: если телефон звук не даёт, просим нажать
  const wake = () => {
    sound.current.resume().catch(() => {});
    setTimeout(() => {
      if (isLeft.current) return;
      if (sound.current.state === 'running') start();
      else setAsleep(true);
    }, SOUND_MS);
  };
  const tap = () => {
    sound.current.close().catch(() => {});
    sound.current = openSound();
    start();
  };

  // На счёте OpenAI пусто — вместо разговора экран о том, где взять денег. Положили — продолжаем с того же места
  useLayoutEffect(() => {
    if (!voice.on) {
      back();
      return;
    }
    call.current?.end();
    call.current = null;
    if (isEmpty) {
      sound.current ||= openSound();
      stops.current += 1;
      setAsleep(false);
      setHearing(false);
      setNote([]);
      call.current = sayEmpty({ sound: sound.current });
    } else if (stops.current > 1) {
      setAsleep(true); // пополнили, и опять не хватило: сам больше не начинает
    } else if (given && !stops.current) {
      start();
    } else {
      sound.current ||= openSound();
      wake();
    }
    // только когда деньги кончились или появились
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEmpty]);

  useEffect(() => {
    const restore = paintTelegram(BACKGROUND);
    // экран не гаснет, пока говорим. Не умеет — погаснет, как обычно
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    return () => {
      isLeft.current = true;
      call.current?.end();
      setTimeout(() => sound.current?.close().catch(() => {}), LAST_MS);
      restore();
      lock?.then((held) => held?.release());
    };
  }, []);

  useEffect(() => {
    if (!note.length || stage === 'working') return undefined;
    const timer = setTimeout(() => setNote([]), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note, stage]);
  useEffect(() => {
    if (stage !== 'ready' || isOpen) return undefined;
    const timer = setTimeout(() => setSeen(did), READY_MS);
    return () => clearTimeout(timer);
  }, [stage, isOpen, did]);

  const mute = () => {
    call.current?.mute(!isMuted);
    setMuted(!isMuted);
  };
  const choose = async ({ target }) => {
    const [file] = target.files;
    target.value = '';
    if (!file) return;
    try {
      call.current?.show(await openPhoto(file));
    } catch {
      notify({ text: t.badPicture });
    }
  };

  return (
    <div className="live">
      <Ring look={() => call.current?.look() || { mood: 'waiting', level: 0 }} />
      {isAsleep && <button type="button" className="live-start" onClick={tap}>{t.tapRing}</button>}
      {stage && !isEmpty && (
        <button type="button" className="live-stage" aria-expanded={isOpen} disabled={!work} onClick={() => setOpen(!isOpen)}>
          <span role="status">{t.doing[stage]}</span>
          {work && <ChevronDown size={18} />}
        </button>
      )}
      {isOpen && work && !isEmpty ? (
        <div className="live-steps"><div><p>{work.words}</p><Steps steps={shown} /></div></div>
      ) : (
        <p className="live-note" role="status">
          {isEmpty && <strong>{money(0, 'USD')}</strong>}
          {stage === 'working' && !isEmpty
            ? <span>{shown.length > 0 && <Step step={shown.at(-1)} />}</span>
            : (isEmpty ? [t.billing, t.credit.empty] : note.slice(0, 3)).map((line) => <span key={line}>{glued(line)}</span>)}
        </p>
      )}
      <div className="live-buttons">
        {isEmpty ? <button type="button" className="live-pay" onClick={() => openLink(credit.url)}>{t.topUp}</button> : (
          <>
            <label><Camera size={22} /><input type="file" accept="image/*" aria-label={t.addPhoto} disabled={isAsleep} onChange={choose} /></label>
            <button type="button" aria-label={isMuted ? t.unmute : t.mute} aria-pressed={isMuted} disabled={isAsleep} onClick={mute}>{isMuted ? <MicOff size={22} /> : <Mic size={22} />}</button>
          </>
        )}
        <button type="button" className="live-close" aria-label={t.close} onClick={back}><X size={24} /></button>
      </div>
    </div>
  );
}
