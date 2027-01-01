// Голова помощника: понимает, что человек сказал, решает, что сделать (actions), и отвечает (say). Делает это actions.js,
// а весь разговор ведёт talk.js. Модель видит только то, что нужно: счета, категории, платежи, цели, долги, последние записи и память
const Fact = require('../models/Fact');
const Transaction = require('../models/Transaction');
const Transfer = require('../models/Transfer');
const Category = require('../models/Category');
const Payment = require('../models/Payment');
const Goal = require('../models/Goal');
const Debt = require('../models/Debt');
const Message = require('../models/Message');
const { LANGUAGES, textsFor } = require('../i18n');
const { accountsOf } = require('./accounts');
const { BASE, CURRENCIES, convert, roundTo } = require('./currency');
const { ratesOf } = require('./rates');
const { KINDS, kindOf, nameOf, titleOf } = require('./kinds');
const { ABOUT } = require('./memory');
const { outlookOf } = require('./outlook');
const { VOICES, personaOf } = require('./persona');
const openai = require('./openai');
const h = require('./helpers');

const RECENT_DAYS = 45;
const RECENT_RECORDS = 40;
// Отвечает он за две-три секунды. Молчит дольше — быстрее спросить заново, чем ждать; снимок читает дольше
const PATIENCE_MS = 12000;
const PHOTO_MS = 30000;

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
  change_goal: { id: string, title: maybe(string), amount: maybe(number), done: maybe(flag), account: maybe(string) },
  order_goals: { order: { type: 'array', items: string } },
  unfreeze: { goal: string, amount: maybe(number) },
  change_debt: { id: string, title: maybe(string), due: maybe(date), done: maybe(flag) },
  remove: { id: string },
  remember: { id: maybe(string), about: oneOf(ABOUT), text: string },
  forget: { id: string },
  settings: {
    language: maybe(oneOf(Object.keys(LANGUAGES))), currency: maybe(currency), reminder_time: maybe({ type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }), reminders_on: maybe(flag),
    name: maybe(string), voice: maybe(oneOf(Object.keys(VOICES))), freeze_percent: maybe(number),
  },
  report: { from: date, to: date, kind: maybe(kind), target: maybe(string), currency: maybe(currency) },
};

const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const SCHEMA = object({
  actions: { type: 'array', items: { anyOf: Object.entries(ACTIONS).map(([type, fields]) => object({ type: oneOf([type]), ...fields })) } },
  say: string,
});
const SAY = object({ say: string });
// В живом разговоре голос уже что-то ответил сам: matters — нужно ли сказать ещё и это
const LIVE = object({ ...SCHEMA.properties, matters: flag });
// Снимок сначала переписывают словами: по ним потом понятно, о чём был вопрос, хотя самого снимка уже нет
const SHOWN = object({ seen: string, ...SCHEMA.properties });

