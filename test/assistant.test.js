// Голосовые и разговор с ИИ. Вместо OpenAI отвечает сам тест: что расслышано (heard) и что из этого понято (brain)
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

if (!process.env.TEST_DATABASE_URL) {
  test('Голосовые и ИИ', { skip: 'не указан TEST_DATABASE_URL' }, () => {});
  return;
}

const { TZ, today, telegram, person, open, balances, deliver, say, press, buttons, button, edited, runAt } = require('./app');
const config = require('../src/config/default');
const { prisma } = require('../src/database/connection');
const { SCHEMA } = require('../src/core/assistant');
const { settled } = require('../src/controllers/assistantController');
const h = require('../src/core/helpers');

const KEY = `sk-${'k'.repeat(40)}`;
const realFetch = global.fetch;
let asked = [];
let heard = '';
let brain = () => ({});
let refusal = null;

// В ответе по схеме есть все поля, незаполненные — null
function act(type, fields) {
  const { required } = SCHEMA.properties.actions.items.anyOf.find(({ properties }) => properties.type.enum[0] === type);
  assert.deepEqual(Object.keys(fields).filter((key) => !required.includes(key)), [], type);
  return { ...Object.fromEntries(required.map((key) => [key, null])), ...fields, type };
}

const voice = (id, fields) => deliver(id, { voice: { file_id: 'f1', file_unique_id: 'f1', duration: 5, file_size: 1000, ...fields } });

async function owner(...accounts) {
  const me = person();
  return Object.assign(me, { ids: await open(me, ...accounts) });
}

test.before(() => {
  global.fetch = async (url, options) => {
    const address = String(url);
    if (address.startsWith('https://api.telegram.org/file/')) return new Response(address);
    if (!address.startsWith('https://api.openai.com/')) return realFetch(url, options);
    const request = { path: address.split('/v1')[1], key: options.headers.Authorization, body: options.body };
    asked.push(request);
    if (refusal) return Response.json({ error: { code: refusal.code, message: KEY } }, { status: refusal.status });
    if (request.path === '/audio/transcriptions') return Response.json({ text: heard });
    const { input } = JSON.parse(options.body);
    const [, data, text] = input[1].content.match(/^data:\n(.*)\n\nЧеловек говорит:\n([\s\S]*)$/) || [null, '{}'];
    const reply = { actions: [], answer: null, ...(await brain(JSON.parse(data), text)) };
    const say = (phase, content) => ({ type: 'message', phase, content: [{ type: 'output_text', text: content }] });
    return Response.json({ status: 'completed', output: [{ type: 'reasoning' }, say('commentary', 'думаю'), say('final_answer', JSON.stringify(reply))] });
  };
});
test.beforeEach(() => {
  config.openaiKey = KEY;
  asked = [];
  refusal = null;
});
test.after(() => {
  global.fetch = realFetch;
});

const idOf = (list, title) => list.find((item) => item.title === title).id;
const categoryOf = (data, kind, name) => Object.entries(data.categories[kind]).find(([, title]) => title.startsWith(name))[0];

