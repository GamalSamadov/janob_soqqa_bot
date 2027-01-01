// Что помощник помнит о человеке. Суммы, долги и траты сюда не попадают: они и так записаны
const Fact = require('../models/Fact');
const { InputError, readText } = require('./input');

// О чём: кто ему платит, какое у него дело, кто есть кто, чего хочет, о чём договорились
const ABOUT = ['income', 'business', 'people', 'plans', 'habits', 'other'];
const MOST = 100;
const LONGEST = 1000;

// С id исправляет то, что уже запомнено. Возвращает то, что запомнил, а если он это и так знает — null
async function remember(user, { id, about, text }) {
  const fact = { about: ABOUT.includes(about) ? about : 'other', text: readText(text, LONGEST) };
  if (!fact.text) return null;
  if (id && (await Fact.update(user.id, id, fact))) return fact.text;
  const facts = await Fact.listByUser(user.id);
  if (facts.some((old) => old.text === fact.text)) return null;
  // места больше нет — уходит самое старое
  if (facts.length >= MOST) await Fact.remove(user.id, facts[0].id);
  return (await Fact.create({ ...fact, userId: user.id })).text;
}

// Поправили руками в профиле. Стёрли всё — значит, забыть
async function correct(user, id, text) {
  const fact = { text: readText(text, LONGEST) };
  if (!fact.text) await forget(user, id);
  else if (!(await Fact.update(user.id, Number(id) || 0, fact))) throw new InputError('fact', 404);
}

// Возвращает то, что забыл
async function forget(user, id) {
  const fact = (await Fact.listByUser(user.id)).find((known) => known.id === Number(id));
  if (!fact) throw new InputError('fact', 404);
  await Fact.remove(user.id, fact.id);
  return fact.text;
}

module.exports = { ABOUT, remember, correct, forget };
