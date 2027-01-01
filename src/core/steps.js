// Что помощник сделал, по шагам: «Открыл Visa», «Снял 400 ₺: Продукты», «Теперь Visa: 1 341 $». Их видно по нажатию в чате и в живом разговоре.
// Ничего не придумано: строки складываются из журнала, который ведёт actions.js, пока выполняет, поэтому шаги есть у любого действия
const { BASE, saidOf } = require('./currency');
const { isFrozen, isIncoming } = require('./kinds');
const { plain, aboutLine, entryLine, accountName, accountLine, periodName, nextLine, debtsLeft, lineOf } = require('./messages');
const { nameOf } = require('./persona');
const { namesOf } = require('./places');

const isFemale = ({ assistantVoice }) => assistantVoice === 'female';

// Настройки так, как их назвал бы человек
const SETTINGS = {
  language: (user, t) => t.language,
  currency: (user) => namesOf(user, 'currency').of(user.currency),
  country: (user) => user.country && namesOf(user, 'region').of(user.country),
  assistantName: nameOf,
  assistantVoice: isFemale,
};

// Запомнил целый рассказ — здесь хватит его начала: весь он в профиле
const LONGEST = 120;
const startOf = (text) => (text.length > LONGEST ? `${text.slice(0, LONGEST).replace(/[\s,;:.]+\S*$/, '')}…` : text);

function pageStep({ site, opened, title }, verbs, t) {
  if (opened === undefined) return { did: verbs.reads, what: site, isNow: true };
  return opened ? { did: verbs.opened, what: startOf([site, title].filter(Boolean).join(': ')) } : { did: verbs.failed, what: t.steps.closed(site) };
}

// С чего начинается любой ответ: с чем он сверил эти слова и какие страницы открыл, isNow — ещё открывает. data — то, что он прочитал, см. understand в assistant.js, photos — сколько снимков посмотрел
function lookedSteps(user, { accounts, payments, debts, lent, goals, records, pages = [] }, t, photos) {
  const verbs = t.steps.did(isFemale(user));
  const counts = { photos, accounts: accounts.length, payments: payments.length, debts: debts.length + lent.length, goals: goals.length, records: records.length };
  return [
    { did: verbs.looked, what: t.steps.looked(counts) },
    ...pages.map((page) => pageStep(page, verbs, t)),
  ];
}

