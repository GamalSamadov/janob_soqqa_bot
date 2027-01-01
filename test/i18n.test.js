// Тексты: у языков один и тот же набор, а подписи дней читаются по-человечески
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LANGUAGES, textsFor, languageOf } = require('../src/i18n');

const { ru, uz } = LANGUAGES;

// «kinds.income: string», «hello: function/1»
function shapeOf(texts, prefix = '') {
  return Object.entries(texts).flatMap(([key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) return shapeOf(value, `${prefix}${key}.`);
    return [`${prefix}${key}: ${typeof value}${typeof value === 'function' ? `/${value.length}` : ''}`];
  }).filter((line) => !line.startsWith('names.')).sort();
}

test('бот: у русского и узбекского одинаковый набор текстов', () => {
  assert.deepEqual(shapeOf(uz), shapeOf(ru));
  assert.deepEqual(shapeOf(uz.steps.did()), shapeOf(ru.steps.did()));
});

test('приложение: у русского и узбекского одинаковый набор текстов', async () => {
  const load = async (name) => (await import(path.join(__dirname, '../mini-app/src/i18n', `${name}.js`))).default;
  assert.deepEqual(shapeOf(await load('uz')), shapeOf(await load('ru')));
});

test('общие категории переведены все', () => {
  const seed = fs.readFileSync(path.join(__dirname, '../prisma/seed.js'), 'utf8');
  const names = [...seed.matchAll(/name: '([^']+)'/g)].map((match) => match[1]);
  assert.equal(names.length, 20);
  assert.deepEqual(names.filter((name) => !uz.names[name]), []);
});

test('каждой ошибке есть текст', () => {
  const files = fs.readdirSync(path.join(__dirname, '../src'), { recursive: true }).filter((file) => file.endsWith('.js'));
  const code = files.map((file) => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')).join('\n');
  const thrown = [...code.matchAll(/new (?:Input|Ai)Error\(([^)]*)\)/g)].flatMap((match) => [...match[1].matchAll(/'(\w+)'/g)].map((key) => key[1]));
  assert.ok(thrown.length > 20);
  assert.deepEqual([...new Set(thrown)].filter((key) => !ru.errors[key]), []);
});

test('дни и суммы на двух языках', () => {
  const due = (t) => ['2026-12-30', '2026-12-31', '2026-12-28', '2026-12-29', '2027-01-05'].map((day) => t.due(day, '2026-12-30'));
  assert.deepEqual(due(ru), ['сегодня', 'завтра', 'просрочен на 2 дня', 'просрочен на 1 день', '5 января']);
  assert.deepEqual(due(uz), ['bugun', 'ertaga', '2 kun kechikdi', '1 kun kechikdi', '5-yanvar']);
  // без года такой день приняли бы за ближайший
  assert.deepEqual([ru, uz].map((t) => [t.due('2028-01-05', '2026-12-30'), t.when('2025-12-30', '2026-12-30')]), [['5 января 2028', '30 декабря 2025'], ['2028-yil 5-yanvar', '2025-yil 30-dekabr kuni']]);
  assert.deepEqual([ru.month('2026-12-01'), uz.month('2026-12-01')], ['Декабрь', 'Dekabr']);
  assert.deepEqual([ru.money(1500000), uz.money(1500000), ru.money(12.5, 'USD')], ['1 500 000 сум', '1 500 000 so‘m', '12,50 $']);
  assert.deepEqual([languageOf('uz'), languageOf('ru'), languageOf('en'), languageOf()], ['uz', 'ru', 'ru', 'ru']);
  assert.equal(textsFor('de'), ru);
});