test('голосовое: понять, записать, спросить о счёте, отменить', async () => {
  const me = await owner({ title: 'Uzcard', balance: 1000000 }, { title: 'Humo' });
  await me.post('/debts', { title: 'Акмаль', amount: 500, currency: 'USD' });
  heard = 'Бензин 150 тысяч <и> пришла зарплата, 3 миллиона';
  let seen;
  brain = (data, text) => {
    seen = { data, text };
    return {
      actions: [
        act('record', { kind: 'extra', target: categoryOf(data, 'vital', 'Бензин'), amount: 150000, currency: 'UZS', date: today }),
        act('record', { kind: 'income', target: categoryOf(data, 'income', 'Зарплата'), amount: 3000000, currency: 'UZS', date: today }),
      ],
    };
  };
  const [reply, ...rest] = await voice(me.id);
  assert.equal(rest.length, 0);

  // речь: звук из Telegram, имена человека в подсказке
  const [{ path: speech, key, body: form }, understanding] = asked;
  assert.deepEqual([speech, key, understanding.path], ['/audio/transcriptions', `Bearer ${KEY}`, '/responses']);
  assert.equal(form.get('file').name, 'f1.ogg');
  assert.equal(await form.get('file').text(), `https://api.telegram.org/file/bot${config.botToken}/voice/f1.oga`);
  assert.match(form.get('prompt'), /Uzcard, Humo, Акмаль/);
  // понимание: слова и всё, что нужно, чтобы понять
  assert.equal(seen.text, heard);
  assert.deepEqual(seen.data.accounts.map(({ title, balance }) => [title, balance]), [['Uzcard', 1000000], ['Humo', 0]]);
  assert.deepEqual([seen.data.debts[0].title, seen.data.debts[0].left], ['Акмаль', 500]);
  assert.equal(JSON.parse(understanding.body).store, false);

  // группу категория знает точнее, чем ИИ: бензин — это «Важное»
  assert.match(reply.text, /^<b>Записано<\/b>\nБензин: −150 000 сум\nЗарплата: \+3 000 000 сум\n\nUzcard: <b>850 000 сум<\/b>\n\n<b>Зарплата\. Куда пришли деньги\?<\/b>/);
  assert.match(reply.text, /<blockquote expandable>Бензин 150 тысяч &lt;и&gt; пришла/);
  assert.equal((await me.state()).month.sums.vital, 150000);
  assert.equal(await prisma.transaction.count({ where: { source: 'voice', user: { telegramId: BigInt(me.id) } } }), 2);

  // после ответа на вопрос слова из голосового остаются под сообщением
  const under = { text: `Записано…\n\n${heard}`, entities: [{ type: 'bold', offset: 0, length: 8 }, { type: 'expandable_blockquote', offset: 11, length: heard.length }] };
  const done = edited(await press(me.id, button(reply, 'Uzcard'), under));
  assert.match(done.text, /Uzcard: <b>3 850 000 сум<\/b>\n\n<blockquote expandable>Бензин 150 тысяч &lt;и&gt; пришла зарплата, 3 миллиона<\/blockquote>$/);

  const cancelled = (await press(me.id, button(done, 'Отменить'))).at(-1).payload.text;
  assert.match(cancelled, /Отменено.*\nБензин.*\nЗарплата/);
  assert.deepEqual(balances(await me.state()), { Uzcard: 1000000, Humo: 0 });
  await say(me.id, 'а теперь?');
  assert.deepEqual(seen.data.dialog.map(({ said, reply: answer }) => [said, answer.split('\n')[0]]), [[heard, 'Записано'], [undefined, 'Отменено']]);
});

