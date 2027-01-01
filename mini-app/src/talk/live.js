// Живой разговор. Голос слышит человека и отвечает сам, а каждую фразу слышит ещё и наш сервер: он записывает деньги,
// и голос рассказывает, что вышло. Линия не открылась — разговор всё равно идёт, только по очереди: сказал, подождал, услышал ответ
import { request, tell } from '../api';
import { t } from '../i18n';
import { levelOf, listen, openMicrophone, phrasesOf, wavOf } from './ear';
import { openLine, openReader } from './line';

const PAUSE = { live: 2.2, turns: 1.8 }; // секунд тишины до конца фразы: он бывает задумается. На живой линии конец обычно замечает сама OpenAI
const HEARD_MS = 350; // столько после последнего звука помощник ещё «говорит»: между словами бывают паузы
const TAIL_MS = 1500; // слова фразы доходят от OpenAI с опозданием
const GREET_MS = 900; // столько ждём первых слов, когда линия уже открыта
const LATE_MS = 10 * 1000; // поручение приходит и позже ответа на него, но не настолько
const SILENCE_MS = 2500; // столько он молчит, прежде чем мы скажем ответ: между тратами тоже думают
const PATIENCE_MS = 7 * 1000; // не договорил и молчит: столько ждём, прежде чем сказать, что уже записано
const IDLE_MS = 60 * 1000; // минута на линии стоит денег, даже если молчать
const LONGEST_MS = 15 * 60 * 1000;
const AT_ONCE_MS = 5000; // закрыл раньше — наверное, открыл нечаянно
const MOST_LINES = 3; // линия пропадает раз за разом — говорим по очереди
const PAID_MS = 15 * 1000; // столько сервер посчитал, когда открывал линию. За остальное время телефон отчитывается такими же частями

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const wordsOf = (text) => text.toLowerCase().match(/[\p{L}\d]+/gu) || [];

