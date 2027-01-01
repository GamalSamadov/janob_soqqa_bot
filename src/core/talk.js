// Разговор с помощником: одна реплика от начала до конца. Отсюда говорят и бот, и чат в приложении, и живой разговор,
// поэтому помнит он всё одинаково, где бы его ни спросили
const { SCHOOL } = require('../models/Account');
const Message = require('../models/Message');
const User = require('../models/User');
const { textsFor } = require('../i18n');
const { perform } = require('./actions');
const assistant = require('./assistant');
const { listBatch, removeBatch } = require('./batch');
const { BASE } = require('./currency');
const { contextOf, receiptOf, reportData, reportOf } = require('./messages');
const { AiError } = require('./openai');
const school = require('./school');
const { lookedSteps, stepsOf } = require('./steps');

// Столько снимков разбираем за один раз
const MOST_PHOTOS = 30;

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
// Счета, на которых от этих слов стало меньше нуля. Не бывает такого: значит, неверен остаток, и о нём надо спросить, но только один раз
const totalOf = ({ balance, frozen = 0 }) => balance + frozen;
function shortOf(before, now) {
  return now.filter((account) => account.kind !== SCHOOL && totalOf(account) < 0 && before.some((known) => known.id === `${assistant.LETTERS.account}${account.id}` && totalOf(known) >= 0));
}

// То, что знает только программа, а сказать об этом нужно: посчитанное, замороженное и то, чего не вышло
function resultOf({ reports, converted, frozen, problems, short }, t) {
  return {
    ...(reports.length && { reports: reports.map(reportData) }),
    ...(converted.length && { converted }),
    ...(frozen && { frozen_now: `${frozen.value} ${frozen.currency || BASE}, ${frozen.goal.title}` }),
    ...(problems.length && { problems: problems.map((key) => t.errors[key]) }),
    ...(short.length && { below_zero: short.map((account) => `${account.title}: ${totalOf(account)} ${account.currency}`) }),
  };
}

// text — что сказал или написал человек. topic — о чём он рассказывает, см. TOPICS в assistant.js. also — как ту же фразу расслышала живая линия. spoken — сказал голосом. aloud — ответ прозвучит вслух, live — прямо в живом разговоре.
// hello — с чего помощник сам начал разговор, если это первый ответ ему. photos — [{ full, small }]: снимки для ИИ и уменьшенные для разговора. links — ссылки, спрятанные под словами. batch — номер сообщения в боте, без него он берётся из разговора.
// tell(steps) — показать, что он уже сделал, пока ответа ещё нет: каждый раз все шаги с начала, см. steps.js
// Возвращает ответ (say) и всё, что по этим словам записано. matters — ответ стоит сказать, даже если голос уже откликнулся сам.
// unfinished — в живом разговоре человек ещё не договорил: вслух отвечать рано, а если и записывать нечего, ответа (answer) нет вовсе.
// warned — помощник сказал и о счёте OpenAI: low — денег там мало, unknown — спросил, сколько их
async function talk({ id }, { text, also, topic, hello, spoken = false, aloud = spoken, live = false, photos = [], links, batch, source = 'app', tell = () => {} }) {
  // пока ждали очереди, прошлые слова могли поменять и имя, и язык
  const [user] = await Promise.all([User.findById(id), school.refresh()]);
  const opening = hello && await Message.create({ userId: id, role: 'assistant', text: hello, spoken: true });
  const heard = await Message.create({ userId: id, role: 'user', text, spoken, photos: photos.map(({ small }) => small) });
  // номера сообщений бота положительные: эти с ними не совпадут
  const number = batch ?? -heard.id;
  const how = (live && 'live') || (aloud ? 'voice' : 'text');
  let data;
  const onRead = (read) => {
    data = read;
    tell(lookedSteps(user, data, textsFor(user.language), photos.length));
  };
  const { actions, say, seen, pages = [], matters, unfinished, warned, next } = await assistant.understand(user, text, { how, also, topic, links, photos: photos.map(({ full }) => full), before: heard.id, onRead }).catch(async (error) => {
    // ответа не будет: эти слова ещё повторят
    await Message.remove(heard.id);
    if (opening) await Message.remove(opening.id);
    throw error;
  });
  // снимков и страниц потом не будет: в разговоре остаётся то, что на них было
  const shown = [seen, ...pages.map(({ link, opened, title, about }) => `${link}: ${opened ? [title, about].join('. ') : 'не открылась'}`)].filter(Boolean);
  if (shown.length) await Message.update(heard.id, { seen: shown.join('\n\n') });
  const done = await perform(user, actions, { source, batch: number });
  // язык могли поменять этими же словами
  const t = textsFor(done.user.language);
  const reports = await Promise.all(done.reports.map((report) => reportOf(done.user, report, t)));
  // человек ещё говорит или помощник уже о чём-то спросил — второй вопрос ни к чему
  const isAsked = unfinished || say.includes('?');
  const problems = done.failed.filter((key) => key !== 'amount' || !isAsked);
  const context = await contextOf({ user: done.user, t });
  const made = await listBatch(done.user, number);
  const receipt = receiptOf(context, made, done);
  // просто поговорили — показывать нечего
  const did = stepsOf(done, reports, context);
  const steps = did.length || pages.length ? [...lookedSteps(done.user, data, t, photos.length), ...did] : undefined;
  if (steps) tell(steps);

  const short = isAsked ? [] : shortOf(data.accounts, context.fresh.account);
  const result = resultOf({ ...done, reports, problems, short }, t);
  const words = (Object.keys(result).length ? await next(result).catch((error) => {
    // записано всё равно: пусть скажет хотя бы то, что собирался
    if (!(error instanceof AiError)) throw error;
    return [say, ...(result.problems || [])].join(' ');
  }) : say).replace(/([?!…])\./g, '$1').trim() || t.ai.okay;

  const isMade = Object.values(made).some((rows) => rows.length);
  const answer = unfinished && !actions.length ? null : await Message.create({
    userId: id, role: 'assistant', text: words, spoken: aloud, receipt: receipt.length ? receipt : undefined, steps, batch: isMade ? number : null,
  });
  const isTouched = receipt.length > 0;
  return { ...done, opening, heard, answer, say: words, unfinished, warned, made, reports, t, isTouched, matters: Boolean(matters || topic || warned) || pages.length > 0 || isTouched || Object.keys(result).length > 0 };
}

// Под ответом нажали кнопку, и записанное изменилось: в разговоре оно тоже должно быть новым
async function refresh({ user, t }, batch, made) {
  await Message.updateBatch(user.id, batch, { receipt: receiptOf(await contextOf({ user, t }), made) });
}

// Отменить всё, что записано по одним и тем же словам
async function undo(user, batch) {
  const removed = await removeBatch(user, batch);
  await Message.updateBatch(user.id, batch, { undone: true });
  return removed;
}

module.exports = { MOST_PHOTOS, inTurn, settled, talk, refresh, undo };