test('завести всё сразу, на другом языке, и отменить одной кнопкой', async () => {
  const me = await owner({ title: 'Uzcard', balance: 5000000 });
  brain = (data) => ({
    actions: [
      act('report', { from: h.monthStart(today), to: today }),
      act('record', { kind: 'income', title: 'Клиент', amount: 300, currency: 'USD', account: 'new1', date: today }),
      act('transfer', { from: idOf(data.accounts, 'Uzcard'), to: 'new1', sent: 1230385, date: today }),
      // взятое сейчас записано дважды: новым долгом и ещё приходом
      act('record', { kind: 'loan', target: 'new4', amount: 100, currency: 'USD', account: 'new1', date: today }),
      act('new_debt', { ref: 'new4', title: 'Саид', lent: false, amount: 100, currency: 'USD', moved: false, due: h.addDays(today, 30), date: today }),
      act('new_goal', { ref: 'new3', title: 'Отпуск', amount: 2000, currency: 'USD' }),
      act('new_payment', { ref: 'new2', title: 'Интернет', amount: 150000, currency: 'UZS', account: 'new1', period: 'month', next_due: h.addDays(today, 3), auto: false }),
      act('record', { kind: 'fixed', target: 'new2', date: today, currency: 'UZS' }),
      act('new_account', { ref: 'new1', title: 'Naqd dollar', kind: 'cash', currency: 'USD', balance: 700, main: false }),
      act('settings', { language: 'uz', reminder_time: '21:30' }),
    ],
    answer: 'Yana <nima>?',
  });
  const [saved, notes] = await say(me.id, 'много всего');
  assert.match(saved.text, /^<b>Yozildi<\/b>\n«Naqd dollar» hisobi\n«Интернет» to‘lovi: har oy 150 000 so‘m, muddati /);
  assert.match(saved.text, /«Отпуск» maqsadi: 2 000 \$\nQarz \(Саид\): <b>100 \$<\/b>, qaytarish: /);
  assert.match(saved.text, /Клиент: \+300 \$/);
  assert.match(saved.text, /Uzcard → Naqd dollar: 1 230 385 so‘m → 100 \$/);
  // остаток назвали на сейчас: всё, что пришло в этом же сообщении, в нём уже есть
  assert.match(saved.text, /Uzcard: <b>3 619 615 so‘m<\/b>\nNaqd dollar: <b>700 \$<\/b>/);
  assert.match(notes.text, /endi o‘zbekcha gaplashamiz\.\n\nHar kuni soat 21:30 da/);
  assert.match(notes.text, /Daromad: <b>3 691 155 so‘m<\/b>\nXarajat: <b>150 000 so‘m<\/b>\n\nИнтернет: 150 000 so‘m\n\nYana &lt;nima&gt;\?$/);

  const state = await me.state();
  assert.deepEqual([state.settings.language, state.settings.reminderTime], ['uz', '21:30']);
  assert.deepEqual(state.debts.map(({ title, amount, before, items }) => [title, amount, before, items.length]), [['Саид', 100, 0, 1]]);
  assert.equal(state.month.sums.loan, 1230385);
  // платёж в сумах, а счёт в долларах: счёт у платежа не запоминаем, ближайший срок уже закрыт
  assert.deepEqual(state.payments.map(({ accountId, nextDue }) => [accountId, nextDue > h.addDays(today, 20)]), [[null, true]]);

  await press(me.id, button(saved, 'Bekor qilish'));
  const empty = await me.state();
  assert.deepEqual([empty.accounts.length, empty.payments, empty.goals, empty.debts, empty.month.items], [1, [], [], [], []]);
  assert.equal(empty.balance, 5000000);
});