// sound — звук, открытый нажатием, закроет его тот, кто открыл. talk — действия чата. topic — о чём позвали поговорить. gender — каким голосом говорить.
// unsaid — слова, на которые в прошлый раз не хватило денег: с них и начнём, а новые такие же добавятся туда. hello — с чего начать, если их нет.
// onHear(да или нет) — человек говорит, пауза посреди мысли тоже считается.
// onEnd — разговор закончился сам: долго молчали, onBroke(ошибка) — за линию нечем платить.
// Вернёт { look, mute, silence, tell, end }: по look движется кольцо
export async function startCall({ sound, talk, topic, gender, unsaid, hello: opening, onHear, onEnd, onBroke }) {
  // Что было, по порядку, остаётся на сервере: иначе не понять, почему у человека тишина. voice — слышно помощника,
  // ear — слова человека дошли до нашего сервера, words — их расслышала OpenAI, asleep — телефон усыпил звук
  const history = [];
  const note = (event) => {
    history.push(event);
    tell('/live/state', { state: history.join(' ').toLowerCase().replace(/[^a-z]+/g, ' ').trim().slice(0, 100) });
  };
  const noteOnce = (event) => history.includes(event) || note(event);

  const stream = await openMicrophone().catch((error) => {
    note('no microphone');
    throw error;
  });
  const startedAt = performance.now();
  let voice = null; // нет, пока линия открывается
  let ready;
  let lines = 0;
  let isOver = false;
  let isMuted = false; // его микрофон выключен
  let isSilent = false; // звук помощника выключен
  let working = 0; // фраз, на которые сервер ещё не ответил
  let level = 0; // громкость человека
  let phraseAt = startedAt; // когда он начал последнюю фразу
  let sentAt = -TAIL_MS; // и когда она ушла на сервер
  let spokeAt = -HEARD_MS; // когда последний раз было слышно помощника
  let activeAt = startedAt;
  let delegations = []; // чего голос ждёт от нас
  let overheard = ''; // что OpenAI расслышала после последней отправленной фразы
  let said = ''; // последние слова помощника
  let latest = ''; // последний ответ сервера
  let current = { said: '', heard: '' }; // последняя фраза человека: heard — как её расслышала OpenAI, said — что голос на неё ответил, before — фраза до неё
  let greeting = ''; // чем помощник начал разговор, пока ему не ответили
  let isGreeting = false; // придумывает, с чего начать
  let held = []; // ответы, которые ждут, пока человек договорит
  let paidAt = 0; // до этого времени сервер линию уже посчитал
  let isUnfinished = false; // замолчал посреди мысли: сейчас продолжит

  const hearVoice = () => {
    const own = levelOf(voice?.loudness() || 0);
    if (own > 0.2) {
      spokeAt = performance.now();
      noteOnce('voice');
    }
    return own;
  };
  const isVoiceHeard = () => performance.now() - spokeAt < HEARD_MS;
  // Сколько линия была открыта, знает только телефон, а платят за каждую секунду
  const pay = () => {
    const seconds = (performance.now() - paidAt) / 1000;
    if (!voice?.isLive || seconds <= 0) return;
    paidAt = performance.now();
    tell('/live/spent', { seconds });
  };
  const say = (text, id) => {
    said = text;
    voice?.say(text, id);
  };

  // Голос часто отвечает сам, не дожидаясь нас, и раньше, чем мы заметим конец фразы. Поэтому его слова относятся к фразе с самого её начала
  const begin = () => {
    current = { said: '', heard: '', before: current };
    return current;
  };
  // id есть — в чате должны остаться его слова. Все они известны, когда сказана следующая фраза
  const settle = (turn) => turn.isOver && turn.id && turn.said.trim() && talk.rewrite(turn.id, turn.said.trim());
  const finish = (turn) => {
    turn.isOver = true;
    settle(turn);
  };
  // Это был стук, кашель или эхо: голос всё ещё отвечает на прежнюю фразу
  const cancel = (turn) => {
    turn.before.said += turn.said;
    turn.before.heard += turn.heard;
    if (current === turn) {
      current = turn.before;
      current.isOver = false;
    } else {
      settle(turn.before);
    }
  };

  const isBusy = () => working > 0 || phrases.isSpeaking();
  // Поручение, на которое отвечаем: последнее. Всё сказанное к этому времени разобрано, остальные уже не ждут
  const takeDelegation = () => {
    const last = delegations.pop();
    delegations = [];
    return last;
  };

  // Он говорит дальше — молчим, даже если всё уже записано: перебивать нельзя. Договорит — ответим на всё сразу
  const deliver = (answers) => {
    held = answers;
    if (!held.length || isBusy()) return;
    const early = SILENCE_MS - phrases.silence();
    if (early > 0) {
      setTimeout(() => !isOver && !isUnfinished && voice && deliver(held), early);
      return;
    }
    const { turn, message, isNeeded } = held.at(-1);
    // из прежних ответов нужны только те, в которых что-то записано: на остальное отвечает последний
    const text = [...held.slice(0, -1).filter((answer) => answer.message.receipt.length).map((answer) => answer.message.text), message.text].join(' ');
    const isLate = text !== message.text;
    held = [];
    latest = text;
    const id = takeDelegation();
    if (!voice?.isLive || id || isNeeded || isLate) {
      say(text, id);
    } else {
      turn.id = message.id;
      settle(turn);
    }
  };

  const answer = async (words, turn = begin()) => {
    const hello = greeting && (turn.before.said.trim() || greeting); // голос поздоровался по-своему
    greeting = '';
    finish(turn.before);
    // микрофон мог услышать динамик: тогда это слова самого помощника, и ровно в том же порядке
    const own = spokeAt > phraseAt ? wordsOf(said).join(' ') : '';
    const isEcho = (text) => wordsOf(text).length > 3 && own.includes(wordsOf(text).join(' '));
    overheard = '';
    isUnfinished = false;
    sentAt = performance.now();
    working += 1;
    const next = await talk.say({
      onLost: (lost) => unsaid.push(lost),
      onReading: () => phrases.isSpeaking() || words.photos?.length || say(t.liveLooking),
      ...words, topic, spoken: !words.isTyped, aloud: true, live: !words.isTyped, hello, isEcho,
      also: () => (words.wav ? turn.heard.trim() : ''),
    });
    if (next) {
      if (words.wav) noteOnce('ear');
    } else {
      cancel(turn);
      greeting ||= hello;
    }
    while (!voice && !isOver) await ready; // линию могли потерять и открывать заново
    working -= 1;
    if (isOver) return;
    if (!next) {
      // слов не было: прежние ответы всё ещё ждут, а если чего-то ждёт голос — пусть переспросит
      if (held.length) deliver(held);
      else if (!isBusy() && delegations.length) say(t.liveAgain, takeDelegation());
      else if (!said) greet();
      return;
    }
    const message = next.messages.at(-1);
    if (voice.isLive && next.settings.assistantVoice !== gender) {
      // голос выбирают, когда открывают линию: новый — это новая линия
      gender = next.settings.assistantVoice;
      pay();
      voice.close();
      voice = null;
      ready = connect(message.text);
      return;
    }
    const fresh = { turn, message, isNeeded: next.matters || words.isTyped || words.isOld };
    if (!next.unfinished) {
      deliver([...held, fresh]);
      return;
    }
    if (!message.mine) held = [...held, fresh];
    isUnfinished = !isBusy();
    if (!isUnfinished) return;
    onHear(true);
    if (delegations.length) voice.wait(takeDelegation(), t.liveWait);
    await wait(PATIENCE_MS);
    if (!isUnfinished || isOver || !voice) return;
    onHear(phrases.isSpeaking());
    deliver(held);
  };

  // OpenAI ждёт ответа, а мы ничего не разбираем. Она расслышала то, что наш микрофон пропустил, — отвечаем по её словам.
  // Ничего нового не было — поручение опоздало: ответ на него уже есть
  const catchUp = async () => {
    for (const ms of [400, 1200]) {
      await wait(ms);
      if (isOver || isBusy()) return;
      if (!delegations.length) {
        if (voice && !said) greet();
        return;
      }
      if (overheard.trim()) {
        answer({ text: overheard.trim() });
        return;
      }
    }
    if (isUnfinished) voice?.wait(takeDelegation(), t.liveWait);
    else say((performance.now() - sentAt < LATE_MS && latest) || t.liveAgain, takeDelegation());
  };

  let started; // фраза, которую человек сейчас говорит
  const phrases = phrasesOf({
    pause: () => (voice?.isLive === false ? PAUSE.turns : PAUSE.live),
    isTalkedOver: isVoiceHeard,
    onStart() {
      phraseAt = performance.now();
      started = begin();
      voice?.hush();
      onHear(true);
    },
    onPhrase(frames) {
      onHear(false);
      if (frames) {
        answer({ wav: wavOf(frames, ear.rate) }, started);
        return;
      }
      cancel(started);
      if (held.length && voice && !isUnfinished) deliver(held);
      else catchUp();
    },
  });

  const onEvent = ({ type, delta, delegation, error }) => {
    if (type === 'session.output_transcript.delta') {
      current.said += delta;
      said = (said + delta).slice(-400);
    } else if (type === 'session.input_transcript.delta') {
      noteOnce('words');
      current.heard += delta;
      if (performance.now() - sentAt > TAIL_MS) overheard += delta;
    } else if (type === 'session.delegation.created') {
      delegations.push(delegation.id);
      voice?.wait(delegation.id);
      phrases.hurry();
      catchUp();
    } else if (type === 'error') {
      noteOnce(`error ${error?.code || error?.type}`);
    }
  };

  // Первые слова он придумывает, пока открывается линия: в них то, что важно сегодня. Не успел — скажет готовые
  const first = unsaid.splice(0);
  const thought = first.length || opening ? opening : request('POST', '/live/hello', { topic }).then(({ hello }) => hello).catch(() => null);
  const greet = async () => {
    if (isGreeting) return;
    isGreeting = true;
    const hello = (lines === 1 && await Promise.race([thought, wait(GREET_MS)])) || voice?.hello || t.liveHello;
    isGreeting = false;
    // заговорил раньше: здороваться уже поздно. А если это был только шум, поздороваемся после него
    if (isOver || isBusy()) return;
    greeting = hello;
    talk.greet(hello);
    say(hello);
  };

  const connect = async (hello) => {
    lines += 1;
    delegations = [];
    const askedAt = performance.now();
    try {
      if (lines > MOST_LINES) throw new Error('lost too often');
      voice = await openLine({
        sound, stream, onEvent,
        onLost() {
          note('lost');
          pay();
          voice = null;
          if (!isOver) ready = connect();
        },
      });
      paidAt = askedAt + PAID_MS;
      note('connected');
    } catch (error) {
      if (isOver) return;
      note(error.url ? 'no money' : `failed ${error.message}`);
      if (error.url) {
        end();
        onBroke(error);
        return;
      }
      voice = openReader({ sound });
    }
    voice.silence(isSilent);
    if (isOver) voice.close(); // закрыли, пока линия открывалась
    else if (hello) say(hello);
    else if (held.length) deliver(held);
    else if (!isBusy()) await greet();
  };

  let ear;
  try {
    ear = await listen(sound, stream, (frame, loudness) => {
      hearVoice();
      level = levelOf(loudness);
      if (!isMuted) phrases.hear(frame, loudness, frame.length / ear.rate);
    });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }

  const end = () => {
    if (isOver) return;
    phrases.finish(); // недоговорённое тоже запишется, ответ придёт в чат
    isOver = true;
    note(performance.now() - startedAt < AT_ONCE_MS ? 'closed at once' : 'closed');
    talk.greet('');
    finish(current);
    clearInterval(watch);
    window.removeEventListener('pagehide', end);
    pay();
    voice?.close();
    ear.stop();
    stream.getTracks().forEach((track) => track.stop());
  };
  const watch = setInterval(() => {
    const now = performance.now();
    if (isVoiceHeard() || isBusy()) activeAt = now;
    if (now - paidAt > PAID_MS) pay();
    // после звонка или другого приложения телефон сам звук не возвращает
    if (sound.state !== 'running') {
      noteOnce('asleep');
      sound.resume().catch(() => {});
    }
    const isDeaf = stream.getAudioTracks().every(({ readyState }) => readyState === 'ended');
    if (!isDeaf && now - activeAt < IDLE_MS && now - startedAt < LONGEST_MS) return;
    end();
    onEnd();
  }, 1000);
  window.addEventListener('pagehide', end);
  ready = connect();
  first.forEach((words) => answer({ ...words, isOld: true }));

  return {
    look() {
      const own = hearVoice();
      if (isVoiceHeard()) return { mood: 'speaking', level: own };
      return { mood: (!voice && 'waiting') || (working && 'thinking') || (isMuted && 'muted') || 'listening', level: isMuted ? 0 : level };
    },
    mute(value) {
      isMuted = value;
      stream.getAudioTracks().forEach((track) => { track.enabled = !value; });
      if (value) phrases.finish();
    },
    silence(value) {
      isSilent = value;
      voice?.silence(value);
    },
    // написал или прислал снимки: сам голос этого не слышал, а смотреть их дольше, чем ответить
    tell(words) {
      if (words.photos.length) say(t.liveLooking);
      answer({ ...words, isTyped: true });
    },
    end,
  };
}

// На счёте OpenAI пусто, и говорить ему нечем: об этом он скажет записью. Кольцо движется и от неё
export function sayEmpty({ sound }) {
  const reader = openReader({ sound });
  reader.play('GET', '/credit/voice');
  return {
    look() {
      const level = levelOf(reader.loudness());
      return { mood: level > 0.2 ? 'speaking' : 'waiting', level };
    },
    end: reader.close,
  };
}
