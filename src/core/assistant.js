// Понимает, что человек сказал или написал, и превращает это в действия. Выполняет их actions.js.
// Модель видит только то, что нужно, чтобы понять рассказ: счета, категории, платежи, цели, долги и последние записи
const Transaction = require('../models/Transaction');
const Transfer = require('../models/Transfer');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const { LANGUAGES, textsFor } = require('../i18n');
const { accountsOf } = require('./accounts');
const { BASE, CURRENCIES, convert, roundTo } = require('./currency');
const { ratesOf } = require('./rates');
const { KINDS, kindOf, nameOf, titleOf } = require('./kinds');
const openai = require('./openai');
const h = require('./helpers');

const RECENT_DAYS = 45;
const RECENT_RECORDS = 40;

// ── Действия ───────────────────────────────────────────────────
const string = { type: 'string' };
const number = { type: 'number' };
const flag = { type: 'boolean' };
const date = { type: 'string', format: 'date' };
const oneOf = (values) => ({ type: 'string', enum: values });
const maybe = (schema) => ({ ...schema, type: [schema.type, 'null'], ...(schema.enum && { enum: [...schema.enum, null] }) });
const currency = oneOf(Object.keys(CURRENCIES));
const kind = oneOf(Object.keys(KINDS));
const period = oneOf(h.PERIODS);

const ACTIONS = {
  record: { kind, target: maybe(string), title: maybe(string), amount: maybe(number), currency, account: maybe(string), note: maybe(string), date },
  transfer: { from: string, to: string, sent: maybe(number), received: maybe(number), date },
  new_account: { ref: string, title: string, kind: oneOf(['card', 'cash']), currency, digits: maybe(string), balance: maybe(number), main: flag },
  new_payment: { ref: string, title: string, amount: number, currency, account: maybe(string), period, next_due: date, auto: flag },
  new_goal: { ref: string, title: string, amount: number, currency },
  new_debt: { ref: string, title: string, lent: flag, amount: number, currency, moved: flag, account: maybe(string), due: maybe(date), date },
  change_record: {
    id: string, kind: maybe(kind), target: maybe(string), title: maybe(string), amount: maybe(number), currency: maybe(currency),
    account: maybe(string), note: maybe(string), date: maybe(date),
  },
  change_account: { id: string, title: maybe(string), digits: maybe(string), balance: maybe(number), main: maybe(flag) },
  change_payment: {
    id: string, title: maybe(string), amount: maybe(number), currency: maybe(currency), account: maybe(string), period: maybe(period),
    next_due: maybe(date), auto: maybe(flag),
  },
  change_goal: { id: string, title: maybe(string), amount: maybe(number), done: maybe(flag) },
  change_debt: { id: string, title: maybe(string), due: maybe(date), done: maybe(flag) },
  remove: { id: string },
  settings: { language: maybe(oneOf(Object.keys(LANGUAGES))), currency: maybe(currency), reminder_time: maybe({ type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }), reminders_on: maybe(flag) },
  report: { from: date, to: date, kind: maybe(kind), target: maybe(string), currency: maybe(currency) },
};

const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const SCHEMA = object({
  actions: { type: 'array', items: { anyOf: Object.entries(ACTIONS).map(([type, fields]) => object({ type: oneOf([type]), ...fields })) } },
  answer: maybe(string),
});