test('исправить, доплатить и удалить то, что уже записано', async () => {
  const me = await owner({ title: 'Uzcard', balance: 9000000 }, { title: 'Наличные', kind: 'cash', currency: 'USD', balance: 1000 });
  const { ids } = me;
  await me.post('/payments', { title: 'Школа', amount: 1800000, period: 'month', nextDue: today });
  await me.post('/payments', { title: 'Аренда', amount: 600, currency: 'USD', accountId: ids['Наличные'], period: 'month', nextDue: h.addDays(today, 5) });
  await me.post('/goals', { title: 'iPhone', amount: 900, currency: 'USD' });
  await me.post('/debts', { title: 'Акмаль', amount: 300, currency: 'USD' });
  await me.post('/debts', { title: 'Банк', amount: 1000, currency: 'USD' });
  await me.post('/records', { kind: 'extra', title: 'Кофе', amount: 20000, note: 'с Олей' });
  await me.post('/records', { kind: 'extra', title: 'Ужин', amount: 10, currency: 'USD', accountId: ids.Uzcard, note: 'с Олей' });
  await me.post('/records', { kind: 'vital', title: 'Такси', amount: 40000 });
  await me.post('/records', { kind: 'income', title: 'Зарплата', amount: 5000000, currency: 'UAH' });
  await me.post('/transfers', { fromId: ids.Uzcard, toId: ids['Наличные'], received: 100 });

  brain = ({ records, payments, goals, debts, accounts, transfers }) => ({
    actions: [
      act('change_record', { id: idOf(records, 'Кофе'), amount: 25000 }),
      act('change_record', { id: idOf(records, 'Ужин'), amount: 20, currency: 'USD' }),
      act('change_record', { id: idOf(records, 'Зарплата'), account: idOf(accounts, 'Наличные'), amount: 200, currency: 'USD' }),
      act('remove', { id: idOf(records, 'Такси') }),
      act('remove', { id: transfers[0].id }),
      act('record', { kind: 'fixed', target: idOf(payments, 'Школа'), currency: 'UZS', date: today }),
      act('record', { kind: 'debt', target: idOf(debts, 'Акмаль'), currency: 'USD', date: today }),
      act('change_payment', { id: idOf(payments, 'Аренда'), amount: 650, period: 'quarter' }),
      act('change_goal', { id: idOf(goals, 'iPhone'), amount: 800, done: true }),
      act('change_debt', { id: idOf(debts, 'Банк'), title: 'Kapitalbank', done: true }),
      act('change_account', { id: idOf(accounts, 'Uzcard'), title: 'Humo', digits: '8600 0000 0000 1234', balance: 7000000 }),
    ],
  });
  const [reply] = await say(me.id, 'исправь');
  assert.match(reply.text, /<b>Записано<\/b>\nШкола: −1 800 000 сум\nДолг \(Акмаль\): −300 \$/);
  assert.match(reply.text, /<b>Исправлено<\/b>\nКофе, с Олей: −25 000 сум\nУжин, с Олей, 20 \$: −246 077 сум\nЗарплата: \+200 \$\nПлатёж «Аренда»: 650 \$ каждый квартал, срок .*\nКуплено: iPhone\nKapitalbank: долг отдан\nСчёт «Humo •• 1234»/);
  assert.match(reply.text, /<b>Удалено<\/b>\nТакси: −40 000 сум\nUzcard → Наличные: 1 230 385 сум → 100 \$/);
  assert.match(reply.text, /Школа, следующий платёж: .*\nАкмаль: долг отдан/);

  const state = await me.state();
  // «Humo» — столько, сколько назвали; с наличных ушли долг и цель, пришла зарплата
  assert.deepEqual(balances(state), { Humo: 7000000, 'Наличные': 1000 + 200 - 300 - 800 });
  assert.deepEqual(state.debts.map(({ title, done }) => [title, done]), [['Акмаль', true], ['Kapitalbank', true]]);
  const rent = state.payments.find(({ title }) => title === 'Аренда');
  assert.deepEqual([rent.amount, rent.period, rent.accountId], [650, 'quarter', null]);
  assert.equal(state.month.transfers.length, 0);
});

test('дано в долг: деньги ушли, но не потрачены, а возврат не доход', async () => {
  const me = await owner({ title: 'Uzcard', balance: 5000000 });
  await me.post('/debts', { title: 'Акмаль', amount: 300, currency: 'USD' });
  // модель записала выдачу дважды, а возврат от того, кто должен, назвала доходом по долгу
  brain = () => ({
    actions: [
      act('new_debt', { ref: 'new1', title: 'Жасур', lent: true, amount: 1000000, currency: 'UZS', moved: true, due: h.addDays(today, 10), date: today }),
      act('record', { kind: 'lent', target: 'new1', amount: 1000000, currency: 'UZS', date: today }),
    ],
  });
  const [given] = await say(me.id, 'дал Жасуру миллион в долг до десятого');
  assert.match(given.text, /^<b>Записано<\/b>\nТебе должны \(Жасур\): <b>1 000 000 сум<\/b>, вернут .*\nДано в долг \(Жасур\): −1 000 000 сум\n\nОсталось: <b>4 000 000 сум<\/b>/);
  let state = await me.state();
  assert.deepEqual(state.debts.map(({ title, lent, left, items }) => [title, lent, left, items.length]).sort(), [['Акмаль', false, 300, 0], ['Жасур', true, 1000000, 1]]);

  let known;
  brain = (data) => {
    known = data;
    return {
      actions: [
        act('record', { kind: 'debt', target: idOf(data.lent, 'Жасур'), amount: 400000, currency: 'UZS', date: today }),
        act('change_debt', { id: idOf(data.lent, 'Жасур'), due: h.addDays(today, 40) }),
      ],
    };
  };
  const [back] = await say(me.id, 'Жасур вернул 400, остальное через месяц');
  assert.deepEqual([known.debts, known.lent].map((list) => list.map(({ title }) => title)), [['Акмаль'], ['Жасур']]);
  assert.match(back.text, /Вернули долг \(Жасур\): \+400 000 сум/);
  assert.match(back.text, /<b>Исправлено<\/b>\nТебе должны \(Жасур\): <b>600 000 сум<\/b> \(всего было 1 000 000 сум\), вернут .*\n\nЖасур: осталось получить 600 000 сум/);
  state = await me.state();
  assert.deepEqual([state.debts.find(({ lent }) => lent).due, state.month.sums.income, state.month.sums.returned, balances(state).Uzcard], [h.addDays(today, 40), 0, 400000, 4400000]);
});

