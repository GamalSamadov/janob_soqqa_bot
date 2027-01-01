// Ухо: слушает микрофон и отдаёт речь файлом WAV. Не MediaRecorder: у того на каждом телефоне свой формат,
// и кусок посреди записи он не отдаст
import { t } from '../i18n';

const RATE = 16000; // для речи хватает, а отправляется быстро
const FRAME = 1024;

const WORKLET = `registerProcessor('ear', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(${FRAME});
    this.filled = 0;
  }
  process([[sound]]) {
    for (let i = 0; sound && i < sound.length; i += 1) {
      this.frame[this.filled] = sound[i];
      this.filled += 1;
      if (this.filled === ${FRAME}) {
        this.port.postMessage(this.frame);
        this.filled = 0;
      }
    }
    return true;
  }
});`;

// Звук телефон разрешает только от нажатия, поэтому открывать его нужно прямо в обработчике кнопки
export function openSound() {
  const context = new (window.AudioContext || window.webkitAudioContext)();
  context.resume().catch(() => {});
  return context;
}

export async function openMicrophone() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    throw new Error(t.noMicrophone);
  }
}

// Из частоты телефона в 16 кГц: новое значение — среднее тех, что на него приходятся
function squeezer(from, to) {
  const step = from / to;
  let [passed, sum, count] = [0, 0, 0];
  return (frame) => {
    if (step === 1) return frame.slice();
    const out = [];
    for (const value of frame) {
      sum += value;
      count += 1;
      passed += 1;
      if (passed >= step) {
        out.push(sum / count);
        passed -= step;
        [sum, count] = [0, 0];
      }
    }
    return Float32Array.from(out);
  };
}

const loudnessOf = (frame) => Math.sqrt(frame.reduce((sum, value) => sum + value * value, 0) / frame.length);
// Слух различает громкость в разах, а не на сколько: шёпот около 0, обычная речь 0,5–0,8
export const levelOf = (loudness) => Math.min(1, Math.max(0, (20 * Math.log10(loudness + 1e-6) + 52) / 36));

// onFrame(звук, громкость) зовётся раз сорок в секунду. Вернёт { rate, stop }
export async function listen(context, stream, onFrame) {
  const rate = Math.min(RATE, context.sampleRate);
  const squeeze = squeezer(context.sampleRate, rate);
  const take = (frame) => onFrame(squeeze(frame), loudnessOf(frame));
  const source = context.createMediaStreamSource(stream);
  let node;
  if (context.audioWorklet) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await context.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    node = new AudioWorkletNode(context, 'ear');
    node.port.onmessage = ({ data }) => take(data);
  } else {
    node = context.createScriptProcessor(FRAME, 1, 1);
    node.onaudioprocess = ({ inputBuffer }) => take(inputBuffer.getChannelData(0));
  }
  // без выхода некоторые телефоны не слушают вовсе, поэтому выход есть, но беззвучный
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(context.destination);
  return {
    rate,
    stop() {
      source.disconnect();
      node.disconnect();
      mute.disconnect();
    },
  };
}

export function wavOf(frames, rate) {
  const size = frames.reduce((sum, { length }) => sum + length, 0);
  const view = new DataView(new ArrayBuffer(44 + size * 2));
  const write = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + size * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, size * 2, true);
  let at = 44;
  for (const frame of frames) {
    for (const value of frame) {
      view.setInt16(at, Math.max(-1, Math.min(1, value)) * 32767, true);
      at += 2;
    }
  }
  return new Blob([view], { type: 'audio/wav' });
}

// ── Фразы ──
const BEFORE = 1; // столько секунд остаётся до начала: первый слог тише остальных, а перебивая помощника, первых слов можно и не заметить
const STARTS = 0.12; // столько секунд громкого звука — уже речь, а не стук
const SHORTEST = 0.16; // короче бывает только стук: «да» и «ha» длиннее
const LONGEST = 45;
const HURRIED = 0.7; // собеседник решил, что фраза кончилась, но человек мог только вздохнуть
const RECENT = 150; // кусочков, около трёх секунд: по ним видно, какая вокруг тишина

// Делит речь на фразы: началась, когда стало заметно громче обычной тишины, кончилась, когда помолчали pause() секунд.
// isTalkedOver — сейчас говорит сам помощник: микрофон немного слышит и его. onPhrase получает кусочки звука, а если это был не голос — null
export function phrasesOf({ pause, isTalkedOver, onStart, onPhrase }) {
  const recent = [];
  let frames = [];
  let isSpeaking = false;
  let isHurried = false;
  let [voiced, quiet, length] = [0, 0, 0];
  let heardAt = -Infinity; // когда голос звучал в последний раз

  const finish = () => {
    if (!isSpeaking) return;
    const said = frames;
    const isVoice = voiced >= SHORTEST;
    frames = [];
    [isSpeaking, isHurried] = [false, false];
    [voiced, quiet, length] = [0, 0, 0];
    onPhrase(isVoice ? said : null);
  };

  return {
    isSpeaking: () => isSpeaking,
    silence: () => performance.now() - heardAt,
    finish,
    // собеседник уже понял, что фраза закончена: длинной паузы не ждём
    hurry() {
      isHurried = isSpeaking;
    },
    hear(frame, loudness, seconds) {
      recent.push(loudness);
      if (recent.length > RECENT) recent.shift();
      const silence = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 5)];
      // в тишине голос громче её в разы, а в шуме хватает и полутора: иначе фраза там не кончится никогда
      const edge = Math.max(0.008, Math.min(silence * 3.2, Math.max(0.05, silence * 1.6)));
      const isLoud = loudness > edge * (isTalkedOver() ? 2.5 : 1);

      frames.push(frame);
      length += seconds;
      if (isSpeaking) {
        if (isLoud) heardAt = performance.now();
        voiced += isLoud ? seconds : 0;
        quiet = isLoud ? 0 : quiet + seconds;
        if (quiet >= (isHurried ? HURRIED : pause()) || length >= LONGEST) finish();
        return;
      }
      while (length - seconds > BEFORE) {
        frames.shift();
        length -= seconds;
      }
      voiced = isLoud ? voiced + seconds : Math.max(0, voiced - seconds / 2);
      if (voiced >= STARTS) {
        isSpeaking = true;
        quiet = 0;
        onStart();
      }
    },
  };
}

// Голосовое для чата: от нажатия до нажатия. finish вернёт запись, cancel забудет её
export async function dictate(onLevel) {
  const context = openSound();
  const frames = [];
  let stream;
  let ear;
  const close = () => {
    ear?.stop();
    stream?.getTracks().forEach((track) => track.stop());
    context.close().catch(() => {});
  };
  try {
    stream = await openMicrophone();
    ear = await listen(context, stream, (frame, loudness) => {
      frames.push(frame);
      onLevel(levelOf(loudness));
    });
  } catch (error) {
    close();
    throw error;
  }
  return {
    cancel: close,
    finish() {
      close();
      return wavOf(frames, ear.rate);
    },
  };
}
