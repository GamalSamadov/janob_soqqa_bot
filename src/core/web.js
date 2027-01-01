// Чужая страница из интернета: скачать и достать из неё текст. Открываем только то, что открыл бы любой посторонний:
// рядом с сервером живут база и другие программы, и по ссылке к ним попасть нельзя
const dns = require('dns');
const http = require('http');
const https = require('https');
const { BlockList } = require('net');

const PATIENCE_MS = 6000;
const MOST_BYTES = 4 * 1024 * 1024;
const MOST_HOPS = 5;
const MOST_SCRIPTS = 3;
// Столько знаков хватает, чтобы понять, о чём страница: остальное в ней — уже повторы и комментарии
const MOST_TEXT = 24000;
const MOST_DATA = 6000;
const MOST_ABOUT = 30;
const MOST_LINKS = 40;
const LONGEST_PATH = 200;
// Глубже теги вкладывают только для того, чтобы на такой странице всё зависло: дальше её не читаем
const DEEPEST = 5000;
const PART = 64 * 1024;
// Слов меньше — значит, страницу рисует сам браузер, и в разметке её ещё нет
const LEAST_TEXT = 200;

// ── Куда можно ─────────────────────────────────────────────────
// Адреса внутри сервера и домашних сетей, служебные и придуманные для примеров. У IPv6 весь интернет — в 2000::/3
const INSIDE = new BlockList();
const OUTSIDE = new BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
].forEach(([net, prefix]) => INSIDE.addSubnet(net, prefix));
[['2001::', 23], ['2001:db8::', 32], ['2002::', 16]].forEach(([net, prefix]) => INSIDE.addSubnet(net, prefix, 'ipv6'));
OUTSIDE.addSubnet('2000::', 3, 'ipv6');

const isOutside = ({ address, family }) => (family === 6 ? OUTSIDE.check(address, 'ipv6') && !INSIDE.check(address, 'ipv6') : !INSIDE.check(address));

// Только имя сайта, без номеров, паролей и чужих портов
const isSite = ({ protocol, hostname, port, username, password }) => /^https?:$/.test(protocol) && /\.[a-z][a-z\d-]*$/.test(hostname) && !port && !username && !password;

// Имя сайта может указывать и внутрь сервера, поэтому соединяемся ровно с тем адресом, который проверили
function lookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (error, found = []) => {
    if (error || !found.length || !found.every(isOutside)) done(error || new Error('сайт не из интернета'));
    else if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });
}

