// Выполняет то, что решил помощник: список действий описан в assistant.js.
// Каждое сохраняется отдельно: если одно не получилось, остальные всё равно записаны
const { prisma } = require('../database/connection');
const Category = require('../models/Category');
const Debt = require('../models/Debt');
const { RELATIONS } = require('../models/Transaction');
const { textsFor } = require('../i18n');
const { LETTERS } = require('./assistant');
const accounts = require('./accounts');
const { dropEmpty } = require('./batch');
const { topUp } = require('./credit');
const { BASE, convert, isCurrency, roundTo, saidOf } = require('./currency');
const debts = require('./debts');
const { freezeIncome } = require('./freeze');
const ledger = require('./ledger');
const { remember, forget } = require('./memory');
const plans = require('./plans');
const { saveSettings } = require('./settings');
const { InputError } = require('./input');
const { ratesOf } = require('./rates');
const { debtKinds, groupOf, isIncoming, kindOf, titleOf } = require('./kinds');

const FIELDS = { c: 'categoryId', p: 'paymentId', g: 'goalId', d: 'debtId' };
// Сначала то, на что могут сослаться остальные действия
const FIRST = ['settings', 'new_account', 'new_payment', 'new_goal', 'new_debt', 'change_record', 'split'];
const orderOf = ({ type }) => (FIRST.includes(type) ? FIRST.indexOf(type) : FIRST.length);

const REMOVERS = {
  record: ledger.remove, transfer: accounts.removeTransfer, account: accounts.closeAccount, payment: plans.removePayment, goal: plans.removeGoal, debt: debts.removeDebt,
};
const isMoney = (name) => ['record', 'transfer'].includes(name);
const isIncome = ({ type, accountId }) => type === 'INCOME' && Boolean(accountId);

const isNamed = (value) => value !== null && value !== undefined;
const NONE = 'none'; // деньги прошли мимо его счетов
// «Расход», «xarajat» — не название: своей категории из такого слова не заводим, для этого есть общая
const NAMELESS = /^(расход|трат[аыу]|затрат|платеж|оплат|друго|проч|разн|доход|приход|поступлени|деньг|xarajat|chiqim|sarf|to['‘ʻ’]?lov|harcama|boshqa|daromad|kirim|pul)[a-zа-яё'‘ʻ’]*$/i;
const OTHERS = { income: 'Другие доходы', vital: 'Другое', extra: 'Другое' };
const named = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => isNamed(value)));

// Взятое или данное сейчас модель бывает записывает дважды: новым долгом и ещё записью о нём. Оставляем долг, деньги по нему запишутся сами
function withoutTwins(actions) {
  const twins = new Map(actions.filter(({ type }) => type === 'new_debt').map((debt) => [
    debt,
    actions.find(({ type, kind, target, amount }) => type === 'record' && kind === debtKinds(debt).more && target === debt.ref && (amount ?? debt.amount) === debt.amount),
  ]));
  return actions.filter((action) => ![...twins.values()].includes(action))
    .map((action) => (twins.get(action) ? { ...action, moved: true, account: action.account ?? twins.get(action).account } : action));
}

// И чужую долю: split, а рядом ещё новый долг или запись на те же деньги. Оставляем split, а из второго берём, кто это и когда вернёт
function withoutShares(actions) {
  const extra = new Set();
  const isSameName = (one, other) => !one || !other || [[one, other], [other, one]].some(([long, short]) => long.toLowerCase().includes(short.toLowerCase()));
  const shares = actions.map((share) => {
    const twin = share.type === 'split' && actions.find((action) => !extra.has(action) && action.amount === share.amount && action.currency === share.currency
      && (action.type === 'new_debt' ? action.lent : action.type === 'record' && action.kind === 'lent') && (share.target === (action.ref ?? action.target) || isSameName(share.title, action.title)));
    if (!twin) return share;
    extra.add(twin);
    const target = share.target === twin.ref ? null : share.target;
    return { ...share, ref: twin.ref ?? share.ref, target: target ?? twin.target ?? null, title: share.title || twin.title, due: share.due || twin.due };
  });
  return shares.filter((_, i) => !extra.has(actions[i]));
}

