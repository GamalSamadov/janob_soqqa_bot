// Разговор с помощником: одна реплика от начала до конца. Отсюда говорят и бот, и чат в приложении, и живой разговор,
// поэтому помнит он всё одинаково, где бы его ни спросили
const Message = require('../models/Message');
const User = require('../models/User');
const { textsFor } = require('../i18n');
const { perform } = require('./actions');
const assistant = require('./assistant');
const { listBatch, removeBatch } = require('./batch');
const { BASE } = require('./currency');
const { receiptOf, reportData, reportOf } = require('./messages');
const { AiError } = require('./openai');

// ── По очереди ─────────────────────────────────────────────────
// Сказали два раза подряд — разбираем по порядку: ответ на вопрос понятен, только когда уже разобрано то, что было до него
const queues = new Map();

function inTurn({ id }, work) {
  const turn = (queues.get(id) || Promise.resolve()).then(work);
  const done = turn.then(() => {}, () => {}).finally(() => { if (queues.get(id) === done) queues.delete(id); });
  queues.set(id, done);
  return turn;
}

// Дождаться того, что уже разбираем: перед остановкой сервера
const settled = () => Promise.all(queues.values());

// ── Реплика ────────────────────────────────────────────────────
// То, что знает только программа, а сказать об этом нужно: посчитанное, замороженное и то, чего не вышло
function resultOf({ reports, converted, frozen, problems }, t) {
  return {
    ...(reports.length && { reports: reports.map(reportData) }),
    ...(converted.length && { converted }),
    ...(frozen && { frozen_now: `${frozen.value} ${frozen.currency || BASE}, ${frozen.goal.title}` }),
    ...(problems.length && { problems: problems.map((key) => t.errors[key]) }),
  };
}

// text — что сказал или написал человек. topic — о чём он рассказывает, см. TOPICS в assistant.js. also — как ту же фразу расслышала живая линия. spoken — сказал голосом. aloud — ответ прозвучит вслух, live — прямо в живом разговоре.
// hello — с чего помощник сам начал разговор, если это первый ответ ему. photo — { full, small }: снимок для ИИ и уменьшенный для разговора. batch — номер сообщения в боте, без него он берётся из разговора.
// Возвращает ответ (say) и всё, что по этим словам записано. matters — ответ стоит сказать, даже если голос уже откликнулся сам
async function talk({ id }, { text, also, topic, hello, spoken = false, aloud = spoken, live = false, photo, batch, source = 'app' }) {
  // пока ждали очереди, прошлые слова могли поменять и имя, и язык
  const user = await User.findById(id);
  const opening = hello && await Message.create({ userId: id, role: 'assistant', text: hello, spoken: true });
  const heard = await Message.create({ userId: id, role: 'user', text, spoken, photo: photo?.small });
  // номера сообщений бота положительные: эти с ними не совпадут
  const number = batch ?? -heard.id;
  const how = (live && 'live') || (aloud ? 'voice' : 'text');
  const { actions, say, seen, matters, next } = await assistant.understand(user, text, { how, also, topic, photo: photo?.full, before: heard.id }).catch(async (error) => {
    // ответа не будет: эти слова ещё повторят
    await Message.remove(heard.id);
    if (opening) await Message.remove(opening.id);
    throw error;
  });
  if (seen) await Message.update(heard.id, { seen });
  const done = await perform(user, actions, { source, batch: number });
  // язык могли поменять этими же словами
  const t = textsFor(done.user.language);
  const made = await listBatch(done.user, number);
  const reports = await Promise.all(done.reports.map((report) => reportOf(done.user, report, t)));
  // сумму, которую не назвали, помощник уже спросил сам
  const problems = done.failed.filter((key) => key !== 'amount');

  const result = resultOf({ ...done, reports, problems }, t);
  const words = (Object.keys(result).length ? await next(result).catch((error) => {
    // записано всё равно: пусть скажет хотя бы то, что собирался
    if (!(error instanceof AiError)) throw error;
    return [say, ...(result.problems || [])].join(' ');
  }) : say).replace(/([?!…])\./g, '$1').trim() || t.ai.okay;

  const receipt = await receiptOf({ user: done.user, t }, made, done);
  const isMade = Object.values(made).some((rows) => rows.length);
  const answer = await Message.create({
    userId: id, role: 'assistant', text: words, spoken: aloud, receipt: receipt.length ? receipt : undefined, batch: isMade ? number : null,
  });
  const isTouched = receipt.length > 0;
  return { ...done, opening, heard, answer, say: words, made, reports, t, isTouched, matters: Boolean(matters || topic) || isTouched || Object.keys(result).length > 0 };
}

// Под ответом нажали кнопку, и записанное изменилось: в разговоре оно тоже должно быть новым
async function refresh({ user, t }, batch, made) {
  await Message.updateBatch(user.id, batch, { receipt: await receiptOf({ user, t }, made) });
}

// Отменить всё, что записано по одним и тем же словам
async function undo(user, batch) {
  const removed = await removeBatch(user, batch);
  await Message.updateBatch(user.id, batch, { undone: true });
  return removed;
}

module.exports = { inTurn, settled, talk, refresh, undo };