// ── Скачать ────────────────────────────────────────────────────
// Представляемся честно, а сжатие не просим: страница и так невелика
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; LinkReader/1.0)', Accept: 'text/html,text/plain,text/csv,application/json;q=0.9,*/*;q=0.5', 'Accept-Language': 'ru,uz;q=0.9,en;q=0.8', 'Accept-Encoding': 'identity' };

const request = (url, signal) => new Promise((resolve, reject) => {
  const { get } = url.protocol === 'https:' ? https : http;
  get(url, { lookup, signal, headers: HEADERS, agent: false }, resolve).on('error', reject);
});

function wordsIn(bytes, type) {
  const [, charset = 'utf-8'] = /charset=["']?([\w-]+)/i.exec(type) || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString('latin1')) || [];
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString();
  }
}

// Вернёт { url, type, body }: url — где в итоге оказались, body — пусто, если это не текст или страницу не отдали
async function download(address, signal) {
  let url = new URL(address);
  for (let hop = 0; hop <= MOST_HOPS; hop += 1) {
    if (!isSite(url)) throw new Error('это не сайт');
    const response = await request(url, signal);
    const { statusCode: status, headers: { location, 'content-type': type = '', 'content-encoding': packed } } = response;
    try {
      if (status >= 300 && status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      if (status !== 200 || packed || !/^(text\/|application\/(json|xhtml|javascript))/i.test(type)) return { url, type, body: '' };
      const parts = [];
      let size = 0;
      for await (const part of response) {
        parts.push(part);
        size += part.length;
        if (size > MOST_BYTES) break;
      }
      return { url, type, body: wordsIn(Buffer.concat(parts), type) };
    } finally {
      response.destroy();
    }
  }
  throw new Error('слишком много переходов');
}

// ── Прочитать ──────────────────────────────────────────────────
const UNSEEN = new Set(['script', 'style', 'noscript', 'template', 'svg', 'select', 'iframe']);
// Между этими слова идут в одну строку, а внутри первых — ещё и без пробела
const SAME_WORD = new Set(['b', 'em', 'font', 'i', 'mark', 'strong', 'u']);
const SAME_LINE = new Set(['a', 'abbr', 'bdi', 'code', 'del', 'ins', 'label', 's', 'small', 'span', 'sub', 'sup', 'time']);
const CELL = new Set(['td', 'th']);
const gapAt = (name) => (SAME_WORD.has(name) ? '' : (SAME_LINE.has(name) && ' ') || '\n');
// Из служебного в странице пригодится то, чем она описывает себя другим программам: название, цена, автор
const TELLING = /title|description|price|currency|availability|author|published/i;

const tidy = (text) => text.split('\n').map((line) => line.replace(/\s+/g, ' ').replace(/^( \|)+ ?| (\| )*$/g, '').trim()).filter((line, i, lines) => line && line !== lines[i - 1]).join('\n');

// Вернёт { text, about, links, scripts }: about — как страница описывает себя, links — другие страницы этого сайта, scripts — её код
async function readHtml(html, url) {
  const { Parser } = await import('htmlparser2'); // через require его берёт не всякий Node 22
  const text = [];
  const about = new Map();
  const links = new Map();
  const scripts = [];
  let data = '';
  let depth = 0;
  let unseen = 0; // сколько раз мы сейчас внутри того, чего на экране не видно
  let isData = false;
  let link = null;
  const parser = new Parser({
    onopentag(name, { type = '', src, href, content, property, name: key = property, itemprop = key }) {
      depth += 1;
      if (UNSEEN.has(name)) unseen += 1;
      if (name === 'script') {
        isData = /ld\+json/i.test(type);
        if (src) scripts.push(src);
      } else if (name === 'meta' && content && about.size < MOST_ABOUT && TELLING.test(itemprop) && ![...about.values()].includes(content)) {
        about.set(itemprop, content);
      } else if (name === 'a' && href) {
        link = { href, at: text.length };
      }
      text.push(CELL.has(name) ? ' | ' : gapAt(name));
    },
    ontext(words) {
      if (isData) data += words;
      else if (!unseen) text.push(words);
    },
    onclosetag(name) {
      depth -= 1;
      if (UNSEEN.has(name)) unseen -= 1;
      if (name === 'script') isData = false;
      if (name === 'a' && link) {
        const words = text.slice(link.at).join('').replace(/\s+/g, ' ').trim();
        const page = URL.parse(link.href, url);
        if (words && page?.host === url.host && page.pathname !== url.pathname && page.pathname.length < LONGEST_PATH && !links.has(page.pathname)) links.set(page.pathname, words.slice(0, 60));
        link = null;
      }
      if (!CELL.has(name)) text.push(gapAt(name));
    },
  });
  for (let at = 0; at < html.length && depth < DEEPEST; at += PART) parser.write(html.slice(at, at + PART));
  parser.end();
  return {
    text: tidy(text.join('')),
    about: [[...about].map((pair) => pair.join(': ')).join('\n'), data.replace(/\s+/g, ' ')].filter(Boolean).map((part) => part.slice(0, MOST_DATA)).join('\n'),
    links: [...links].slice(0, MOST_LINKS).map(([path, words]) => `${words}: ${path}`),
    scripts,
  };
}

// Страницу рисует сам браузер, и слова лежат в её коде, вперемешку со служебными. Слова самого сайта — в конце, после чужих библиотек
const LONGEST = 600;
const AFTER = /^[,)\]}:;+=?.&|<>!]/; // так код продолжается после закрывающей кавычки
const PHRASE = /\p{L}{2,}[\s,.!?-]+\p{L}/u;
const PRICE = /\d\s?(\p{Sc}|so.?m\b|сум|руб|грн|лир|usd|uzs)|\p{Sc}\s?\d/iu;
const CODE = /[a-z][-:/_.][a-z\d[]|\d(px|r?em|v[hw]|m?s|deg|fr)\b/i;
const isForPeople = (line) => (PHRASE.test(line) || PRICE.test(line)) && !/[{}<>=;|\\]/.test(line) && line.split(' ').filter((word) => CODE.test(word)).length * 2 <= line.split(' ').length;

function quotedIn(code) {
  const found = [];
  for (let at = 0; at < code.length; at += 1) {
    const quote = code[at];
    if (quote !== '"' && quote !== "'" && quote !== '`') continue;
    let end = at + 1;
    while (end - at <= LONGEST && end < code.length && code[end] !== quote) end += code[end] === '\\' ? 2 : 1;
    if (code[end] !== quote) continue; // это апостроф внутри слова
    const line = code.slice(at + 1, end);
    found.push(line);
    // приняли закрывающую кавычку за открывающую — начинаем с неё заново
    at = AFTER.test(line) ? end - 1 : end;
  }
  return found;
}

const readScript = (code) => [...new Set(quotedIn(code).map((line) => line.replace(/\\n/g, ' ').trim()).filter(isForPeople))].join('\n').slice(-MOST_TEXT);

// Что написано на странице. Вернёт { url, text, isCode }: url — где в итоге оказались, text пуст, если прочитать не вышло, isCode — это слова из кода страницы
async function readPage(address) {
  const signal = AbortSignal.timeout(PATIENCE_MS);
  const { url, type, body } = await download(address, signal);
  if (!/html/i.test(type)) return { url: url.href, text: body.slice(0, MOST_TEXT) };
  const { text, about, links, scripts } = await readHtml(body, url);
  if (text.length >= LEAST_TEXT || !scripts.length) {
    return { url: url.href, text: [about, text.slice(0, MOST_TEXT), links.length && `Другие страницы этого сайта:\n${links.join('\n')}`].filter(Boolean).join('\n\n') };
  }
  const own = scripts.map((src) => URL.parse(src, url)).filter((script) => script?.host === url.host).slice(0, MOST_SCRIPTS);
  const codes = await Promise.all(own.map((script) => download(script.href, signal).then((file) => readScript(file.body)).catch(() => '')));
  const code = codes.filter(Boolean).join('\n').slice(-MOST_TEXT);
  return { url: url.href, text: [about, text, code].filter(Boolean).join('\n\n'), isCode: Boolean(code) };
}

module.exports = { isSite, isOutside, readPage };
