// Разговор с помощником в приложении: лента, слова, голос и снимки. Понимает и записывает talk.js,
// поэтому здесь видно и то, что сказано боту
const Message = require('../models/Message');
const User = require('../models/User');
const { TOPICS, hear } = require('../core/assistant');
const { greet } = require('../core/calls');
const { spendSound } = require('../core/credit');
const { InputError } = require('../core/input');
const { openLine, notePhone } = require('../core/live');
const { speak } = require('../core/openai');
const { MANNER, emptyVoice, voiceOf } = require('../core/persona');
const { readPicture } = require('../core/pictures');
const school = require('../core/school');
const { MOST_PHOTOS, inTurn, talk, undo } = require('../core/talk');
const { textsFor } = require('../i18n');

const PAGE = 40;
const MAX_TEXT = 4000;

const dataUrl = (image) => `data:image/jpeg;base64,${Buffer.from(image).toString('base64')}`;

// Сообщение, каким его видит приложение
const shape = ({ id, role, text, spoken, photos, receipt, steps, batch, undone }) => ({
  id, mine: role === 'user', text, spoken, undone, photos: (photos || []).map(dataUrl), receipt: receipt || [], steps: steps || [], canUndo: batch !== null && !undone,
});

// С начала нынешнего разговора, а с until — прежние, до этого сообщения включительно. older — с какого продолжить дальше
async function list({ user, query }, res) {
  const before = Number(query.until) + 1 || undefined;
  const rows = await Message.listLast(user.id, { take: PAGE, since: before ? undefined : user.chatFrom, before, photos: true });
  res.json({ messages: rows.map(shape), older: await Message.previous(user.id, rows[0]?.id ?? before) });
}

// Записанный голос — в слова: их видно сразу, ещё до ответа. Ничего не сказано — слов нет
async function hearWords({ user, body }, res) {
  if (!body?.length) throw new InputError('notHeard');
  res.json({ text: await hear(user, body, { name: 'voice.wav' }) });
}

const textOf = (value) => String(value || '').trim().slice(0, MAX_TEXT);
const topicOf = (body) => (Object.hasOwn(TOPICS, String(body?.topic)) ? body.topic : undefined);

// photo — снимок целиком, его увидит ИИ, preview — уменьшенный, он останется в ленте
const photosOf = (photos = []) => {
  if (!Array.isArray(photos) || photos.length > MOST_PHOTOS) throw new InputError('picture');
  return photos.map(({ photo, preview }) => ({ full: dataUrl(readPicture(photo)), small: readPicture(preview) }));
};

// photos — снимки, см. photosOf. hello — чем помощник начал живой разговор,
// also — как эти же слова расслышала OpenAI на живой линии, topic — о чём он рассказывает
async function send(req, tell) {
  const { user, body } = req;
  const text = textOf(body.text);
  const photos = photosOf(body.photos);
  if (!text && !photos.length) throw new InputError('notHeard');
  if (school.hasKey(text)) return connectSchool(user, text);
  const [spoken, aloud, live] = [body.spoken, body.aloud, body.live].map(Boolean);
  const [hello, also] = aloud ? [body.hello, body.also].map(textOf) : [];
  const turn = await inTurn(user, () => talk(user, {
    text, also, topic: topicOf(body), hello, spoken, aloud, live, photos, source: spoken ? 'voice' : 'app', tell: (steps) => tell({ steps }),
  }));
  // словами можно поменять имя, язык и валюту: экран должен прийти уже с ними
  req.user = turn.user;
  return { messages: [turn.opening, turn.heard, turn.answer].filter(Boolean).map(shape), matters: turn.matters, unfinished: turn.unfinished };
}

// Прислали ключ от своей школы: в переписке его не оставляем и ИИ не показываем
async function connectSchool(user, text) {
  const say = (role, words) => Message.create({ userId: user.id, role, text: words });
  const asked = await say('user', school.hideKey(text));
  try {
    const answer = (await school.connect(user, text)) || (await say('assistant', textsFor(user.language).school.connected));
    return { messages: [asked, answer].map(shape) };
  } catch (error) {
    await Message.remove(asked.id);
    throw error;
  }
}

// Прежний разговор остаётся в базе, до него можно долистать
async function startNew({ user }) {
  await User.update(user.id, { chatFrom: new Date() });
  return { messages: [], older: await Message.previous(user.id) };
}

async function undoMessage({ user, params }) {
  const message = await Message.find(user.id, Number(params.id) || 0);
  if (message?.batch == null) throw new InputError('record', 404);
  await undo(user, message.batch);
  return { messages: [shape({ ...message, undone: true })] };
}

// ── Вслух ──────────────────────────────────────────────────────
// Линия живого разговора: телефон присылает предложение WebRTC, в ответ — то, что ответила OpenAI, и первые слова
async function startLive({ user, body }, res) {
  res.json(await openLine(user, String(body.sdp || '')));
}

// Первые слова по делу: что сегодня за день и что уже записано
async function sayHello({ user, body }, res) {
  res.json({ hello: await greet(user, topicOf(body)) });
}

// Телефон рассказывает, соединилось ли и что слышно: без этого не понять, почему у человека тишина
function noteLive({ body }, res) {
  if (/^[a-z ]{1,100}$/.test(body.state)) notePhone(body.state);
  res.json({});
}

// Линия стоит денег каждую секунду, а сколько она открыта, знает только телефон. Он сообщает об этом по частям: seconds — сколько прошло с прошлого раза
const MOST_SECONDS = 120;

async function spendLive({ body }, res) {
  await spendSound('live', Math.min(Number(body.seconds) || 0, MOST_SECONDS));
  res.json({});
}

// Голос ответил сам, не дожидаясь разбора: в разговоре должно остаться то, что он сказал
async function rewrite({ user, params, body }, res) {
  const text = textOf(body.text);
  const message = await Message.find(user.id, Number(params.id) || 0);
  if (!message?.spoken || message.role !== 'assistant' || !text) throw new InputError('record', 404);
  res.json({ messages: [shape(await Message.update(message.id, { text }))] });
}

// Тем же голосом, но без живой линии: когда она не открылась
async function readAloud({ user, body }, res) {
  const text = textOf(body.text);
  if (!text) throw new InputError('notHeard');
  res.type('audio/mpeg').send(await speak(text, { voice: voiceOf(user), manner: MANNER, format: 'mp3' }));
}

// На счёте OpenAI пусто, и говорить ему нечем: об этом он скажет записью
function sayEmpty({ user }, res) {
  res.sendFile(emptyVoice(user));
}

module.exports = { list, hearWords, send, startNew, undoMessage, startLive, sayHello, noteLive, spendLive, rewrite, readAloud, sayEmpty };