// Сколько перевёл, он не сказал — переводить нечего, и счёт, который завели только под этот перевод, ни к чему
const isBlank = ({ type, sent, received }) => type === 'transfer' && !isNamed(sent) && !isNamed(received);
function withoutBlank(actions) {
  const refs = actions.filter(isBlank).flatMap(({ from, to }) => [from, to]);
  const isUsed = (ref) => actions.some((action) => action.type !== 'new_account' && !isBlank(action) && Object.values(action).includes(ref));
  return actions.filter(({ type, ref, balance }) => type !== 'new_account' || isNamed(balance) || !refs.includes(ref) || isUsed(ref));
}

// Залог вернули не весь, а на что удержали остальное, записано тут же и мимо счетов: больше этот долг не ждут. Возвращает запись об этом
async function closeHeld(user, records, options) {
  const held = records.filter(({ outside, type }) => outside && type === 'EXPENSE').map(saidOf);
  const returned = records.filter(({ kind, debtId, outside }) => kind === 'returned' && debtId && !outside).map(({ debtId }) => debtId);
  if (!held.length || !returned.length) return null;
  const { lent } = await Debt.listOpen(user.id);
  const rest = lent.find(({ id, left, currency }) => returned.includes(id) && held.some((sum) => sum.amount === left && sum.currency === currency));
  return rest ? ledger.record(user, { kind: 'returned', debtId: rest.id, accountId: ledger.NOWHERE }, options) : null;
}

