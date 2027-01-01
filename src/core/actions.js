// Выполняет то, что решил помощник: список действий описан в assistant.js.
// Каждое сохраняется отдельно: если одно не получилось, остальные всё равно записаны
const { prisma } = require('../database/connection');
const Category = require('../models/Category');
const Debt = require('../models/Debt');
const { RELATIONS } = require('../models/Transaction');
const { textsFor } = require('../i18n');
const { LETTERS } = require('./assistant');
const accounts = require('./accounts');
const debts = require('./debts');
const { freezeIncome } = require('./freeze');
const ledger = require('./ledger');
const { remember, forget } = require('./memory');
const plans = require('./plans');
const { saveSettings } = require('./settings');
const { InputError } = require('./input');
const { debtKinds, isIncoming, kindOf, titleOf } = require('./kinds');

const FIELDS = { c: 'categoryId', p: 'paymentId', g: 'goalId', d: 'debtId' };
// Сначала то, на что могут сослаться остальные действия
const FIRST = ['settings', 'new_account', 'new_payment', 'new_goal', 'new_debt'];
const orderOf = ({ type }) => (FIRST.includes(type) ? FIRST.indexOf(type) : FIRST.length);

const REMOVERS = {
  r: ledger.remove, t: accounts.removeTransfer, a: accounts.closeAccount, p: plans.removePayment, g: plans.removeGoal, d: debts.removeDebt,
};
const isIncome = (tx) => tx.kind === 'income' && isIncoming(tx) && Boolean(tx.accountId);

const isNamed = (value) => value !== null && value !== undefined;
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

