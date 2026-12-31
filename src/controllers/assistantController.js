// Разговор с ИИ: голосовые и обычные сообщения владельца. ИИ понимает, actions.js записывает, бот отвечает
const path = require('path');
const config = require('../config/default');
const assistant = require('../core/assistant');
const { perform } = require('../core/actions');
const { listBatch } = require('../core/batch');
const { InputError } = require('../core/input');
const { HTML, appButton, e, examples, keyboard, quoted, reportText, savedMessage } = require('../core/messages');
const { AiError } = require('../core/openai');
const { textsFor } = require('../i18n');

// Telegram отдаёт боту файлы до 20 МБ
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SECONDS = 10 * 60;
const TYPING_MS = 4500;
const BILLING = 'https://platform.openai.com/settings/organization/billing/overview';

// ИИ платный, поэтому он только для владельца
const canTalk = (user) => user.isOwner && Boolean(config.openaiKey);

// ── По очереди ─────────────────────────────────────────────────
// «Нет, не 50, а 60» должно прийти после самих 50, поэтому сообщения одного человека разбираем по одному.
// ИИ бывает думает дольше, чем Telegram ждёт ответа, и ошибку отсюда уже никто не поймает: сообщаем о ней сами
const queues = new Map();

function inTurn(ctx, work) {
  const { id } = ctx.user;
  const turn = (queues.get(id) || Promise.resolve()).then(() => whileTyping(ctx, work)).catch(async (error) => {
    const expected = error instanceof InputError;
    if (!expected) console.error('❌ Ошибка в разговоре с ИИ:', error.message);
    await ctx.reply(expected ? ctx.t.errors[error.message] : ctx.t.crashed).catch(() => {});
  });
  queues.set(id, turn);
  return turn.finally(() => queues.get(id) === turn && queues.delete(id));
}

// Всё, что уже начали разбирать, готово
const settled = () => Promise.all(queues.values());

async function whileTyping(ctx, work) {
  const show = () => ctx.replyWithChatAction('typing').catch(() => {});
  show();
  const timer = setInterval(show, TYPING_MS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

// ── Понять, записать, ответить ─────────────────────────────────
function settingsNotes({ language, reminderTime, remindersOn }, user, t) {
  return [
    ...(language ? [t.languageSet] : []),
    ...(reminderTime || remindersOn ? [t.everyEvening(user.reminderTime)] : []),
    ...(remindersOn === false ? [t.eveningOff] : []),
  ];
}

// voice — слова из голосового, а не из сообщения: их показываем под ответом
async function converse(ctx, text, { voice = false } = {}) {
  const { actions, answer } = await assistant.understand(ctx.user, text);
  const { user, changed, removed, reports, settings, failed } = await perform(ctx.user, actions, { source: voice ? 'voice' : 'bot', batch: ctx.batch });
  // язык могли поменять этим же сообщением
  const t = textsFor(user.language);
  const made = await listBatch(user, ctx.batch);
  // о сумме, которую не назвали, ИИ уже спросил сам
  const problems = failed.filter((key) => !answer || key !== 'amount');
  const notes = [
    ...settingsNotes(settings, user, t),
    ...(await Promise.all(reports.map((report) => reportText(user, report, t)))),
    ...(problems.length ? [`${t.ai.notDone} ${problems.map((key) => t.errors[key]).join('. ')}.`] : []),
    ...(answer ? [e(answer)] : []),
  ];

  const replies = [];
  if ([changed, removed, ...Object.values(made)].some((rows) => rows.length)) replies.push(await savedMessage({ user, t }, made, { changed, removed }));
  if (notes.length) replies.push([notes.join('\n\n'), HTML]);
  if (!replies.length) replies.push([`${t.ai.nothing}\n${examples(t)}`, HTML]);
  assistant.remember(user, { said: text, reply: replies.map(([reply]) => reply).join('\n\n').replace(/<[^>]+>/g, '') });

  if (voice) replies[0][0] += `\n\n${quoted(text)}`;
  for (const reply of replies) await ctx.reply(...reply);
}

// Что случилось с ИИ и что теперь делать
async function explain(ctx, error, advice) {
  if (!(error instanceof AiError)) throw error;
  const { t } = ctx;
  const buttons = {
    aiKey: appButton(t.buttons.voice, '/?page=voice'),
    aiMoney: [{ text: t.buttons.topUp, url: BILLING }],
  };
  await ctx.reply(`${t.errors[error.message]}. ${advice}`, keyboard(buttons[error.message]));
}

// ИИ не ответил — понимаем сообщение по словам и суммам (byWords), как до него
function onText(ctx, text, byWords) {
  return inTurn(ctx, async () => {
    try {
      await converse(ctx, text);
    } catch (error) {
      await explain(ctx, error, ctx.t.ai.simple);
      await byWords(ctx, text);
    }
  });
}

// ── Голосовые ──────────────────────────────────────────────────
// Имя файла нужно распознаванию: по нему видно, что это за формат. Голосовые в Telegram — это .oga, а OpenAI знает только .ogg
async function download(ctx) {
  const { file_path: file } = await ctx.getFile();
  const response = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${file}`, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`голосовое не скачалось: ${response.status}`);
  return { audio: Buffer.from(await response.arrayBuffer()), name: path.basename(file).replace(/\.oga$/, '.ogg') };
}

async function onVoice(ctx) {
  const { user, t, message } = ctx;
  if (!user.isOwner) return ctx.reply(t.ai.ownerOnly);
  if (!config.openaiKey) return ctx.reply(t.ai.noKey, keyboard(appButton(t.buttons.voice, '/?page=voice')));
  const { duration, file_size: size } = message.voice || message.audio || message.video_note;
  if (duration > MAX_SECONDS || size > MAX_BYTES) return ctx.reply(t.ai.tooLong);
  return inTurn(ctx, async () => {
    try {
      const { audio, name } = await download(ctx);
      const text = await assistant.hear(user, audio, { name });
      await (text ? converse(ctx, text, { voice: true }) : ctx.reply(t.ai.notHeard));
    } catch (error) {
      await explain(ctx, error, t.ai.again);
    }
  });
}

module.exports = { canTalk, onText, onVoice, settled };
