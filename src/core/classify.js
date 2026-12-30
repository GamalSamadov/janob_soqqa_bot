// Куда отнести запись из чата: «аренда дома 3 млн», «бензин 120к», «отложил 500к на MacBook»
const { KINDS } = require('./kinds');
const h = require('./helpers');

function matchTitle(note, title) {
  const words = h.wordsOf(note);
  const parts = h.wordsOf(title);
  const found = parts.filter((part) => words.some((word) => h.sameWord(word, part))).length;
  return { found, full: found > 0 && found === parts.length };
}

// Лучшее совпадение, только если оно одно: «аренда» не выбирает между домом и машиной
function pickOnly(items, note, fits = () => true) {
  const hits = items
    .map((item) => ({ item, ...matchTitle(note, item.title) }))
    .filter((hit) => hit.found && fits(hit.item, hit.full))
    .sort((a, b) => b.found - a.found);
  return hits.length && hits[0].found > (hits[1]?.found || 0) ? hits[0].item : null;
}

// Сумма должна быть похожа на платёж, иначе «обед дома 45к» закроет аренду дома
function looksLikePayment(amount) {
  return (payment, full) => {
    const ratio = amount / payment.amount;
    return full ? ratio >= 0.5 && ratio <= 2 : ratio >= 0.8 && ratio <= 1.2;
  };
}

// Слова, которых нет в названии: «бензин» для категории «Бензин» повторять незачем
function extraWords(note, title, keywords = []) {
  const parts = h.wordsOf(title);
  return h.wordsOf(note).filter((word) => !parts.some((part) => h.sameWord(word, part)) && !keywords.some((k) => word.startsWith(k)));
}

// book — { categories, payments, goals } пользователя.
// expected: true — ждём доход, false — расход, undefined — решаем по словам
function classify({ amount, note, sign }, book, expected) {
  const income = sign === '+' ? true : expected ?? (sign === '-' ? false : undefined);
  const saving = book.categories.filter((c) => c.kind === 'goal').flatMap(h.keywordsOf);
  const entry = (kind, title, fields) => ({
    kind,
    amount,
    note: extraWords(note, title, kind === 'goal' ? saving : []).length ? note : '',
    ...fields,
  });

  if (!income) {
    const payment = pickOnly(book.payments, note, looksLikePayment(amount));
    if (payment) return entry('fixed', payment.title, { paymentId: payment.id, due: payment.nextDue });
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
  return entry(kind, category?.name || '', { categoryId: category?.kind === kind ? category.id : null });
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

module.exports = { classifyAll };
