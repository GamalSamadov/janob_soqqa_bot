// Куда отнести запись из чата: «аренда дома 3 млн», «бензин 120к», «отложил 500к на MacBook»
const { KINDS } = require('./kinds');
const { LANGUAGES } = require('../i18n');
const h = require('./helpers');

function matchTitle(note, title, same) {
  const words = h.wordsOf(note);
  const parts = h.wordsOf(title);
  const found = parts.filter((part) => words.some((word) => same(word, part))).length;
  return { found, full: found > 0 && found === parts.length };
}

// Лучшее совпадение, только если оно одно: «аренда» не выбирает между домом и машиной
function pickOnly(items, note, fits = () => true, same = h.sameWord) {
  const hits = items
    .map((item) => ({ item, ...matchTitle(note, item.title, same) }))
    .filter((hit) => hit.found && fits(hit.item, hit.full))
    .sort((a, b) => b.found - a.found);
  return hits.length && hits[0].found > (hits[1]?.found || 0) ? hits[0].item : null;
}

// Сумма должна быть похожа на платёж, иначе «обед дома 45к» закроет аренду дома
function looksLikePayment(amount, currency) {
  return (payment, full) => {
    if (currency && currency !== payment.currency) return false;
    const ratio = amount / payment.amount;
    return full ? ratio >= 0.5 && ratio <= 2 : ratio >= 0.8 && ratio <= 1.2;
  };
}

// ── Счёт: «300$ на фоп», «с карты», «наличными» ──
const CASH = /^(нал|налом|наличн[а-я]*|кэш|naqd[a-z]*)$/;
const CARD = /^(карт(а|у|ы|е|ой|очк[а-я]*)|karta[a-z]*)$/;

// uzcarddan, fopga: у узбекских слов длинные окончания
const isAbout = (word, part) => h.sameWord(word, part) || (part.length > 2 && word.startsWith(part));

function pickAccount(accounts, note, currency) {
  const named = pickOnly(accounts, note, undefined, isAbout);
  if (named) return named;
  const words = h.wordsOf(note);
  const kind = (words.some((word) => CASH.test(word)) && 'cash') || (words.some((word) => CARD.test(word)) && 'card');
  const hits = accounts.filter((account) => account.kind === kind && (!currency || account.currency === currency));
  return hits.length === 1 ? hits[0] : null;
}

// Слова о счёте к самой записи не относятся: «зарплата на карту» — это просто «зарплата»
function withoutAccount(note, { title }) {
  const parts = h.wordsOf(title);
  const isAccount = (word) => CASH.test(word) || CARD.test(word) || parts.some((part) => isAbout(word, part));
  const words = note.split(' ');
  return words
    .filter((word, i) => {
      const next = (words[i + 1] || '').toLowerCase();
      return !isAccount(word.toLowerCase()) && !(/^(на|с|со|из|в)$/i.test(word) && isAccount(next));
    })
    .join(' ');
}

