// Разговор с помощником в боте: на голосовое он отвечает голосовым, на слова — словами. Понимает и записывает talk.js
const path = require('path');
const { InputFile } = require('grammy');
const config = require('../config/default');
const { textsFor } = require('../i18n');
const bot = require('../core/bot');
const { hear } = require('../core/assistant');
const { callEvening, callIdea, callWeek } = require('../core/calls');
const { creditOf } = require('../core/credit');
const { InputError } = require('../core/input');
const { linksIn } = require('../core/links');
const { HTML, appButton, e, keyboard, plain, reportText, savedMessage } = require('../core/messages');
const { AiError, BILLING, speak } = require('../core/openai');
const { MANNER, emptyVoice, voiceOf } = require('../core/persona');
const { MOST_PHOTOS, inTurn, talk } = require('../core/talk');

// Telegram отдаёт боту файлы до 20 МБ
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SECONDS = 10 * 60;
// Столько знаков помещается под голосовым
const MAX_CAPTION = 1024;
const TYPING_MS = 4500;
// Снимок для чата в приложении: с такой стороной он и виден, и почти ничего не весит
const PREVIEW = 320;
// Альбом приходит по одному снимку: столько ждём следующий. А если их ровно десять, больше в альбом не помещается, и за ним может идти ещё один
const ALBUM = 10;
const MORE_MS = 1500;
const NEXT_MS = 4000;
// Столько снимков скачиваем одновременно
const AT_ONCE = 5;

const canTalk = () => Boolean(config.openaiKey);

// ── Сказать ────────────────────────────────────────────────────
// Не получилось голосовым — напишем: запись уже сделана, и молчать нельзя
async function sayAloud(chat, user, say, options) {
  try {
    const audio = await speak(say, { voice: voiceOf(user), manner: MANNER });
    await bot.api.sendVoice(chat, new InputFile(audio, 'voice.ogg'), options);
    return true;
  } catch (error) {
    console.error('⚠️  Голосовое не отправлено:', error.message);
    return false;
  }
}

// say — слова помощника, rest — что показать под ними: записанное или цифры отчёта, extra — кнопки
async function tell(user, say, { rest = '', extra = {}, aloud = true } = {}) {
  const chat = Number(user.telegramId);
  const text = [e(say), rest].filter(Boolean).join('\n\n');
  const fits = plain(text).length <= MAX_CAPTION;
  if (aloud && (await sayAloud(chat, user, say, fits ? { caption: text, ...HTML, ...extra } : {})) && fits) return;
  await bot.api.sendMessage(chat, text, { ...HTML, ...extra });
}

const topUpRow = (t) => [{ text: t.buttons.topUp, url: BILLING }];
// Ещё ряд кнопок к тем, что уже под сообщением
const withRow = (extra = {}, row) => ({ ...extra, ...keyboard(...(extra.reply_markup?.inline_keyboard || []), row) });

// ── Ответить ───────────────────────────────────────────────────
// ИИ бывает думает дольше, чем Telegram ждёт ответа, и ошибку отсюда уже никто не поймает: сообщаем о ней сами
function answer(ctx, action, work) {
  return inTurn(ctx.user, () => whileBusy(ctx, action, work)).catch(async (error) => {
    const expected = error instanceof InputError;
    if (!expected) console.error('❌ Ошибка в разговоре с ИИ:', error.message);
    await ctx.reply(expected ? ctx.t.errors[error.message] : ctx.t.crashed).catch(() => {});
  });
}

// Пока он думает, видно, что он печатает или записывает голосовое
async function whileBusy(ctx, action, work) {
  const show = () => ctx.replyWithChatAction(action).catch(() => {});
  show();
  const timer = setInterval(show, TYPING_MS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

async function converse(ctx, { text, spoken = false, photos, links }) {
  const { user, t, say, made, changed, removed, reports, isTouched, warned } = await talk(ctx.user, { text, spoken, photos, links, batch: ctx.batch, source: spoken ? 'voice' : 'bot' });
  const [saved, extra] = isTouched ? await savedMessage({ user, t }, made, { changed, removed, told: true }) : [];
  const rest = [...reports.map((report) => reportText(report, user, t)), saved].filter(Boolean).join('\n\n');
  await tell(user, say, { rest, extra: warned === 'low' ? withRow(extra, topUpRow(t)) : extra, aloud: spoken });
}

// Что случилось с ИИ и что теперь делать. Денег нет — на голосовое он всё равно ответит голосом, записанным заранее
async function explain(ctx, error, advice, { aloud = false } = {}) {
  if (!(error instanceof AiError)) throw error;
  const { t, user } = ctx;
  const buttons = { aiKey: appButton(t.buttons.voice, '/?page=voice'), aiMoney: topUpRow(t) };
  const text = `${t.errors[error.message]}. ${advice}`;
  const extra = keyboard(buttons[error.message]);
  if (error.message !== 'aiMoney' || !aloud) {
    await ctx.reply(text, extra);
    return;
  }
  await ctx.replyWithVoice(new InputFile(emptyVoice(user)), { caption: text, ...extra }).catch(() => ctx.reply(text, extra));
}

// Ссылки, спрятанные под словами: сами они в тексте не видны
const hiddenLinks = ({ entities, caption_entities: captioned }) => (entities || captioned || []).flatMap(({ url = '' }) => linksIn(url)).map(({ link }) => link);

// ИИ не ответил — понимаем сообщение по словам и суммам (byWords), как до него
function onText(ctx, text, byWords) {
  return answer(ctx, 'typing', async () => {
    try {
      await converse(ctx, { text, links: hiddenLinks(ctx.message) });
    } catch (error) {
      await explain(ctx, error, ctx.t.ai.simple);
      await byWords(ctx, text);
    }
  });
}

// ── Голосовые и снимки ─────────────────────────────────────────
// Имя файла нужно распознаванию: по нему видно, что это за формат. Голосовые в Telegram — это .oga, а OpenAI знает только .ogg
async function download(fileId) {
  const { file_path: file } = await bot.api.getFile(fileId);
  const response = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${file}`, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`файл не скачался: ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), name: path.basename(file).replace(/\.oga$/, '.ogg') };
}

