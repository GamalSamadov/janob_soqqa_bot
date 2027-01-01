import { t } from './i18n';
import { initData } from './telegram';

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Записанный голос уходит как есть, остальное — JSON. isLast — дойдёт, даже если приложение в этот момент закрывают
async function send(method, path, body, period, isLast = false) {
  const isFile = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api/client${path}${period ? `?${new URLSearchParams(period)}` : ''}`, {
      method,
      keepalive: isLast,
      headers: {
        'Content-Type': isFile ? body.type : 'application/json',
        Authorization: `tma ${initData}`,
        'X-Timezone': timezone,
        'ngrok-skip-browser-warning': '1',
      },
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error(t.offline);
  }
  if (response.ok) return response;
  const data = await response.json().catch(() => null);
  throw Object.assign(new Error(data?.error || t.noAnswer), { url: data?.url });
}

// Что сказать о том, что не вышло. url — где это исправить
export const problemOf = ({ message, url }) => ({ text: message, url });

// Сервер на любой запрос отвечает всем, что нужно экрану. period — за какие месяцы: { month, until }, оба YYYY-MM
export async function request(...args) {
  const data = await (await send(...args)).json().catch(() => null);
  if (!data) throw new Error(t.noAnswer);
  return data;
}

export async function requestSound(...args) {
  return (await send(...args)).arrayBuffer();
}

// Сообщить и не ждать, что ответят
export const tell = (path, body) => send('POST', path, body, undefined, true).catch(() => {});
