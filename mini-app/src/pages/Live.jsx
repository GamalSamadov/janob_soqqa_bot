import { useEffect, useRef, useState } from 'react';
import { Camera, Mic, MicOff, X } from 'lucide-react';
import { problemOf } from '../api';
import { useApp } from '../context';
import { t } from '../i18n';
import { openPhoto } from '../picture';
import { openSound } from '../talk/ear';
import { useTalk } from '../talk/feed';
import { startCall } from '../talk/live';
import Ring from '../talk/Ring';
import { paintTelegram } from '../telegram';

const NOTE_MS = 5000;
const SOUND_MS = 300;
const BACKGROUND = '#2b2e29'; // верх экрана

// Живой разговор: во весь экран кольцо, которое слышит обоих. Всё сказанное остаётся в чате, он открыт под этим экраном.
// sound — звук, открытый тем же нажатием, что и экран. Из бота сюда попадают без нажатия: если телефон звук не дал, просим нажать.
// topic — о чём позвали поговорить: profile — о нём самом и его деле
export default function Live({ sound, topic }) {
  const { state: { voice, settings }, back, notify } = useApp();
  const talk = useTalk();
  const call = useRef(null);
  const isLeft = useRef(false);
  const [isAsleep, setAsleep] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const [note, setNote] = useState([]); // что сейчас записано

  const start = async (opened) => {
    setAsleep(false);
    try {
      const started = await startCall({
        sound: opened,
        talk,
        topic,
        gender: settings.assistantVoice,
        onDone: ({ messages }) => {
          const lines = messages.at(-1).receipt.flatMap((part) => part.lines);
          if (lines.length) setNote(lines);
        },
        onEnd: () => {
          notify({ text: t.liveEnded });
          back();
        },
      });
      call.current = started;
      if (isLeft.current) started.end();
    } catch (error) {
      opened.close();
      if (isLeft.current) return;
      notify(problemOf(error));
      back();
    }
  };

  useEffect(() => {
    if (!voice.on) {
      back();
    } else if (sound) {
      start(sound);
    } else {
      const opened = openSound();
      setTimeout(() => {
        if (opened.state === 'running' && !isLeft.current) {
          start(opened);
        } else {
          opened.close();
          setAsleep(true);
        }
      }, SOUND_MS);
    }
    const restore = paintTelegram(BACKGROUND);
    // экран не гаснет, пока говорим. Не умеет — погаснет, как обычно
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    return () => {
      isLeft.current = true;
      call.current?.end();
      restore();
      lock?.then((held) => held?.release());
    };
    // только при открытии экрана
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!note.length) return undefined;
    const timer = setTimeout(() => setNote([]), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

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
      {isAsleep && <button type="button" className="live-start" onClick={() => start(openSound())}>{t.tapRing}</button>}
      <p className="live-note" role="status">{note.slice(0, 3).map((line) => <span key={line}>{line}</span>)}</p>
      <div className="live-buttons">
        <label><Camera size={22} /><input type="file" accept="image/*" aria-label={t.addPhoto} disabled={isAsleep} onChange={choose} /></label>
        <button type="button" aria-label={isMuted ? t.unmute : t.mute} aria-pressed={isMuted} disabled={isAsleep} onClick={mute}>{isMuted ? <MicOff size={22} /> : <Mic size={22} />}</button>
        <button type="button" className="live-close" aria-label={t.close} onClick={back}><X size={24} /></button>
      </div>
    </div>
  );
}