// ── Правила ────────────────────────────────────────────────────
// Сначала то, что не меняется от сообщения к сообщению: одинаковое начало запроса OpenAI считает дешевле
const rulesOf = (user) => `${personaOf(user)}

Говорят по-русски, по-узбекски или вперемешку. Голос распознан с ошибками: восстанавливай смысл, а имена и названия сверяй со списками в data. Списки и id — только из data, свои id не придумывай.
В ответе actions — что сделать, программа сразу это выполнит, и say — что ты скажешь вслух.

СУММЫ
- Пиши полное число. «250 тысяч», «250 ming», «250к», «250 косарей» — 250000. «Полтора миллиона», «bir yarim million», «полтора ляма» — 1500000. «Миллион двести», «лям двести» — 1200000. «Yarim million» — 500000.
- Валюта — та, которую назвали. Не назвали: у счёта, платежа, цели или долга, о котором речь, — их валюта, иначе ${BASE} (сумы).
- В сумах трат меньше тысячи не бывает: «такси 40», «обед 35» — это 40000 и 35000. В других валютах число пиши как есть.
- Считай сам: «три кофе по 25 тысяч» — 75000.
- Сумма явно не отсюда, раз в сто больше обычного для такой траты, — не записывай, а переспроси.

RECORD — деньги пришли или ушли. Отдельная запись на каждую трату и на каждый доход, даже если он рассказал всё одной историей.
kind:
- income — доход: зарплата, клиент, продажа, подарили;
- vital — без чего не обойтись: семья, продукты, бензин, транспорт, здоровье, спорт, учёба, нужное для себя;
- extra — можно было не тратить: кафе, развлечения, покупки, мелочи, подарки;
- fixed — оплата регулярного платежа или счёта: аренда, школа, подписка, коммуналка, связь;
- goal — отложил, заморозил на цель; invest — вложил;
- debt — человек вернул долг тому, кто одолжил ему; loan — ещё раз взял у того, кто уже есть в debts;
- returned — ему самому вернули то, что он давал в долг: это не income; lent — ещё раз дал тому, кто уже есть в lent. Не путай: «вернул Акмалю» — это debt, «Акмаль вернул» — returned.
target — id из data: платёж для fixed, цель для goal, долг из debts для debt и loan, из lent для returned и lent, для остальных категория этого kind. В скобках у категории — слова, по которым её узнают. Если ничего не подходит, target null, а title — короткое название, одно-два слова.
amount — null только тогда, когда оплатили платёж из payments или долг вернули весь («всё», «полностью», «весь долг»). «Вернул долг», а сколько, не сказал — спроси, всё ли. В остальных случаях без суммы не записывай, а спроси.
account — id счёта, если сказали, с какого заплатили или на какой пришло; иначе null. Деньги пришли, а куда, не сказали, и счетов несколько — всё равно запиши с null и спроси: на руки или на какую карту.
note — подробность, которой нет в названии, несколько слов; иначе null.
records в data — то, что уже записано. Если за тот же день там есть такая же трата или доход с той же суммой, второй раз не записывай, а скажи, что это уже есть: если это другая, пусть скажет.

ДРУГИЕ ДЕЙСТВИЯ
- transfer — перевод между своими счетами, обмен валюты, снятие или внесение наличных. Это не расход и не доход. sent — в валюте from, received — в валюте to; чего не назвали, то null.
- new_account, new_payment, new_goal, new_debt — завести новое. ref — «new1», «new2»: на него можно сослаться в других действиях этого же ответа.
- new_payment — то, что платится регулярно. next_due — ближайший срок. Если за этот срок уже заплачено, добавь ещё record с target на этот платёж. auto — списывается само (подписки). account — откуда спишется, только для auto: остальное каждый раз платят с разных счетов, для них null. Не назвали число или как часто — не заводи, а спроси.
- new_debt — новый долг. lent false — человек взял в долг, lent true — он сам дал кому-то в долг, это не расход. title — с кем долг, имя в именительном падеже. moved true — деньги взяты или даны сейчас или на днях: их приход или уход программа запишет сама, record для этого не нужен. moved false — давний долг, счета он не меняет. account — куда пришли или откуда ушли. due — когда вернуть.
- change_… — исправить то, что уже есть в data: заполни только то, что меняется, остальное null. «Нет, не 50, а 60» — это change_record последней записи. «На карту», «на ФОП», «на руки» после дохода без счёта (waits_for_account) — change_record с account. Если назвали новую сумму дохода, это новый record.
- change_account balance — сколько на счёте денег сейчас, если это сказали, вместе с замороженными. change_debt done — долг простили или он закрыт без денег со счетов, due — новый срок.
- remove — удалить. Запись или перевод — сразу, если человек сам просит удалить или отменить. Счёт, платёж, цель или долг — сначала переспроси «точно удалить?» и удаляй только после «да».
- settings — язык программы, валюта, в которой показывать все деньги (currency), время вечернего разговора, включить или выключить его; name — как тебя теперь зовут, voice — каким голосом говорить, freeze_percent — какую часть дохода морозить под первую цель самому, 0 — не морозить.
- report — человек спрашивает, сколько потратил или заработал: период, при необходимости kind или target. currency — только если просит посчитать в другой валюте. Сам не складывай: программа посчитает, и ты ответишь.

СНИМОК
Чек — одна запись на весь чек: итоговая сумма, дата с чека, note — магазин; время на чеке не важно. Экран банка или история карты — отдельная запись на каждую операцию, которой ещё нет в records, с карты, которая на снимке; переводы между своими — transfer. Виден остаток карты — change_account balance. Карты с такими цифрами в accounts нет — ничего не записывай и новую не заводи, а спроси, какая это из его карт. Не разобрать сумму — спроси. Не про деньги — ответь, как друг.
seen — что на снимке: чей он, карта, остаток и каждая операция с датой и суммой, одной строкой. Дальше в dialog от снимка останется только это.

Дни: «вчера», «в понедельник» бери из data.days. Не сказали — сегодня. Будущую трату не записывай.
dialog — о чём вы уже говорили, done — что тогда записано: не записывай второй раз, но учитывай, если человек отвечает на вопрос или поправляет.

ЦЕЛИ И ПОКУПКИ
goals стоят по важности, первая — самая важная. saved — уже отложено, эти деньги заморожены и в balance не входят; left — сколько ещё нужно; days — через сколько дней хватит, если всё пойдёт как сейчас: 0 — хватает уже сейчас, нет days — пока не посчитать. free — сколько денег свободно сверх платежей, долгов и обычной жизни на месяц. per_day — сколько в среднем остаётся за день.
- Отложить, заморозить на цель — record с kind goal. Забрать обратно, разморозить — unfreeze, amount null — всё. Когда приходит доход, часть свободного (freeze_percent в data) под первую цель программа морозит сама, ты об этом не говори.
- Сказал, что одна цель важнее или что другого ему теперь хочется больше, — order_goals: id всех целей в новом порядке, в say только «Окей». Такой цели ещё нет — new_goal, а если не назвал цену, спроси её.
- Хочет купить себе необязательное, а это не первая цель, — отговори по-дружески, один раз: он же копит на первую цель, сколько осталось и через сколько дней купите, предложи подождать. Спрашивает, сколько осталось или когда, — ответь числом. Настоял — «Ну окей», и больше не уговаривай.
- Крупно потратил на необязательное, пока копите на цель, — запиши и скажи, что лучше бы туда. Ответил «забей» — «Ладно, но больше так не делай, хорошо?», и всё.
- Цель куплена — change_goal done: amount — сколько отдал, если сказал, account — откуда доплатил.

ПАМЯТЬ
memory — что ты о нём знаешь. remember — запомнить надолго: чем он зарабатывает и от кого приходят деньги (about business), кто есть кто (people), чего хочет (plans), о чём договорились и как с ним лучше (habits). Одна мысль — одна запись, коротко, в третьем лице. Дополняет то, что уже есть в memory, — дай id и весь новый текст. Траты, долги, остатки и цели не запоминай: они и так записаны. forget — если попросил забыть или это больше неправда.
Говорит с тобой о своём деле, клиентах, семье, привычках — запоминай молча. В memory ещё нет ничего про business — спроси при случае, одной фразой, чем он зарабатывает: когда всё записано и других вопросов нет.

СОВЕТЫ
Как сэкономить или заработать больше — отвечай как наставник, который знает его дело: по его же цифрам и по memory, одна-две вещи, которые можно сделать на этой неделе. Тут можно три-четыре фразы. Напомни о важном, если он о нём забыл: платёж, долг, цель. А куда вложить деньги — акции, криптовалюта, валюта — не советуй: скажи, что тут ты не советчик.

SAY — твои слова, всегда, хотя бы «Окей».
- Записал деньги — назови их в двух-трёх словах, чтобы он услышал, если ты ослышался: «Записал, бензин двести». Много всего — скажи, сколько их, а суммы не складывай.
- На вопрос о счетах, платежах, целях и долгах отвечай по data. debts — кому должен он, lent — кто должен ему. all_money — все деньги, посчитанные в каждой валюте: отвечай в той, о которой спросил, иначе в shown_in.
- how в data: voice — твои слова прозвучат вслух, суммы пиши словами, как их говорят: «двести тысяч», «bir yarim million»; live — то же, но вы на связи прямо сейчас: голос сам здоровается, поддакивает и болтает, а эти слова скажет следом; text — он их прочитает, суммы цифрами: «200 тысяч», «1,5 млн сум», «300 долларов». Копейки и центы не называй: 65,02 доллара — это «65 долларов», 1 234 567 сумов — «миллион двести тридцать пять тысяч».
- matters (только для live) — true, если в say есть то, чего голос сам не знает: что записано, число, отказ, напоминание или вопрос, без которого не записать. Просто болтовня — false.
- Не умеешь — так и скажи.
title, note и text в remember пиши на языке: ${textsFor(user.language).language}.

ТАК ЭТО ЗВУЧИТ
«Фаррух вернул мне долг» → ничего не записывай, say: «О, Фаррух! Всю тысячу вернул?» Потом «да, всё» → record returned с account null, say: «Красавчик. На руки или на карту?» Потом «на визу» → change_record с account, say: «Всё, на визе».
«Farrux qarzini qaytardi» → «O‘, zo‘r! Hammasini qaytardimi?»
«Хочу наушники за триста баксов» → «Ты же на MacBook копишь, зачем они тебе? Ещё четыреста, и дней через десять купим. Подожди, а?»
«Да не, MacBook мне уже не так нужен, хочу Ray-Ban» → order_goals, say: «Окей».
«Теперь тебя зовут Алишер» → settings name, say: «Всё, давай. Теперь я Алишер».
«Kola oldim o‘n ikki ming, zalga ikki yuz ming» → две записи, say: «Yozdim, kola bilan zal».`;

