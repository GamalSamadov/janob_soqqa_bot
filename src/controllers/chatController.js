// Разговор с помощником в приложении: лента, слова, голос и снимки. Понимает и записывает talk.js,
// поэтому здесь видно и то, что сказано боту
const Message = require('../models/Message');
const User = require('../models/User');
const { hear } = require('../core/assistant');
const { InputError } = require('../core/input');
const { readPicture } = require('../core/pictures');
const { inTurn, talk, undo } = require('../core/talk');

const PAGE = 40;
const MAX_TEXT = 4000;

const dataUrl = (image) => `data:image/jpeg;base64,${Buffer.from(image).toString('base64')}`;

// Сообщение, каким его видит приложение
const shape = ({ id, role, text, spoken, photo, receipt, batch, undone }) => ({
  id, mine: role === 'user', text, spoken, undone, photo: photo ? dataUrl(photo) : null, receipt: receipt || [], canUndo: batch !== null && !undone,
});

// С начала нынешнего разговора, а с until — прежние, до этого сообщения включительно. older — с какого продолжить дальше
async function list({ user, query }, res) {
  const before = Number(query.until) + 1 || undefined;
  const rows = await Message.listLast(user.id, { take: PAGE, since: before ? undefined : user.chatFrom, before, photo: true });
  res.json({ messages: rows.map(shape), older: await Message.previous(user.id, rows[0]?.id ?? before) });
}

// Записанный голос — в слова: их видно сразу, ещё до ответа
async function hearWords({ user, body }, res) {
  if (!body?.length) throw new InputError('notHeard');
  const text = await hear(user, body, { name: 'voice.wav' });
  res.json({ text });
}

// photo — снимок целиком, его увидит ИИ. preview — уменьшенный, он останется в ленте
async function send(req) {
  const { user, body } = req;
  const text = String(body.text || '').trim().slice(0, MAX_TEXT);
  const photo = body.photo ? { full: dataUrl(readPicture(body.photo)), small: readPicture(body.preview) } : undefined;
  if (!text && !photo) throw new InputError('notHeard');
  const [spoken, aloud] = [Boolean(body.spoken), Boolean(body.aloud)];
  const turn = await inTurn(user, () => talk(user, { text, spoken, aloud, photo, source: spoken ? 'voice' : 'app' }));
  // словами можно поменять имя, язык и валюту: экран должен прийти уже с ними
  req.user = turn.user;
  return { messages: [turn.heard, turn.answer].map(shape) };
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

module.exports = { list, hearWords, send, startNew, undoMessage };