// ── Правила ────────────────────────────────────────────────────
const rules = (language) => `Ты ведёшь личные деньги одного человека в Telegram. Он голосом или текстом рассказывает, что заработал, потратил, взял или дал в долг и вернул. Ты превращаешь его слова в действия (actions), программа выполняет их и сама показывает человеку, что записано.

Говорят по-русски, по-узбекски или вперемешку. Голос распознан с ошибками: восстанавливай смысл, а имена и названия сверяй со списками в data. Списки и id — только из data, свои id не придумывай.

СУММЫ
- Пиши полное число. «250 тысяч», «250 ming», «250к», «250 косарей» — 250000. «Полтора миллиона», «bir yarim million», «полтора ляма» — 1500000. «Миллион двести», «лям двести» — 1200000. «Yarim million» — 500000.
- Валюта — та, которую назвали. Не назвали: у счёта, платежа или долга, о котором речь, — их валюта, иначе ${BASE} (сумы).
- В сумах трат меньше тысячи не бывает: «такси 40», «обед 35» — это 40000 и 35000. В других валютах число пиши как есть.
- Считай сам: «три кофе по 25 тысяч» — 75000.

RECORD — деньги пришли или ушли. Отдельная запись на каждую трату и на каждый доход.
kind:
- income — доход: зарплата, клиент, продажа, подарили;
- vital — без чего не обойтись: семья, продукты, бензин, транспорт, здоровье, учёба, нужное для себя;
- extra — можно было не тратить: кафе, развлечения, покупки, мелочи, подарки;
- fixed — оплата регулярного платежа или счёта: аренда, школа, подписка, коммуналка, связь;
- goal — отложил на крупную покупку; invest — вложил;
- debt — человек вернул долг тому, кто одолжил ему; loan — ещё раз взял у того, кто уже есть в debts;
- returned — ему самому вернули то, что он давал в долг: это не income; lent — ещё раз дал тому, кто уже есть в lent. Не путай: «вернул Акмалю» — это debt, «Акмаль вернул» — returned.
target — id из data: платёж для fixed, цель для goal, долг из debts для debt и loan, из lent для returned и lent, для остальных категория этого kind. В скобках у категории — слова, по которым её узнают. Если ничего не подходит, target null, а title — короткое название, одно-два слова.
amount — null только тогда, когда оплатили платёж из payments или долг вернули весь, а сумму не назвали. В остальных случаях без суммы не записывай, а спроси.
account — id счёта, если сказали, с какого заплатили или на какой пришло; иначе null: программа выберет сама, а про доход спросит.
note — подробность, которой нет в названии, несколько слов; иначе null.
records в data — то, что уже записано. Если за тот же день там есть такая же трата или доход с той же суммой, второй раз не записывай, а скажи в answer, что это уже записано: если это другая, пусть скажет.

ДРУГИЕ ДЕЙСТВИЯ
- transfer — перевод между своими счетами, обмен валюты, снятие или внесение наличных. Это не расход и не доход. sent — в валюте from, received — в валюте to; чего не назвали, то null.
- new_account, new_payment, new_goal, new_debt — завести новое. ref — «new1», «new2»: на него можно сослаться в других действиях этого же ответа.
- new_payment — то, что платится регулярно. next_due — ближайший срок. Если за этот срок уже заплачено, добавь ещё record с target на этот платёж. auto — списывается само (подписки). account — откуда спишется, только для auto: остальное каждый раз платят с разных счетов, для них null. Не назвали число или как часто — не заводи, а спроси.
- new_debt — новый долг. lent false — человек взял в долг, lent true — он сам дал кому-то в долг, это не расход. title — с кем долг, имя в именительном падеже. moved true — деньги взяты или даны сейчас или на днях: их приход или уход программа запишет сама, record для этого не нужен. moved false — давний долг, счета он не меняет. account — куда пришли или откуда ушли. due — когда вернуть.
- change_… — исправить то, что уже есть в data: заполни только то, что меняется, остальное null. «Нет, не 50, а 60» — это change_record последней записи. «На карту», «на ФОП» после дохода без счёта (waits_for_account) — change_record с account. Если назвали новую сумму дохода, это новый record.
- change_account balance — сколько на счёте денег сейчас, если это сказали. change_goal done — цель куплена. change_debt done — долг простили или он закрыт без денег со счетов, due — новый срок.
- remove — удалить запись или перевод, только если человек сам просит удалить или отменить. Счета, платежи, цели и долги удаляются только в приложении.
- settings — язык, валюта, в которой показывать все деньги (currency), время вечернего вопроса, включить или выключить его.
- report — человек спрашивает, сколько потратил или заработал: период, при необходимости kind или target. currency — только если просит посчитать в другой валюте. Программа посчитает и ответит сама.

Дни: «вчера», «в понедельник» бери из data.days. Не сказали — сегодня. Будущую трату не записывай.
dialog — о чём вы уже говорили, это уже выполнено: не записывай второй раз, но учитывай, если человек отвечает на вопрос или поправляет.

ANSWER — что сказать человеку, на языке: ${textsFor(language).language}. Коротко, без разметки, по-русски на «ты», по-узбекски на «siz». null, если всё понятно: о записанном программа скажет сама. Нужен, чтобы:
- ответить на вопрос о счетах, платежах, целях и долгах по data. debts — кому должен человек, lent — кто должен ему. all_money — все деньги на счетах, посчитанные в каждой валюте: отвечай в той, о которой спросили, иначе в shown_in;
- спросить, если непонятно, сколько или за что. Всё понятное при этом всё равно запиши;
- сказать, что этого ты не умеешь.
Не пиши в answer, что ты что-то записал или посчитал траты. Советов, куда вложить деньги, не давай.
title и note пиши на языке: ${textsFor(language).language}.`;

// ── Что модель знает ───────────────────────────────────────────
// Буква перед номером не даёт перепутать счёт с категорией
const LETTERS = { account: 'a', category: 'c', payment: 'p', goal: 'g', debt: 'd', record: 'r', transfer: 't' };
const refTo = (name, id) => (id ? `${LETTERS[name]}${id}` : null);
const compact = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && value !== false && value !== ''));

const TARGETS = [['payment', 'paymentId'], ['goal', 'goalId'], ['debt', 'debtId'], ['category', 'categoryId']];
const targetOf = (tx) => TARGETS.map(([name, field]) => refTo(name, tx[field])).find(Boolean);

const hinted = (name, words) => (words ? `${name} (${words})` : name);

const debtData = ({ id, title, left, amount, currency: code, due }) => compact({ id: refTo('debt', id), title, left, total: amount, currency: code, due });

