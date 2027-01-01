// Что помощник помнит о человеке. Суммы, долги и траты сюда не попадают: они и так записаны
const Fact = require('../models/Fact');
const { InputError, readText } = require('./input');

// О чём: кто ему платит, какое у него дело, кто есть кто, чего хочет, о чём договорились
const ABOUT = ['income', 'business', 'people', 'plans', 'habits', 'other'];
const MOST = 100;
const LONGEST = 600;

// С id исправляет то, что уже запомнено
async function remember(user, { id, about, text }) {
  const fact = { about: ABOUT.includes(about) ? about : 'other', text: readText(text, LONGEST) };
  if (!fact.text) return;
  if (id && (await Fact.update(user.id, id, fact))) return;
  const facts = await Fact.listByUser(user.id);
  if (facts.some((old) => old.text === fact.text)) return;
  // места больше нет — уходит самое старое
  if (facts.length >= MOST) await Fact.remove(user.id, facts[0].id);
  await Fact.create({ ...fact, userId: user.id });
}

// Поправили руками в профиле. Стёрли всё — значит, забыть
async function correct(user, id, text) {
  const fact = { text: readText(text, LONGEST) };
  if (!fact.text) await forget(user, id);
  else if (!(await Fact.update(user.id, Number(id) || 0, fact))) throw new InputError('fact', 404);
}

async function forget(user, id) {
  if (!(await Fact.remove(user.id, Number(id) || 0))) throw new InputError('fact', 404);
}

module.exports = { ABOUT, remember, correct, forget };