test('валюта: общие суммы и отчёт в той, о которой просят', async () => {
  const me = await owner({ title: 'Uzcard', balance: 12303850 }, { title: 'Ziraat', currency: 'TRY', balance: 0 });
  await me.post('/records', { kind: 'extra', title: 'Кофе', amount: 123038.5 });
  let known;
  brain = (data) => {
    known = data;
    return { actions: [act('settings', { currency: 'USD' }), act('report', { from: today, to: today }), act('report', { from: today, to: today, currency: 'TRY' })] };
  };
  const [reply] = await say(me.id, 'показывай всё в долларах. сколько ушло сегодня и сколько это в лирах?');
  assert.deepEqual([known.shown_in, known.all_money.UZS, known.all_money.USD], ['UZS', 12180811, 990]);
  assert.match(reply.text, /^Готово, общие суммы теперь показываю в долларах\.\n\n<b>.*<\/b>\n\nДоход: <b>0 \$<\/b>\nРасходы: <b>10 \$<\/b>\n\nКофе: 10 \$/);
  assert.match(reply.text, /Расходы: <b>517,04 ₺<\/b>/);
  assert.equal((await me.state()).settings.currency, 'USD');
});

test('одно не получилось — остальное записано', async () => {
  const me = await owner({ title: 'Uzcard' });
  brain = (data) => ({
    actions: [
      act('record', { kind: 'extra', title: 'Кофе', amount: 25000, currency: 'UZS', account: 'a1', date: today }),
      act('record', { kind: 'extra', title: 'Кофе', amount: 25000, currency: 'UZS', account: categoryOf(data, 'extra', 'Кафе'), date: today }),
      act('record', { kind: 'extra', title: 'Обед', amount: 45000, currency: 'UZS', date: h.addDays(today, 1) }),
      act('new_debt', { ref: 'new1', title: '', lent: false, amount: 5, currency: 'USD', moved: false, date: today }),
      act('record', { kind: 'extra', title: 'Чай', amount: 5000, currency: 'UZS', date: h.addDays(today, -1) }),
    ],
  });
  const [saved, notes] = await say(me.id, 'кофе и чай');
  assert.match(saved.text, new RegExp(`Чай, ${require('../src/i18n').textsFor('ru').day(h.addDays(today, -1))}: −5 000 сум`));
  assert.match(notes.text, /^Не получилось: Напиши имя или название\. Счёт не найден\. Счёт не найден\. Эта дата ещё не наступила\.$/);
});

test('вопрос, непонятное и сбой', async () => {
  const me = await owner();
  brain = () => ({ answer: 'На ФОП 5 $' });
  assert.deepEqual((await say(me.id, 'сколько на фопе?')).map(({ text }) => text), ['На ФОП 5 $']);
  // суммы нет, и ИИ спрашивает о ней сам: второй раз о том же не говорим
  brain = () => ({ actions: [act('record', { kind: 'extra', title: 'Цветы', currency: 'UZS', date: today })], answer: 'Сколько стоили цветы?' });
  assert.deepEqual((await say(me.id, 'цветы')).map(({ text }) => text), ['Сколько стоили цветы?']);
  brain = () => ({});
  assert.match((await voice(me.id))[0].text, /Здесь нечего записать.*\n<code>бензин 120к/);
  heard = '';
  assert.match((await voice(me.id))[0].text, /Слов не слышно/);
  heard = 'что-то';
  brain = () => ({ actions: [{ type: 'unknown' }] });
  assert.match((await voice(me.id))[0].text, /Что-то пошло не так/);
});

