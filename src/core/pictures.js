// Картинки на фоне карт. Новая сразу ложится в базу, а оттуда переезжает в хранилище S3, если указаны его ключи
const crypto = require('crypto');
const { prisma } = require('../database/connection');
const config = require('../config/default');
const { InputError } = require('./input');
const s3 = require('./s3');

const MAX_BYTES = 700 * 1024;
const UNUSED = { accountId: null, debtId: null };
const nameOf = (id) => `janob-soqqa-cards/${id}.jpg`;

// Приложение присылает картинку, уже уменьшенную до размеров карты: это всегда JPEG
function readPicture(text) {
  const data = Buffer.from(String(text).replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (data.length > MAX_BYTES || data.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new InputError('picture');
  return data;
}

// owner — { accountId } или { debtId }. Вместо картинки null — убрать прежнюю.
// По id картинку и показываем, поэтому он случайный: чужую не подобрать
async function setPicture(owner, picture) {
  const data = picture && readPicture(picture);
  await prisma.$transaction(async (db) => {
    await db.picture.updateMany({ where: owner, data: UNUSED });
    if (data) await db.picture.create({ data: { ...owner, id: crypto.randomBytes(16).toString('hex'), data } });
  });
  tidy();
}

async function findPicture(id) {
  const found = await prisma.picture.findUnique({ where: { id } });
  if (!found) return null;
  if (found.data) return Buffer.from(found.data);
  return config.s3 && s3.get(nameOf(id));
}

// Ненужные картинки удаляем, остальные переносим в хранилище
async function work() {
  await prisma.picture.deleteMany({ where: { ...UNUSED, data: { not: null } } });
  if (!config.s3) return;
  for (const { id } of await prisma.picture.findMany({ where: UNUSED, select: { id: true } })) {
    await s3.remove(nameOf(id));
    await prisma.picture.deleteMany({ where: { id } });
  }
  for (const { id, data } of await prisma.picture.findMany({ where: { data: { not: null } } })) {
    await s3.put(nameOf(id), Buffer.from(data));
    await prisma.picture.updateMany({ where: { id }, data: { data: null } });
  }
}

// По одному разу за раз. Не вышло — картинки остаются в базе до следующей правки или запуска
let last = Promise.resolve();
function tidy() {
  last = last.then(work).catch((error) => console.error('⚠️  Картинки карт:', error.message));
  return last;
}

module.exports = { readPicture, setPicture, findPicture, tidy };
