// Хранилище S3, например Cloudflare R2: положить файл, взять его и удалить
const crypto = require('crypto');
const config = require('../config/default');

const TIMEOUT_MS = 15000;

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();

// Подпись запроса: https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
function sign({ accessKey, secretKey, region }, method, url, body = '', now = new Date()) {
  const time = now.toISOString().replace(/[-:]|\.\d+/g, ''); // 20270101T000000Z
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const hash = sha256(body);
  const headers = { host: url.host, 'x-amz-content-sha256': hash, 'x-amz-date': time };
  const names = Object.keys(headers).join(';');
  const request = [method, url.pathname, url.searchParams, ...Object.entries(headers).map((pair) => pair.join(':')), '', names, hash].join('\n');
  const key = scope.split('/').reduce((last, part) => hmac(last, part), `AWS4${secretKey}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n')).toString('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope},SignedHeaders=${names},Signature=${signature}` };
}

async function call(method, name, body) {
  const { endpoint, bucket } = config.s3;
  const url = new URL(`${endpoint}/${bucket}/${name}`);
  const response = await fetch(url, { method, body, headers: sign(config.s3, method, url, body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok && response.status !== 404) throw new Error(`хранилище S3 ответило ${response.status}`);
  return response;
}

async function put(name, data) {
  const { status } = await call('PUT', name, data);
  if (status === 404) throw new Error('в хранилище S3 нет такого бакета');
}

async function get(name) {
  const response = await call('GET', name);
  return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
}

async function remove(name) {
  await call('DELETE', name);
}

module.exports = { sign, put, get, remove };
