// Чем помощник говорит. Живая линия — звук идёт к OpenAI прямо с телефона, она слышит и отвечает сразу.
// Чтение — слова озвучивает наш сервер, телефон их проигрывает. Снаружи оба голоса одинаковы: { isLive, say, wait, hush, silence, loudness, close }
import { request, requestSound } from '../api';

const CONNECT_MS = 8000;
const LOST_MS = 5000; // связь пропала: бывает, что она возвращается сама
const STARTED_MS = 1500; // столько ждём «session.started», когда связь уже есть

// Громкость звука, который проходит через meter
function meterOf(sound) {
  const meter = sound.createAnalyser();
  meter.fftSize = 1024;
  const wave = new Float32Array(meter.fftSize);
  return {
    meter,
    loudness() {
      meter.getFloatTimeDomainData(wave);
      return Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length);
    },
  };
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// onEvent получает то, что присылает OpenAI, onLost — линия пропала
export async function openLine({ sound, stream, onEvent, onLost }) {
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel('oai-events');
  const speaker = new Audio();
  const volume = sound.createGain(); // через него звук идёт, если сам Audio не играет
  volume.connect(sound.destination);
  const { meter, loudness } = meterOf(sound);
  let receiver;
  let isClosed = false;
  const send = (event) => channel.readyState === 'open' && channel.send(JSON.stringify(event));
  const close = async () => {
    if (isClosed) return;
    isClosed = true;
    send({ type: 'session.close' });
    speaker.srcObject = null;
    await wait(300); // чтобы просьба закрыть успела уйти: иначе OpenAI ещё подождёт, и это время оплатится
    peer.close();
  };

  peer.ontrack = ({ track, streams: [remote = new MediaStream([track])], receiver: from }) => {
    receiver = from;
    if (isClosed || sound.state === 'closed') return;
    const source = sound.createMediaStreamSource(remote);
    source.connect(meter);
    speaker.srcObject = remote;
    speaker.play().catch(() => isClosed || source.connect(volume));
  };

  try {
    let isOpen = false;
    const started = new Promise((resolve, reject) => {
      // пока линия открывается, это ошибка, а потом — потеря
      const fail = (reason) => {
        reject(new Error(reason));
        if (isClosed || !isOpen) return;
        close();
        onLost();
      };
      channel.onopen = () => setTimeout(resolve, STARTED_MS);
      channel.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === 'session.started') resolve();
        else if (event.type === 'session.closed') fail('closed');
        else onEvent(event);
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed') fail('ice');
        if (peer.connectionState === 'disconnected') setTimeout(() => peer.connectionState !== 'connected' && fail('ice'), LOST_MS);
      };
      setTimeout(reject, CONNECT_MS, new Error('late'));
    });
    started.catch(() => {});
    stream.getAudioTracks().forEach((track) => peer.addTrack(track, stream));
    await peer.setLocalDescription(await peer.createOffer());
    // адреса телефона уходят вместе с предложением, поэтому ждём, пока они соберутся
    await Promise.race([wait(1500), new Promise((resolve) => {
      if (peer.iceGatheringState === 'complete') resolve();
      peer.onicegatheringstatechange = () => peer.iceGatheringState === 'complete' && resolve();
    })]);
    const { sdp, hello } = await request('POST', '/live', { sdp: peer.localDescription.sdp });
    await peer.setRemoteDescription({ type: 'answer', sdp });
    await started;
    isOpen = true;
    return {
      isLive: true,
      hello,
      // id — поручение голоса, на которое отвечаем. Без него он просто узнаёт об этом и говорит
      say: (text, id = null) => send({ type: 'session.commentary.append', content: text, delegation_id: id }),
      // поручение принято, но отвечать рано: молчи. Без этого она сама говорит «щас гляну». about — что ей об этом знать
      wait: (id, about = '') => send({ type: 'session.thinking.append', content: about, delegation_id: id }),
      hush() {}, // перебили — она замолчит сама
      // звук выключили: она говорит дальше, но её не слышно
      silence(isSilent) {
        speaker.muted = isSilent;
        volume.gain.value = isSilent ? 0 : 1;
      },
      // на части телефонов звук линии через meter не виден, тогда громкость подскажет само соединение
      loudness: () => Math.max(loudness(), receiver?.getSynchronizationSources?.()[0]?.audioLevel || 0),
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}

export function openReader({ sound }) {
  const { meter, loudness } = meterOf(sound);
  meter.connect(sound.destination);
  let playing = null;
  let isSilent = false;
  let turn = 0;
  const hush = () => {
    turn += 1;
    playing?.stop();
    playing = null;
  };
  const play = async (...args) => {
    hush();
    if (isSilent) return;
    const mine = turn;
    const buffer = await requestSound(...args).then((file) => sound.decodeAudioData(file)).catch(() => null);
    if (!buffer || mine !== turn) return; // пока озвучивали, человек заговорил сам
    playing = sound.createBufferSource();
    playing.buffer = buffer;
    playing.connect(meter);
    playing.start();
  };
  return {
    isLive: false,
    play, // запись с сервера
    say: (text) => play('POST', '/chat/speak', { text }),
    wait() {},
    hush,
    silence(value) {
      isSilent = value;
      if (value) hush();
    },
    loudness,
    close: hush,
  };
}