const withoutKey = (ctx) => ctx.reply(ctx.t.ai.noKey, keyboard(appButton(ctx.t.buttons.voice, '/?page=voice')));

async function onVoice(ctx) {
  const { user, t, message } = ctx;
  if (!canTalk()) return withoutKey(ctx);
  const { duration, file_size: size, file_id: id } = message.voice || message.audio || message.video_note;
  if (duration > MAX_SECONDS || size > MAX_BYTES) return ctx.reply(t.ai.tooLong);
  return answer(ctx, 'record_voice', async () => {
    try {
      const { bytes, name } = await download(id);
      const text = await hear(user, bytes, { name });
      await (text ? converse(ctx, { text, spoken: true }) : ctx.reply(t.ai.notHeard));
    } catch (error) {
      await explain(ctx, error, t.ai.again, { aloud: true });
    }
  });
}

// Чек, экран банка, сайт. Telegram присылает один снимок в нескольких размерах, от маленького к большому
async function openPhoto({ photo: sizes }) {
  const preview = sizes.find(({ width, height }) => Math.max(width, height) >= PREVIEW) || sizes.at(-1);
  const [full, small] = await Promise.all([sizes.at(-1), preview].map(({ file_id: id }) => download(id)));
  return { full: `data:image/jpeg;base64,${full.bytes.toString('base64')}`, small: small.bytes };
}

async function openPhotos(messages) {
  const photos = [];
  for (let i = 0; i < messages.length; i += AT_ONCE) photos.push(...await Promise.all(messages.slice(i, i + AT_ONCE).map(openPhoto)));
  return photos;
}

async function lookAt(ctx, messages) {
  if (!canTalk()) {
    await withoutKey(ctx);
    return;
  }
  try {
    const text = messages.map(({ caption }) => caption).filter(Boolean).join('\n');
    await converse(ctx, { text, links: messages.flatMap(hiddenLinks), photos: await openPhotos(messages) });
  } catch (error) {
    await explain(ctx, error, ctx.t.ai.again);
  }
}

// Всё, что прислали сразу, разбираем вместе, одним ответом
const albums = new Map(); // user.id → альбом, который ещё собираем

function add(album, message) {
  album.messages.push(message);
  clearTimeout(album.timer);
  album.timer = setTimeout(album.finish, album.messages.length % ALBUM ? MORE_MS : NEXT_MS);
}

function onPhoto(ctx) {
  const { user, message } = ctx;
  const known = albums.get(user.id);
  if (known && known.messages.length < MOST_PHOTOS) return add(known, message);
  if (!message.media_group_id) return answer(ctx, 'typing', () => lookAt(ctx, [message]));

  const album = { messages: [] };
  const allCame = new Promise((resolve) => { album.finish = resolve; });
  albums.set(user.id, album);
  add(album, message);
  // ответа здесь не ждём: пока мы не отозвались на этот снимок, Telegram не отдаст следующий
  answer(ctx, 'typing', async () => {
    await allCame;
    if (albums.get(user.id) === album) albums.delete(user.id);
    await lookAt(ctx, album.messages);
  });
  return undefined;
}

// ── Заговорить самому ──────────────────────────────────────────
// Вернёт false, если ИИ не ответил: тогда бот пишет сам, простыми словами
async function open(user, call, options) {
  if (!canTalk()) return false;
  try {
    await tell(user, await call(), options);
    return true;
  } catch (error) {
    if (error instanceof AiError) return false;
    throw error;
  }
}

async function openEvening(user, extra) {
  const { warn } = await creditOf(user);
  return open(user, () => callEvening(user), { extra: warn === 'low' ? withRow(extra, topUpRow(textsFor(user.language))) : extra });
}
const openWeek = (user, from, to, rest) => open(user, () => callWeek(user, from, to), { rest });
const openIdea = (user) => open(user, () => callIdea(user));

module.exports = { topUpRow, canTalk, onText, onVoice, onPhoto, openEvening, openWeek, openIdea };