// options: source и batch, как в ledger.js. Возвращает пользователя с новыми настройками и то, чего не найти по batch:
// changed и removed — [['record', запись], …], reports — о чём спросили, failed — ключи ошибок,
// frozen — запись о том, что из пришедших денег сразу отложено на цель
async function perform(user, actions, options) {
  const t = textsFor(user.language);
  const done = { user, changed: [], removed: [], reports: [], failed: [], frozen: null };
  const incomes = []; // пришедшие деньги, про которые стало известно, на какой они счёт
  const queue = withoutTwins(actions).sort((a, b) => orderOf(a) - orderOf(b));
  const made = new Map(); // new1 → a17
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
  const created = (name, ref, { id }) => made.set(ref, `${LETTERS[name]}${id}`);

  // К чему относится запись. Модель могла назвать не ту группу: категория знает свою точнее
  const targetOf = async ({ kind, target, title }) => {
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
      return { kind: category.kind, categoryId: id };
    }
    if (letter === 'p') return { kind: 'fixed', paymentId: id, due: (await plans.findPayment(user, id)).nextDue };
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
      const changes = { ...fields, reminderTime, remindersOn, assistantName: name, assistantVoice: voice, freezePercent };
      done.user = await saveSettings(done.user, named(changes));
      planned = true;
    },
    async remember({ id, ...fact }) {
      await remember(user, { ...fact, id: idOf('fact', id) });
    },
    async forget({ id }) {
      await forget(user, idOf('fact', id));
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
    async new_debt({ ref, account, ...body }) {
      created('debt', ref, (await debts.createDebt(user, { ...body, accountId: idOf('account', account) }, options)).debt);
      planned = true;
    },

    async record({ kind, target, title, amount, currency, account, note, date }) {
      const what = await targetOf({ kind, target, title });
      const money = what.paymentId && !amount ? await plans.findPayment(user, what.paymentId) : { amount, currency };
      const input = { ...what, amount: money.amount, currency: money.currency, accountId: idOf('account', account), asking: true, note, date };
      const tx = await ledger.record(user, input, options);
      if (isIncome(tx)) incomes.push(tx);
      planned ||= Boolean(what.paymentId || what.debtId);
    },
    async transfer({ from, to, ...body }) {
      await accounts.transfer(user, { ...body, fromId: idOf('account', from), toId: idOf('account', to) }, options);
    },

    async change_record({ id, kind, target, title, account, amount, ...fields }) {
      const old = await findRecord(idOf('record', id));
      const { categoryId, paymentId, goalId, debtId, accountId } = old;
      const what = isNamed(target) || isNamed(title) || isNamed(kind)
        ? await targetOf({ kind: kind || kindOf(old), target, title: title || titleOf(old, t) })
        : { kind: kindOf(old), categoryId, paymentId, goalId, debtId };
      const tx = await ledger.replace(user, old.id, {
        ...what, accountId: idOf('account', account) || accountId, amount: amount ?? old.value ?? old.amount,
        currency: old.currency, date: old.date, note: old.note, ...named(fields),
      });
      done.changed.push(['record', tx]);
      // ответил, куда пришли деньги
      if (isIncome(tx) && !old.accountId) incomes.push(tx);
      planned ||= Boolean(old.paymentId || old.debtId || tx.paymentId || tx.debtId);
    },
    async change_account({ id: ref, balance, main, ...fields }) {
      const id = idOf('account', ref);
      done.changed.push(['account', await accounts.updateAccount(user, id, { ...named(fields), isMain: Boolean(main) })]);
      setBalance(id, balance);
    },
    async balance({ id, balance }) {
      await accounts.updateAccount(user, id, { balance });
    },
    async change_payment({ id: ref, account, next_due: nextDue, ...fields }) {
      const old = await plans.findPayment(user, idOf('payment', ref));
      const body = { ...old, ...named({ ...fields, nextDue, accountId: idOf('account', account) }) };
      done.changed.push(['payment', await plans.updatePayment(user, old.id, body)]);
      planned = true;
    },
    async change_goal({ id: ref, done: bought, title, amount, account }) {
      const goal = await plans.findGoal(user, idOf('goal', ref));
      // купленное могло стоить и другие деньги: это уже не новая цена цели, а покупка
      const updated = await plans.updateGoal(user, goal.id, { ...goal, ...named({ title, amount: bought ? null : amount }) });
      if (bought) await ledger.completeGoal(user, goal.id, { price: amount, accountId: idOf('account', account) });
      done.changed.push(['goal', { ...updated, doneAt: bought }]);
    },
    async order_goals({ order }) {
      await plans.orderGoals(user, order.map((ref) => idOf('goal', ref)));
    },
    async unfreeze({ goal, amount }) {
      await ledger.release(user, idOf('goal', goal), amount);
    },
    async change_debt({ id: ref, done: closed, ...fields }) {
      const id = idOf('debt', ref);
      await debts.updateDebt(user, id, named(fields));
      if (closed) await debts.closeDebt(user, id);
      done.changed.push(['debt', { id }]);
      planned = true;
    },
    async remove({ id: ref }) {
      const { letter, id } = parse(ref);
      const remover = REMOVERS[letter];
      if (!remover) throw new InputError('record', 404);
      const row = await remover(user, id);
      // остальное человек подтвердил вслух, и отменить его нельзя: в записанном показывать нечего
      if (letter === LETTERS.record) done.removed.push(['record', row]);
      if (letter === LETTERS.transfer) done.removed.push(['transfer', row]);
      planned = true;
    },

    async report({ from, to, kind, target, currency }) {
      const { letter, id } = isNamed(target) ? parse(target) : {};
      const match = (FIELDS[letter] && ((tx) => tx[FIELDS[letter]] === id)) || (kind && ((tx) => kindOf(tx) === kind));
      done.reports.push({ from, to, match, currency });
    },
  };

  for (const { type, ...fields } of queue) {
    try {
      await handlers[type](fields);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      done.failed.push(error.message);
    }
  }
  done.frozen = await freezeIncome(done.user, incomes, options);
  // Расписание само зависит от бота, поэтому берём его, когда всё уже загружено
  if (planned) require('./scheduler').refreshSchedule();
  return done;
}

module.exports = { perform };
