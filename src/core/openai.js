// Всё, что делает OpenAI: слышит, понимает и говорит. Ключ один, он платный, поэтому свой:
// владелец вставляет его в настройках приложения
const fs = require('fs');
const config = require('../config/default');
const { InputError } = require('./input');

const API = 'https://api.openai.com/v1';
const SPEECH_MODEL = 'gpt-transcribe';
const TEXT_MODEL = 'gpt-6-luna';
const VOICE_MODEL = 'gpt-4o-mini-tts-2025-12-15';
const LIVE_MODEL = 'gpt-live-1.2';
const ATTEMPTS = 2;
const BILLING = 'https://platform.openai.com/settings/organization/billing/overview';

// ИИ не ответил. Как и у InputError, message — ключ из errors в src/i18n. url — где это исправить
class AiError extends InputError {
  constructor(message) {
    super(message, 502);
    if (message === 'aiMoney') this.url = BILLING;
  }
}

// Пока счёт ни разу не пополняли, OpenAI отвечает, что таких моделей нет
function reasonOf(status, code) {
  if (/quota|billing|credit|model_not_found/.test(code)) return 'aiMoney';
  if (status === 401 || status === 403) return 'aiKey';
  return status === 400 ? 'aiUnclear' : 'aiDown';
}

async function send(path, body, { key = config.openaiKey, timeout, binary }) {
  const json = !(body instanceof FormData);
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, ...(json && { 'Content-Type': 'application/json' }) },
    body: json ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(timeout),
  });
  if (response.ok) return binary ? Buffer.from(await response.arrayBuffer()) : await response.json();
  const data = await response.json();
  // сам ответ не пишем в журнал: в нём бывает часть ключа
  const code = [data.error?.code, data.error?.type].filter(Boolean).join(' ');
  console.error(`⚠️  OpenAI ${path}: ${response.status} ${code}`);
  throw new AiError(reasonOf(response.status, code));
}

// Ключ, деньги и сам запрос за секунду не изменятся, а сбой связи обычно проходит со второго раза
async function call(path, body, options) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await send(path, body, options);
    } catch (error) {
      if (error instanceof AiError && error.message !== 'aiDown') throw error;
      if (!(error instanceof AiError)) console.error(`⚠️  OpenAI ${path}:`, error.message);
      if (attempt === ATTEMPTS) throw new AiError('aiDown');
    }
  }
}

// name — имя файла: по расширению видно, что это за запись. prompt — о чём говорят и какие слова могут встретиться
async function transcribe(audio, { name = 'voice.ogg', prompt, ...options } = {}) {
  const form = new FormData();
  form.append('file', new Blob([audio]), name);
  form.append('model', SPEECH_MODEL);
  if (prompt) form.append('prompt', prompt);
  const { text = '' } = await call('/audio/transcriptions', form, { timeout: 60000, ...options });
  return text.trim();
}

// Ответ строго по схеме. photo — снимок, о котором речь. isUrgent — человек ждёт: отвечает быстрее, но вдвое дороже. У модели бывает несколько сообщений подряд, последнее слово — final_answer
async function ask(system, user, schema, { model = TEXT_MODEL, effort = 'medium', isUrgent = false, photo, ...options } = {}) {
  const content = photo ? [{ type: 'input_text', text: user }, { type: 'input_image', image_url: photo, detail: 'high' }] : user;
  const { status, output } = await call('/responses', {
    model,
    input: [{ role: 'system', content: system }, { role: 'user', content }],
    reasoning: { effort },
    ...(isUrgent && { service_tier: 'fast' }),
    text: { format: { type: 'json_schema', name: 'reply', strict: true, schema } },
    max_output_tokens: 16000,
    store: false,
  }, { timeout: 25000, ...options });
  const messages = output.filter((item) => item.type === 'message');
  const final = messages.find((item) => item.phase === 'final_answer') || messages.at(-1);
  const text = final?.content.map((part) => part.text || '').join('');
  if (status !== 'completed' || !text) throw new AiError('aiUnclear');
  return JSON.parse(text);
}

// Сказать вслух. format: opus — голосовое в Telegram, mp3 — для приложения
function speak(text, { voice, manner, format = 'opus', ...options }) {
  return call('/audio/speech', { model: VOICE_MODEL, voice, input: text, instructions: manner, response_format: format }, { timeout: 30000, binary: true, ...options });
}

// Живой разговор: телефон прислал своё предложение WebRTC (sdp), OpenAI отвечает своим, дальше звук идёт между ними напрямую
async function openLive(session, sdp) {
  const { transport } = await call('/live/sessions', { session, transport: { type: 'webrtc', sdp } }, { timeout: 8000 });
  return transport.sdp;
}

// ── Ключ ───────────────────────────────────────────────────────
// Секунда тишины в формате WAV: 16 кГц, 16 бит, моно
function silence() {
  const wav = Buffer.alloc(44 + 32000);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + 32000, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(32000, 40);
  return wav;
}

// Сразу проверяем оба запроса: ключ бывает только для текста, а счёт — пустым
async function connect(key) {
  if (!/^sk-[\w-]{20,}$/.test(key)) throw new InputError('keyFormat');
  const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };
  await Promise.all([transcribe(silence(), { name: 'silence.wav', key }), ask('Проверка связи.', 'Ответь ok: true.', schema, { key })]);
  fs.writeFileSync(config.openaiKeyFile, key, { mode: 0o600 });
  config.openaiKey = key;
}

function disconnect() {
  fs.rmSync(config.openaiKeyFile, { force: true });
  config.openaiKey = '';
}

module.exports = { AiError, LIVE_MODEL, transcribe, ask, speak, openLive, connect, disconnect };