test('ИИ не отвечает: текст понимаем по словам, голосовое просим повторить', async () => {
  const me = await owner();
  refusal = { status: 500 };
  const [why, saved] = await say(me.id, 'бензин 120к');
  assert.match(why.text, /^OpenAI сейчас не отвечает\. Записываю по простым правилам/);
  assert.match(saved.text, /Бензин: −120 000 сум/);
  assert.equal(asked.length, 2);
  assert.match((await voice(me.id))[0].text, /^OpenAI сейчас не отвечает\. Ничего не записано/);

  refusal = { status: 429, code: 'insufficient_quota' };
  asked = [];
  const [broke] = await voice(me.id);
  assert.match(broke.text, /нет денег/);
  assert.match(buttons(broke)[0].url, /^https:\/\/platform\.openai\.com\/settings\/organization\/billing/);
  assert.equal(asked.length, 1);

  refusal = { status: 400, code: 'unsupported_value' };
  assert.match((await voice(me.id))[0].text, /^ИИ не смог это разобрать\. Ничего не записано/);
  refusal = { status: 401, code: 'invalid_api_key' };
  const [locked] = await voice(me.id);
  assert.match(locked.text, /не принимает ключ/);
  assert.equal(buttons(locked)[0].web_app.url, 'https://app.example/?page=voice');
  assert.equal((await me.state()).month.items.length, 1);
});

test('голосовые только с ключом', async () => {
  const me = await owner();
  assert.match((await voice(me.id, { duration: 601 }))[0].text, /до 10 минут/);
  config.openaiKey = '';
  const [reply] = await voice(me.id);
  assert.match(reply.text, /нужен ИИ/);
  assert.equal(buttons(reply)[0].web_app.url, 'https://app.example/?page=voice');
  assert.match((await say(me.id, 'бензин 120к'))[0].text, /Бензин: −120 000 сум/);
  assert.equal(asked.length, 0);
});

test('сообщения разбираем по очереди: поправка видит то, что поправляет', async () => {
  const me = await owner();
  let begin;
  const begun = new Promise((resolve) => { begin = resolve; });
  brain = async ({ records, dialog }, text) => {
    if (text === 'кофе 50') {
      begin();
      // пока ИИ думает, приходит поправка
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { actions: [act('record', { kind: 'extra', title: 'Кофе', amount: 50000, currency: 'UZS', date: today })] };
    }
    assert.equal(dialog.length, 1);
    return { actions: [act('change_record', { id: idOf(records, 'Кофе'), amount: 60000 })] };
  };
  const first = say(me.id, 'кофе 50');
  await begun;
  const second = say(me.id, 'нет, 60');
  // перед остановкой сервер дожидается того, что уже начал разбирать
  await settled();
  assert.equal((await me.state()).month.items.length, 1);
  await Promise.all([first, second]);
  assert.equal((await me.state()).month.sums.extra, 60000);
  assert.ok(telegram.sent.some(({ method }) => method === 'sendChatAction'));
});

test('вечерний вопрос с ИИ: один, отвечают голосом или кнопкой', async () => {
  const me = await owner();
  const now = { lastWeeklyReport: today, lastMonthlyReport: today, reminderTime: h.nowHM(TZ) };
  const [question] = await runAt(now, me.id);
  assert.match(question.text, /Сколько сегодня заработано и потрачено\?<\/b>\nРасскажи голосом/);
  assert.deepEqual(buttons(question).map(({ text }) => text), ['Записать', 'Ничего']);
  let dialog;
  brain = (data) => {
    dialog = data.dialog;
    return {};
  };
  await say(me.id, 'ничего');
  assert.equal(dialog[0].reply, 'Сколько сегодня заработано и потрачено?');

  // /checkin и кнопка из старого вопроса спрашивают то же самое
  assert.match((await say(me.id, '/checkin'))[0].text, /Расскажи голосом/);
  assert.match((await press(me.id, `ci:income:${today}`)).at(-1).payload.text, /Расскажи голосом/);
  assert.match((await press(me.id, button(question, 'Ничего'))).at(-1).payload.text, /день записан.*\n\nНичего не записано/s);
  assert.deepEqual((await me.row()).checkins, [today]);

  const [changed] = (await press(me.id, 'lang:uz')).filter(({ method }) => method === 'sendMessage');
  assert.match(changed.payload.text, /ovozli xabarda ayting yoki yozing/);
});

