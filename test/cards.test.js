// Карты на главном экране: свой порядок, цвет и картинка. Вместо хранилища S3 отвечает сам тест
require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

if (!process.env.TEST_DATABASE_URL) {
  test('Карты', { skip: 'не указан TEST_DATABASE_URL' }, () => {});
  return;
}

const { urlOf, person, open } = require('./app');
const config = require('../src/config/default');
const { prisma } = require('../src/database/connection');
const { tidy } = require('../src/core/pictures');
const { sign } = require('../src/core/s3');
const { LANGUAGES } = require('../src/i18n');

const jpeg = (size = 2000) => Buffer.concat([Buffer.from('ffd8ff', 'hex'), crypto.randomBytes(size)]);
const sent = (picture) => `data:image/jpeg;base64,${picture.toString('base64')}`;
const load = async (id) => {
  const res = await fetch(urlOf(`/api/pictures/${id}`));
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
};
const lookOf = ({ accounts }, id) => accounts.find((account) => account.id === id);

test('свой порядок карт, и среди них деньги, данные в долг', async () => {
  const [me, other] = [person(), person()];
  const ids = await open(me, { title: 'Uzcard', balance: 1 }, { title: 'Visa', balance: 2 }, { title: 'Наличные', kind: 'cash', balance: 3 });
  const { debts: [{ id: debt }] } = (await me.post('/debts', { title: 'Жасур', lent: true, amount: 500, currency: 'USD' })).body;
  const [theirs] = Object.values(await open(other, { title: 'Humo', balance: 1 }));
  const places = ({ accounts, debts }) => [...accounts, ...debts].map(({ title, position }) => [title, position]);
  assert.deepEqual(places(await me.state()), [['Uzcard', null], ['Visa', null], ['Наличные', null], ['Жасур', null]]);

  const order = [`a${ids['Наличные']}`, `d${debt}`, `a${ids.Uzcard}`, `a${ids.Visa}`, `a${theirs}`, 'x', 'a', null, 7];
  const { status, body } = await me.put('/cards', { order });
  // основной счёт в списках всегда первый: на него записываем, если другой не назвали
  assert.deepEqual([status, places(body)], [200, [['Uzcard', 2], ['Наличные', 0], ['Visa', 3], ['Жасур', 1]]]);
  assert.deepEqual(places(await other.state()), [['Humo', null]]);
  // новая карта встаёт в конец
  await me.post('/accounts', { title: 'Euro', currency: 'EUR', balance: 1 });
  assert.deepEqual(places(await me.state()).map(([title]) => title), ['Uzcard', 'Наличные', 'Visa', 'Euro', 'Жасур']);
  assert.equal((await me.put('/cards')).status, 200);
});

test('цвет и картинка карты', async () => {
  const [me, other] = [person(), person()];
  const { Uzcard: id } = await open(me, { title: 'Uzcard', balance: 1 });
  const look = (body, who = me) => who.put(`/accounts/${id}/look`, body);
  assert.equal(lookOf((await look({ tone: 4 })).body, id).tone, 4);

  const [first, second] = [jpeg(), jpeg()];
  const { picture } = lookOf((await look({ picture: sent(first) })).body, id);
  const shown = await load(picture);
  assert.deepEqual([shown.status, shown.headers.get('content-type'), shown.headers.get('cache-control')], [200, 'image/jpeg', 'private, max-age=31536000, immutable']);
  assert.ok(shown.bytes.equals(first));
  assert.match(picture, /^[0-9a-f]{32}$/);

  // другая картинка: у неё новый адрес, прежняя больше не нужна
  const next = lookOf((await look({ picture: sent(second) })).body, id).picture;
  await tidy();
  assert.notEqual(next, picture);
  assert.deepEqual([(await load(picture)).status, (await load(next)).bytes.equals(second)], [404, true]);

  for (const bad of ['не картинка', sent(Buffer.from('<svg onload="alert(1)">')), sent(jpeg(701 * 1024))]) {
    assert.deepEqual(await look({ picture: bad }).then(({ status, body }) => [status, body.error]), [400, LANGUAGES.ru.errors.picture]);
  }
  assert.equal((await look({ picture: sent(first) }, other)).status, 404);
  assert.equal(lookOf(await me.state(), id).picture, next);

  // картинку убрали: остался цвет
  const { tone, picture: none } = lookOf((await look({ picture: null })).body, id);
  await tidy();
  assert.deepEqual([tone, none, (await load(next)).status], [4, null, 404]);
});

test('картинка уходит вместе с картой и с долгом', async () => {
  const me = person();
  const { Visa: id } = await open(me, { title: 'Uzcard', balance: 1 }, { title: 'Visa', balance: 2 });
  const { debts: [{ id: debt }] } = (await me.post('/debts', { title: 'Жасур', lent: true, amount: 500, currency: 'USD' })).body;
  const { picture } = lookOf((await me.put(`/accounts/${id}/look`, { picture: sent(jpeg()) })).body, id);
  const lent = (await me.put(`/debts/${debt}/look`, { picture: sent(jpeg()) })).body.debts[0].picture;
  assert.deepEqual([(await load(picture)).status, (await load(lent)).status], [200, 200]);
  await me.del(`/accounts/${id}`);
  await me.del(`/debts/${debt}`);
  await tidy();
  assert.deepEqual([(await load(picture)).status, (await load(lent)).status], [404, 404]);
});

test('хранилище S3: картинки переезжают туда, а пока оно не отвечает, лежат в базе', async () => {
  const files = new Map();
  let isDown = false;
  const storage = http.createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray());
    const time = req.headers['x-amz-date'].replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z');
    const { authorization } = sign(config.s3, req.method, new URL(req.url, `http://${req.headers.host}`), body, new Date(time));
    if (isDown || req.headers.authorization !== authorization) return res.writeHead(isDown ? 503 : 403).end();
    if (req.method === 'PUT') files.set(req.url, body);
    const file = files.get(req.url);
    if (req.method === 'DELETE') files.delete(req.url);
    return res.writeHead(file ? 200 : 404).end(req.method === 'GET' ? file : undefined);
  }).listen(0);
  await new Promise((resolve) => storage.once('listening', resolve));

  const me = person();
  const { Uzcard: id } = await open(me, { title: 'Uzcard', balance: 1 });
  const put = async (picture) => lookOf((await me.put(`/accounts/${id}/look`, { picture: picture && sent(picture) })).body, id).picture;
  const inBase = async (key) => Boolean((await prisma.picture.findUnique({ where: { id: key } }))?.data);
  const pathOf = (key) => `/bucket/janob-soqqa-cards/${key}.jpg`;
  try {
    const [first, second] = [jpeg(), jpeg()];
    // ключи указали уже после того, как появилась картинка
    const old = await put(first);
    config.s3 = { endpoint: `http://127.0.0.1:${storage.address().port}`, bucket: 'bucket', region: 'auto', accessKey: 'key', secretKey: 'secret' };
    await tidy();
    assert.deepEqual([await inBase(old), files.get(pathOf(old))?.equals(first)], [false, true]);
    assert.ok((await load(old)).bytes.equals(first));

    isDown = true;
    const next = await put(second);
    await tidy();
    assert.deepEqual([await inBase(next), (await load(next)).bytes.equals(second)], [true, true]);

    isDown = false;
    await tidy();
    assert.deepEqual([await inBase(next), [...files.keys()]], [false, [pathOf(next)]]);
    assert.ok((await load(next)).bytes.equals(second));

    await put(null);
    await tidy();
    assert.deepEqual([files.size, (await load(next)).status], [0, 404]);
  } finally {
    config.s3 = null;
    storage.close();
  }
});