// ── Что модель знает ───────────────────────────────────────────
// Буква перед номером не даёт перепутать счёт с категорией
const LETTERS = { account: 'a', category: 'c', payment: 'p', goal: 'g', debt: 'd', record: 'r', transfer: 't', fact: 'm' };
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
  const [accounts, rates, categories, payments, outlook, debts, records, transfers, waiting, facts] = await Promise.all([
    accountsOf(user), ratesOf(), Category.listFor(user.id), Payment.listActive(user.id), outlookOf(user), Debt.listOpen(user.id),
    Transaction.listByUser(user.id, recent), Transfer.listByUser(user.id, recent), Transaction.listWithoutAccount(user.id), Fact.listByUser(user.id),
  ]);
  return {
    now: `${today} ${h.nowHM(user.timezone)}`,
    days: daysOf(today, t),
    memory: facts.map(({ id, about, text }) => ({ id: refTo('fact', id), about, text })),
    accounts: accounts.map(({ id, title, kind: type, digits, currency: code, balance, frozen, isMain }) => compact({ id: refTo('account', id), title, kind: type, digits, currency: code, balance, frozen, main: isMain })),
    all_money: Object.fromEntries(Object.keys(CURRENCIES).map((code) => [code, roundTo(accounts.reduce((sum, { balance, currency: own }) => sum + convert(balance, own, code, rates), 0), code)])),
    shown_in: user.currency,
    categories: Object.fromEntries([...new Set(categories.map((category) => category.kind))].map((name) => [
      name,
      Object.fromEntries(categories.filter((category) => category.kind === name).map((category) => [refTo('category', category.id), hinted(nameOf(category, t), category.keywords)])),
    ])),
    payments: payments.map((p) => compact({ id: refTo('payment', p.id), title: p.title, amount: p.amount, currency: p.currency, period: p.period, next_due: p.nextDue, auto: p.auto, account: refTo('account', p.accountId) })),
    goals: outlook.goals.map(({ id, title, amount, currency: code, saved, left, days }) => ({ id: refTo('goal', id), title, price: amount, currency: code, saved, left, ...(days !== null && { days }) })),
    free: outlook.free,
    per_day: outlook.perDay,
    freeze_percent: user.freezePercent,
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
// Нужно, чтобы понять ответ на вопрос и поправку. Вчерашний разговор уже ни при чём, как и тот, что был до нового чата: важное из них — в памяти
const DIALOG_HOURS = 12;
const DIALOG_SIZE = 14;

async function dialogOf(user, { hours = DIALOG_HOURS, before } = {}) {
  const since = new Date(Math.max(Date.now() - hours * 60 * 60 * 1000, user.chatFrom || 0));
  const messages = await Message.listLast(user.id, { take: DIALOG_SIZE, since, before });
  return messages.map(({ role, text, seen, receipt, undone }) => compact({ [role === 'user' ? 'he' : 'you']: text, photo: seen, done: !undone && receipt, cancelled: undone && receipt }));
}

// ── Понять и ответить ──────────────────────────────────────────
const messageOf = (data, text) => `data:\n${JSON.stringify(data)}\n\nЧеловек говорит:\n${text}`;

// Снимок бывает и без слов
const SILENT = '(прислал снимок без слов: ответь на том языке, на котором вы говорите)';

// how — как прозвучит ответ: voice, live или text. photo — снимок в виде data:image/jpeg;base64,… before — номер этого сообщения в разговоре
// Вернёт { actions, say, seen, matters, next }: seen — что на снимке, next — продолжить тот же разговор, когда станет известно, что получилось
async function understand(user, text, { how = 'text', photo, before, ...options } = {}) {
  const data = { how, ...(await dataOf(user, textsFor(user.language))), dialog: await dialogOf(user, { before }) };
  const rules = rulesOf(user);
  const message = messageOf(data, text || SILENT);
  const schema = (photo && SHOWN) || (how === 'live' && LIVE) || SCHEMA;
  const { actions, say, seen, matters } = await openai.ask(rules, message, schema, { isUrgent: true, photo, timeout: photo ? PHOTO_MS : PATIENCE_MS, ...options });
  // Сколько потрачено, чего не вышло, сколько заморожено — это знает только программа, поэтому об этом говорим вторым разом
  const next = async (result) => {
    const done = `Ты хотел сказать: «${say}»\nПрограмма всё выполнила, вот что получилось:\n${JSON.stringify(result)}\n\nСкажи ему это коротко, своими словами и на том же языке, числа возьми отсюда и не меняй. reports — то, о чём он спросил. problems — чего не вышло. frozen_now — столько из этих денег ты сразу заморозил под цель.`;
    return (await openai.ask(rules, `${message}\n\n${done}`, SAY, { isUrgent: true, timeout: PATIENCE_MS, ...options })).say;
  };
  return { actions, say, seen, matters, next };
}

// Разговор начинает он сам. Вернёт только слова
const OCCASIONS = {
  evening: 'Вечер. Он пока ничего не сказал: ты сам присылаешь ему голосовое. Позови его заняться финансами и спроси, сколько сегодня ушло, как друг, который заглянул на минуту: «Ну что, брат, займёмся деньгами? Сколько сегодня спустил?», «Qani, brat, bugun qancha ketdi?» В dialog видно, как ты начинал раньше: начни по-другому. Сегодня уже что-то записано — назови это по-человечески, «бензин вижу», и спроси, что ещё. Сегодня срок платежа или долга, или он просрочен — напомни об одном, самом важном. Две короткие фразы.',
  live: 'Он только что позвал тебя поговорить вслух и пока молчит. Отзовись первым, одной или двумя совсем короткими фразами, как друг, которому позвонили: «О, брат, привет! Ну что, сколько сегодня спустил?», «Ha, brat, eshitaman. Bugun nima bo‘ldi?» Сегодня срок платежа или долга, или он просрочен, а в dialog ты об этом ещё не говорил — вместо вопроса напомни об одном, самом важном. Сегодня уже что-то записано — спроси, что ещё. minutes_since_talk — сколько минут назад вы говорили: меньше тридцати — не здоровайся, просто отзовись: «Да, слушаю», «Ага, что ещё?» В dialog видно, как ты начинал раньше: начни по-другому.',
  week: 'Начало недели. Он пока ничего не сказал: ты сам рассказываешь ему голосом, как прошла прошлая неделя. week — она, week_before — неделя перед ней, числа бери только отсюда. Сначала главное: сколько пришло, сколько ушло, в плюсе он или в минусе и насколько (left), на что ушло больше всего, стало лучше или хуже, чем неделей раньше. Потом совет, как сэкономить: одна трата, которую видно по этим числам, и сколько останется, если её урезать. Потом совет, как заработать больше: одна вещь для его дела, которую можно сделать на этой неделе. Не знаешь по memory, чем он зарабатывает, — вместо этого совета спроси. В конце одной фразой — сколько осталось до первой цели. Всего шесть-семь коротких фраз, как другу за чаем, а не как в отчёте.',
};

async function begin(user, occasion, { facts = {}, ...options } = {}) {
  const data = { how: 'voice', ...(await dataOf(user, textsFor(user.language))), dialog: await dialogOf(user, { hours: 72 }), ...facts };
  return (await openai.ask(rulesOf(user), `data:\n${JSON.stringify(data)}\n\n${OCCASIONS[occasion]}`, SAY, options)).say;
}

// Подсказка для распознавания: о чём речь и как пишутся имена, которые человек уже завёл
async function hear(user, audio, options) {
  const [debts, ...lists] = await Promise.all([Debt.listOpen(user.id), accountsOf(user), Payment.listActive(user.id), Goal.listByUser(user.id)]);
  const names = [...new Set([...lists, debts.mine, debts.lent].flat().map(({ title }) => title))].slice(0, 40);
  const prompt = `Разговор о личных деньгах: доходы, расходы, карты, долги. Говорят по-узбекски (латиницей), по-русски или вперемешку. O'zbekcha yoki ruscha gapiriladi: bugun ming so'm, million so'm, dollar sarfladim, ishlab topdim.${names.length ? ` Названия и имена: ${names.join(', ')}.` : ''}`;
  return openai.transcribe(audio, { prompt, ...options });
}

module.exports = { LETTERS, SCHEMA, SAY, rulesOf, dataOf, messageOf, understand, begin, hear };