test('после полуночи: записано новым днём, остаток меняется', async () => {
  const me = await owner();
  // пояс, где сейчас второй час ночи
  const ahead = (25 - new Date().getUTCHours()) % 24;
  const timezone = ahead > 12 ? `Etc/GMT+${24 - ahead}` : `Etc/GMT-${ahead}`;
  await prisma.user.update({ where: { telegramId: BigInt(me.id) }, data: { timezone } });
  brain = () => ({ actions: [act('new_account', { ref: 'new1', title: 'Ziraat', kind: 'card', currency: 'TRY', balance: 10000 })] });
  await say(me.id, 'на карте Ziraat десять тысяч лир');

  let known;
  brain = (data) => {
    known = data;
    return { actions: [act('record', { kind: 'extra', title: 'Кофе', amount: 500, currency: 'TRY' })] };
  };
  await say(me.id, 'кофе 500 лир');
  const tonight = h.todayStr(timezone);
  assert.deepEqual([known.now, known.days[0]].map((day) => day.slice(0, 10)), [tonight, tonight]);
  const { transactions } = await prisma.user.findUnique({ where: { telegramId: BigInt(me.id) }, select: { transactions: { select: { date: true } } } });
  assert.deepEqual(transactions, [{ date: tonight }]);
  assert.deepEqual(balances(await me.state()), { Ziraat: 9500 });
});

test('ключ OpenAI: подключить и отключить в приложении', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'soqqa-key-'));
  const usual = config.openaiKeyFile;
  config.openaiKeyFile = path.join(folder, 'openai-key');
  config.openaiKey = '';
  try {
    const stranger = person({ stranger: true });
    assert.equal((await stranger.post('/voice', { key: KEY })).status, 403);
    assert.equal((await stranger.del('/voice')).status, 403);

    const me = await owner();
    assert.deepEqual((await me.state()).voice, { on: false, fixed: false });
    const wrong = await me.post('/voice', { key: '123456:telegram' });
    assert.deepEqual([wrong.status, asked.length], [400, 0]);
    refusal = { status: 401, code: 'invalid_api_key' };
    const refused = await me.post('/voice', { key: KEY });
    assert.deepEqual([refused.status, refused.body], [502, { error: 'OpenAI не принимает ключ: скопируй его целиком или создай новый' }]);
    refusal = { status: 404, code: 'model_not_found' };
    assert.equal((await me.post('/voice', { key: KEY })).body.error, 'На счёте OpenAI нет денег');
    assert.ok(!fs.existsSync(config.openaiKeyFile));

    refusal = null;
    asked = [];
    const connected = await me.post('/voice', { key: ` ${KEY}\n` });
    assert.deepEqual(connected.body.voice, { on: true, fixed: false });
    assert.ok(!JSON.stringify(connected.body).includes(KEY));
    assert.deepEqual(asked.map(({ path: where, key }) => [where, key]).sort(), [['/audio/transcriptions', `Bearer ${KEY}`], ['/responses', `Bearer ${KEY}`]]);
    assert.equal(fs.readFileSync(config.openaiKeyFile, 'utf8'), KEY);
    assert.equal(fs.statSync(config.openaiKeyFile).mode & 0o777, 0o600);

    assert.deepEqual((await me.del('/voice')).body.voice, { on: false, fixed: false });
    assert.ok(!fs.existsSync(config.openaiKeyFile));
  } finally {
    config.openaiKeyFile = usual;
    fs.rmSync(folder, { recursive: true });
  }
});