// done — что вернул perform, reports — посчитанное по его вопросам, третьим — contextOf из messages.js.
// Возвращает [{ did: 'Снял', what: '400 ₺: Продукты' }, …]
function stepsOf({ user, log }, reports, context) {
  const { fresh, t, today } = context;
  const verbs = t.steps.did(isFemale(user));
  const steps = [];
  const add = (verb, what) => steps.push({ did: verbs[verb], what });
  const addLine = (verb, html) => add(verb, plain(html));

  const touched = new Set(); // счета, на которых что-то изменилось
  const touch = (...rows) => rows.flatMap((row) => [row?.accountId, row?.fromId, row?.toId]).filter(Boolean).forEach((id) => touched.add(id));
  const accountOf = (id) => fresh.account.find((account) => account.id === id);
  let open = null; // счёт, с которым он сейчас работает
  const openAccount = (id) => {
    if (open !== id && accountOf(id)) add('opened', accountName(accountOf(id)));
    touched.add(id);
    open = id;
  };
  const placeOf = ({ account }) => (account ? accountName(account) : t.steps.nowhere);

  const paid = []; // записи, которыми закрыт срок платежа
  const aboutDebts = []; // и те, от которых изменились долги
  const newDebts = new Set();
  const counted = [...reports];

  const writers = {
    added(name, row) {
      addLine('added', lineOf([name, row], context));
      if (name === 'debt') newDebts.add(row.id);
      if (name !== 'account') return;
      touched.add(row.id);
      open = row.id;
    },
    record(tx) {
      aboutDebts.push(tx);
      if (tx.payment && tx.paymentDue) paid.push(tx);
      if (!tx.accountId) {
        const line = plain(entryLine(tx, t, today));
        add('wrote', tx.outside ? t.steps.outside(line) : line);
        return;
      }
      openAccount(tx.accountId);
      const { amount, currency, note } = saidOf(tx);
      const own = tx.currency || BASE;
      const sum = `${t.money(amount, currency)}${currency === own ? '' : ` (${t.money(tx.value, own)})`}`;
      addLine((isFrozen(tx) && 'froze') || (isIncoming(tx) ? 'put' : 'took'), `${sum}: ${aboutLine({ ...tx, note }, t, today)}`);
    },
    changed(name, row, old) {
      const isRecord = name === 'record';
      // ответил, куда пришли деньги: теперь они там
      if (isRecord && row.accountId && !old.accountId) {
        writers.record(row);
        return;
      }
      const place = isRecord && row.accountId !== old.accountId ? `, ${placeOf(row)} (${t.was(placeOf(old))})` : '';
      const isOver = row.doneAt || (name === 'debt' && fresh.debt.find(({ id }) => id === row.id)?.closedAt);
      add(isOver ? 'marked' : 'changed', plain(lineOf([name, row, old], context)) + place);
      touch(row, old);
      if (isRecord) aboutDebts.push(row);
      if (isRecord && row.paymentDue && row.paymentId !== old.paymentId) paid.push(row);
      if (name === 'account') open = row.id;
    },
    removed(name, row) {
      addLine('removed', lineOf([name, row], context));
      touch(row);
      if (name === 'record') aboutDebts.push(row);
    },
    moved(transfer) {
      addLine('moved', lineOf(['transfer', transfer], context));
      touch(transfer);
      open = null;
    },
    balance: openAccount,
    shared(debtId, { amount, currency }) {
      add('shared', t.steps.share(fresh.debt.find(({ id }) => id === debtId)?.title, t.money(amount, currency)));
      aboutDebts.push({ debtId });
    },
    unfroze({ title, currency }, { back, records }) {
      add('unfroze', `${title}: ${t.money(back, currency)}`);
      touch(...records);
    },
    ordered(goals) {
      add('ordered', t.steps.goals(goals.filter(({ doneAt }) => !doneAt).map(({ title }) => title).join(', ')));
    },
    counted() {
      const { from, to, kind, currency, part, rows, income, spent, titles, sources } = counted.shift();
      const about = part && (t.kinds[kind] || [...titles, ...sources][0]?.title);
      const sums = [[t.income, income], [t.spent, spent]].filter(([, sum]) => sum !== null).map(([name, sum]) => `${name.toLowerCase()} ${t.money(sum, currency)}`);
      add('counted', `${[periodName(from, to, today, t), about].filter(Boolean).join(', ')}: ${rows.length ? sums.join(', ') : t.steps.empty}`);
    },
    converted({ amount, from, result, to }) {
      add('counted', amount === undefined ? t.steps.all(t.money(result, to)) : `${t.money(amount, from)} = ${t.money(result, to)}`);
    },
    remembered: (text) => add('remembered', startOf(text)),
    forgot: (text) => add('forgot', startOf(text)),
    set: (keys) => keys.forEach((key) => add('set', t.steps.set[key](SETTINGS[key] ? SETTINGS[key](user, t) : user[key]))),
    toppedUp: (left) => left !== null && add('marked', t.steps.credit(t.money(left, 'USD'))),
    failed(key) {
      // сумму, которую не назвали, он спросит сам
      if (key !== 'amount') add('failed', t.errors[key]);
    },
  };
  for (const [what, ...about] of log) writers[what](...about);

  // Что из этого вышло: когда платить теперь, сколько осталось по долгам и сколько на счетах
  for (const tx of paid) {
    const next = nextLine(tx, t);
    if (next) addLine('marked', next);
    else if (tx.payment.period !== 'once') add('marked', t.steps.over(tx.payment.title)); // разовый и так больше не ждёт
  }
  for (const left of debtsLeft(fresh.debt.filter(({ id }) => !newDebts.has(id)), aboutDebts, t)) addLine('marked', left);
  for (const account of [...touched].map(accountOf).filter(Boolean)) addLine('now', accountLine(account, t));
  return steps;
}

module.exports = { lookedSteps, stepsOf };