function daysOf(today, t) {
  return Array.from({ length: 8 }, (_, ago) => h.addDays(today, -ago)).map((day) => `${day} ${t.weekdays[h.weekday(day)]}`);
}

async function dataOf(user, t) {
  const today = h.todayStr(user.timezone);
  const recent = { from: h.addDays(today, -RECENT_DAYS), to: today };
  const [accounts, rates, categories, payments, goals, debts, records, transfers, waiting] = await Promise.all([
    accountsOf(user), ratesOf(), Category.listFor(user.id), Payment.listActive(user.id), Goal.listByUser(user.id), Debt.listOpen(user.id),
    Transaction.listByUser(user.id, recent), Transfer.listByUser(user.id, recent), Transaction.listWithoutAccount(user.id),
  ]);
  return {
    now: `${today} ${h.nowHM(user.timezone)}`,
    days: daysOf(today, t),
    accounts: accounts.map(({ id, title, kind: type, digits, currency: code, balance, isMain }) => compact({ id: refTo('account', id), title, kind: type, digits, currency: code, balance, main: isMain })),
    all_money: Object.fromEntries(Object.keys(CURRENCIES).map((code) => [code, roundTo(accounts.reduce((sum, { balance, currency: own }) => sum + convert(balance, own, code, rates), 0), code)])),
    shown_in: user.currency,
    categories: Object.fromEntries([...new Set(categories.map((category) => category.kind))].map((name) => [
      name,
      Object.fromEntries(categories.filter((category) => category.kind === name).map((category) => [refTo('category', category.id), hinted(nameOf(category, t), category.keywords)])),
    ])),
    payments: payments.map((p) => compact({ id: refTo('payment', p.id), title: p.title, amount: p.amount, currency: p.currency, period: p.period, next_due: p.nextDue, auto: p.auto, account: refTo('account', p.accountId) })),
    goals: goals.filter((goal) => !goal.doneAt).map((g) => ({ id: refTo('goal', g.id), title: g.title, amount: g.amount, currency: g.currency, saved: g.saved })),
    debts: debts.mine.map(debtData),
    lent: debts.lent.map(debtData),
    // сначала последние: чаще всего поправляют то, что только что сказали
    records: records.sort((a, b) => b.id - a.id).slice(0, RECENT_RECORDS).map((tx) => compact({
      id: refTo('record', tx.id), date: tx.date, kind: kindOf(tx), target: targetOf(tx), title: titleOf(tx, t), amount: tx.value ?? tx.amount,
      currency: tx.currency || BASE, account: refTo('account', tx.accountId), note: tx.note, waits_for_account: waiting.some(({ id }) => id === tx.id),
    })),
    transfers: transfers.slice(0, 5).map((tr) => ({ id: refTo('transfer', tr.id), date: tr.date, from: refTo('account', tr.fromId), to: refTo('account', tr.toId), sent: tr.sent, received: tr.received })),
  };
}

// ── О чём говорили ─────────────────────────────────────────────
// Нужно, чтобы понять ответ на вопрос и поправку. Перезапуск сервера это забывает, записи остаются в базе
const DIALOG_MS = 12 * 60 * 60 * 1000;
const DIALOG_SIZE = 6;
const dialogs = new Map();

function dialogOf(user) {
  return (dialogs.get(user.id) || []).filter(({ at }) => Date.now() - at < DIALOG_MS);
}

function remember(user, turn) {
  dialogs.set(user.id, [...dialogOf(user), { at: Date.now(), ...turn }].slice(-DIALOG_SIZE));
}

// ── Понять ─────────────────────────────────────────────────────
const messageOf = (data, text) => `data:\n${JSON.stringify(data)}\n\nЧеловек говорит:\n${text}`;

// Вернёт { actions, answer }
async function understand(user, text, options) {
  const t = textsFor(user.language);
  const data = { ...(await dataOf(user, t)), dialog: dialogOf(user).map(({ at, ...turn }) => turn) };
  return openai.ask(rules(user.language), messageOf(data, text), SCHEMA, options);
}

// Подсказка для распознавания: о чём речь и как пишутся имена, которые человек уже завёл
async function hear(user, audio, options) {
  const [debts, ...lists] = await Promise.all([Debt.listOpen(user.id), accountsOf(user), Payment.listActive(user.id), Goal.listByUser(user.id)]);
  const names = [...new Set([...lists, debts.mine, debts.lent].flat().map(({ title }) => title))].slice(0, 40);
  const prompt = `Голосовая заметка о личных деньгах: доходы, расходы, карты, долги. Говорят по-узбекски (латиницей), по-русски или вперемешку. O'zbekcha yoki ruscha gapiriladi: bugun ming so'm, million so'm, dollar sarfladim, ishlab topdim.${names.length ? ` Названия и имена: ${names.join(', ')}.` : ''}`;
  return openai.transcribe(audio, { prompt, ...options });
}

module.exports = { LETTERS, SCHEMA, rules, dataOf, messageOf, remember, understand, hear };
