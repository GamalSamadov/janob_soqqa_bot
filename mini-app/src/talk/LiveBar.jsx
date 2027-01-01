import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, VolumeX, X } from 'lucide-react';
import { problemOf } from '../api';
import { useApp } from '../context';
import { t } from '../i18n';
import { RoundButton, keepFocus } from '../ui';
import { openSound } from './ear';
import { useFeed, useTalk } from './feed';
import { sayEmpty, startCall } from './live';
import Ring from './Ring';

const SOUND_MS = 300;
const LAST_MS = 400; // последнее слово успевает доиграть

// Живой разговор прямо в чате: под полем кольцо, которое слышит обоих. Сказанное ложится в ленту, а писать, листать и слать снимки
// можно, не прерываясь. call — сюда кладём сам разговор: написанное чат отправляет в него.
// sound — звук, открытый тем же нажатием, что и разговор. topic — о чём позвали поговорить: profile — о нём самом и его деле.
// onPress — нажали на кольцо, onClose — разговор кончился
export default function LiveBar({ call, sound: given, topic, onPress, onClose }) {
  const { state: { settings, credit }, notify } = useApp();
  const { doing, waiting } = useFeed();
  const talk = useTalk();
  const sound = useRef(given);
  const unsaid = useRef([]); // слова, на которые не хватило денег
  const stops = useRef(0); // сколько раз денег не хватило
  const isLeft = useRef(false);
  const [isOn, setOn] = useState(false); // микрофон открыт
  const [isAsleep, setAsleep] = useState(false);
  const [isHearing, setHearing] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const [isSilent, setSilent] = useState(false);
  const isEmpty = credit?.status === 'empty';
  const isReady = isOn && !isEmpty;

  const stage = (isHearing && 'listening') || (waiting > 0 && (doing?.length > 1 ? 'working' : 'thinking')) || (isMuted ? 'muted' : 'listening');

  const start = async () => {
    setAsleep(false);
    setMuted(false);
    setSilent(false);
    try {
      const started = await startCall({
        sound: sound.current,
        talk,
        topic,
        gender: settings.assistantVoice,
        unsaid: unsaid.current,
        hello: stops.current ? t.credit.paid : undefined,
        onHear: setHearing,
        onEnd: () => {
          notify({ text: t.liveEnded });
          onClose();
        },
        onBroke: (error) => notify(problemOf(error)),
      });
      call.current = started;
      setOn(true);
      if (isLeft.current) started.end();
    } catch (error) {
      if (isLeft.current) return;
      notify(problemOf(error));
      onClose();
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

  // На счёте OpenAI пусто — говорить не на что, о деньгах напоминает строка над полем. Положили — продолжаем с того же места
  useLayoutEffect(() => {
    call.current?.end();
    call.current = null;
    if (isEmpty) {
      sound.current ||= openSound();
      stops.current += 1;
      setAsleep(false);
      setHearing(false);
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
    // экран не гаснет, пока говорим. Не умеет — погаснет, как обычно
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    return () => {
      isLeft.current = true;
      call.current?.end();
      call.current = null;
      setTimeout(() => sound.current?.close().catch(() => {}), LAST_MS);
      lock?.then((held) => held?.release());
    };
  }, [call]);

  const mute = () => {
    call.current.mute(!isMuted);
    setMuted(!isMuted);
  };
  const silence = () => {
    call.current.silence(!isSilent);
    setSilent(!isSilent);
  };

  return (
    <section className="live" aria-label={t.talkLive}>
      <div>{isReady && <RoundButton Icon={isMuted ? MicOff : Mic} label={isMuted ? t.unmute : t.mute} aria-pressed={isMuted} onPointerDown={keepFocus} onClick={mute} />}</div>
      <button type="button" className="live-ring" disabled={!isAsleep && !isReady} onPointerDown={keepFocus} onClick={isAsleep ? tap : onPress}>
        <Ring look={() => call.current?.look() || { mood: 'waiting', level: 0 }} />
        {isAsleep ? t.tapRing : isReady && t.doing[stage]}
      </button>
      <div>
        {isReady && <RoundButton Icon={isSilent ? VolumeX : Volume2} label={isSilent ? t.soundOn : t.soundOff} aria-pressed={isSilent} onPointerDown={keepFocus} onClick={silence} />}
        <RoundButton Icon={X} label={t.endTalk} className="live-end" onPointerDown={keepFocus} onClick={onClose} />
      </div>
    </section>
  );
}