// ── Долги: «отдал Акмалю 200$», «Akmalga qarz 500 ming» ──
const REPAID = /^(долг[а-я]*|верн[а-я]*|возврат[а-я]*|отда[а-я]*|погас[а-я]*|qarz[a-z]*|qaytar[a-z]*|berdi[a-z]*|berishdi|to'ladim)$/;

// Кроме слов о возврате в сообщении должно быть только имя: «Акмалю на день рождения» — это не долг
function pickDebt(debts, note) {
  const words = h.wordsOf(note);
  const rest = words.filter((word) => !REPAID.test(word));
  if (!rest.length) return words.length && debts.length === 1 ? debts[0] : null;
  const hits = debts
    .map((debt) => ({ debt, parts: h.wordsOf(debt.title) }))
    .filter(({ parts }) => rest.every((word) => parts.some((part) => isAbout(word, part))));
  // «Акмаль» важнее, чем «Акмаль сосед», а из одинаковых — тот, который отдавать раньше
  return hits.sort((a, b) => a.parts.length - b.parts.length)[0]?.debt || null;
}

// ── «Жасур вернул 50$»: отдали нам ──
const THEY = /^(вернули|отдали|qaytardi(lar)?|qaytarishdi|berdi(lar)?|berishdi)$/;
const GAVE_BACK = /^(вернула?|отдала?)$/;

// Без плюса у суммы имя должно стоять как в названии: «вернул Жасуру» — это уже наш долг
function pickDebtor({ debts, lent }, note, income) {
  const debtor = pickDebt(lent, note);
  if (!debtor || income) return debtor;
  const words = h.wordsOf(note);
  if (h.wordsOf(debtor.title).some((part) => words.includes(part))) return words.some((word) => THEY.test(word) || GAVE_BACK.test(word)) ? debtor : null;
  return !debts.length && words.some((word) => THEY.test(word)) && words.every((word) => REPAID.test(word)) ? debtor : null;
}

// «занял у Акмаля 2 млн», «дал Акмалю в долг» — это новый долг, а не расход. По правилам его не завести: имя стоит не в том падеже
const has = (text, ...patterns) => patterns.every((pattern) => pattern.test(h.sameQuotes(text).toLowerCase()));

function isBorrowing(text) {
  return has(text, /(^|\s)(занял|одолжил)[аи]?\s+у\s/) || has(text, /(^|\s)(в долг|взаймы)/, /взял/) || has(text, /(^|\s)qarz/, /(^|\s)oldim/);
}

// «занял место» — не долг, а «qarzni berdim» — возврат своего
function isLending(text) {
  return has(text, /(^|\s)одолжил[аи]?\s+(?!у\s)/) || /(^|\s)[Зз]анял[аи]?\s+[А-ЯЁA-Z]/.test(text)
    || has(text, /(^|\s)(в долг|взаймы)/, /(^|\s)дал[аи]?(\s|$)/) || has(text, /(^|\s)(qarz|qarzga(\s.*)?)\s+ber/);
}

// «заработал 300$», «получил аванс», «kartaga 2 mln tushdi»: это доход и без плюса перед суммой
const EARNED = /^(заработал[аи]?|получил[аи]?|поступил[аои]?|пришло|заплатили|topdi[mk]|tushdi)$/;

// Слова, которых нет в названии: «бензин» для категории «Бензин» повторять незачем
function extraWords(note, title, keywords = []) {
  const parts = h.wordsOf(title);
  return h.wordsOf(note).filter((word) => !parts.some((part) => h.sameWord(word, part)) && !keywords.some((k) => word.startsWith(k)));
}

// book — { accounts, categories, payments, debts, lent, goals } пользователя: только открытые долги и цели.
// expected: true — ждём доход, false — расход, undefined — решаем по словам
function classify({ amount, currency, note: text, sign }, book, expected) {
  const account = pickAccount(book.accounts, text, currency);
  const note = account ? withoutAccount(text, account) : text;
  const isEarned = h.wordsOf(note).some((word) => EARNED.test(word)) || undefined;
  const income = sign === '+' ? true : expected ?? (sign === '-' ? false : isEarned);
  const saving = book.categories.filter((c) => c.kind === 'goal').flatMap(h.keywordsOf);
  const entry = (kind, title, fields) => ({
    kind,
    amount,
    currency,
    accountId: account?.id,
    note: extraWords(note, title, kind === 'goal' ? saving : []).length ? note : '',
    ...fields,
  });

  const debtor = income !== false && pickDebtor(book, note, income);
  if (debtor) return { kind: 'returned', debtId: debtor.id, amount, currency, accountId: account?.id };
  if (!income) {
    const payment = pickOnly(book.payments, note, looksLikePayment(amount, currency));
    if (payment) return entry('fixed', payment.title, { paymentId: payment.id, due: payment.nextDue, currency: payment.currency });
    const debt = pickDebt(book.debts, note);
    if (debt) return { kind: 'debt', debtId: debt.id, amount, currency, accountId: account?.id };
    // «на MacBook 500к» — в цель, а «мойка машины 50к» — нет, даже если копим на машину
    const goal = pickOnly(book.goals, note, (item) => !extraWords(note, item.title, saving).length);
    if (goal) return entry('goal', goal.title, { goalId: goal.id });
  }

  const pool = book.categories.filter((c) => (income ? c.type === 'INCOME' : !(income === false && c.type === 'INCOME')));
  const category = h.detectCategory(note, pool) || h.fallbackCategory(pool, income ? 'INCOME' : 'EXPENSE');
  const kind = KINDS[category?.kind] ? category.kind : income ? 'income' : 'extra';

  if (kind === 'goal') {
    const goal = pickOnly(book.goals, note) || (book.goals.length === 1 ? book.goals[0] : null);
    if (goal) return entry(kind, goal.title, { goalId: goal.id });
  }
  // benzin — это уже «Бензин», повторять в комментарии незачем
  const names = Object.values(LANGUAGES).map((t) => t.names[category?.name] || category?.name || '');
  return entry(kind, names.join(' '), { categoryId: category?.kind === kind ? category.id : null });
}

function classifyAll(entries, book, expected) {
  let { payments } = book;
  return entries.map((item) => {
    const input = classify(item, { ...book, payments }, expected);
    // один платёж дважды в одном сообщении не закрываем
    payments = payments.filter((p) => p.id !== input.paymentId);
    return input;
  });
}

module.exports = { classifyAll, pickAccount, isBorrowing, isLending };