// options: source и batch, как в ledger.js. Возвращает пользователя с новыми настройками и log — всё сделанное по порядку: [что, …о чём].
// Из него steps.js показывает, что помощник делал, и отсюда же то, чего не найти по batch:
// changed и removed — [['record', запись], …], reports — о чём спросили, converted — что пересчитали в другую валюту, failed — ключи ошибок,
// frozen — запись о том, что из пришедших денег сразу отложено на цель
async function perform(user, actions, options) {
  const t = textsFor(user.language);
  const log = [];
  const did = (what, ...about) => log.push([what, ...about]);
  const listed = (what) => log.filter(([name]) => name === what).map(([, ...about]) => about);
  let current = user;
  const incomes = []; // пришедшие деньги, про которые стало известно, на какой они счёт
  const queue = withoutShares(withoutTwins(withoutBlank(actions))).sort((a, b) => orderOf(a) - orderOf(b));
  const made = new Map(); // new1 → a17
  const isNew = (ref) => made.has(ref);
  const cut = new Set(); // траты, из которых чужие доли модель вычла сама
  let planned = false;

  // «a17» — счёт номер 17. Буква не та — модель перепутала, и такого счёта нет
  const parse = (ref) => {
    const known = made.get(ref) || String(ref);
    return { letter: known[0], id: Number(known.slice(1)) || 0 };
  };
  const idOf = (name, ref) => {
    if (!isNamed(ref)) return null;
    const { letter, id } = parse(ref);
    if (letter !== LETTERS[name]) throw new InputError(name, 404);
    return id;
  };
  const refer = (name, ref, { id }) => made.set(ref, `${LETTERS[name]}${id}`);
  const created = (name, ref, row) => {
    refer(name, ref, row);
    did('added', name, row);
  };
  const accountOf = (ref) => (ref === NONE ? ledger.NOWHERE : idOf('account', ref));

  // К чему относится запись. Модель могла назвать не ту группу: категория знает свою точнее
  const dueOf = ({ nextDue }, paidOn) => (paidOn && nextDue > paidOn ? null : nextDue);
  const targetOf = async ({ kind, target, title, date }) => {
    // вернулось своё или отдано чужое, но долга об этом нет: за что, написано в заметке, своей категории для этого не заводим
    if (!isNamed(target) && ['returned', 'debt'].includes(kind)) return { kind };
    if (!isNamed(target)) {
      const name = title?.trim().toLowerCase() || 'расход';
      // «Xaridlar» — это общая «Покупки»: в базе она названа по-русски
      const shared = OTHERS[kind] && (NAMELESS.test(name) ? OTHERS[kind] : Object.keys(t.names).find((key) => t.names[key].toLowerCase() === name));
      const category = shared && await Category.findShared(shared);
      return category ? { kind: category.kind, categoryId: category.id } : { kind, title };
    }
    const { letter, id } = parse(target);
    if (!FIELDS[letter]) throw new InputError('category', 404);
    if (letter === 'c') {
      const category = await Category.findById(id);
      if (!category?.kind) throw new InputError('category', 404);
      // «Метан» — подробность к категории «Транспорт», а «Транспорт» ничего не добавляет
      const names = [category.name, t.names[category.name]].filter(Boolean).map((name) => name.toLowerCase());
      return { kind: kind === 'returned' ? kind : category.kind, categoryId: id, detail: names.includes(title?.trim().toLowerCase()) ? null : title };
    }
    if (letter === 'p' && kind === 'returned') return { kind, paymentId: id };
    // платёж завели этими же словами, и срок его впереди: заплачено за прошлый
    if (letter === 'p') return { kind: 'fixed', paymentId: id, due: dueOf(await plans.findPayment(user, id), isNew(target) && date) };
    if (letter === 'g') return { kind: 'goal', goalId: id };
    const { more, less } = debtKinds((await Debt.find(user.id, id)) || {});
    return { kind: kind === more ? more : less, debtId: id };
  };
  const findRecord = async (id) => {
    const tx = await prisma.transaction.findFirst({ where: { id, userId: user.id }, include: RELATIONS });
    if (!tx) throw new InputError('record', 404);
    return tx;
  };
  // Остаток назвали на сейчас, поэтому ставим его после всех трат из этого же сообщения
  const setBalance = (id, balance) => isNamed(balance) && queue.push({ type: 'balance', id, balance });

  const handlers = {
    async settings({ reminder_time: reminderTime, reminders_on: remindersOn, name, voice, freeze_percent: freezePercent, ...fields }) {
      const changes = named({ ...fields, reminderTime, remindersOn, assistantName: name, assistantVoice: voice, freezePercent });
      current = await saveSettings(current, changes);
      did('set', Object.keys(changes));
      planned = true;
    },
    async remember({ id, ...fact }) {
      const text = await remember(user, { ...fact, id: idOf('fact', id) });
      if (text) did('remembered', text);
    },
    async forget({ id }) {
      did('forgot', await forget(user, idOf('fact', id)));
    },
    async new_account({ ref, balance, main, ...body }) {
      const account = await accounts.createAccount(user, { ...body, isMain: main }, options);
      created('account', ref, account);
      setBalance(account.id, balance);
    },
    async new_payment({ ref, account, next_due: nextDue, ...body }) {
      created('payment', ref, await plans.createPayment(user, { ...body, nextDue, accountId: idOf('account', account) }, options));
      planned = true;
    },
    async new_goal({ ref, ...body }) {
      created('goal', ref, await plans.createGoal(user, body, options));
    },
    async new_debt({ ref, account, lent, earned, ...body }) {
      // за работу должны только ему
      const { debt, record } = await debts.createDebt(user, { ...body, lent: lent || earned, earned, accountId: idOf('account', account) }, options);
      created('debt', ref, debt);
      if (record) did('record', record);
      planned = true;
    },

    async record({ kind, target, title, amount, currency, account, account_amount: charged, note, date }) {
      // дал или взял, а с кем, ещё не записано: это и есть новый долг
      if (!isNamed(target) && ['lent', 'loan'].includes(kind)) {
        const who = title || note;
        return handlers.new_debt({ title: who, note: note === who ? null : note, lent: kind === 'lent', amount, currency, moved: account !== NONE, account: account === NONE ? null : account, date });
      }
      const { detail, ...what } = await targetOf({ kind, target, title, date });
      const money = what.paymentId && !amount ? await plans.findPayment(user, what.paymentId) : { amount, currency };
      const input = { ...what, amount: money.amount, currency: money.currency, charged, accountId: accountOf(account), asking: true, note: note || detail, date };
      const tx = await ledger.record(user, input, options);
      did('record', tx);
      if (isIncome(tx)) incomes.push(tx);
      planned ||= Boolean(what.paymentId || what.debtId);
    },
    async transfer({ from, to, ...body }) {
      if (isBlank({ type: 'transfer', ...body })) throw new InputError('amount');
      did('moved', await accounts.transfer(user, { ...body, fromId: idOf('account', from), toId: idOf('account', to) }, options));
    },
    async change_transfer({ id, from, to, sent, received, date }) {
      const old = await accounts.findTransfer(user, idOf('transfer', id));
      if (accounts.isFromSchool(old)) { // сколько там прошло, знает школа: меняем только то, что он назвал
        did('changed', 'transfer', await accounts.updateTransfer(user, old.id, named({ fromId: idOf('account', from), toId: idOf('account', to), sent, received, date })));
        return;
      }
      const ids = { fromId: idOf('account', from) ?? old.fromId, toId: idOf('account', to) ?? old.toId };
      // назвал одну сумму — вторая меняется вместе с ней. Только сколько вышло из обмена, узнают и потом: отдал он столько же
      const isSame = ids.fromId === old.fromId && ids.toId === old.toId;
      const isExchange = old.from.currency !== old.to.currency;
      const share = (isSame && ((isNamed(sent) && sent / old.sent) || (!isExchange && isNamed(received) && received / old.received))) || 1;
      // счёт другой — прежняя сумма в его валюте уже ни при чём
      const sums = { sent: sent ?? (ids.fromId === old.fromId ? old.sent * share : null), received: received ?? (ids.toId === old.toId ? old.received * share : null) };
      did('changed', 'transfer', await accounts.updateTransfer(user, old.id, { ...ids, ...sums, date: date ?? old.date }));
    },

    async change_record({ id, kind, target, title, account, amount, account_amount: charged, ...fields }) {
      const old = await findRecord(idOf('record', id));
      const { categoryId, paymentId, goalId, debtId, accountId } = old;
      const { detail, ...what } = isNamed(target) || isNamed(title) || isNamed(kind)
        ? await targetOf({ kind: kind || kindOf(old), target, title: title || (isNamed(target) ? null : titleOf(old, t)), date: fields.date || old.date })
        : { kind: kindOf(old), categoryId, paymentId, goalId, debtId };
      // «не двести, а триста» — в той же валюте, в которой он сказал двести. А если деньги не трогали, не трогаем и то, сколько их ушло со счёта
      const isRecounted = [amount, fields.currency, account, charged].some(isNamed);
      const said = isRecounted ? saidOf(old) : { amount: old.value ?? old.amount, currency: old.currency };
      const tx = await ledger.replace(user, old.id, {
        ...what, accountId: accountOf(account) ?? accountId ?? (isIncoming(old) && !old.outside ? null : ledger.NOWHERE), amount: amount ?? said.amount, charged,
        currency: said.currency, date: old.date, note: detail || old.note, ...named(fields),
      });
      did('changed', 'record', tx, old);
      const shares = actions.filter(({ type, id: whole }) => type === 'split' && whole === id).reduce((sum, share) => sum + share.amount, 0);
      if (shares && saidOf(old).amount - shares === saidOf(tx).amount) cut.add(old.id);
      // ответил, куда пришли деньги
      if (isIncome(tx) && !old.accountId) incomes.push(tx);
      planned ||= Boolean(old.paymentId || old.debtId || tx.paymentId || tx.debtId);
    },
    async split({ id: ref, ref: name, target, amount, currency, ...who }) {
      const id = idOf('record', ref);
      const share = { ...who, debtId: idOf('debt', target), amount, currency, isReduced: cut.has(id) };
      const { debt, tx, old, removed } = await debts.splitRecord(user, id, share, options);
      refer('debt', name, debt);
      did('shared', debt.id, { amount, currency });
      if (tx) did('changed', 'record', tx, old);
      if (removed) did('removed', 'record', removed);
      planned = true;
    },
    async change_account({ id: ref, balance, main, ...fields }) {
      const id = idOf('account', ref);
      did('changed', 'account', await accounts.updateAccount(user, id, { ...named(fields), isMain: Boolean(main) }));
      setBalance(id, balance);
    },
    async balance({ id, balance }) {
      await accounts.updateAccount(user, id, { balance });
      did('balance', id);
    },
    async change_payment({ id: ref, account, next_due: nextDue, only_now: isOnce, ...fields }) {
      const old = await plans.findPayment(user, idOf('payment', ref));
      const body = { ...old, ...named({ ...fields, nextDue, accountId: idOf('account', account) }) };
      const rows = isOnce ? await plans.changeOnce(user, old.id, body) : [await plans.updatePayment(user, old.id, body)];
      rows.forEach((row) => did('changed', 'payment', row, old));
      planned = true;
    },
    async change_goal({ id: ref, done: bought, title, amount, account }) {
      const goal = await plans.findGoal(user, idOf('goal', ref));
      // купленное могло стоить и другие деньги: это уже не новая цена цели, а покупка
      const updated = await plans.updateGoal(user, goal.id, { ...goal, ...named({ title, amount: bought ? null : amount }) });
      const paid = bought && (await ledger.completeGoal(user, goal.id, { price: amount, accountId: idOf('account', account) }));
      if (paid) did('record', paid);
      did('changed', 'goal', { ...updated, doneAt: bought }, goal);
    },
    async order_goals({ order }) {
      did('ordered', await plans.orderGoals(user, order.map((ref) => idOf('goal', ref))));
    },
    async unfreeze({ goal: ref, amount }) {
      const goal = await plans.findGoal(user, idOf('goal', ref));
      did('unfroze', goal, await ledger.release(user, goal.id, amount));
    },
    async change_debt({ id: ref, done: closed, ...fields }) {
      const old = await debts.findDebt(user, idOf('debt', ref));
      await debts.updateDebt(user, old.id, named(fields));
      if (closed) await debts.closeDebt(user, old.id);
      did('changed', 'debt', { id: old.id }, old);
      planned = true;
    },
    async remove({ id: ref }) {
      const { letter, id } = parse(ref);
      const name = Object.keys(REMOVERS).find((key) => LETTERS[key] === letter);
      if (!name) throw new InputError('record', 404);
      const row = await REMOVERS[name](user, id);
      did('removed', name, row);
      if (isMoney(name)) await dropEmpty(user, row);
      planned = true;
    },

    // его собственный счёт, в долларах
    async top_up({ currency, ...sums }) {
      if (!isCurrency(currency)) throw new InputError('currency');
      const rates = await ratesOf();
      did('toppedUp', await topUp(Object.fromEntries(Object.entries(named(sums)).map(([key, sum]) => [key, convert(sum, currency, 'USD', rates)]))));
    },
    async report({ from, to, kind, target, currency }) {
      const { letter, id } = isNamed(target) ? parse(target) : {};
      const match = (FIELDS[letter] && ((tx) => tx[FIELDS[letter]] === id)) || (kind && ((tx) => groupOf(tx) === kind));
      if (currency && !isCurrency(currency)) throw new InputError('currency');
      did('counted', { from, to, kind, match, currency });
    },
    // без суммы — все деньги на счетах
    async convert({ amount, from, to }) {
      if (![from ?? BASE, to].every(isCurrency)) throw new InputError('currency');
      const rates = await ratesOf();
      const own = isNamed(amount) ? [{ balance: amount, currency: from ?? user.currency }] : await accounts.accountsOf(user);
      const total = own.reduce((sum, { balance, currency }) => sum + convert(balance, currency, to, rates), 0);
      did('converted', { ...(isNamed(amount) ? { amount, from: own[0].currency } : { all_money: true }), result: roundTo(total, to), to });
    },
  };

  for (const { type, ...fields } of queue) {
    try {
      await handlers[type](fields);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      did('failed', error.message);
    }
  }
  const held = await closeHeld(user, listed('record').flat(), options);
  if (held) did('record', held);
  const frozen = await freezeIncome(current, incomes, options);
  if (frozen) did('record', frozen);
  // Расписание само зависит от бота, поэтому берём его, когда всё уже загружено
  if (planned) require('./scheduler').refreshSchedule();
  return {
    user: current, log, frozen, changed: listed('changed'),
    // остальное человек подтвердил вслух, и отменить его нельзя: в записанном показывать нечего
    removed: listed('removed').filter(([name]) => isMoney(name)),
    reports: listed('counted').flat(), converted: listed('converted').flat(), failed: listed('failed').flat(),
  };
}

module.exports = { perform };
