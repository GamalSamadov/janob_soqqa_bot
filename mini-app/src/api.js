import { t } from './i18n';
import { initData } from './telegram';

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const PARTS = 'application/x-ndjson';

// Записанный голос уходит как есть, остальное — JSON. isLast — дойдёт, даже если приложение в этот момент закрывают, inParts — ответ нужен по частям
async function send(method, path, body, period, { isLast = false, inParts = false } = {}) {
  const isFile = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api/client${path}${period ? `?${new URLSearchParams(period)}` : ''}`, {
      method,
      keepalive: isLast,
      headers: {
        'Content-Type': isFile ? body.type : 'application/json',
        Authorization: `tma ${initData}`,
        ...(inParts && { Accept: PARTS }),
        'X-Timezone': timezone,
        'ngrok-skip-browser-warning': '1',
      },
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error(t.offline);
  }
  if (response.ok) return response;
  throw refusal(await response.json().catch(() => null));
}

const refusal = (data) => Object.assign(new Error(data?.error || t.noAnswer), { url: data?.url });

// Что сказать о том, что не вышло. url — где это исправить
export const problemOf = ({ message, url }) => ({ text: message, url });

// Каждая строка — часть ответа, последняя — он сам
async function readParts(response, onPart) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(rest);
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
    rest = lines.pop();
    lines.forEach((line) => onPart(JSON.parse(line)));
  }
}

// Сервер на любой запрос отвечает всем, что нужно экрану. period — за какие месяцы: { month, until }, оба YYYY-MM.
// onPart — показать то, что известно раньше всего ответа
export async function request(method, path, body, period, onPart) {
  const response = await send(method, path, body, period, { inParts: Boolean(onPart) });
  const data = await (onPart ? readParts(response, onPart) : response.json()).catch(() => null);
  if (!data || data.error) throw refusal(data);
  return data;
}

export async function requestSound(...args) {
  return (await send(...args)).arrayBuffer();
}

// Сообщить и не ждать, что ответят
export const tell = (path, body) => send('POST', path, body, undefined, { isLast: true }).catch(() => {});
